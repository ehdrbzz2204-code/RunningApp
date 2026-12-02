import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createAuth, normalizeCredentials, normalizeRegistration } from "./auth.mjs";
import { createAuthStorage } from "./auth-storage.mjs";
import { assessmentRequirements, normalizeGoal, summarizeAssessment } from "./runner-profile.mjs";
import { createStorage } from "./storage.mjs";
import { createMissionService } from "./mission-service.mjs";
import { createRunHistory, normalizeFinishedAt, readHistoryQuery, readStatsQuery } from "./run-history.mjs";
import { createRunSegments, maxSegmentBodyBytes, normalizeRunSegments } from "./run-segments.mjs";
import { normalizeCadence } from "./cadence.mjs";
import { createAnalysisCache } from "./analysis-cache.mjs";
import { createOpenAIRunningAnalysis } from "./openai-running-analysis.mjs";

const devTokens = new Map(Object.entries(JSON.parse(process.env.RUN_API_TOKENS ?? "{}")));
if ([...devTokens].some(([token, user]) =>
  token.length < 32 || /\s/.test(token) || typeof user !== "string" || !user.trim())) {
  throw new Error("RUN_API_TOKENS must map development tokens of at least 32 characters to user IDs.");
}
if (process.env.NODE_ENV === "production" && devTokens.size) {
  throw new Error("RUN_API_TOKENS is only available for local development.");
}

const databasePath = resolve(process.env.RUN_DB_PATH ?? "backend/data/runs.db");
mkdirSync(dirname(databasePath), { recursive: true });
const db = new DatabaseSync(databasePath);
const storage = createStorage(db);
const missions = createMissionService(db, storage);
const runSegments = createRunSegments(db);
const runHistory = createRunHistory(db);
const auth = createAuth(createAuthStorage(db));
const analysisCache = createAnalysisCache(db);
const openAIAnalysis = createOpenAIRunningAnalysis();
const analysisVersion = `2:${process.env.OPENAI_MODEL?.trim() ?? ""}`;
const generationAttempts = new Map();
const generationLimit = 5;
const generationWindowMs = 60_000;
let generationWindow = performance.now();

async function replyWithAnalysis(response, method, userId, target, analysis, explain) {
  const key = { userId, target, version: analysisVersion, input: analysis };
  if (method === "GET") {
    const cached = analysisCache.get(key);
    reply(response, 200, cached ? { ...analysis, aiExplanation: cached.result } : analysis);
    return;
  }
  if (analysis.status === "insufficient_data") {
    reply(response, 200, { ...analysis, aiExplanation: { status: "no_features" } });
    return;
  }
  const { result } = await analysisCache.getOrGenerate(key, () => {
    const now = performance.now();
    if (now - generationWindow >= generationWindowMs) {
      generationAttempts.clear();
      generationWindow = now;
    }
    const count = generationAttempts.get(userId) ?? 0;
    if (count >= generationLimit) return { status: "unavailable", reason: "request_limit" };
    generationAttempts.set(userId, count + 1);
    return explain(analysis);
  });
  reply(response, result.reason === "request_limit" ? 429 : 200, { ...analysis, aiExplanation: result });
}

function reply(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(body));
}

async function readJson(request, maxBytes) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      request.resume();
      throw Object.assign(new Error("payload_too_large"), { status: 413 });
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function normalizeRun(input) {
  const { clientRunId, distanceMeters, movingSeconds, type, missionId = null, finishedAt, cadence: rawCadence } = input ?? {};
  const validId = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
  if (!validId(clientRunId) ||
      !Number.isSafeInteger(distanceMeters) || distanceMeters < 0 ||
      !Number.isSafeInteger(movingSeconds) || movingSeconds <= 0 ||
      !(type === "mission" ? validId(missionId) : ["free", "assessment"].includes(type) && missionId === null)) {
    return null;
  }
  const run = { clientRunId, distanceMeters, movingSeconds, type, missionId };
  if (rawCadence != null) {
    const cadence = normalizeCadence(rawCadence, movingSeconds * 1000 + 999);
    if (!cadence) return null;
    run.cadence = cadence;
  }
  // Preserve the stored payload for retries from clients that omit the timestamp.
  if (finishedAt == null) return run;
  const timestamp = normalizeFinishedAt(finishedAt);
  return timestamp === null ? null : { ...run, finishedAt: timestamp };
}

function withJsonBody(normalize, invalidError, handle, maxBytes = 8192) {
  return async (request, response, userId, routeParameter) => {
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] ?? "")) {
      reply(response, 415, { error: "expected_json" });
      return;
    }

    let body;
    try {
      body = normalize(await readJson(request, maxBytes));
    } catch (error) {
      reply(response, error.status ?? 400, {
        error: error.status === 413 ? "payload_too_large" : invalidError,
      });
      return;
    }
    if (!body) {
      reply(response, 400, { error: invalidError });
      return;
    }
    await handle(response, userId, body, routeParameter);
  };
}

// Limit expensive password work for this single-process, loopback server.
let authWindowStarted = performance.now();
let authAttempts = 0;
let activeAuthRequests = 0;

function withCredentialWork(handle) {
  return async (response, userId, credentials) => {
    const now = performance.now();
    if (now - authWindowStarted >= 60_000) {
      authWindowStarted = now;
      authAttempts = 0;
    }
    if (authAttempts >= 30 || activeAuthRequests >= 4) {
      reply(response, 429, { error: "too_many_requests" });
      return;
    }
    authAttempts++;
    activeAuthRequests++;
    try {
      await handle(response, userId, credentials);
    } finally {
      activeAuthRequests--;
    }
  };
}

const publicRoutes = new Map([
  ["POST /auth/register", withJsonBody(normalizeRegistration, "invalid_registration", withCredentialWork(async (response, _userId, credentials) => {
    const user = await auth.register(credentials);
    if (!user) {
      reply(response, 409, { error: "email_unavailable" });
      return;
    }
    reply(response, 201, { user });
  }))],
  ["POST /auth/login", withJsonBody(normalizeCredentials, "invalid_login", withCredentialWork(async (response, _userId, credentials) => {
    const session = await auth.login(credentials);
    if (!session) {
      reply(response, 401, { error: "invalid_credentials" });
      return;
    }
    reply(response, 200, session);
  }))],
]);

const routes = new Map([
  ["GET /runs", (request, response, userId) => {
    const query = readHistoryQuery(request.url.slice("/runs".length));
    const page = query && runHistory.list(userId, query);
    if (!page) {
      reply(response, 400, { error: "invalid_history_query" });
      return;
    }
    reply(response, 200, page);
  }],
  ["GET /stats", (request, response, userId) => {
    const query = readStatsQuery(request.url.slice("/stats".length));
    if (!query) {
      reply(response, 400, { error: "invalid_stats_query" });
      return;
    }
    reply(response, 200, runHistory.stats(userId, query));
  }],
  ...["GET", "POST"].map(method => [`${method} /analysis/growth`, (_request, response, userId) =>
    replyWithAnalysis(response, method, userId, "growth", runHistory.growth(userId), openAIAnalysis.explainGrowth)]),
  ["POST /missions/recommend", withJsonBody((input) => {
    const date = input?.date;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const parsed = new Date(date + "T00:00:00Z");
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? { date } : null;
  }, "invalid_mission_date", (response, userId, { date }) => {
    reply(response, 200, missions.recommend(userId, date));
  })],
  ["POST /missions/start", withJsonBody((input) => {
    const id = input?.missionId;
    return typeof id === "string" && /^[a-f0-9-]{36}$/.test(id) ? { id } : null;
  }, "invalid_mission_id", (response, userId, { id }) => {
    reply(response, 200, { mission: missions.start(userId, id) });
  })],
  ["GET /auth/me", (_request, response, _userId, sessionUser) => {
    if (!sessionUser) {
      reply(response, 401, { error: "unauthorized" });
      return;
    }
    reply(response, 200, { user: sessionUser });
  }],
  ["POST /auth/logout", (_request, response, _userId, sessionUser, token) => {
    if (!sessionUser) {
      reply(response, 401, { error: "unauthorized" });
      return;
    }
    auth.logout(token);
    response.writeHead(204, { "Cache-Control": "no-store" }).end();
  }],
  ["POST /runs", withJsonBody(normalizeRun, "invalid_run", (response, userId, run) => {
    if (run.distanceMeters < 100 && !storage.hasRun(userId, run.clientRunId)) {
      reply(response, 400, { error: "run_too_short" });
      return;
    }
    if (run.type === "mission") {
      const saved = missions.saveRun(userId, run);
      reply(response, saved.created ? 201 : 200, { ...saved.run, missionResult: saved.missionResult });
      return;
    }
    const saved = storage.saveRun(userId, run);
    if (!saved) {
      reply(response, 409, { error: "client_run_id_conflict" });
      return;
    }
    reply(response, saved.created ? 201 : 200, saved.run);
  })],
  ["GET /assessment", (_request, response, userId) => {
    const runs = storage.getAssessmentRuns(userId, assessmentRequirements);
    reply(response, 200, summarizeAssessment(runs));
  }],
  ["GET /goals/active", (_request, response, userId) => {
    reply(response, 200, storage.getActiveGoal(userId));
  }],
  ["GET /goals/achievements", (_request, response, userId) => {
    reply(response, 200, { items: storage.listGoalAchievements(userId) });
  }],
  ["PUT /goals/active", withJsonBody(normalizeGoal, "invalid_goal", (response, userId, goal) => {
    reply(response, 200, storage.putActiveGoal(userId, goal));
  })],
]);

const uploadRunSegments = withJsonBody(normalizeRunSegments, "invalid_run_segments", (response, userId, body, runId) => {
  const result = runSegments.save(userId, runId, body);
  reply(response, result.status, result.body);
}, maxSegmentBodyBytes);

const server = createServer(async (request, response) => {
  const path = request.url.split("?", 1)[0];
  const target = request.method === "GET" && (path === "/runs" || path === "/stats")
    ? path
    : request.url;
  const route = `${request.method} ${target}`;
  const publicHandler = publicRoutes.get(route);
  const segmentRunId = /^PUT \/runs\/([a-zA-Z0-9_-]{1,128})\/segments$/.exec(route)?.[1];
  const analysisRunId = /^(?:GET|POST) \/runs\/([a-zA-Z0-9_-]{1,128})\/analysis$/.exec(route)?.[1];
  const handle = routes.get(route);
  if (!publicHandler && !handle && !segmentRunId && !analysisRunId) {
    reply(response, 404, { error: "not_found" });
    return;
  }
  try {
    if (publicHandler) {
      await publicHandler(request, response);
      return;
    }
    const token = request.headers.authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
    const sessionUser = auth.authenticate(token);
    const userId = sessionUser?.id ?? devTokens.get(token);
    if (!userId) {
      reply(response, 401, { error: "unauthorized" });
      return;
    }
    if (segmentRunId) {
      await uploadRunSegments(request, response, userId, segmentRunId);
      return;
    }
    if (analysisRunId) {
      const analysis = runSegments.analyze(userId, analysisRunId);
      if (!analysis) reply(response, 404, { error: "not_found" });
      else await replyWithAnalysis(response, request.method, userId, `run:${analysisRunId}`, analysis, openAIAnalysis.explainSegments);
      return;
    }
    await handle(request, response, userId, sessionUser, token);
  } catch (error) {
    if (error.missionError) {
      const { status, code } = error.missionError;
      reply(response, status, { error: code });
      return;
    }
    console.error("Failed to handle request:", error.code);
    reply(response, 500, { error: "storage_error" });
  }
});

server.listen(Number(process.env.PORT ?? 3000), "127.0.0.1", () => {
  console.log("RunningApp API listening on port", server.address().port);
});
