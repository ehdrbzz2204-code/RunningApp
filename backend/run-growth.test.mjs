import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createMissionService } from "./mission-service.mjs";
import { createRunHistory } from "./run-history.mjs";
import { createRunSegments } from "./run-segments.mjs";
import { createStorage } from "./storage.mjs";

function withHistory(check) {
  const db = new DatabaseSync(":memory:");
  try {
    const storage = createStorage(db);
    createMissionService(db, storage);
    const segments = createRunSegments(db);
    const history = createRunHistory(db);
    function save(clientRunId, day, options = {}, userId = "runner") {
      const finishedAt = day === null ? undefined : `2026-11-${String(day).padStart(2, "0")}T00:00:00.000Z`;
      return storage.saveRun(userId, {
        clientRunId, finishedAt, distanceMeters: 1000, movingSeconds: 400, type: "free", ...options,
      }).run;
    }
    check({ db, history, segments, save });
  } finally {
    db.close();
  }
}

test("growth uses the five latest comparable completions from the current account", () => {
  withHistory(({ history, save }) => {
    const latest = save("latest", 26);
    const four = [14, 17, 20, 21].map((day) => save(`matched-${day}`, day));
    const min = save("min-boundary", 22, { distanceMeters: 800 });
    const max = save("max-boundary", 23, { distanceMeters: 1200 });
    save("over-distance", 24, { distanceMeters: 1201 });
    save("under-distance", 25, { distanceMeters: 799 });
    save("different-type", 25, { type: "assessment" });
    save("too-short", 27, { distanceMeters: 99 });
    save("missing-end-time", null);
    save("other-account", 28, {}, "other");
    const result = history.growth("runner");
    assert.equal(result.status, "trend");
    assert.deepEqual(result.runIds, [latest.id, max.id, min.id, four[3].id, four[2].id]);
    assert.equal(result.from, four[2].finishedAt);
    assert.equal(result.to, latest.finishedAt);
    assert.equal(result.averagePace.usedRunCount, 5);
    assert.equal(result.paceVariation.usedRunCount, 0);
    assert.equal(history.growth("unknown").status, "insufficient_data");
  });
});

test("a mission comparison requires a similar mission type, distance and pace limits", () => {
  withHistory(({ db, history, save }) => {
    const insert = db.prepare(`INSERT INTO mission_attempts
      (id, user_id, recommendation_key, mission, goal, initial_state, run_id)
      VALUES (?, 'runner', ?, ?, ?, '{}', ?)`);
    const conditions = { type: "tempo", targetDistanceMeters: 1000, maxPaceSecondsPerKm: 400, minPaceSecondsPerKm: 350 };
    function mission(day, changes = {}, goal = { type: "distance" }) {
      const id = `mission-${day}`;
      const run = save(id, day, { type: "mission", missionId: id });
      insert.run(id, id, JSON.stringify({ ...conditions, ...changes }), JSON.stringify(goal), run.id);
      return run;
    }
    const latest = mission(26);
    mission(25, { type: "easy" });
    mission(24, { maxPaceSecondsPerKm: 490 });
    mission(23, { targetDistanceMeters: 1500 });
    mission(22, { minPaceSecondsPerKm: null });
    mission(21, {}, { type: "pace" });
    const comparable = mission(20, { maxPaceSecondsPerKm: 420 });
    assert.deepEqual(history.growth("runner").runIds, [latest.id, comparable.id]);
    assert.equal(history.growth("runner").status, "comparison");
  });
});

test("growth uses weighted pace, per-metric counts and only supported repeated patterns", () => {
  withHistory(({ history, segments, save }) => {
    function withSegments(run, times) {
      const samples = times.map((movingSeconds, index) => ({
        startDistanceMeters: index * 100, endDistanceMeters: (index + 1) * 100, movingSeconds, valid: true,
      }));
      assert.equal(segments.save("runner", run.id, { clientRunId: run.clientRunId, segments: samples }).status, 201);
      return run;
    }
    const first = withSegments(save("first", 21, { distanceMeters: 800, movingSeconds: 360 }), [40, 40, 30, 30, 40, 40, 50, 50]);
    const newest = withSegments(save("newest", 26), [40, 40, 30, 30, 40, 40, 40, 40, 40, 40]);
    let result = history.growth("runner");
    assert.equal(result.status, "comparison");
    assert.deepEqual(result.repeatedSpeedChanges, { usedRunCount: 2, patterns: [] });
    withSegments(save("steady", 23, { distanceMeters: 1200, movingSeconds: 480 }), Array(12).fill(40));
    save("old-no-segments", 22, { movingSeconds: 360 });
    result = history.growth("runner");
    assert.equal(result.status, "trend");
    assert.equal(result.averagePace.usedRunCount, 4);
    assert.equal(result.averagePace.baseline, 400);
    assert.equal(result.averagePace.combinedSecondsPerKm, 400);
    assert.equal(result.paceVariation.usedRunCount, 3);
    assert.equal(result.lateSlowdown.usedRunCount, 3);
    assert.ok(result.lateSlowdown.change < 0);
    assert.deepEqual(result.repeatedSpeedChanges.patterns.find((pattern) => pattern.type === "acceleration").runIds,
      [newest.id, first.id]);
  });
});
