import assert from "node:assert/strict";
import { test } from "node:test";
import { compareCadenceByThird } from "./cadence.mjs";

const split = (startDistanceMeters, movingSeconds, steps, measuredMilliseconds) => ({
  startDistanceMeters, endDistanceMeters: startDistanceMeters + 100, movingSeconds, valid: true,
  cadence: { steps, measuredMilliseconds },
});

test("cadence weights measured time and compares pace only on the same measured splits", () => {
  const segments = [split(0, 40, 29, 10_000), split(100, 40, 58, 20_000),
    { startDistanceMeters: 200, endDistanceMeters: 300, movingSeconds: 15, valid: true },
    split(600, 45, 28, 10_000), split(700, 45, 55, 20_000)];
  const result = compareCadenceByThird(900, segments);
  assert.equal(result.early.cadenceSpm, 174);
  assert.equal(result.late.cadenceSpm, 166);
  assert.equal(result.early.paceSecondsPerKm, 400);
  assert.equal(result.late.paceSecondsPerKm, 450);
  assert.equal(result.early.segmentCount, 2);
  assert.equal(compareCadenceByThird(900, segments.slice(0, -1)), null);
});
