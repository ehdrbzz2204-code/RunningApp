import type { RunnerData, RunnerGoal, RunRecordItem } from "../types/running";

const DEFAULT_BASE_URL = "http://127.0.0.1:3000";

export function createEmptyRunnerData(now = new Date()): RunnerData {
  const isoDate = now.toISOString().slice(0, 10);
  return {
    completed: 0,
    goal: null,
    achievedGoalId: null,
    missions: [],
    week: {
      startDate: isoDate,
      totalDistanceMeters: 0,
      runCount: 0,
      averagePaceSecondsPerKm: null,
    },
    month: {
      startDate: `${isoDate.slice(0, 7)}-01`,
      totalDistanceMeters: 0,
      runCount: 0,
      averagePaceSecondsPerKm: null,
    },
    history: [],
  };
}

function formatKoreaDate(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

function sanitizeClientRunId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
  return cleaned.length > 0 ? cleaned : `run_${Date.now()}`;
}

export class RunnerApiClient {
  constructor(private readonly baseUrl: string = DEFAULT_BASE_URL) {}

  async requestJson<T>(
    token: string,
    path: string,
    method: "GET" | "POST" | "PUT" = "GET",
    body?: Record<string, unknown>,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    try {
      const headers: Record<string, string> = {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      };
      if (body !== undefined) {
        headers["Content-Type"] = "application/json; charset=utf-8";
      }

      const response = await fetch(`${this.baseUrl.replace(/\/+$/, "")}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await response.text();
      if (response.status < 200 || response.status >= 300) {
        let errorCode: string | undefined;
        try {
          const errJson = JSON.parse(text) as { error?: unknown };
          if (typeof errJson.error === "string" && errJson.error.trim().length > 0) {
            errorCode = errJson.error;
          }
        } catch {
          // ignore parse error
        }

        if (response.status === 401) {
          throw new Error("로그인 세션이 만료됐어요. 다시 로그인해 주세요.");
        }
        throw new Error(`요청 실패: ${errorCode ?? response.status}`);
      }

      return (text.trim() ? JSON.parse(text) : {}) as T;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("요청 실패:")) {
        throw err;
      }
      if (err instanceof Error && err.message.includes("세션이 만료")) {
        throw err;
      }
      throw new Error("서버에 연결할 수 없어요. 네트워크나 서버 상태를 확인해 주세요.");
    } finally {
      clearTimeout(timer);
    }
  }

  async fetchDashboard(token: string): Promise<RunnerData> {
    const fallback = createEmptyRunnerData();
    const seoulDate = formatKoreaDate();

    const [assessment, goalRes, week, month, recRes, runsPage] = await Promise.all([
      this.requestJson<{ completedRuns?: number }>(token, "/assessment", "GET"),
      this.requestJson<{
        goal?: RunnerGoal | null;
        goalProgress?: { status?: string; goalId?: string } | null;
      }>(token, "/goals/active", "GET"),
      this.requestJson<Partial<RunnerData["week"]>>(token, "/stats?period=week", "GET"),
      this.requestJson<Partial<RunnerData["month"]>>(token, "/stats?period=month", "GET"),
      this.requestJson<{ missions?: RunnerData["missions"] }>(
        token,
        "/missions/recommend",
        "POST",
        { date: seoulDate },
      ).catch(() => ({ missions: [] })),
      this.requestJson<{ items?: RunRecordItem[] }>(token, "/runs?limit=100", "GET"),
    ]);

    const achievedGoalId =
      goalRes.goalProgress?.status === "achieved"
        ? (goalRes.goalProgress.goalId ?? null)
        : null;

    return {
      completed:
        typeof assessment.completedRuns === "number"
          ? assessment.completedRuns
          : fallback.completed,
      goal: goalRes.goal ?? null,
      achievedGoalId,
      missions: Array.isArray(recRes.missions) ? recRes.missions : fallback.missions,
      week: { ...fallback.week, ...week },
      month: { ...fallback.month, ...month },
      history: Array.isArray(runsPage.items) ? runsPage.items : fallback.history,
    };
  }

  async startMission(
    token: string,
    missionId: string,
  ): Promise<{ id?: string; title?: string; targetDistanceMeters?: number } | null> {
    const res = await this.requestJson<{
      mission?: { id?: string; title?: string; targetDistanceMeters?: number };
    }>(token, "/missions/start", "POST", { missionId });
    return res.mission ?? null;
  }

  async saveGoal(token: string, goal: RunnerGoal): Promise<RunnerGoal> {
    const res = await this.requestJson<{ goal?: RunnerGoal } & RunnerGoal>(
      token,
      "/goals/active",
      "PUT",
      goal as unknown as Record<string, unknown>,
    );
    return res.goal ?? goal;
  }

  async submitRun(
    token: string,
    payload: {
      clientRunId: string;
      distanceMeters: number;
      movingSeconds: number;
      finishedAt: string;
      type?: "mission" | "assessment" | "free";
      missionId?: string | null;
    },
  ): Promise<RunRecordItem> {
    const runType: "mission" | "assessment" | "free" = payload.type ?? "free";
    const body: Record<string, unknown> = {
      clientRunId: sanitizeClientRunId(payload.clientRunId),
      distanceMeters: Math.max(0, Math.round(payload.distanceMeters)),
      movingSeconds: Math.max(1, Math.round(payload.movingSeconds)),
      type: runType,
      finishedAt: payload.finishedAt,
    };
    if (runType === "mission" && payload.missionId) {
      body.missionId = payload.missionId;
    }
    return await this.requestJson<RunRecordItem>(token, "/runs", "POST", body);
  }
}
