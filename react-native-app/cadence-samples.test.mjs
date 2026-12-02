import assert from "node:assert/strict";
import { test } from "node:test";
import { cadenceObservation, measuredCadence, recordCadenceInterval, withSegmentCadence } from "./cadence-samples.mjs";

const gps = { meters: 1040, baseMeters: 1000, last: {}, lastTime: 1000 };
const segment = { startDistanceMeters: 0, endDistanceMeters: 100, movingSeconds: 12, valid: true };

test("cumulative steps count once and GPS gaps or boundary crossings are excluded from split cadence", () => {
  const start = cadenceObservation(gps, 2, 1000);
  const sameSplit = cadenceObservation({ ...gps, lastTime: 6900 }, 20, 7000);
  const nextSplit = cadenceObservation({ ...gps, meters: 1110, lastTime: 7900 }, 23, 8000);
  const oldGps = cadenceObservation(gps, 26, 9000);
  let samples = recordCadenceInterval(null, start, sameSplit);
  samples = recordCadenceInterval(samples, sameSplit, nextSplit);
  samples = recordCadenceInterval(samples, nextSplit, oldGps);
  assert.deepEqual(samples.total, { steps: 24, measuredMilliseconds: 8000 });
  assert.deepEqual(withSegmentCadence([segment], samples), [{ ...segment, cadence: { steps: 18, measuredMilliseconds: 6000 } }]);
  assert.deepEqual(withSegmentCadence([{ ...segment, valid: false }], samples), [{ ...segment, valid: false }]);
  assert.deepEqual(withSegmentCadence([{ ...segment, movingSeconds: 13 }], samples), [{ ...segment, movingSeconds: 13 }]);
});

test("stale sensor intervals, resets and insufficient samples are omitted", () => {
  const start = { steps: 10, time: 1000, bucket: 0 };
  assert.equal(recordCadenceInterval(null, start, { steps: 100, time: 32_000, bucket: 0 }), null);
  assert.equal(recordCadenceInterval(null, start, { steps: 1, time: 3000, bucket: 0 }), null);
  assert.equal(measuredCadence({ steps: 6, measuredMilliseconds: 2000 }, 20_000), null);
  assert.equal(measuredCadence(null, 20_000), null);
});
