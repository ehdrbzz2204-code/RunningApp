import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeGoal, summarizeAssessment } from "../backend/runner-profile.mjs";
import {
  adjustStateForGoal, applyMissionResult, createTrainingState, evaluateMission, fitnessLevel, formatKm, formatPace,
  missionTypes, recommendMissions, sameGoal, spikeCapMeters, trackMission, validateGoal,
} from "./mission-logic.mjs";

// 백엔드와 같은 방식으로 초기 측정 결과를 만듭니다.
const assessed = (pace) => summarizeAssessment([2000, 2000, 2000].map((d) => ({ distanceMeters: d, movingSeconds: pace * 2 })));
const run = (distanceMeters, pace) => ({ distanceMeters: Math.round(distanceMeters), movingSeconds: Math.round(distanceMeters / 1000 * pace) });
const EVEN_DAY = "2026-11-26"; // 날짜별 페이스 미션 순환 확인용
const ODD_DAY = "2026-11-27";

test("백엔드 summarizeAssessment·normalizeGoal 결과를 그대로 입력으로 쓴다", () => {
  const goal = normalizeGoal({ type: "distance", targetDistanceMeters: 5000 });
  const result = recommendMissions({ assessment: assessed(432), goal, date: EVEN_DAY });
  assert.equal(result.status, "ready");
  assert.equal(result.fitness.level, 2);
  assert.ok(result.trainingState, "처음이면 저장할 훈련 상태를 함께 반환");
});

test("FR-01/UC-02 2a: 초기 측정 3회 미만이면 잠김과 남은 횟수", () => {
  const two = summarizeAssessment([{ distanceMeters: 3000, movingSeconds: 1260 }, { distanceMeters: 3100, movingSeconds: 1300 }]);
  const r = recommendMissions({ assessment: two, goal: { type: "distance", targetDistanceMeters: 5000 }, date: EVEN_DAY });
  assert.deepEqual([r.status, r.completedRuns, r.remainingRuns], ["locked", 2, 1]);
});

test("측정 완료 + 목표 없음이면 needs_goal", () => {
  assert.equal(recommendMissions({ assessment: assessed(432), goal: null, date: EVEN_DAY }).status, "needs_goal");
});

test("체력 레벨 경계", () => {
  // 2km 측정 기준 경계: 5:07 / 5:51 / 6:50 / 7:48 (/km)
  assert.deepEqual([307, 308, 351, 352, 410, 411, 468, 469].map((p) => fitnessLevel(p).level), [5, 4, 4, 3, 3, 2, 2, 1]);
});

test("FR-03: 목표 범위와 현실성 확인", () => {
  assert.ok(validateGoal({ type: "distance", targetDistanceMeters: 5000 }).valid);
  assert.equal(validateGoal({ type: "distance", targetDistanceMeters: 500 }).errors[0].code, "distance_too_short");
  assert.equal(validateGoal({ type: "pace", targetPaceSecondsPerKm: 150 }).errors[0].code, "pace_too_fast");
  const a = assessed(432);
  assert.equal(validateGoal({ type: "pace", targetPaceSecondsPerKm: 450 }, a).warnings[0].code, "pace_already_reached");
  assert.equal(validateGoal({ type: "pace", targetPaceSecondsPerKm: 300 }, a).warnings[0].code, "pace_ambitious");
  assert.equal(validateGoal({ type: "pace", targetPaceSecondsPerKm: 400 }, a).warnings.length, 0);
  // 측정 중에도 목표 설정 가능
  const inProgress = summarizeAssessment([]);
  assert.ok(validateGoal({ type: "pace", targetPaceSecondsPerKm: 400 }, inProgress).valid);
});

test("FR-04: 거리와 페이스가 명시되고 체력에 따라 다르다", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  const beginner = recommendMissions({ assessment: assessed(560), goal, date: EVEN_DAY });
  const mid = recommendMissions({ assessment: assessed(345), goal, date: EVEN_DAY });
  for (const m of [...beginner.missions, ...mid.missions]) {
    assert.ok(m.targetDistanceMeters >= 1000 && m.maxPaceSecondsPerKm > 0 && m.recommendedPaceSecondsPerKm > 0);
    assert.ok(m.title && m.description);
  }
  const [bLong, bPace] = beginner.missions;
  const [mLong, mPace] = mid.missions;
  assert.equal(bPace.title, "1km를 9:15/km 페이스로"); // 입문은 페이스 미션을 측정 거리(2km)보다 짧게 시작
  assert.ok(bPace.targetDistanceMeters < mPace.targetDistanceMeters);
  assert.ok(bLong.recommendedPaceSecondsPerKm > mLong.recommendedPaceSecondsPerKm);
  assert.ok(bPace.recommendedPaceSecondsPerKm > mPace.recommendedPaceSecondsPerKm);
});

test("FR-04: 매일 장거리 미션 1개와 페이스 미션 1개가 나온다", () => {
  for (const goal of [{ type: "distance", targetDistanceMeters: 10000 }, { type: "pace", targetPaceSecondsPerKm: 400 }]) {
    for (const date of [EVEN_DAY, ODD_DAY]) {
      const [first, second, ...rest] = recommendMissions({ assessment: assessed(432), goal, date }).missions.map((m) => m.type);
      assert.equal(first, missionTypes.long, `${goal.type} ${date}`);
      assert.ok([missionTypes.tempo, missionTypes.goalPace].includes(second), `${goal.type} ${date}: ${second}`);
      assert.equal(rest.length, 0);
    }
  }
});

test("페이스 목표에 가까워지면 격일로 목표 페이스 체험 미션이 페이스 자리에 나온다", () => {
  const goal = { type: "pace", targetPaceSecondsPerKm: 400 };
  const state = { ...createTrainingState(assessed(432), goal), tempoPaceSecondsPerKm: 420 };
  const types = [EVEN_DAY, ODD_DAY].map((date) =>
    recommendMissions({ assessment: assessed(432), goal, trainingState: state, date }).missions.map((m) => m.type));
  assert.deepEqual(new Set(types.map((t) => t[1])), new Set([missionTypes.tempo, missionTypes.goalPace]));
  assert.ok(types.every((t) => t[0] === missionTypes.long));
});

test("같은 입력이면 같은 미션 (재요청·캐시 대조 시 일치)", () => {
  const goal = { type: "pace", targetPaceSecondsPerKm: 400 };
  const a = recommendMissions({ assessment: assessed(432), goal, date: EVEN_DAY });
  const b = recommendMissions({ assessment: assessed(432), goal, trainingState: a.trainingState, date: EVEN_DAY });
  assert.deepEqual(a.missions, b.missions);
});

test("페이스 목표면 목표보다 빠르게 훈련시키지 않는다", () => {
  const s = createTrainingState(assessed(300), { type: "pace", targetPaceSecondsPerKm: 330 });
  assert.ok(s.tempoPaceSecondsPerKm >= 330);
});

test("판정: GPS 오차 2퍼센트 허용, 실제 값 저장", () => {
  const goal = { type: "distance", targetDistanceMeters: 5000 };
  const m = recommendMissions({ assessment: assessed(432), goal, date: EVEN_DAY }).missions[0];
  const ok = evaluateMission(m, run(m.targetDistanceMeters * 0.985, m.recommendedPaceSecondsPerKm));
  assert.equal(ok.outcome, "success");
  const short = evaluateMission(m, run(1200, 480));
  assert.deepEqual([short.outcome, short.failReason, short.distanceMeters], ["failed", "distance_short", 1200]);
});

test("UC-02 4a: 미달성이면 다음 거리를 낮추되 최대 20퍼센트까지만", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  const rec = recommendMissions({ assessment: assessed(432), goal, date: EVEN_DAY });
  const m = rec.missions[0]; // 2.2km 끝까지 달리기
  assert.equal(m.type, missionTypes.long);
  const result = evaluateMission(m, run(1200, 480));
  const next = applyMissionResult({ trainingState: rec.trainingState, goal, mission: m, result });
  assert.equal(next.trainingState.longDistanceMeters, 2000); // 2.2km의 80%(1.76km)를 250m 단위로 올림
  assert.ok(next.trainingState.longDistanceMeters >= m.targetDistanceMeters * 0.8);
  assert.match(next.feedback.nextHint, /2km/);
  assert.equal(next.feedback.title, "아쉽게 미달성");
});

test("90퍼센트 이상 달렸으면 같은 거리로 재도전", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  const rec = recommendMissions({ assessment: assessed(432), goal, date: EVEN_DAY });
  const m = rec.missions[0];
  const result = evaluateMission(m, run(m.targetDistanceMeters * 0.92, 480));
  const next = applyMissionResult({ trainingState: rec.trainingState, goal, mission: m, result });
  assert.equal(next.trainingState.longDistanceMeters, rec.trainingState.longDistanceMeters);
});

test("페이스가 느려 미달성이면 페이스를 완화", () => {
  const goal = { type: "pace", targetPaceSecondsPerKm: 400 };
  const rec = recommendMissions({ assessment: assessed(432), goal, date: EVEN_DAY });
  const tempo = [EVEN_DAY, ODD_DAY].flatMap((date) => recommendMissions({ assessment: assessed(432), goal, date }).missions)
    .find((m) => m.type === missionTypes.tempo);
  const result = evaluateMission(tempo, run(tempo.targetDistanceMeters, tempo.maxPaceSecondsPerKm + 20));
  assert.equal(result.failReason, "pace_too_slow");
  const next = applyMissionResult({ trainingState: rec.trainingState, goal, mission: tempo, result });
  assert.equal(next.trainingState.tempoPaceSecondsPerKm, rec.trainingState.tempoPaceSecondsPerKm + 10);
});

test("2회 연속 미달성이면 다음은 회복 러닝 1개", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  let state = null;
  for (const date of [EVEN_DAY, ODD_DAY]) {
    const rec = recommendMissions({ assessment: assessed(432), goal, trainingState: state, date });
    const m = rec.missions[0];
    state = applyMissionResult({ trainingState: rec.trainingState, goal, mission: m, result: evaluateMission(m, run(500, 500)) }).trainingState;
  }
  const rec = recommendMissions({ assessment: assessed(432), goal, trainingState: state, date: "2026-11-28" });
  assert.equal(rec.missions.length, 1);
  assert.match(rec.missions[0].description, /회복/);
});

for (const goal of [{ type: "distance", targetDistanceMeters: 5000 }, { type: "pace", targetPaceSecondsPerKm: 400 }]) {
  test(`꾸준히 성공하면 목표 도전에 도달하고 성공 시 목표 달성 (${goal.type})`, () => {
    let state = null;
    let achieved = false;
    const start = Date.parse("2026-11-01T00:00:00Z");
    for (let i = 0; i < 60 && !achieved; i++) {
      const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
      const rec = recommendMissions({ assessment: assessed(432), goal, trainingState: state, date });
      state = rec.trainingState;
      for (const m of rec.missions) {
        const result = evaluateMission(m, run(m.targetDistanceMeters, m.recommendedPaceSecondsPerKm));
        assert.equal(result.outcome, "success", `${m.title}은 권장 페이스로 완주하면 성공해야 함`);
        const next = applyMissionResult({ trainingState: state, goal, mission: m, result });
        state = next.trainingState;
        if (next.goalAchieved) achieved = true;
      }
    }
    assert.ok(achieved);
    if (goal.type === "distance") assert.ok(state.longDistanceMeters <= 5000);
    else assert.ok(state.tempoPaceSecondsPerKm >= 400);
  });
}

/** 권장 페이스로 매일 모든 미션을 성공하다가 목표 도전에 성공한 직후의 상태와 다음 날짜 */
function untilGoalAchieved(goal) {
  let state = null;
  const start = Date.parse("2026-11-01T00:00:00Z");
  for (let i = 0; i < 60; i++) {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    const rec = recommendMissions({ assessment: assessed(432), goal, trainingState: state, date });
    state = rec.trainingState;
    for (const m of rec.missions) {
      const next = applyMissionResult({ trainingState: state, goal, mission: m,
        result: evaluateMission(m, run(m.targetDistanceMeters, m.recommendedPaceSecondsPerKm)) });
      state = next.trainingState;
      if (next.goalAchieved) return { state, nextDay: i + 1, start };
    }
  }
  throw new Error("목표 도전까지 도달하지 못함");
}

for (const goal of [{ type: "distance", targetDistanceMeters: 5000 }, { type: "pace", targetPaceSecondsPerKm: 400 }]) {
  test(`목표 도전에 성공하면 같은 목표로는 도전 미션이 다시 나오지 않는다 (${goal.type})`, () => {
    const { state, nextDay, start } = untilGoalAchieved(goal);
    assert.ok(sameGoal(state.achievedGoal, goal));
    for (let d = 0; d < 10; d++) {
      const date = new Date(start + (nextDay + d) * 86_400_000).toISOString().slice(0, 10);
      const rec = recommendMissions({ assessment: assessed(432), goal, trainingState: state, date });
      assert.equal(rec.goalAchieved, true);
      assert.match(rec.message, /새 목표/);
      assert.ok(rec.missions.every((m) => m.type !== missionTypes.goalChallenge), `${date}에 도전 미션이 다시 나옴`);
    }
  });
}

test("목표를 달성한 뒤 새 목표로 바꾸면 그 목표를 향해 다시 진행한다", () => {
  const { state, nextDay, start } = untilGoalAchieved({ type: "distance", targetDistanceMeters: 5000 });
  const newGoal = { type: "distance", targetDistanceMeters: 7000 };
  const date = new Date(start + nextDay * 86_400_000).toISOString().slice(0, 10);
  const rec = recommendMissions({ assessment: assessed(432), goal: newGoal, trainingState: state, date });
  assert.equal(rec.goalAchieved, false);
  assert.equal(rec.message, null);
  assert.equal(rec.missions.length, 2);
});

test("목표가 같은지 비교", () => {
  assert.ok(sameGoal({ type: "distance", targetDistanceMeters: 5000 }, { type: "distance", targetDistanceMeters: 5000 }));
  assert.ok(!sameGoal({ type: "distance", targetDistanceMeters: 5000 }, { type: "distance", targetDistanceMeters: 7000 }));
  assert.ok(!sameGoal({ type: "pace", targetPaceSecondsPerKm: 400 }, { type: "distance", targetDistanceMeters: 400 }));
  assert.ok(!sameGoal(null, { type: "pace", targetPaceSecondsPerKm: 400 }));
});

test("편안한 러닝은 회복이 필요할 때만 나온다 (평소에는 장거리·페이스 미션)", () => {
  const start = Date.parse("2026-11-01T00:00:00Z");
  for (const goal of [{ type: "distance", targetDistanceMeters: 10000 }, { type: "pace", targetPaceSecondsPerKm: 380 }]) {
    let state = null;
    for (let i = 0; i < 30; i++) {
      const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
      const rec = recommendMissions({ assessment: assessed(432), goal, trainingState: state, date });
      state = rec.trainingState;
      if (rec.missions.some((m) => m.type === missionTypes.easy)) {
        assert.ok(rec.trainingState.recoveryNext && rec.missions.length === 1, `${goal.type} ${date}`);
      } else {
        assert.equal(rec.missions.length, 2);
      }
      for (const [j, m] of rec.missions.entries()) {
        const fails = i % 5 === 3; // 가끔 하루 두 개 모두 실패
        const result = evaluateMission(m, run(fails ? m.targetDistanceMeters * 0.5 : m.targetDistanceMeters, m.recommendedPaceSecondsPerKm));
        state = applyMissionResult({ trainingState: state, goal, mission: m, result }).trainingState;
      }
    }
  }
});

test("어떤 미션도 지금까지 가장 긴 러닝(측정 2km 포함)의 +10%를 넘지 않는다", () => {
  const goals = [{ type: "distance", targetDistanceMeters: 5000 }, { type: "distance", targetDistanceMeters: 10000 },
    { type: "pace", targetPaceSecondsPerKm: 380 }];
  const start = Date.parse("2026-11-01T00:00:00Z");
  for (const pace of [300, 345, 400, 432, 470, 560]) for (const goal of goals) {
    let state = null;
    let longest = 2000; // 초기 측정 거리
    for (let i = 0; i < 60; i++) {
      const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
      const rec = recommendMissions({ assessment: assessed(pace), goal, trainingState: state, date });
      state = rec.trainingState;
      for (const [j, m] of rec.missions.entries()) {
        assert.ok(m.targetDistanceMeters <= longest * 1.1 + 1e-9,
          `${pace}초 ${goal.type} ${date} ${m.title}: 최장 ${longest}m의 +10% 초과`);
        const fails = (i + j) % 7 === 5; // 가끔 실패도 섞음
        const distance = fails ? Math.round(m.targetDistanceMeters * 0.6) : m.targetDistanceMeters;
        const result = evaluateMission(m, run(distance, fails ? m.maxPaceSecondsPerKm + 20 : m.recommendedPaceSecondsPerKm));
        state = applyMissionResult({ trainingState: state, goal, mission: m, result }).trainingState;
        longest = Math.max(longest, result.distanceMeters);
        assert.equal(state.longestRunMeters, longest);
      }
    }
  }
});

test("거리 늘리기는 2.2km에서 시작해 성공할 때마다 +10% 이내로 늘어난다", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  let state = null;
  const longs = [];
  const start = Date.parse("2026-11-01T00:00:00Z");
  for (let i = 0; i < 30; i++) {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    const rec = recommendMissions({ assessment: assessed(300), goal, trainingState: state, date }); // 중상급도 같은 시작
    state = rec.trainingState;
    if (rec.missions.some((m) => m.type === missionTypes.goalChallenge)) break; // 목표 거리에 닿으면 도전 미션으로 바뀜
    for (const m of rec.missions) {
      if (m.type === missionTypes.long) longs.push(m.targetDistanceMeters);
      state = applyMissionResult({ trainingState: state, goal, mission: m,
        result: evaluateMission(m, run(m.targetDistanceMeters, m.recommendedPaceSecondsPerKm)) }).trainingState;
    }
  }
  assert.equal(longs[0], 2200);
  assert.deepEqual(longs.slice(0, 5), [2200, 2400, 2600, 2800, 3000]);
  for (let i = 1; i < longs.length; i++) {
    assert.ok(longs[i] > longs[i - 1] && longs[i] <= longs[i - 1] * 1.1, `${longs[i - 1]} → ${longs[i]}`);
  }
});

test("가장 긴 러닝 기록이 없는 예전 상태도 장거리 거리를 기준으로 동작한다", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  const rec = recommendMissions({ assessment: assessed(432), goal, date: EVEN_DAY });
  const { longestRunMeters, ...legacy } = { ...rec.trainingState, longDistanceMeters: 4000 };
  assert.equal(spikeCapMeters(legacy), 4400);
  const again = recommendMissions({ assessment: assessed(432), goal, trainingState: legacy, date: EVEN_DAY });
  assert.ok(again.missions.every((m) => m.targetDistanceMeters <= 4400));
});

test("초기 측정에서 더 길게 달렸으면 그 거리를 기준으로 시작한다 (실력 반영)", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  const strong = { ...assessed(300), longestRunMeters: 5000 }; // 중상급, 측정 때 5km까지 달림
  const missions = [EVEN_DAY, ODD_DAY].flatMap((date) => recommendMissions({ assessment: strong, goal, date }).missions);
  const byType = Object.fromEntries(missions.map((m) => [m.type, m.targetDistanceMeters]));
  assert.equal(byType.easy, undefined); // 평소에는 편안한 러닝 없음
  assert.equal(byType.long, 5500); // 5km +10%
  assert.equal(byType.tempo, 3000);
  assert.ok(missions.every((m) => m.targetDistanceMeters <= 5500));

  const beginner = { ...assessed(560), longestRunMeters: 5000 }; // 입문은 오래 걸었어도 편안한 러닝은 레벨 상한
  const first = recommendMissions({ assessment: beginner, goal, date: EVEN_DAY });
  assert.equal(first.trainingState.easyDistanceMeters, 1500);
  assert.equal(first.missions.find((m) => m.type === missionTypes.tempo).targetDistanceMeters, 1000); // 입문 레벨 상한

  // 값이 없거나 측정 거리보다 짧으면 2km로 본다
  for (const longestRunMeters of [undefined, 1500]) {
    const state = recommendMissions({ assessment: { ...assessed(300), longestRunMeters }, goal, date: EVEN_DAY }).trainingState;
    assert.equal(state.longestRunMeters, 2000);
    assert.equal(state.longDistanceMeters, 2200);
  }
});

test("측정 최장 거리를 나중에 받아도 기존 훈련 상태에 반영한다", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  const before = recommendMissions({ assessment: assessed(300), goal, date: EVEN_DAY }).trainingState;
  assert.equal(before.longestRunMeters, 2000);
  const after = recommendMissions({ assessment: { ...assessed(300), longestRunMeters: 5000 }, goal,
    trainingState: before, date: ODD_DAY });
  assert.equal(after.trainingState.longestRunMeters, 5000);
  assert.equal(spikeCapMeters(after.trainingState), 5500);
});

test("측정 최장 거리로 시작해도 이후 미션은 최장 거리 +10%를 넘지 않는다", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  const assessment = { ...assessed(345), longestRunMeters: 4000 };
  let state = null;
  let longest = 4000;
  const start = Date.parse("2026-11-01T00:00:00Z");
  for (let i = 0; i < 40; i++) {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    const rec = recommendMissions({ assessment, goal, trainingState: state, date });
    state = rec.trainingState;
    for (const m of rec.missions) {
      assert.ok(m.targetDistanceMeters <= longest * 1.1 + 1e-9, `${date} ${m.title}`);
      const result = evaluateMission(m, run(m.targetDistanceMeters, m.recommendedPaceSecondsPerKm));
      state = applyMissionResult({ trainingState: state, goal, mission: m, result }).trainingState;
      longest = Math.max(longest, result.distanceMeters);
    }
  }
});

test("미션보다 길게 달려서 성공하면 거리 늘리기가 실제 거리까지 따라 올라간다", () => {
  const goal = { type: "distance", targetDistanceMeters: 3000 };
  const rec = recommendMissions({ assessment: assessed(420), goal, date: EVEN_DAY });
  const easy = rec.missions[0]; // 2.2km 끝까지 달리기
  assert.equal(rec.trainingState.longDistanceMeters, 2200);
  const next = applyMissionResult({ trainingState: rec.trainingState, goal, mission: easy,
    result: evaluateMission(easy, run(3000, 420)) }); // 실제로는 3km를 달림
  assert.equal(next.trainingState.longestRunMeters, 3000);
  assert.equal(next.trainingState.longDistanceMeters, 3000);
  // 다음 날 바로 3km 목표 도전 (백엔드 "achieved goals…" 테스트와 같은 흐름)
  const tomorrow = recommendMissions({ assessment: assessed(420), goal, trainingState: next.trainingState, date: ODD_DAY });
  assert.ok(tomorrow.missions.some((m) => m.type === missionTypes.goalChallenge));
  assert.ok(tomorrow.missions.every((m) => m.targetDistanceMeters <= 3300));
});

test("장거리 거리는 장거리 미션 결과로만 바뀐다 (템포를 길게 달려도 그대로)", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  const rec = recommendMissions({ assessment: assessed(360), goal, date: EVEN_DAY });
  const tempo = rec.missions.find((m) => m.type === missionTypes.tempo);
  const next = applyMissionResult({ trainingState: rec.trainingState, goal, mission: tempo,
    result: evaluateMission(tempo, run(2200, tempo.recommendedPaceSecondsPerKm)) }); // 템포를 2.2km 달림
  assert.equal(next.trainingState.longestRunMeters, 2200);
  assert.equal(next.trainingState.longDistanceMeters, rec.trainingState.longDistanceMeters);

  // 장거리를 매일 실패하면 다른 미션에 성공해도 장거리 거리가 늘지 않는다
  let state = null;
  const longs = [];
  const start = Date.parse("2026-11-01T00:00:00Z");
  for (let i = 0; i < 30; i++) {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    const day = recommendMissions({ assessment: assessed(360), goal, trainingState: state, date });
    state = day.trainingState;
    for (const m of day.missions) {
      if (m.type === missionTypes.long) longs.push(m.targetDistanceMeters);
      const fail = m.type === missionTypes.long;
      state = applyMissionResult({ trainingState: state, goal, mission: m,
        result: evaluateMission(m, run(fail ? m.targetDistanceMeters * 0.85 : m.targetDistanceMeters, m.recommendedPaceSecondsPerKm)) }).trainingState;
    }
  }
  for (let i = 1; i < longs.length; i++) assert.ok(longs[i] <= longs[i - 1], `${longs[i - 1]} → ${longs[i]}`);
});

test("서버가 알려 준 목표 달성 여부(goalAchieved)를 우선한다", () => {
  const goal = { type: "distance", targetDistanceMeters: 5000 };
  const { state, nextDay, start } = untilGoalAchieved(goal);
  const date = new Date(start + nextDay * 86_400_000).toISOString().slice(0, 10);
  // 목표를 바꿨다가 되돌려서 서버가 "아직 달성 전"이라고 하는 경우
  const reset = recommendMissions({ assessment: assessed(432), goal, trainingState: state, date, goalAchieved: false });
  assert.equal(reset.goalAchieved, false);
  assert.equal(reset.trainingState.achievedGoal, null);
  // 서버가 "달성"이라고 하면 상태에 기록이 없어도 도전을 내지 않는다
  const fresh = recommendMissions({ assessment: assessed(432), goal, date, goalAchieved: true });
  assert.equal(fresh.goalAchieved, true);
  assert.ok(fresh.missions.every((m) => m.type !== missionTypes.goalChallenge));
  // 값을 안 넘기면 예전처럼 상태 기록을 쓴다
  assert.equal(recommendMissions({ assessment: assessed(432), goal, trainingState: state, date }).goalAchieved, true);
});

test("실시간 진행률·남은 거리·필요 페이스·GPS 끊김", () => {
  const easy = { type: "easy", targetDistanceMeters: 3000, maxPaceSecondsPerKm: 480, minPaceSecondsPerKm: 360 };
  const live = trackMission(easy, { distanceMeters: 2100, movingSeconds: 907 });
  assert.equal(live.remainingMeters, 900);
  assert.equal(live.paceStatus, "on_target");
  assert.equal(live.requiredPaceForRemaining, null);

  const tempo = { type: "tempo", targetDistanceMeters: 2000, maxPaceSecondsPerKm: 400, minPaceSecondsPerKm: 370 };
  const slow = trackMission(tempo, { distanceMeters: 1000, movingSeconds: 420 });
  assert.deepEqual([slow.paceStatus, slow.requiredPaceForRemaining], ["too_slow", 380]);
  assert.equal(trackMission(tempo, { distanceMeters: 1000, movingSeconds: 430, gpsAvailable: false }).paceStatus, "gps_lost");
  assert.equal(trackMission(tempo, { distanceMeters: 150, movingSeconds: 60 }).paceStatus, "measuring");
});

test("표시 형식", () => {
  assert.equal(formatPace(432), "7:12");
  assert.equal(formatPace(240), "4:00");
  assert.equal(formatPace(null), "—");
  assert.deepEqual([2000, 2500, 2250, 4255, 1234].map(formatKm), ["2km", "2.5km", "2.25km", "4.26km", "1.23km"]);
});

test("결과는 JSON으로 그대로 저장·응답할 수 있다", () => {
  const goal = { type: "distance", targetDistanceMeters: 5000 };
  const rec = recommendMissions({ assessment: assessed(432), goal, date: EVEN_DAY });
  assert.deepEqual(JSON.parse(JSON.stringify(rec)), rec);
});

test("템포 페이스 범위: 페이스 목표는 목표 페이스, 거리 목표는 측정 −20%까지 빨라지고 측정 +30초까지만 느려진다", () => {
  const start = Date.parse("2026-11-01T00:00:00Z");
  for (const goal of [{ type: "distance", targetDistanceMeters: 5000 }, { type: "pace", targetPaceSecondsPerKm: 240 }]) {
    for (const failsPace of [false, true]) {
      let state = null;
      const paces = [];
      for (let i = 0; i < 90; i++) {
        const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
        const rec = recommendMissions({ assessment: assessed(360), goal, trainingState: state, date });
        state = rec.trainingState;
        for (const m of rec.missions) {
          if (m.type === missionTypes.tempo) paces.push(m.recommendedPaceSecondsPerKm);
          const slow = failsPace && m.type === missionTypes.tempo;
          const result = evaluateMission(m, run(m.targetDistanceMeters, slow ? m.maxPaceSecondsPerKm + 20 : m.recommendedPaceSecondsPerKm));
          state = applyMissionResult({ trainingState: state, goal, mission: m, result }).trainingState;
        }
      }
      const fastest = goal.type === "pace" ? goal.targetPaceSecondsPerKm : 288; // 6:00/km의 80% = 4:48/km
      assert.ok(paces.every((p) => p >= fastest && p <= 390), `${goal.type} ${failsPace}: ${Math.min(...paces)}~${Math.max(...paces)}`);
      if (failsPace) assert.equal(Math.max(...paces), 390); // 느린 쪽은 측정 기록 +30초에서 멈춤
      else if (goal.type === "distance") assert.equal(Math.min(...paces), 288); // 빠른 쪽은 측정 −20%에서 멈춤
    }
  }
});

test("목표 도전은 같은 쪽 미션의 직전 결과만 본다 (다른 쪽 미션 실패와 무관)", () => {
  const start = Date.parse("2026-11-01T00:00:00Z");
  const cases = [
    { goal: { type: "distance", targetDistanceMeters: 3000 }, failSide: missionTypes.tempo },
    { goal: { type: "pace", targetPaceSecondsPerKm: 340 }, failSide: missionTypes.long },
  ];
  for (const { goal, failSide } of cases) {
    let state = null;
    let achievedOn = null;
    for (let i = 0; i < 150 && !achievedOn; i++) {
      const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
      const rec = recommendMissions({ assessment: assessed(360), goal, trainingState: state, date });
      state = rec.trainingState;
      // 다른 쪽 미션은 매번 실패 (거리는 채우고 페이스만 느리게: 최장 거리 조건은 그대로 쌓이도록)
      for (const m of rec.missions) {
        const fail = m.type === failSide;
        const result = evaluateMission(m, run(m.targetDistanceMeters, fail ? m.maxPaceSecondsPerKm + 20 : m.recommendedPaceSecondsPerKm));
        const applied = applyMissionResult({ trainingState: state, goal, mission: m, result });
        state = applied.trainingState;
        if (applied.goalAchieved) achievedOn = date;
      }
    }
    assert.ok(achievedOn, `${goal.type}: 다른 쪽 미션이 매일 실패해도 목표 도전에 도달해야 함`);
  }
});

test("목표와 같은 쪽 미션에 직전에 실패했으면 목표 도전이 나오지 않는다", () => {
  const goal = { type: "distance", targetDistanceMeters: 3000 };
  const ready = { ...createTrainingState(assessed(360), goal), longDistanceMeters: 3000, longestRunMeters: 3000 };
  const types = (s) => recommendMissions({ assessment: assessed(360), goal, trainingState: s, date: EVEN_DAY }).missions.map((m) => m.type);
  assert.ok(types({ ...ready, lastLongSucceeded: true, lastPaceSucceeded: false }).includes(missionTypes.goalChallenge));
  assert.ok(!types({ ...ready, lastLongSucceeded: false, lastPaceSucceeded: true }).includes(missionTypes.goalChallenge));
});

test("같은 쪽 미션을 2회 연속 실패하면 다음은 회복 러닝 1개만 (다른 쪽 성공과 무관)", () => {
  const ok = (m) => evaluateMission(m, run(m.targetDistanceMeters, m.recommendedPaceSecondsPerKm));
  const slow = (m) => evaluateMission(m, run(m.targetDistanceMeters, m.maxPaceSecondsPerKm + 20));
  const types = (rec) => rec.missions.map((m) => m.type);
  for (const goal of [{ type: "distance", targetDistanceMeters: 10000 }, { type: "pace", targetPaceSecondsPerKm: 330 }]) {
    let state = null;
    for (const date of ["2026-11-26", "2026-11-27"]) { // 장거리 성공, 페이스 실패를 이틀 연속
      const rec = recommendMissions({ assessment: assessed(360), goal, trainingState: state, date });
      state = rec.trainingState;
      const [long, pace] = rec.missions;
      state = applyMissionResult({ trainingState: state, goal, mission: long, result: ok(long) }).trainingState;
      const applied = applyMissionResult({ trainingState: state, goal, mission: pace, result: slow(pace) });
      state = applied.trainingState;
      if (date === "2026-11-27") assert.match(applied.feedback.nextHint, /회복 러닝 하나만/);
    }
    assert.equal(state.paceFailStreak, 2);
    const day3 = recommendMissions({ assessment: assessed(360), goal, trainingState: state, date: "2026-11-28" });
    assert.deepEqual(types(day3), [missionTypes.easy], goal.type);
    assert.match(day3.missions[0].description, /회복/);
    // 회복 러닝은 실패해도 한 번이면 끝, 연속 실패는 새로 센다
    const recovery = day3.missions[0];
    state = applyMissionResult({ trainingState: day3.trainingState, goal, mission: recovery,
      result: evaluateMission(recovery, run(recovery.targetDistanceMeters * 0.5, recovery.recommendedPaceSecondsPerKm)) }).trainingState;
    assert.deepEqual([state.recoveryNext, state.longFailStreak, state.paceFailStreak], [false, 0, 0]);
    const day4 = recommendMissions({ assessment: assessed(360), goal, trainingState: state, date: "2026-11-29" });
    assert.equal(day4.missions.length, 2);
    assert.equal(types(day4)[0], missionTypes.long);
  }
});

test("서로 다른 쪽 미션을 번갈아 실패하면 회복 러닝이 나오지 않는다", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  const short = (m) => evaluateMission(m, run(m.targetDistanceMeters * 0.5, m.recommendedPaceSecondsPerKm));
  const ok = (m) => evaluateMission(m, run(m.targetDistanceMeters, m.recommendedPaceSecondsPerKm));
  let state = null;
  // 1일차 장거리 실패·페이스 성공, 2일차 장거리 성공·페이스 실패, 3일차 장거리 실패·페이스 성공
  const plan = [[short, ok], [ok, short], [short, ok]];
  for (const [i, [longResult, paceResult]] of plan.entries()) {
    const rec = recommendMissions({ assessment: assessed(360), goal, trainingState: state, date: `2026-11-2${6 + i}` });
    assert.equal(rec.missions.length, 2, `${i + 1}일차`);
    state = rec.trainingState;
    const [long, pace] = rec.missions;
    state = applyMissionResult({ trainingState: state, goal, mission: long, result: longResult(long) }).trainingState;
    state = applyMissionResult({ trainingState: state, goal, mission: pace, result: paceResult(pace) }).trainingState;
  }
  assert.equal(state.recoveryNext, false);
  // 장거리 쪽만 보면 1일차 실패 → 2일차 성공 → 3일차 실패라 연속 2회가 아님
  assert.equal(state.longFailStreak, 1);
});

test("회복 러닝 거리는 장거리·회복 러닝 합쳐 2회 연속 성공마다 +250m", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  const base = { ...createTrainingState(assessed(360), goal), longestRunMeters: 5000, longDistanceMeters: 3000 };
  const long = { id: "l", date: "2026-11-26", type: missionTypes.long, targetDistanceMeters: 3000, maxPaceSecondsPerKm: 480, minPaceSecondsPerKm: 360, recommendedPaceSecondsPerKm: 430 };
  const easy = { id: "e", date: "2026-11-27", type: missionTypes.easy, targetDistanceMeters: 1500, maxPaceSecondsPerKm: 465, minPaceSecondsPerKm: 375, recommendedPaceSecondsPerKm: 420 };
  const tempo = { id: "t", date: "2026-11-26", type: missionTypes.tempo, targetDistanceMeters: 1500, maxPaceSecondsPerKm: 360, minPaceSecondsPerKm: 325, recommendedPaceSecondsPerKm: 355 };
  const apply = (s, m, distance) => applyMissionResult({ trainingState: s, goal, mission: m,
    result: evaluateMission(m, run(distance ?? m.targetDistanceMeters, m.recommendedPaceSecondsPerKm)) }).trainingState;
  const start = base.easyDistanceMeters;

  let s = apply(base, long); // 장거리 성공 1
  assert.equal(s.easyDistanceMeters, start);
  s = apply(s, tempo, 500); // 페이스 쪽 실패는 세지 않음
  s = apply(s, easy); // 회복 러닝 성공 → 장거리+회복 2회 연속
  assert.equal(s.easyDistanceMeters, start + 250);
  s = apply(s, long); // 3
  s = apply(s, long, 1000); // 장거리 실패 → 다시 셈
  s = apply(s, long); // 1
  assert.equal(s.easyDistanceMeters, start + 250);
  s = apply(s, long); // 2
  assert.equal(s.easyDistanceMeters, start + 500);
});

test("장거리 미션 실패는 회복 러닝을 넣지 않는다 (기존 규칙 그대로)", () => {
  const goal = { type: "distance", targetDistanceMeters: 10000 };
  const day1 = recommendMissions({ assessment: assessed(360), goal, date: "2026-11-26" });
  const [long1, pace1] = day1.missions;
  let state = applyMissionResult({ trainingState: day1.trainingState, goal, mission: long1,
    result: evaluateMission(long1, run(long1.targetDistanceMeters * 0.5, long1.recommendedPaceSecondsPerKm)) }).trainingState;
  state = applyMissionResult({ trainingState: state, goal, mission: pace1,
    result: evaluateMission(pace1, run(pace1.targetDistanceMeters, pace1.recommendedPaceSecondsPerKm)) }).trainingState;
  const day2 = recommendMissions({ assessment: assessed(360), goal, trainingState: state, date: "2026-11-27" });
  assert.deepEqual(day2.missions.map((m) => m.type), [missionTypes.long, missionTypes.tempo]);
});

test("회복 러닝 거리는 2km를 넘지 않는다", () => {
  const goal = { type: "pace", targetPaceSecondsPerKm: 240 };
  const state = { ...createTrainingState(assessed(360), goal), longestRunMeters: 8000, easyDistanceMeters: 5000, recoveryNext: true };
  const rec = recommendMissions({ assessment: assessed(360), goal, trainingState: state, date: EVEN_DAY });
  assert.deepEqual(rec.missions.map((m) => [m.type, m.targetDistanceMeters]), [[missionTypes.easy, 2000]]);
  const small = recommendMissions({ assessment: assessed(360), goal, trainingState: { ...state, easyDistanceMeters: 1000 }, date: EVEN_DAY });
  assert.equal(small.missions[0].targetDistanceMeters, 1000); // 최소 1km
});

test("빠른 쪽 범위는 3:00/km보다 빠르지 않다", () => {
  const fast = { ...createTrainingState(assessed(200), { type: "distance", targetDistanceMeters: 5000 }), tempoPaceSecondsPerKm: 100 };
  assert.equal(adjustStateForGoal(fast, { type: "distance", targetDistanceMeters: 5000 }).tempoPaceSecondsPerKm, 180); // 200의 80%=160 → 180
  assert.equal(adjustStateForGoal(fast, { type: "pace", targetPaceSecondsPerKm: 180 }).tempoPaceSecondsPerKm, 180);
});

test("기준 페이스가 없는 예전 훈련 상태도 추천 때 측정 기록으로 범위를 적용한다", () => {
  const goal = { type: "distance", targetDistanceMeters: 5000 };
  const { baselinePaceSecondsPerKm, ...legacy } = { ...createTrainingState(assessed(360), goal), tempoPaceSecondsPerKm: 900 };
  const rec = recommendMissions({ assessment: assessed(360), goal, trainingState: legacy, date: EVEN_DAY });
  assert.equal(rec.trainingState.tempoPaceSecondsPerKm, 390);
});
