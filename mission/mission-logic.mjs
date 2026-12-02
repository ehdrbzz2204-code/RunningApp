// 미션 로직: 초기 체력 측정 결과, 활성 목표, 이전 수행 결과로 미션을 추천하고 판정합니다.
// 저장소·네트워크에 의존하지 않는 순수 함수만 둡니다. 저장은 백엔드가 담당합니다.
// 단위는 백엔드 API와 같습니다: 거리 m, 시간 초, 페이스 초/km(값이 작을수록 빠름).

export const missionRules = Object.freeze({
  distanceStepMeters: 250,
  minimumMissionDistanceMeters: 1000,
  // GPS 오차를 고려해 목표 거리의 98% 이상이면 거리 달성으로 봅니다.
  distanceTolerance: 0.98,
  // 미달성이라도 목표 거리의 90% 이상이면 같은 거리로 재도전합니다.
  retryThreshold: 0.9,
  // 거리 미달성 시 다음 거리는 최대 20%까지만 줄입니다.
  maxDecreaseRatio: 0.8,
  // 페이스 목표에는 거리 필드가 없으므로 기준 거리를 5km로 둡니다.
  paceGoalReferenceMeters: 5000,
  // 실시간 판정에서 처음 200m는 GPS 오차로 페이스를 판단하지 않습니다.
  paceWarmupMeters: 200,
  // 초기 체력 측정 거리. 완전 초보자를 고려해 3km에서 2km로 줄였습니다.
  // 측정 기록의 최소 거리 판정은 백엔드 assessmentRequirements.minimumDistanceMeters와 같아야 합니다.
  assessmentDistanceMeters: 2000,
  // 한 번에 달리는 거리는 지금까지 가장 긴 러닝의 +10% 이내로 둡니다.
  // (참고: 한 번의 러닝이 최근 30일 최장 거리보다 10% 넘게 길면 과사용 부상이 늘었다는 코호트 연구, PMID 40623829)
  maxSpikeRatio: 1.1,
  // 거리 늘리기는 100m 단위로 올립니다. 250m 단위로는 짧은 거리에서 10%를 넘기 쉽습니다.
  longStepMeters: 100,
  // 템포 페이스 범위
  // - 빠른 쪽: 페이스 목표면 목표 페이스까지, 거리 목표면 측정 기록보다 20% 빠른 페이스까지. 어느 쪽이든 3′00″/km보다 빠르게는 하지 않습니다.
  // - 느린 쪽: 측정 기록 +30초/km까지. 실패가 이어져도 측정 기록보다 한참 느린 "템포"를 내지 않습니다.
  tempoFastestPaceSecondsPerKm: 180,
  tempoDistanceGoalFastestRatio: 0.8,
  tempoSlowestOffsetSeconds: 30,
  // 회복 러닝 거리 상한. 편한 거리의 80%로 정하되 이 거리를 넘지 않습니다.
  recoveryMaxMeters: 2000,
});

export const missionTypes = Object.freeze({
  easy: "easy",
  long: "long",
  tempo: "tempo",
  goalPace: "goal_pace",
  goalChallenge: "goal_challenge",
});

const { distanceStepMeters: STEP, minimumMissionDistanceMeters: MIN_DISTANCE } = missionRules;

/* ------------------------------------------------------------------ */
/* 표시 도우미                                                          */
/* ------------------------------------------------------------------ */

/** 432 → "7:12" (화면에는 "7:12/km"처럼 /km를 붙여 씁니다) */
export function formatPace(secondsPerKm) {
  if (!Number.isFinite(secondsPerKm) || secondsPerKm <= 0) return "—";
  const s = Math.round(secondsPerKm);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** 2000 → "2km", 2500 → "2.5km", 2250 → "2.25km" */
export function formatKm(meters) {
  // 10m 단위로 반올림합니다(앱 MissionLogic.kt와 같은 방식). toFixed는 4.255를 4.25로 내리는 경우가 있습니다.
  return `${Math.round(meters / 10) / 100}km`;
}

const floorTo = (meters, step = STEP) => Math.floor(meters / step) * step;
const roundTo = (meters, step = STEP) => Math.round(meters / step) * step;
const ceilTo = (meters, step = STEP) => Math.ceil(meters / step) * step;

/** 지금까지 실제로 달린 가장 긴 거리. 예전에 저장된 상태에 값이 없으면 장거리 미션 거리로 대신합니다. */
const longestRun = (s) => s.longestRunMeters ?? s.longDistanceMeters;
/** 이번에 낼 수 있는 가장 긴 미션 거리: 가장 긴 러닝 +10%를 100m 단위로 내림 */
export const spikeCapMeters = (s) => floorTo(longestRun(s) * missionRules.maxSpikeRatio, missionRules.longStepMeters);
const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

export function paceOf(distanceMeters, movingSeconds) {
  if (!(distanceMeters > 0) || !(movingSeconds > 0)) return null;
  return Math.round(movingSeconds / (distanceMeters / 1000));
}

/* ------------------------------------------------------------------ */
/* 체력 수준                                                            */
/* ------------------------------------------------------------------ */

// 2km 측정 기준. 짧은 거리는 같은 사람도 페이스가 빨라지므로, 3km 기준 경계
// (5′15″ / 6′00″ / 7′00″ / 8′00″)를 Riegel 거리 환산식으로 약 2.4% 당겼습니다.
const levels = [
  { level: 5, label: "중상급", slowestPaceSecondsPerKm: 307 }, // 5′07″
  { level: 4, label: "중급", slowestPaceSecondsPerKm: 351 }, // 5′51″
  { level: 3, label: "초중급", slowestPaceSecondsPerKm: 410 }, // 6′50″
  { level: 2, label: "초급", slowestPaceSecondsPerKm: 468 }, // 7′48″
  { level: 1, label: "입문", slowestPaceSecondsPerKm: Infinity },
];

/** 기준 페이스(summarizeAssessment의 baselinePaceSecondsPerKm)로 1~5 레벨을 산출합니다. */
export function fitnessLevel(baselinePaceSecondsPerKm) {
  const { level, label } = levels.find((l) => baselinePaceSecondsPerKm <= l.slowestPaceSecondsPerKm);
  return { level, label, baselinePaceSecondsPerKm };
}

/* ------------------------------------------------------------------ */
/* 목표 검증 (PUT /goals/active 에서 normalizeGoal 다음에 호출)            */
/* ------------------------------------------------------------------ */

/**
 * normalizeGoal이 통과시킨 목표의 범위와 현실성을 확인합니다.
 * errors가 있으면 저장하지 않고, warnings는 저장하되 앱에 안내합니다.
 * 초기 측정 중에도 목표를 설정할 수 있으므로 assessment는 in_progress여도 됩니다.
 */
export function validateGoal(goal, assessment = null) {
  const errors = [];
  const warnings = [];
  const baseline = assessment?.status === "completed" ? assessment.baselinePaceSecondsPerKm : null;

  if (goal?.type === "distance") {
    const t = goal.targetDistanceMeters;
    if (t < 1000) errors.push({ code: "distance_too_short", message: "목표 거리는 1km 이상이어야 해요." });
    if (t > 42195) errors.push({ code: "distance_too_long", message: "목표 거리는 42.195km 이하로 설정해 주세요." });
    if (!errors.length && baseline !== null && fitnessLevel(baseline).level <= 2 && t > 12000) {
      warnings.push({ code: "distance_ambitious", message: "현재 수준에서는 긴 목표예요. 미션이 단계적으로 거리를 늘려 갈게요." });
    }
  } else if (goal?.type === "pace") {
    const p = goal.targetPaceSecondsPerKm;
    if (p < 180) errors.push({ code: "pace_too_fast", message: "목표 페이스는 3:00/km보다 느리게 설정해 주세요." });
    if (p > 720) errors.push({ code: "pace_too_slow", message: "목표 페이스는 12:00/km보다 빠르게 설정해 주세요." });
    if (!errors.length && baseline !== null) {
      if (p >= baseline) {
        warnings.push({ code: "pace_already_reached", message: `이미 측정 기록(${formatPace(baseline)}/km)보다 느린 목표예요. 더 빠른 목표를 권장해요.` });
      } else if ((baseline - p) / baseline > 0.2) {
        warnings.push({ code: "pace_ambitious", message: "측정 기록보다 20% 이상 빠른 목표예요. 장기 목표로 잡고 단계적으로 접근할게요." });
      }
    }
  } else {
    errors.push({ code: "invalid_goal", message: "목표 유형을 확인해 주세요." });
  }
  return { valid: errors.length === 0, errors, warnings };
}

/* ------------------------------------------------------------------ */
/* 훈련 상태: 다음 미션 난이도를 결정하는 사용자별 값                          */
/* ------------------------------------------------------------------ */

// 시작 거리: 레벨별 상한과 "실제로 달려 본 최장 거리" 중 작은 값입니다.
// 최장 거리는 초기 측정 3회 중 가장 길게 달린 거리(assessment.longestRunMeters)이고, 없으면 측정 거리 2km입니다.
// 거리 늘리기는 최장 거리 +10%에서 시작합니다. 예) 2km만 달렸으면 2.2km, 5km를 달렸으면 5.5km
const easyDistanceByLevel = { 1: 1500, 2: 2000, 3: 2500, 4: 3500, 5: 4500 };
const tempoDistanceByLevel = { 1: 1000, 2: 1500, 3: 1500, 4: 2500, 5: 3000 };

/** 초기 측정에서 실제로 달린 최장 거리. 백엔드가 아직 보내지 않으면 측정 거리(2km) */
export function assessmentLongestRun(assessment) {
  const longest = assessment?.longestRunMeters;
  return Number.isFinite(longest) ? Math.max(missionRules.assessmentDistanceMeters, Math.round(longest))
    : missionRules.assessmentDistanceMeters;
}

/** 초기 측정 완료 후 첫 추천 때 만들고, 이후 미션 결과마다 갱신해 저장합니다. */
export function createTrainingState(assessment, goal) {
  if (assessment?.status !== "completed") throw new Error("assessment_not_completed");
  const base = assessment.baselinePaceSecondsPerKm;
  const { level } = fitnessLevel(base);
  const longest = assessmentLongestRun(assessment);
  return adjustStateForGoal({
    easyDistanceMeters: Math.min(easyDistanceByLevel[level], floorTo(longest)),
    longDistanceMeters: floorTo(longest * missionRules.maxSpikeRatio, missionRules.longStepMeters),
    longestRunMeters: longest, // 지금까지 가장 긴 러닝 (처음엔 초기 측정 최장 거리)
    tempoDistanceMeters: Math.min(tempoDistanceByLevel[level], floorTo(longest)),
    baselinePaceSecondsPerKm: base, // 초기 측정 기준 페이스 (템포 페이스 범위 계산용)
    easyPaceSecondsPerKm: base + 60, // 대화가 가능한 편한 속도
    tempoPaceSecondsPerKm: base - 5, // 측정 페이스보다 약간 빠르게
    consecutiveSuccess: 0,
    consecutiveFail: 0,
    recoveryGrowthStreak: 0, // 장거리·회복 러닝 연속 성공 수 (2회마다 회복 러닝 거리 +250m)
    longFailStreak: 0, // 장거리 쪽 미션 연속 미달성 수 (2회면 다음은 회복 러닝만)
    paceFailStreak: 0, // 페이스 쪽 미션 연속 미달성 수 (2회면 다음은 회복 러닝만)
    lastLongSucceeded: false, // 직전 장거리 쪽 미션(장거리, 거리 목표 도전) 성공 여부
    lastPaceSucceeded: false, // 직전 페이스 쪽 미션(템포, 목표 페이스 체험, 페이스 목표 도전) 성공 여부
    tempoSuccessStreak: 0, // 템포 연속 성공 수 (3회마다 거리 +250m)
    completedMissionCount: 0,
    recoveryNext: false,
    achievedGoal: null, // 목표 도전에 성공한 목표. 같은 목표로는 도전 미션을 다시 내지 않음
  }, goal);
}

function capsFor(goal) {
  if (goal.type === "distance") {
    const t = goal.targetDistanceMeters;
    return {
      easyMax: Math.max(2000, floorTo(t * 0.7)),
      longMax: Math.max(MIN_DISTANCE, t),
      tempoMax: Math.max(MIN_DISTANCE, floorTo(t * 0.5)),
    };
  }
  const ref = missionRules.paceGoalReferenceMeters;
  return {
    easyMax: Math.max(2000, ref),
    longMax: floorTo(ref * 1.5),
    tempoMax: ref,
  };
}

/** 목표를 바꿨을 때도 호출해 거리 상한과 페이스 하한을 다시 맞춥니다. */
/**
 * 템포 페이스 범위. 빠른 쪽은 페이스 목표면 목표 페이스, 거리 목표면 측정 기록 −20%이고 둘 다 3′00″보다 빠르지 않습니다.
 * 느린 쪽은 측정 기록 +30초입니다. 예전에 저장된 상태라 기준 페이스가 없으면 빠른 쪽만 적용합니다.
 */
export function tempoPaceBounds(state, goal) {
  const base = state.baselinePaceSecondsPerKm;
  const known = Number.isFinite(base);
  const goalFastest = goal.type === "pace" ? goal.targetPaceSecondsPerKm
    : known ? Math.round(base * missionRules.tempoDistanceGoalFastestRatio) : -Infinity;
  return {
    fastest: Math.max(missionRules.tempoFastestPaceSecondsPerKm, goalFastest),
    slowest: known ? base + missionRules.tempoSlowestOffsetSeconds : Infinity,
  };
}

export function adjustStateForGoal(state, goal) {
  const c = capsFor(goal);
  const bounds = tempoPaceBounds(state, goal);
  const tempoPace = clamp(state.tempoPaceSecondsPerKm, bounds.fastest, bounds.slowest);
  const spikeCap = spikeCapMeters(state);
  return {
    ...state,
    easyDistanceMeters: clamp(state.easyDistanceMeters, MIN_DISTANCE, Math.min(c.easyMax, spikeCap)),
    longDistanceMeters: clamp(state.longDistanceMeters, MIN_DISTANCE, Math.min(c.longMax, spikeCap)),
    tempoDistanceMeters: clamp(state.tempoDistanceMeters, MIN_DISTANCE, Math.min(c.tempoMax, spikeCap)),
    tempoPaceSecondsPerKm: tempoPace,
    easyPaceSecondsPerKm: Math.max(state.easyPaceSecondsPerKm, tempoPace + 45),
  };
}

/* ------------------------------------------------------------------ */
/* 미션 추천                                                            */
/* ------------------------------------------------------------------ */

/** 두 목표가 같은 목표인지 (유형과 수치가 모두 같으면 같음) */
export function sameGoal(a, b) {
  if (!a || !b || a.type !== b.type) return false;
  return a.type === "distance"
    ? a.targetDistanceMeters === b.targetDistanceMeters
    : a.targetPaceSecondsPerKm === b.targetPaceSecondsPerKm;
}

/** 미션이 장거리 쪽인지 페이스 쪽인지. 목표 도전은 목표 유형을 따릅니다. 회복 러닝(편안한 러닝)은 어느 쪽도 아닙니다. */
function missionSide(mission, goal) {
  if (mission.type === missionTypes.long) return "long";
  if (mission.type === missionTypes.tempo || mission.type === missionTypes.goalPace) return "pace";
  if (mission.type === missionTypes.goalChallenge) return goal.type === "distance" ? "long" : "pace";
  return null;
}

function withSideResult(s, mission, goal, succeeded) {
  const side = missionSide(mission, goal);
  if (side === "long") {
    s.lastLongSucceeded = succeeded;
    s.longFailStreak = succeeded ? 0 : (s.longFailStreak ?? 0) + 1;
  }
  if (side === "pace") {
    s.lastPaceSucceeded = succeeded;
    s.paceFailStreak = succeeded ? 0 : (s.paceFailStreak ?? 0) + 1;
  }
  if (mission.type === missionTypes.easy) {
    // 회복 러닝을 마치면(결과와 상관없이) 다시 장거리·페이스 미션을 주고, 연속 미달성은 새로 셉니다.
    s.recoveryNext = false;
    s.longFailStreak = 0;
    s.paceFailStreak = 0;
  } else if ((s.longFailStreak ?? 0) >= 2 || (s.paceFailStreak ?? 0) >= 2) {
    s.recoveryNext = true;
  }
  // 회복 러닝 거리: 장거리 미션과 회복 러닝을 합쳐 2회 연속 성공할 때마다 +250m. 둘 중 하나라도 미달성이면 다시 셉니다.
  if (mission.type === missionTypes.easy || mission.type === missionTypes.long) {
    s.recoveryGrowthStreak = succeeded ? (s.recoveryGrowthStreak ?? 0) + 1 : 0;
    if (succeeded && s.recoveryGrowthStreak % 2 === 0) s.easyDistanceMeters += STEP;
  }
  return s;
}

// 목표 도전은 목표와 같은 쪽 미션의 직전 결과만 봅니다. 같은 날 다른 쪽 미션에 실패해도 도전할 수 있습니다.
// 이 값이 없는 예전 상태는 전체 연속 성공 횟수로 판단합니다.
function lastSideSucceeded(goal, s) {
  const value = goal.type === "distance" ? s.lastLongSucceeded : s.lastPaceSucceeded;
  return typeof value === "boolean" ? value : s.consecutiveSuccess >= 1;
}

function readyForChallenge(goal, s, achieved) {
  if (achieved || !lastSideSucceeded(goal, s)) return false;
  if (goal.type === "distance") return s.longDistanceMeters >= goal.targetDistanceMeters;
  return s.tempoPaceSecondsPerKm <= goal.targetPaceSecondsPerKm + 5 &&
    s.tempoDistanceMeters >= missionRules.paceGoalReferenceMeters * 0.6 &&
    missionRules.paceGoalReferenceMeters <= spikeCapMeters(s); // 기준 거리도 가장 긴 러닝 +10% 이내일 때만
}

function dayNumber(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) throw new Error("invalid_date");
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms)) throw new Error("invalid_date");
  return Math.floor(ms / 86_400_000);
}

/**
 * 오늘의 미션을 추천합니다. 같은 입력이면 항상 같은 결과를 반환합니다.
 *
 * @param assessment summarizeAssessment() 결과
 * @param goal getActiveGoal() 결과 또는 null
 * @param trainingState 저장된 훈련 상태 또는 null(처음이면 새로 만들어 반환)
 * @param date 사용자 기준 날짜 "YYYY-MM-DD" (앱이 기기 날짜로 보냅니다)
 * @param goalAchieved 선택. 서버가 목표 ID별로 관리하는 달성 여부(goalProgress.status === "achieved").
 *   넘기면 이 값을 따르고, 없으면 훈련 상태의 achievedGoal 기록을 씁니다.
 */
export function recommendMissions({ assessment, goal, trainingState = null, date, goalAchieved }) {
  if (assessment?.status !== "completed") {
    const completedRuns = assessment?.completedRuns ?? 0;
    const requiredRuns = assessment?.requiredRuns ?? 3;
    const remainingRuns = requiredRuns - completedRuns;
    return {
      status: "locked",
      completedRuns,
      requiredRuns,
      remainingRuns,
      message: `초기 체력 측정을 ${remainingRuns}번 더 완료하면 맞춤 미션을 받을 수 있어요.`,
    };
  }
  const fitness = fitnessLevel(assessment.baselinePaceSecondsPerKm);
  if (!goal) {
    return { status: "needs_goal", fitness, message: "러닝 목표를 설정하면 맞춤 미션을 받을 수 있어요." };
  }

  // 측정 최장 거리를 나중에 알게 된 경우(백엔드가 값을 추가하기 전에 만든 상태)에도 반영합니다.
  const known = trainingState && {
    ...trainingState,
    longestRunMeters: Math.max(longestRun(trainingState), assessmentLongestRun(assessment)),
    // 기준 페이스가 없는 예전 상태도 측정 결과로 채워 템포 페이스 범위를 적용합니다.
    baselinePaceSecondsPerKm: trainingState.baselinePaceSecondsPerKm ?? assessment.baselinePaceSecondsPerKm,
  };
  let state = known ? adjustStateForGoal(known, goal) : createTrainingState(assessment, goal);
  const achieved = typeof goalAchieved === "boolean" ? goalAchieved : sameGoal(state.achievedGoal, goal);
  // 서버가 "아직 달성 전"이라고 하면(목표를 바꿨다가 되돌린 새 목표 등) 예전 달성 기록을 지웁니다.
  if (!achieved && sameGoal(state.achievedGoal, goal)) state = { ...state, achievedGoal: null };
  const day = dayNumber(date);
  // 오늘의 미션: 장거리 미션 1개 + 페이스 미션 1개.
  // 목표 도전 미션은 목표와 같은 쪽을 대신합니다(거리 목표 → 장거리 자리, 페이스 목표 → 페이스 자리).
  // 같은 쪽(장거리 쪽 또는 페이스 쪽) 미션을 2회 연속 미달성하면 부상 예방을 위해 회복 러닝 1개만 줍니다.
  let types;
  if (state.recoveryNext) {
    types = [missionTypes.easy];
  } else {
    const challenge = readyForChallenge(goal, state, achieved);
    const nearGoal = goal.type === "pace" && state.tempoPaceSecondsPerKm - goal.targetPaceSecondsPerKm <= 30;
    const longType = challenge && goal.type === "distance" ? missionTypes.goalChallenge : missionTypes.long;
    const paceType = challenge && goal.type === "pace" ? missionTypes.goalChallenge
      : nearGoal && day % 2 !== 0 ? missionTypes.goalPace : missionTypes.tempo;
    types = [longType, paceType];
  }

  return {
    status: "ready",
    date,
    fitness,
    goalAchieved: achieved,
    message: achieved ? "목표를 달성했어요! 새 목표를 설정하면 다음 단계 미션을 준비할게요." : null,
    missions: types.map((type, index) => buildMission(type, index, date, goal, state)),
    trainingState: state,
  };
}

/** 회복 러닝 거리: 편한 거리의 80% (최소 1km, 최대 2km) */
const recoveryDistanceMeters = (s) =>
  clamp(floorTo(s.easyDistanceMeters * 0.8), MIN_DISTANCE, missionRules.recoveryMaxMeters);

function buildMission(type, index, date, goal, s) {
  const base = { id: `${date}-${index}-${type}`, date, type };
  switch (type) {
    case missionTypes.easy: {
      const d = s.recoveryNext ? recoveryDistanceMeters(s) : s.easyDistanceMeters;
      return {
        ...base,
        title: `편안하게 ${formatKm(d)} 달리기`,
        description: s.recoveryNext
          ? "최근 미션이 힘들었어요. 오늘은 가볍게 회복 러닝을 해요."
          : "옆 사람과 대화할 수 있을 정도의 속도로 꾸준히 달려요.",
        targetDistanceMeters: d,
        maxPaceSecondsPerKm: s.easyPaceSecondsPerKm + 45,
        minPaceSecondsPerKm: s.easyPaceSecondsPerKm - 45,
        recommendedPaceSecondsPerKm: s.easyPaceSecondsPerKm,
      };
    }
    case missionTypes.long:
      return {
        ...base,
        title: `${formatKm(s.longDistanceMeters)} 끝까지 달리기`,
        description: "속도보다 완주가 목표예요. 힘들면 천천히 달려도 괜찮아요.",
        targetDistanceMeters: s.longDistanceMeters,
        maxPaceSecondsPerKm: s.easyPaceSecondsPerKm + 60,
        minPaceSecondsPerKm: s.easyPaceSecondsPerKm - 45,
        recommendedPaceSecondsPerKm: s.easyPaceSecondsPerKm + 10,
      };
    case missionTypes.tempo:
      return {
        ...base,
        title: `${formatKm(s.tempoDistanceMeters)}를 ${formatPace(s.tempoPaceSecondsPerKm)}/km 페이스로`,
        description: "조금 숨이 차지만 유지할 수 있는 속도로 일정하게 달려요.",
        targetDistanceMeters: s.tempoDistanceMeters,
        maxPaceSecondsPerKm: s.tempoPaceSecondsPerKm + 5,
        minPaceSecondsPerKm: s.tempoPaceSecondsPerKm - 30,
        recommendedPaceSecondsPerKm: s.tempoPaceSecondsPerKm,
      };
    case missionTypes.goalPace: {
      const d = Math.max(MIN_DISTANCE, floorTo(s.tempoDistanceMeters * 0.5));
      const p = goal.targetPaceSecondsPerKm;
      return {
        ...base,
        title: `목표 페이스 ${formatPace(p)}/km로 ${formatKm(d)}`,
        description: "목표 페이스를 몸에 익혀요. 짧은 거리지만 페이스를 지키는 것이 핵심이에요.",
        targetDistanceMeters: d,
        maxPaceSecondsPerKm: p + 5,
        minPaceSecondsPerKm: p - 20,
        recommendedPaceSecondsPerKm: p,
      };
    }
    case missionTypes.goalChallenge:
      if (goal.type === "distance") {
        return {
          ...base,
          title: `목표 도전! ${formatKm(goal.targetDistanceMeters)} 완주`,
          description: "지금까지의 훈련으로 목표에 도전할 준비가 됐어요. 페이스는 편하게 유지하세요.",
          targetDistanceMeters: goal.targetDistanceMeters,
          maxPaceSecondsPerKm: s.easyPaceSecondsPerKm + 60,
          minPaceSecondsPerKm: null,
          recommendedPaceSecondsPerKm: s.easyPaceSecondsPerKm + 10,
        };
      }
      return {
        ...base,
        title: `목표 도전! ${formatKm(missionRules.paceGoalReferenceMeters)}를 ${formatPace(goal.targetPaceSecondsPerKm)}/km로`,
        description: "목표 페이스로 기준 거리를 완주하면 목표 달성이에요.",
        targetDistanceMeters: missionRules.paceGoalReferenceMeters,
        maxPaceSecondsPerKm: goal.targetPaceSecondsPerKm + 3,
        minPaceSecondsPerKm: null,
        recommendedPaceSecondsPerKm: goal.targetPaceSecondsPerKm,
      };
    default:
      throw new Error(`unknown_mission_type:${type}`);
  }
}

/* ------------------------------------------------------------------ */
/* 판정                                                                */
/* ------------------------------------------------------------------ */

/**
 * 러닝 종료 후 미션 성공 여부를 판정합니다.
 * run은 POST /runs와 같은 필드({ distanceMeters, movingSeconds })를 씁니다.
 */
export function evaluateMission(mission, run) {
  const paceSecondsPerKm = paceOf(run.distanceMeters, run.movingSeconds);
  const distanceRatio = run.distanceMeters / mission.targetDistanceMeters;
  const distanceOk = distanceRatio >= missionRules.distanceTolerance;
  const paceOk = paceSecondsPerKm !== null && paceSecondsPerKm <= mission.maxPaceSecondsPerKm;
  const failReason = distanceOk && paceOk ? null
    : !distanceOk && !paceOk ? "both"
    : !distanceOk ? "distance_short" : "pace_too_slow";
  return {
    missionId: mission.id,
    outcome: failReason ? "failed" : "success",
    failReason,
    distanceMeters: run.distanceMeters,
    movingSeconds: run.movingSeconds,
    paceSecondsPerKm,
    distanceRatio: Math.round(distanceRatio * 1000) / 1000,
    ranTooFast: paceSecondsPerKm !== null && mission.minPaceSecondsPerKm !== null &&
      paceSecondsPerKm < mission.minPaceSecondsPerKm,
  };
}

/* ------------------------------------------------------------------ */
/* 난이도 조정                                                          */
/* ------------------------------------------------------------------ */

/**
 * 판정 결과를 훈련 상태에 반영해 다음 미션 난이도를 정합니다.
 * 반환한 trainingState를 저장하면 다음 recommendMissions에 반영됩니다.
 */
export function applyMissionResult({ trainingState, goal, mission, result }) {
  return result.outcome === "success"
    ? onSuccess(trainingState, goal, mission, result)
    : onFail(trainingState, goal, mission, result);
}

function onSuccess(s0, goal, mission, result) {
  const streak = s0.consecutiveSuccess + 1;
  let s = { ...s0, consecutiveSuccess: streak, consecutiveFail: 0,
    completedMissionCount: s0.completedMissionCount + 1,
    longestRunMeters: Math.max(longestRun(s0), result.distanceMeters) };
  withSideResult(s, mission, goal, true);
  let nextHint;
  switch (mission.type) {
    case missionTypes.easy:
      break;
    case missionTypes.long:
      // +10% 이내로 100m 단위 증가 (최소 +100m). 가장 긴 러닝 +10% 상한은 adjustStateForGoal에서 적용
      s.longDistanceMeters += Math.max(missionRules.longStepMeters,
        floorTo(s.longDistanceMeters * (missionRules.maxSpikeRatio - 1), missionRules.longStepMeters));
      break;
    case missionTypes.tempo:
      s.tempoPaceSecondsPerKm -= 3;
      // 템포 연속 성공 3회마다 거리 +250m. 같은 날 장거리 미션 결과와는 따로 셉니다.
      s.tempoSuccessStreak = (s0.tempoSuccessStreak ?? 0) + 1;
      if (s.tempoSuccessStreak % 3 === 0) s.tempoDistanceMeters += STEP;
      break;
    case missionTypes.goalPace:
      s.tempoPaceSecondsPerKm -= 2;
      nextHint = "목표 페이스에 한 걸음 더 가까워졌어요.";
      break;
    case missionTypes.goalChallenge:
      s.achievedGoal = goal.type === "distance"
        ? { type: "distance", targetDistanceMeters: goal.targetDistanceMeters }
        : { type: "pace", targetPaceSecondsPerKm: goal.targetPaceSecondsPerKm };
      nextHint = "목표를 달성했어요! 새로운 목표를 설정해 보세요.";
      break;
  }
  s.easyPaceSecondsPerKm = Math.min(s.easyPaceSecondsPerKm, s.tempoPaceSecondsPerKm + 65);
  // 장거리 미션을 미션보다 길게 달려서 성공했다면 다음 장거리 거리도 실제 거리까지 따라 올립니다 (최장 +10% 상한은 아래에서 적용).
  // 장거리 거리는 장거리 미션 결과로만 바뀝니다. 템포 등 다른 미션을 길게 달려도 올리지 않습니다.
  if (mission.type === missionTypes.long) {
    s.longDistanceMeters = Math.max(s.longDistanceMeters, floorTo(result.distanceMeters, missionRules.longStepMeters));
  }
  s = adjustStateForGoal(s, goal);
  const recoveryGrew = recoveryDistanceMeters(s) > recoveryDistanceMeters(s0)
    ? ` 다음 회복 러닝 거리도 ${formatKm(recoveryDistanceMeters(s))}로 늘어나요.` : "";
  if (mission.type === missionTypes.easy) {
    nextHint = recoveryGrew ? recoveryGrew.trim() : "잘 회복했어요. 다음부터 다시 장거리·페이스 미션을 준비할게요.";
  }
  if (mission.type === missionTypes.long) nextHint = `다음 거리 늘리기 미션은 ${formatKm(s.longDistanceMeters)}예요.${recoveryGrew}`;
  if (mission.type === missionTypes.tempo) {
    nextHint = s.tempoPaceSecondsPerKm < s0.tempoPaceSecondsPerKm
      ? `다음 템포 러닝은 ${formatPace(s.tempoPaceSecondsPerKm)}/km로 조금 빨라져요.`
      : `템포 페이스 ${formatPace(s.tempoPaceSecondsPerKm)}/km를 유지해요. 지금 수준에서 가장 빠른 훈련 페이스예요.`;
  }

  const pacePart = result.paceSecondsPerKm ? ` ${formatPace(result.paceSecondsPerKm)}/km로` : "";
  const fastPart = result.ranTooFast ? " 다만 권장보다 많이 빨랐어요. 무리하지 않게 페이스를 조절해 주세요." : "";
  const goalAchieved = mission.type === missionTypes.goalChallenge;
  return {
    trainingState: s,
    goalAchieved,
    feedback: {
      title: goalAchieved ? "목표 달성!" : "미션 성공!",
      message: `${formatKm(result.distanceMeters)}를${pacePart} 완주했어요.${fastPart}`,
      nextHint,
    },
  };
}

function onFail(s0, goal, mission, result) {
  const fails = s0.consecutiveFail + 1;
  let s = { ...s0, consecutiveFail: fails, consecutiveSuccess: 0,
    completedMissionCount: s0.completedMissionCount + 1,
    longestRunMeters: Math.max(longestRun(s0), result.distanceMeters) };
  withSideResult(s, mission, goal, false);
  if (missionSide(mission, goal) === "pace") s.tempoSuccessStreak = 0;
  const hints = [];
  let tempoEased = false;

  if (result.failReason === "distance_short" || result.failReason === "both") {
    if (result.distanceRatio >= missionRules.retryThreshold) {
      hints.push("거의 다 왔어요. 같은 거리로 한 번 더 도전해요.");
    } else {
      const target = mission.targetDistanceMeters;
      const next = clamp(
        floorTo(result.distanceMeters),
        // 올림해야 250m 단위로 맞춰도 20%보다 많이 줄지 않습니다.
        Math.max(MIN_DISTANCE, ceilTo(target * missionRules.maxDecreaseRatio)),
        Math.max(MIN_DISTANCE, target - STEP),
      );
      if (mission.type === missionTypes.easy) s.easyDistanceMeters = next;
      else if (mission.type === missionTypes.long || mission.type === missionTypes.goalChallenge) {
        s.longDistanceMeters = Math.min(s.longDistanceMeters, next);
      } else s.tempoDistanceMeters = Math.min(s.tempoDistanceMeters, next);
      hints.push(`다음 미션 거리를 ${formatKm(next)}로 조정했어요.`);
    }
  }

  if (result.failReason === "pace_too_slow" || result.failReason === "both") {
    const slowBy = (result.paceSecondsPerKm ?? mission.maxPaceSecondsPerKm) - mission.maxPaceSecondsPerKm;
    const half = Math.trunc(slowBy / 2);
    if (mission.type === missionTypes.easy || mission.type === missionTypes.long) {
      s.easyPaceSecondsPerKm += clamp(half, 5, 15);
      hints.push(`편안한 러닝 기준 페이스를 ${formatPace(s.easyPaceSecondsPerKm)}/km로 조정했어요.`);
    } else {
      s.tempoPaceSecondsPerKm += clamp(half, 3, 10);
      tempoEased = true;
    }
  }
  s = adjustStateForGoal(s, goal);
  if (tempoEased) {
    hints.push(s.tempoPaceSecondsPerKm > s0.tempoPaceSecondsPerKm
      ? `다음 템포 페이스를 ${formatPace(s.tempoPaceSecondsPerKm)}/km로 완화했어요.`
      : `템포 페이스 ${formatPace(s.tempoPaceSecondsPerKm)}/km는 그대로 두고 다시 도전해요.`);
  }
  if (s.recoveryNext) hints.push("다음에는 회복 러닝 하나만 준비할게요.");

  const percent = Math.min(100, Math.round(result.distanceRatio * 100));
  const pacePart = result.paceSecondsPerKm ? `, 평균 ${formatPace(result.paceSecondsPerKm)}/km` : "";
  return {
    trainingState: s,
    goalAchieved: false,
    feedback: {
      title: "아쉽게 미달성",
      message: `목표 ${formatKm(mission.targetDistanceMeters)} 중 ${formatKm(result.distanceMeters)} (${percent}%)${pacePart}`,
      nextHint: hints.join(" "),
    },
  };
}

/* ------------------------------------------------------------------ */
/* 실시간 진행 (앱의 1초 갱신 루프와 같은 규칙. 앱은 android/MissionProgress.kt 사용) */
/* ------------------------------------------------------------------ */

const paceCritical = new Set([missionTypes.tempo, missionTypes.goalPace, missionTypes.goalChallenge]);

export function trackMission(mission, { distanceMeters, movingSeconds, gpsAvailable = true }) {
  const target = mission.targetDistanceMeters;
  const progress = Math.min(1, Math.max(0, distanceMeters / target));
  const remainingMeters = Math.max(0, Math.round(target - distanceMeters));
  const distanceReached = distanceMeters >= target * missionRules.distanceTolerance;
  const pace = distanceMeters < missionRules.paceWarmupMeters ? null : paceOf(distanceMeters, movingSeconds);
  const paceStatus = !gpsAvailable ? "gps_lost"
    : pace === null ? "measuring"
    : pace > mission.maxPaceSecondsPerKm ? "too_slow"
    : mission.minPaceSecondsPerKm !== null && pace < mission.minPaceSecondsPerKm ? "too_fast"
    : "on_target";
  let requiredPaceForRemaining = null;
  if (paceCritical.has(mission.type) && !distanceReached && remainingMeters > 0) {
    const left = mission.maxPaceSecondsPerKm * target / 1000 - movingSeconds;
    requiredPaceForRemaining = left <= 0 ? 0 : Math.round(left / (remainingMeters / 1000));
  }
  return { progress, remainingMeters, paceSecondsPerKm: pace, paceStatus, distanceReached, requiredPaceForRemaining };
}
