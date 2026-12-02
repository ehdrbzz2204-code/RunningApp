import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { analyzeRunSegments } from "./run-segment-analysis.mjs";
import { createRunSegments } from "./run-segments.mjs";
import { createStorage } from "./storage.mjs";

function splits(...seconds) {
  return seconds.map((movingSeconds, index) => ({
    startDistanceMeters: index * 100,
    endDistanceMeters: (index + 1) * 100,
    movingSeconds,
    valid: true,
  }));
}

test("steady running reports zero variation and no detected changes", () => {
  const result = analyzeRunSegments(600, splits(40, 40, 40, 40, 40, 40));
  assert.equal(result.status, "ready");
  assert.equal(result.meanPaceSecondsPerKm, 400);
  assert.equal(result.paceStandardDeviationSecondsPerKm, 0);
  assert.equal(result.paceCoefficientOfVariation, 0);
  assert.deepEqual(result.speedChanges, []);
  assert.equal(result.latePace.slowedDown, false);
});

test("sustained speed changes use a fixed reference and detect exact thresholds", () => {
  const result = analyzeRunSegments(800, splits(60, 60, 60, 50, 50, 62.5, 62.5, 62.5));
  assert.deepEqual(result.speedChanges.map(({ id, type, startDistanceMeters, endDistanceMeters }) =>
    [id, type, startDistanceMeters, endDistanceMeters]), [
    ["event-1", "acceleration", 300, 500],
    ["event-2", "deceleration", 500, 800],
  ]);
  assert.ok(Math.abs(result.speedChanges[0].changeRatio - 0.2) < 1e-10);
  assert.ok(Math.abs(result.speedChanges[1].changeRatio + 0.2) < 1e-10);
});

test("a one-segment spike and changes across an invalid or missing segment do not create events", () => {
  const isolated = splits(40, 40, 10, 40, 40, 40);
  assert.deepEqual(analyzeRunSegments(600, isolated).speedChanges, []);
  const withGap = splits(40, 40, 20, 20, 20, 20, 20, 20);
  withGap[3].valid = false;
  assert.deepEqual(analyzeRunSegments(800, withGap).speedChanges, []);
  assert.deepEqual(analyzeRunSegments(800, withGap.filter((segment) => segment.valid)).speedChanges, []);
});

test("late pace uses full splits in each third and checks the ten-percent boundary", () => {
  const result = analyzeRunSegments(650, [
    ...splits(40, 40, 24, 24, 44, 44).map((segment, index) => index >= 4 ? {
      ...segment, startDistanceMeters: segment.startDistanceMeters + 50, endDistanceMeters: segment.endDistanceMeters + 50,
    } : segment),
    { startDistanceMeters: 400, endDistanceMeters: 450, movingSeconds: 30, valid: false },
  ].sort((a, b) => a.startDistanceMeters - b.startDistanceMeters));
  assert.equal(result.latePace.earlyPaceSecondsPerKm, 400);
  assert.equal(result.latePace.latePaceSecondsPerKm, 440);
  assert.equal(result.latePace.slowedDown, true);
  assert.ok(result.paceCoefficientOfVariation > 0);
});

test("partial, invalid and zero-time segments are excluded and insufficient metrics are null", () => {
  const [first, invalid, zero, partial] = splits(40, 20, 0, 40);
  invalid.valid = false;
  partial.endDistanceMeters = 350;
  const result = analyzeRunSegments(350, [first, invalid, zero, partial]);
  assert.equal(result.status, "insufficient_data");
  assert.equal(result.validSegmentCount, 1);
  assert.equal(result.excludedSegmentCount, 3);
  assert.equal(result.paceCoefficientOfVariation, null);
  assert.equal(result.latePace, null);
  assert.equal(result.speedChanges, null);
});

test("stored analysis is scoped to the run owner and distinguishes missing segments", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const storage = createStorage(db);
    const segments = createRunSegments(db);
    const clientRunId = "run-1";
    const { run } = storage.saveRun("owner", { clientRunId, distanceMeters: 600, movingSeconds: 240 });
    assert.equal(segments.analyze("other", run.id), null);
    assert.equal(segments.analyze("owner", run.id).status, "insufficient_data");
    assert.equal(segments.save("owner", run.id, { clientRunId, segments: splits(40, 40, 40, 40, 40, 40) }).status, 201);
    assert.equal(segments.analyze("owner", run.id).validSegmentCount, 6);
    assert.equal(segments.analyze("other", run.id), null);
  } finally {
    db.close();
  }
});
