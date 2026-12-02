export interface TrackPoint {
  lat: number;
  lng: number;
  timestampMs: number;
  speedMps: number | null;
}

export interface RunTrackingState {
  previousMeters: number;
  previousElapsedMs: number;
  clientRunId: string;
  title: string;
  isActive: boolean;
  isPaused: boolean;
  elapsedMs: number;
  distanceMeters: number;
  currentPaceSecPerKm: number | null;
  avgPaceSecPerKm: number | null;
  points: TrackPoint[];
}

export interface SavedMissionRun {
  missionId: string;
  details: string;
  run: RunTrackingState;
}

export interface DashboardMission {
  id?: string;
  title: string;
  description: string;
  targetDistanceMeters?: number;
}

export interface PeriodSummary {
  startDate: string;
  totalDistanceMeters: number;
  runCount: number;
  averagePaceSecondsPerKm?: number | null;
}

export interface RunnerGoal {
  type: "distance" | "pace" | string;
  targetDistanceMeters?: number;
  targetPaceSecondsPerKm?: number;
}

export interface RunRecordItem {
  clientRunId: string;
  type?: "mission" | "assessment" | "free" | string;
  distanceMeters: number;
  movingSeconds: number;
  averagePaceSecondsPerKm?: number | null;
  finishedAt?: string | null;
  missionResult?: Record<string, unknown> | null;
}

export interface RunnerData {
  completed: number;
  goal: RunnerGoal | null;
  achievedGoalId: string | null;
  missions: DashboardMission[];
  week: PeriodSummary;
  month: PeriodSummary;
  history: RunRecordItem[];
}

export function createClientRunId(): string {
  return `run_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createInitialTrackingState(
  title = "2km 자유 주행",
  clientRunId = createClientRunId(),
): RunTrackingState {
  return {
    previousMeters: 0,
    previousElapsedMs: 0,
    clientRunId,
    title,
    isActive: false,
    isPaused: false,
    elapsedMs: 0,
    distanceMeters: 0,
    currentPaceSecPerKm: null,
    avgPaceSecPerKm: null,
    points: [],
  };
}

export const PaceCalculator = {
  formatPace(secPerKm: number | null | undefined): string {
    if (secPerKm == null || secPerKm <= 0 || secPerKm > 3600) {
      return "— /km";
    }
    const min = Math.floor(secPerKm / 60);
    const sec = secPerKm % 60;
    return `${min}'${String(sec).padStart(2, "0")}" /km`;
  },

  computeAvgPaceSecPerKm(distanceMeters: number, elapsedMs: number): number | null {
    if (distanceMeters < 10.0 || elapsedMs < 1000) return null;
    const km = distanceMeters / 1000.0;
    const seconds = elapsedMs / 1000.0;
    return Math.max(1, Math.floor(seconds / km));
  },
};

export function formatKm(meters: number): string {
  return (meters / 1000).toFixed(2).replace(/\.?0+$/, (m) => (m === ".00" ? "" : m));
}

export function goalSummary(goal: RunnerGoal): string {
  if (goal.type === "pace" && goal.targetPaceSecondsPerKm != null) {
    return `목표 페이스 ${PaceCalculator.formatPace(goal.targetPaceSecondsPerKm)}`;
  }
  return `${formatKm(goal.targetDistanceMeters ?? 0)} km 완주`;
}
