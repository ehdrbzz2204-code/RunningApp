import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { syncRunQueue } from "../react-native-app/run-sync.mjs";
import { completePaceSegments, recordPaceSample } from "../react-native-app/pace-segments.mjs";

const token = "a".repeat(32);
const otherToken = "b".repeat(32);
const run = { clientRunId: "test-1", distanceMeters: 3000, movingSeconds: 1260, type: "assessment" };

async function withServer(check, { enableDevTokens = true, mockAI = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "running-api-"));
  const databasePath = join(directory, "runs.db");
  let processHandle;
  let endpoint;

  async function start() {
    const mock = `globalThis.fetch = async (url, request) => {
      if (url !== 'https://api.openai.com/v1/responses') throw Error('Unexpected outbound request');
      const body = JSON.parse(request.body);
      const featureId = body.text.format.schema.properties.featureId.enum[0];
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{
        type: 'output_text', text: JSON.stringify({ featureId, explanation: '페이스가 달라졌어요.' })
      }] }] });
    };`;
    const setup = mockAI ? ["--import", `data:text/javascript,${encodeURIComponent(mock)}`] : [];
    processHandle = spawn(process.execPath, [...setup, "backend/server.mjs"], {
      env: {
        ...process.env,
        PORT: "0",
        RUN_DB_PATH: databasePath,
        RUN_API_TOKENS: JSON.stringify(enableDevTokens ? { [token]: "one", [otherToken]: "two" } : {}),
        NODE_ENV: "test",
        OPENAI_API_KEY: mockAI ? "mock-key" : "",
        OPENAI_MODEL: mockAI ? "mock-model" : "",
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const port = await Promise.race([
      once(processHandle.stdout, "data").then(([chunk]) => String(chunk).trim().split(" ").at(-1)),
      once(processHandle, "exit").then(([code]) => { throw new Error(`Server exited with ${code}`); }),
    ]);
    endpoint = `http://127.0.0.1:${port}`;
  }

  async function stop() {
    const handle = processHandle;
    processHandle = undefined;
    if (handle.exitCode !== null || handle.signalCode !== null) return;
    const exited = once(handle, "exit");
    handle.kill();
    await exited;
  }

  const request = (path, bearer, method = "GET", body) => fetch(endpoint + path, {
    method,
    headers: bearer
      ? { "Content-Type": "application/json", Authorization: `Bearer ${bearer}` }
      : { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  try {
    await start();
    await check({
      request,
      databasePath,
      upload: (bearer, body = run) => request("/runs", bearer, "POST", body),
      restart: async () => {
        await stop();
        await start();
      },
    });
  } finally {
    if (processHandle) await stop();
    rmSync(directory, { recursive: true, force: true });
  }
}

test("run uploads are isolated by user and idempotent across restarts", async () => {
  await withServer(async ({ upload, restart }) => {
    const responses = await Promise.all(Array.from({ length: 8 }, () => upload(token)));
    assert.deepEqual(responses.map((response) => response.status).sort(),
      [200, 200, 200, 200, 200, 200, 200, 201]);
    const records = await Promise.all(responses.map((response) => response.json()));
    assert.equal(new Set(records.map((record) => record.id)).size, 1);
    assert.equal((await upload(token, { ...run, distanceMeters: 3010 })).status, 409);
    assert.equal((await upload(token, { ...run, movingSeconds: 0 })).status, 400);
    assert.equal((await upload("bad")).status, 401);
    const otherUser = await upload(otherToken);
    assert.equal(otherUser.status, 201);
    assert.notEqual((await otherUser.json()).id, records[0].id);
    await restart();
    const replay = await upload(token);
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).id, records[0].id);
  });
});

test("new runs require 100 meters and previously saved short runs remain replayable", async () => {
  await withServer(async ({ request, upload, databasePath }) => {
    for (const distanceMeters of [0, 99]) {
      const response = await upload(token, { ...run, type: "free", distanceMeters });
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: "run_too_short" });
    }
    assert.equal((await upload(token, { ...run, type: "free", distanceMeters: 100 })).status, 201);

    const legacy = { ...run, clientRunId: "legacy-short", distanceMeters: 0, missionId: null };
    const db = new DatabaseSync(databasePath);
    try {
      db.prepare("INSERT INTO runs (id, user_id, client_run_id, payload) VALUES (?, ?, ?, ?)")
        .run("legacy-id", "one", legacy.clientRunId, JSON.stringify(legacy));
    } finally {
      db.close();
    }
    const replay = await upload(token, legacy);
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).id, "legacy-id");
    const history = await (await request("/runs", token)).json();
    assert.deepEqual(history.items.map((item) => item.distanceMeters).sort((a, b) => a - b), [0, 100]);
  });
});

test("segment uploads verify ownership and preserve the first upload across retries and restarts", async () => {
  await withServer(async ({ request, upload, restart, databasePath }) => {
    const summary = { ...run, distanceMeters: 115, movingSeconds: 38 };
    const { id } = await (await upload(token, summary)).json();
    // Simulate a database with an existing run from before segment storage.
    const oldDb = new DatabaseSync(databasePath);
    try {
      oldDb.exec("DROP TABLE run_segments");
    } finally {
      oldDb.close();
    }
    await restart();
    const history = await (await request("/runs", token)).json();
    assert.equal(history.items[0].id, id);
    const path = `/runs/${id}/segments`;
    const analysisPath = `/runs/${id}/analysis`;
    const emptyAnalysis = await request(analysisPath, token);
    assert.equal(emptyAnalysis.status, 200);
    assert.equal((await emptyAnalysis.json()).status, "insufficient_data");
    assert.equal((await request(analysisPath, "bad")).status, 401);
    assert.equal((await request(analysisPath, otherToken)).status, 404);
    const segments = [
      { startDistanceMeters: 0, endDistanceMeters: 100, movingSeconds: 34, valid: true },
      { startDistanceMeters: 100, endDistanceMeters: 115.3, movingSeconds: 4.7, valid: false },
    ];
    const body = { clientRunId: run.clientRunId, segments };
    const put = (payload = body, bearer = token) => request(path, bearer, "PUT", payload);
    assert.equal((await put(body, "bad")).status, 401);
    assert.equal((await put(body, otherToken)).status, 404);
    assert.equal((await request("/runs/missing/segments", token, "PUT", body)).status, 404);
    assert.equal((await put({ ...body, clientRunId: "other" })).status, 409);

    for (const invalid of [
      [], [null], segments.toReversed(),
      [segments[0], { ...segments[1], startDistanceMeters: 99 }],
      [{ ...segments[0], endDistanceMeters: 116 }],
      [{ ...segments[0], movingSeconds: 39 }],
      [{ ...segments[0], movingSeconds: 0 }],
      [{ ...segments[0], valid: "true" }],
      Array(1001).fill(segments[0]),
    ]) {
      const rejected = await put({ ...body, segments: invalid });
      assert.equal(rejected.status, 400);
      assert.deepEqual(await rejected.json(), { error: "invalid_run_segments" });
    }
    assert.equal((await put({ ...body, padding: "x".repeat(128 * 1024) })).status, 413);
    assert.equal((await upload(token, { ...summary, padding: "x".repeat(8192) })).status, 413);

    const results = await Promise.all([put(), put(), put()]);
    assert.deepEqual(results.map((response) => response.status).sort(), [200, 200, 201]);
    assert.deepEqual(await results[0].json(), { runId: id, clientRunId: run.clientRunId, segmentCount: 2 });
    const conflict = await put({ ...body, segments: [segments[0]] });
    assert.equal(conflict.status, 409);
    assert.deepEqual(await conflict.json(), { error: "run_segments_conflict" });
    await restart();
    assert.equal((await put()).status, 200);
    const response = await request(analysisPath, token);
    assert.equal(response.status, 200);
    const analysis = await response.json();
    assert.deepEqual(analysis.segments, segments.map((segment) => ({ ...segment, cadence: null, cadenceSpm: null })));
    assert.equal(analysis.meanPaceSecondsPerKm, 340);
    assert.equal(analysis.excludedSegmentCount, 1);
    const db = new DatabaseSync(databasePath, { readOnly: true });
    try {
      const saved = db.prepare("SELECT run_id, payload FROM run_segments").all();
      assert.equal(saved.length, 1);
      assert.equal(saved[0].run_id, id);
      assert.deepEqual(JSON.parse(saved[0].payload), segments);
    } finally {
      db.close();
    }
  });
});

test("measured cadence is optional and persists for the owner at run and segment level", async () => {
  await withServer(async ({ request, upload, restart }) => {
    const cadence = { steps: 84, measuredMilliseconds: 30_000 };
    const summary = { ...run, distanceMeters: 100, movingSeconds: 40, cadence };
    assert.equal((await upload(token, { ...summary, cadence: { ...cadence, measuredMilliseconds: 45_000 } })).status, 400);
    const saved = await upload(token, summary);
    assert.equal(saved.status, 201);
    const { id } = await saved.json();
    const segment = { startDistanceMeters: 0, endDistanceMeters: 100, movingSeconds: 40, valid: true, cadence };
    const put = (sample) => request(`/runs/${id}/segments`, token, "PUT", { clientRunId: run.clientRunId, segments: [sample] });
    assert.equal((await put({ ...segment, valid: false })).status, 400);
    assert.equal((await put(segment)).status, 201);
    await restart();
    assert.equal((await upload(token, summary)).status, 200);
    assert.equal((await put(segment)).status, 200);
    const history = await (await request("/runs", token)).json();
    assert.equal(history.items[0].cadenceSpm, 168);
    const analysis = await (await request(`/runs/${id}/analysis`, token)).json();
    assert.equal(analysis.cadenceSpm, 168);
    assert.deepEqual(analysis.segments, [{ ...segment, cadenceSpm: 168 }]);
    assert.equal((await request(`/runs/${id}/analysis`, otherToken)).status, 404);

    const legacy = { ...summary, clientRunId: "legacy", cadence: null };
    assert.equal((await upload(token, legacy)).status, 201);
    assert.equal((await upload(token, { ...legacy, cadence: undefined })).status, 200);
    const records = await (await request("/runs", token)).json();
    assert.equal(records.items.find((item) => item.clientRunId === "legacy").cadenceSpm, null);
  });
});

test("growth endpoint is account-scoped and reflects newly uploaded runs and segments", async () => {
  await withServer(async ({ request, upload }) => {
    const path = "/analysis/growth";
    assert.equal((await request(path, "invalid")).status, 401);
    const growth = async (bearer = token) => {
      const response = await request(path, bearer);
      assert.equal(response.status, 200);
      return response.json();
    };
    assert.equal((await growth()).status, "insufficient_data");
    const create = async (day, seconds, bearer = token) => {
      const response = await upload(bearer, { clientRunId: `growth-${day}`, type: "free",
        distanceMeters: 600, movingSeconds: seconds, finishedAt: `2026-11-${day}T00:00:00Z` });
      assert.equal(response.status, 201);
      return response.json();
    };
    const early = await create(20, 252);
    const latest = await create(24, 240);
    await create(25, 240, otherToken);
    const comparison = await growth();
    assert.equal(comparison.status, "comparison");
    assert.deepEqual(comparison.runIds, [latest.id, early.id]);
    assert.equal(comparison.averagePace.change, -20);
    assert.equal(comparison.paceVariation.usedRunCount, 0);

    const segments = Array.from({ length: 6 }, (_, index) => ({ startDistanceMeters: index * 100,
      endDistanceMeters: (index + 1) * 100, movingSeconds: 40, valid: true }));
    assert.equal((await request(`/runs/${latest.id}/segments`, token, "PUT", { clientRunId: latest.clientRunId, segments })).status, 201);
    assert.equal((await growth()).paceVariation.usedRunCount, 1);
    const newest = await create(26, 228);
    const trend = await growth();
    assert.equal(trend.status, "trend");
    assert.deepEqual(trend.runIds, [newest.id, latest.id, early.id]);
    assert.equal(trend.paceVariation.change, null);
    assert.equal((await growth(otherToken)).runIds.length, 1);
  });
});

test("a GPS fixture survives interrupted sync and feeds both analysis endpoints", async () => {
  await withServer(async ({ request, upload, restart }) => {
    const baseline = { clientRunId: "baseline", distanceMeters: 600, movingSeconds: 270,
      type: "free", finishedAt: "2026-11-20T06:00:00Z" };
    assert.equal((await upload(token, baseline)).status, 201);

    let splits;
    let distance = 0;
    for (const seconds of [40, 40, 35, 35, 45, 45]) {
      for (let i = 0; i < 5; i++) {
        splits = recordPaceSample(splits, distance, distance + 20, seconds / 5);
        distance += 20;
      }
    }
    const run = { ...baseline, clientRunId: "gps-retry", movingSeconds: 240, finishedAt: "2026-11-26T06:00:00Z" };
    let queue = [{ ...run, paceSegments: completePaceSegments(splits) }];
    const saveQueue = async (updated) => { queue = JSON.parse(JSON.stringify(updated)); };
    await syncRunQueue(queue, {
      uploadRun: async (summary) => {
        const response = await upload(token, summary);
        assert.equal(response.status, 201);
        return response.json();
      },
      uploadSegments: async () => { throw new Error("connection interrupted after summary upload"); },
      saveQueue,
    });
    const [{ serverRunId }] = queue;
    assert.ok(serverRunId);
    const path = `/runs/${serverRunId}/analysis`;
    assert.equal((await (await request(path, token)).json()).status, "insufficient_data");
    await restart();
    await syncRunQueue(queue, {
      uploadRun: async () => assert.fail("summary already uploaded"),
      uploadSegments: async (id, body) => {
        const response = await request(`/runs/${id}/segments`, token, "PUT", body);
        if (response.status !== 201) throw Error(`segment upload returned ${response.status}`);
      },
      saveQueue,
    });
    assert.deepEqual(queue, []);
    const pace = await (await request(path, token)).json();
    assert.equal(pace.validSegmentCount, 6);
    assert.equal(pace.latePace.slowedDown, true);
    const growth = await (await request("/analysis/growth", token)).json();
    assert.equal(growth.status, "comparison");
    assert.equal(growth.averagePace.change, -50);
    assert.equal(growth.paceVariation.usedRunCount, 1);
    assert.equal((await request(path, otherToken)).status, 404);
  });
});

test("segment explanation requires ownership and POST, then survives restart in cache", async () => {
  await withServer(async ({ request, upload, restart }) => {
    const { id } = await (await upload(token, { ...run, distanceMeters: 600, movingSeconds: 240 })).json();
    const path = `/runs/${id}/analysis`;
    assert.equal((await request(path, otherToken, "POST")).status, 404);
    assert.equal((await request(path, null, "POST")).status, 401);
    assert.equal((await (await request(path, token, "POST")).json()).aiExplanation.status, "no_features");
    const segments = [40, 40, 30, 30, 45, 45].map((movingSeconds, index) => ({
      startDistanceMeters: index * 100, endDistanceMeters: (index + 1) * 100, movingSeconds, valid: true,
    }));
    assert.equal((await request(`/runs/${id}/segments`, token, "PUT", { clientRunId: run.clientRunId, segments })).status, 201);
    assert.equal((await (await request(path, token)).json()).aiExplanation, undefined);
    const generated = await (await request(path, token, "POST")).json();
    assert.equal(generated.aiExplanation.status, "ready");
    assert.equal(generated.validSegmentCount, 6);
    await restart();
    assert.deepEqual((await (await request(path, token)).json()).aiExplanation, generated.aiExplanation);
  }, { mockAI: true });
});

test("growth explanation cache expires when the comparison set changes", async () => {
  await withServer(async ({ request, upload }) => {
    const path = "/analysis/growth";
    assert.equal((await request(path, null, "POST")).status, 401);
    const add = (day, movingSeconds, bearer = token) => upload(bearer, {
      ...run, type: "free", clientRunId: `ai-growth-${day}`, movingSeconds,
      finishedAt: `2026-11-${day}T00:00:00Z`,
    });
    await add(20, 1260);
    assert.equal((await (await request(path, token, "POST")).json()).aiExplanation.status, "no_features");
    await add(21, 1200);
    const first = await (await request(path, token, "POST")).json();
    assert.equal(first.aiExplanation.status, "ready");
    assert.deepEqual((await (await request(path, token)).json()).aiExplanation, first.aiExplanation);
    assert.equal((await (await request(path, otherToken)).json()).aiExplanation, undefined);
    await add(22, 1140);
    const updated = await (await request(path, token)).json();
    assert.equal(updated.status, "trend");
    assert.equal(updated.aiExplanation, undefined);
    assert.equal((await (await request(path, token, "POST")).json()).aiExplanation.status, "ready");
    for (const day of [23, 24, 25]) {
      await add(day, 1140 - day * 5);
      assert.equal((await request(path, token, "POST")).status, 200);
    }
    await add(26, 1000);
    const limited = await request(path, token, "POST");
    assert.equal(limited.status, 429);
    const body = await limited.json();
    assert.equal(body.aiExplanation.reason, "request_limit");
    assert.equal(body.runIds.length, 5);
  }, { mockAI: true });
});

test("assessment counts the first three qualifying runs once and uses distance-weighted pace", async () => {
  await withServer(async ({ request, upload }) => {
    const assessment = async (bearer = token) => {
      const response = await request("/assessment", bearer);
      assert.equal(response.status, 200);
      return response.json();
    };
    assert.deepEqual(await assessment(), {
      completedRuns: 0,
      requiredRuns: 3,
      status: "in_progress",
      baselinePaceSecondsPerKm: null,
    });
    assert.equal((await request("/assessment", "invalid")).status, 401);
    assert.equal((await upload(token, { ...run, clientRunId: "short", distanceMeters: 1999 })).status, 201);
    assert.equal((await upload(token, { ...run, clientRunId: "free", type: "free" })).status, 201);
    const qualifying = { ...run, distanceMeters: 2000, movingSeconds: 840 };
    assert.equal((await upload(token, qualifying)).status, 201);
    assert.equal((await upload(token, qualifying)).status, 200);
    assert.equal((await upload(otherToken)).status, 201);
    assert.equal((await assessment()).completedRuns, 1);

    assert.equal((await upload(token, { ...run, clientRunId: "second", distanceMeters: 4000, movingSeconds: 1600 })).status, 201);
    assert.equal((await assessment()).baselinePaceSecondsPerKm, null);
    assert.equal((await upload(token, { ...run, clientRunId: "third", movingSeconds: 1350 })).status, 201);
    const completed = {
      completedRuns: 3,
      requiredRuns: 3,
      status: "completed",
      baselinePaceSecondsPerKm: 421,
    };
    assert.deepEqual(await assessment(), completed);
    assert.equal((await upload(token, { ...run, clientRunId: "fourth", movingSeconds: 2000 })).status, 201);
    assert.deepEqual(await assessment(), completed);
    assert.equal((await assessment(otherToken)).completedRuns, 1);
  });
});

test("active goals can be replaced, survive a restart, and remain private to each user", async () => {
  await withServer(async ({ request, restart }) => {
    const path = "/goals/active";
    const distance = { type: "distance", targetDistanceMeters: 5000 };
    const pace = { type: "pace", targetPaceSecondsPerKm: 390 };
    assert.deepEqual(await (await request(path, token)).json(), { goal: null });
    assert.equal((await request(path, "invalid", "PUT", distance)).status, 401);
    const created = await request(path, token, "PUT", distance);
    assert.equal(created.status, 200);
    assert.deepEqual((await created.json()).goal, distance);

    for (const invalid of [
      null, { ...distance, targetDistanceMeters: 0 }, { ...pace, targetPaceSecondsPerKm: 4.2 },
      { type: "other", targetDistanceMeters: 5000 }, { ...distance, targetPaceSecondsPerKm: 390 },
    ]) {
      const rejected = await request(path, token, "PUT", invalid);
      assert.equal(rejected.status, 400);
      assert.deepEqual(await rejected.json(), { error: "invalid_goal" });
    }
    assert.deepEqual((await (await request(path, token)).json()).goal, distance);
    assert.deepEqual(await (await request(path, otherToken)).json(), { goal: null });
    assert.equal((await request(path, otherToken, "PUT", distance)).status, 200);
    const updated = await request(path, token, "PUT", pace);
    assert.equal(updated.status, 200);
    assert.deepEqual((await updated.json()).goal, pace);
    await restart();
    assert.deepEqual((await (await request(path, token)).json()).goal, pace);
    assert.deepEqual((await (await request(path, otherToken)).json()).goal, distance);
  });
});

test("registered accounts keep distinct data and can revoke or expire their sessions", async () => {
  await withServer(async ({ request, upload, restart, databasePath }) => {
    const credentials = { email: " Runner@Example.test ", password: "test-runner-2026-example" };
    const other = { ...credentials, email: "other@example.test" };
    const post = (path, body) => request(path, null, "POST", body);

    const invalidRegistration = await post("/auth/register", { ...credentials, password: "1234" });
    assert.equal(invalidRegistration.status, 400);
    const registered = await post("/auth/register", credentials);
    assert.equal(registered.status, 201);
    const { user } = await registered.json();
    assert.deepEqual(user, { id: user.id, email: "runner@example.test" });
    assert.equal((await post("/auth/register", { ...credentials, email: user.email })).status, 409);
    assert.equal((await post("/auth/register", other)).status, 201);

    for (const invalid of [
      { ...credentials, password: "wrong password" },
      { ...credentials, email: "unknown@example.test" },
    ]) {
      const denied = await post("/auth/login", invalid);
      assert.equal(denied.status, 401);
      assert.deepEqual(await denied.json(), { error: "invalid_credentials" });
    }

    const loggedIn = await post("/auth/login", { ...credentials, email: user.email });
    assert.equal(loggedIn.status, 200);
    assert.equal(loggedIn.headers.get("cache-control"), "no-store");
    const session = await loggedIn.json();
    assert.deepEqual(session.user, user);
    assert.equal(session.tokenType, "Bearer");
    assert.ok(Date.parse(session.expiresAt) > Date.now());
    const otherSession = await (await post("/auth/login", other)).json();
    assert.notEqual(otherSession.user.id, user.id);
    assert.equal((await request("/auth/me", token)).status, 401);

    const goal = { type: "distance", targetDistanceMeters: 5000 };
    assert.equal((await upload(session.accessToken)).status, 201);
    assert.equal((await request("/goals/active", session.accessToken, "PUT", goal)).status, 200);
    assert.deepEqual(await (await request("/goals/active", otherSession.accessToken)).json(), { goal: null });
    assert.equal((await (await request("/assessment", otherSession.accessToken)).json()).completedRuns, 0);
    await restart();
    assert.deepEqual(await (await request("/auth/me", session.accessToken)).json(), { user });
    assert.equal((await upload(session.accessToken)).status, 200);

    const db = new DatabaseSync(databasePath);
    try {
      const stored = db.prepare("SELECT * FROM users WHERE id = ?").get(user.id);
      assert.equal(stored.password_hash.length, 64);
      assert.equal(stored.password_salt.length, 16);
      const hash = createHash("sha256").update(otherSession.accessToken).digest("hex");
      assert.equal(db.prepare("UPDATE auth_sessions SET expires_at = 0 WHERE token_hash = ?").run(hash).changes, 1);
    } finally {
      db.close();
    }
    assert.equal((await request("/auth/me", otherSession.accessToken)).status, 401);
    assert.equal((await request("/auth/logout", session.accessToken, "POST")).status, 204);
    assert.equal((await upload(session.accessToken)).status, 401);
    const signedBackIn = await (await post("/auth/login", credentials)).json();
    assert.deepEqual(signedBackIn.user, user);
    assert.deepEqual((await (await request("/goals/active", signedBackIn.accessToken)).json()).goal, goal);
  }, { enableDevTokens: false });
});

test("mission results use the original conditions and apply only once after retry", async () => {
  await withServer(async ({ request, upload, restart, databasePath }) => {
    const date = "2026-11-27";
    const recommend = () => request("/missions/recommend", token, "POST", { date });
    assert.equal((await (await recommend()).json()).status, "locked");
    for (let i = 0; i < 3; i++) {
      assert.equal((await upload(token, {
        ...run, clientRunId: `assessment-${i}`, distanceMeters: 2000, movingSeconds: 840,
      })).status, 201);
    }
    assert.equal((await (await recommend()).json()).status, "needs_goal");
    const goal = { type: "distance", targetDistanceMeters: 5000 };
    await request("/goals/active", token, "PUT", goal);
    const { missions } = await (await recommend()).json();
    const [mission, second] = missions;
    assert.deepEqual((await (await recommend()).json()).missions, missions);
    const start = (bearer, id) => request("/missions/start", bearer, "POST", { missionId: id });
    assert.equal((await start(otherToken, mission.id)).status, 404);

    const missionRun = {
      clientRunId: "offline-mission", type: "mission", missionId: mission.id,
      distanceMeters: mission.targetDistanceMeters,
      movingSeconds: Math.floor(mission.targetDistanceMeters * mission.recommendedPaceSecondsPerKm / 1000),
    };
    assert.equal((await upload(token, missionRun)).status, 409);
    assert.equal((await start(token, mission.id)).status, 200);
    assert.equal((await upload(otherToken, missionRun)).status, 404);
    const replays = await Promise.all([upload(token, missionRun), upload(token, missionRun)]);
    assert.deepEqual(replays.map((response) => response.status).sort(), [200, 201]);
    const [first, retry] = await Promise.all(replays.map((response) => response.json()));
    assert.deepEqual(first, retry);
    assert.equal(first.missionResult.outcome, "success");
    assert.equal((await upload(token, { ...missionRun, clientRunId: "second-attempt" })).status, 409);
    assert.equal((await upload(token, { ...missionRun, movingSeconds: missionRun.movingSeconds + 1 })).status, 409);

    assert.equal((await start(token, second.id)).status, 200);
    await request("/goals/active", token, "PUT", { ...goal, targetDistanceMeters: 8000 });
    const failedRun = { ...missionRun, clientRunId: "late-mission", missionId: second.id, distanceMeters: 100 };
    const shortMission = await upload(token, { ...failedRun, distanceMeters: 99 });
    assert.equal(shortMission.status, 400);
    assert.deepEqual(await shortMission.json(), { error: "run_too_short" });
    const late = await upload(token, failedRun);
    assert.equal(late.status, 201);
    assert.equal((await late.json()).missionResult.outcome, "failed");
    await restart();
    assert.deepEqual(await (await upload(token, missionRun)).json(), first);
    const history = await (await request("/runs", token)).json();
    assert.deepEqual(history.items.find((item) => item.id === first.id).missionResult, first.missionResult);

    const db = new DatabaseSync(databasePath);
    try {
      const { payload } = db.prepare("SELECT payload FROM mission_training WHERE user_id = 'one'").get();
      assert.equal(JSON.parse(payload).completedMissionCount, 1);
      assert.equal(db.prepare("SELECT count(*) AS count FROM runs WHERE client_run_id = 'second-attempt'").get().count, 0);
    } finally {
      db.close();
    }
  });
});

test("achieved goals survive restart and stop recommending the same challenge", async () => {
  await withServer(async ({ request, upload, restart }) => {
    for (let i = 0; i < 3; i++) {
      assert.equal((await upload(token, { ...run, clientRunId: `goal-assessment-${i}` })).status, 201);
    }
    const goal = { type: "distance", targetDistanceMeters: 3000 };
    const setGoal = async (value) => (await request("/goals/active", token, "PUT", value)).json();
    const recommend = async (date) =>
      (await request("/missions/recommend", token, "POST", { date })).json();
    const start = (id) => request("/missions/start", token, "POST", { missionId: id });
    const { goalProgress } = await setGoal(goal);
    const { goalId } = goalProgress;
    assert.equal(goalProgress.status, "active");
    const [warmup] = (await recommend("2026-11-26")).missions;
    assert.equal((await start(warmup.id)).status, 200);
    assert.equal((await upload(token, {
      ...run, clientRunId: "goal-warmup", type: "mission", missionId: warmup.id,
    })).status, 201);
    const challenge = (await recommend("2026-11-27")).missions.find(({ type }) => type === "goal_challenge");
    const unused = (await recommend("2026-11-28")).missions.find(({ type }) => type === "goal_challenge");
    assert.equal((await start(challenge.id)).status, 200);

    const attempt = { ...run, clientRunId: "completed-goal", type: "mission", missionId: challenge.id };
    const result = await upload(token, attempt);
    assert.equal(result.status, 201);
    const saved = await result.json();
    assert.equal(saved.missionResult.goalAchieved, true);
    assert.equal(saved.missionResult.goalId, goalId);

    await restart();
    assert.deepEqual(await (await upload(token, attempt)).json(), saved);
    const active = await (await request("/goals/active", token)).json();
    assert.equal(active.goalProgress.status, "achieved");
    assert.equal(active.goalProgress.achievedRunId, saved.id);
    assert.deepEqual(await setGoal(goal), active);
    assert.equal((await start(unused.id)).status, 409);
    const next = await recommend("2026-11-29");
    assert.equal(next.goalProgress.status, "achieved");
    assert.ok(next.missions.length > 0);
    assert.ok(next.missions.every(({ type }) => type !== "goal_challenge"));

    await setGoal({ ...goal, targetDistanceMeters: 5000 });
    const reset = await setGoal(goal);
    assert.notEqual(reset.goalProgress.goalId, goalId);
    assert.equal(reset.goalProgress.status, "active");
    const history = await (await request("/goals/achievements", token)).json();
    assert.deepEqual(history.items, [{
      goalId, goal, achievedRunId: saved.id, achievedAt: active.goalProgress.achievedAt,
    }]);
    assert.deepEqual(await (await request("/goals/achievements", otherToken)).json(), { items: [] });
  });
});

test("running history orders late uploads by finish time and pages account data", async () => {
  await withServer(async ({ request, upload, restart }) => {
    const newer = { ...run, clientRunId: "newer", finishedAt: "2026-11-27T06:30:00Z" };
    const older = { ...run, clientRunId: "older", finishedAt: "2026-11-26T06:30:00.000Z" };
    assert.equal((await upload(token, newer)).status, 201);
    assert.equal((await upload(token, older)).status, 201);
    assert.equal((await upload(token, { ...newer, finishedAt: "2026-11-27T06:30:00.000Z" })).status, 200);
    assert.equal((await upload(token, { ...newer, finishedAt: older.finishedAt })).status, 409);
    assert.equal((await upload(token, { ...older, clientRunId: "bad-date", finishedAt: "2026-02-30T06:30:00Z" })).status, 400);
    assert.equal((await upload(token, { ...older, clientRunId: "tied" })).status, 201);
    assert.equal((await upload(token, run)).status, 201);
    const other = await (await upload(otherToken, newer)).json();
    assert.equal((await request("/runs", "invalid")).status, 401);
    assert.equal((await request("/runs?limit=101", token)).status, 400);
    assert.equal((await request(`/runs?cursor=${other.id}`, token)).status, 400);
    await restart();

    const loadPage = async (query) => {
      const response = await request("/runs" + query, token);
      assert.equal(response.status, 200);
      return response.json();
    };
    const first = await loadPage("?limit=2");
    const second = await loadPage(`?limit=2&cursor=${first.nextCursor}`);
    const items = [...first.items, ...second.items];
    assert.deepEqual(items.map((item) => item.finishedAt), [
      "2026-11-27T06:30:00.000Z", older.finishedAt, older.finishedAt, null,
    ]);
    assert.deepEqual(items.map((item) => item.clientRunId).sort(), ["newer", "older", "test-1", "tied"]);
    assert.ok(items.every((item) => item.averagePaceSecondsPerKm === 420 && item.missionResult === null));
    assert.equal(second.nextCursor, null);
  });
});

test("running statistics use Korean calendar boundaries and distance-weighted pace", async () => {
  await withServer(async ({ request, upload }) => {
    const records = [
      ["before-month", "2026-10-31T14:59:59.999Z", 1000, 400],
      ["month-start", "2026-10-31T15:00:00.000Z", 1000, 400],
      ["before-week", "2026-11-22T14:59:59.999Z", 1000, 400],
      ["week-start", "2026-11-22T15:00:00.000Z", 1000, 360],
      ["week-last", "2026-11-29T14:59:59.999Z", 3000, 1260],
      ["week-end", "2026-11-29T15:00:00.000Z", 1000, 400],
      ["month-end", "2026-11-30T15:00:00.000Z", 1000, 400],
    ];
    for (const [clientRunId, finishedAt, distanceMeters, movingSeconds] of records) {
      const response = await upload(token, { ...run, clientRunId, finishedAt, distanceMeters, movingSeconds });
      assert.equal(response.status, 201);
    }
    assert.equal((await upload(token)).status, 201);
    assert.equal((await upload(otherToken, { ...run, finishedAt: records[3][1] })).status, 201);

    const weekPath = "/stats?period=week&date=2026-11-27";
    assert.equal((await request(weekPath, "invalid")).status, 401);
    assert.equal((await request("/stats?period=day", token)).status, 400);
    assert.equal((await request("/stats?period=month&date=2026-02-30", token)).status, 400);

    const week = await request(weekPath, token);
    assert.equal(week.status, 200);
    assert.deepEqual(await week.json(), {
      period: "week",
      timeZone: "Asia/Seoul",
      startDate: "2026-11-23",
      endDateExclusive: "2026-11-30",
      runCount: 2,
      totalDistanceMeters: 4000,
      totalMovingSeconds: 1620,
      averagePaceSecondsPerKm: 405,
    });
    const month = await (await request("/stats?period=month&date=2026-11-27", token)).json();
    assert.equal(month.startDate, "2026-11-01");
    assert.equal(month.endDateExclusive, "2026-12-01");
    assert.equal(month.runCount, 5);
    assert.equal(month.totalDistanceMeters, 7000);
    assert.equal(month.totalMovingSeconds, 2820);
    assert.equal(month.averagePaceSecondsPerKm, 403);

    const empty = await (await request("/stats?period=month&date=2026-09-10", token)).json();
    assert.equal(empty.runCount, 0);
    assert.equal(empty.totalDistanceMeters, 0);
    assert.equal(empty.totalMovingSeconds, 0);
    assert.equal(empty.averagePaceSecondsPerKm, null);
    assert.equal((await request("/stats?period=week", token)).status, 200);
  });
});

test("next recommendations differ after successful and unsuccessful mission streaks", async () => {
  await withServer(async ({ request, upload, restart }) => {
    const recommend = async (bearer, date) => {
      const response = await request("/missions/recommend", bearer, "POST", { date });
      assert.equal(response.status, 200);
      const recommendation = await response.json();
      assert.equal(recommendation.status, "ready");
      return recommendation.missions;
    };
    const goal = { type: "distance", targetDistanceMeters: 5000 };
    for (const bearer of [token, otherToken]) {
      for (let i = 0; i < 3; i++) {
        assert.equal((await upload(bearer, { ...run, clientRunId: `assessment-${i}` })).status, 201);
      }
      assert.equal((await request("/goals/active", bearer, "PUT", goal)).status, 200);
    }
    const [initial] = await recommend(token, "2026-11-24");

    for (const date of ["2026-11-24", "2026-11-25"]) {
      for (const [bearer, succeeds] of [[token, true], [otherToken, false]]) {
        const [mission] = await recommend(bearer, date);
        const started = await request("/missions/start", bearer, "POST", { missionId: mission.id });
        assert.equal(started.status, 200);
        const response = await upload(bearer, {
          type: "mission",
          missionId: mission.id,
          clientRunId: `mission-${date}`,
          distanceMeters: succeeds ? mission.targetDistanceMeters : 100,
          movingSeconds: Math.floor(mission.targetDistanceMeters * mission.recommendedPaceSecondsPerKm / 1000),
        });
        assert.equal(response.status, 201);
        assert.equal((await response.json()).missionResult.outcome, succeeds ? "success" : "failed");
      }
    }

    await restart();
    const afterSuccess = await recommend(token, "2026-11-26");
    const afterFailure = await recommend(otherToken, "2026-11-26");
    assert.equal(afterSuccess.length, 2);
    // 장거리 미션은 성공할 때마다 늘어나되, 한 번에 가장 긴 러닝의 +10%를 넘지 않는다 (mission/README.md 규칙 요약)
    assert.equal(afterSuccess[0].type, "long");
    assert.ok(afterSuccess[0].targetDistanceMeters > initial.targetDistanceMeters);
    assert.ok(afterSuccess[0].targetDistanceMeters <= initial.targetDistanceMeters * 1.1 ** 2);
    assert.equal(afterFailure.length, 1);
    assert.ok(afterFailure[0].targetDistanceMeters < initial.targetDistanceMeters);
  });
});

test("three 2 km assessments survive a restart and leave the runner ready to choose a goal", async () => {
  await withServer(async ({ upload, request, restart }) => {
    for (const seconds of [930, 880, 840]) {
      const saved = await upload(token, {
        ...run, clientRunId: "assessment-" + seconds, distanceMeters: 2000, movingSeconds: seconds,
      });
      assert.equal(saved.status, 201);
    }
    await restart();
    const assessment = await (await request("/assessment", token)).json();
    assert.equal(assessment.completedRuns, 3);
    assert.equal(assessment.baselinePaceSecondsPerKm, 442);
    assert.equal((await (await request("/goals/active", token)).json()).goal, null);
    const offers = await request("/missions/recommend", token, "POST", { date: "2026-12-03" });
    assert.equal((await offers.json()).status, "needs_goal");
  });
});
