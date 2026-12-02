import assert from "node:assert/strict";
import { test } from "node:test";
import { completePaceSegments, recordPaceSample } from "./pace-segments.mjs";

const segment = (startDistanceMeters, endDistanceMeters, movingSeconds, valid) =>
  ({ startDistanceMeters, endDistanceMeters, movingSeconds, valid });

test("GPS samples split proportionally at 100 m boundaries and keep the final partial", () => {
  let state;
  for (let start = 0; start < 90; start += 30) {
    state = recordPaceSample(state, start, start + 30, 3);
  }
  state = recordPaceSample(state, 90, 210, 10);
  const result = completePaceSegments(state);
  assert.deepEqual(result.map(({ startDistanceMeters, endDistanceMeters, valid }) =>
    [startDistanceMeters, endDistanceMeters, valid]), [[0, 100, true], [100, 200, true], [200, 210, false]]);
  assert.ok(Math.abs(result[0].movingSeconds - (9 + 10 / 12)) < 1e-9);
  assert.ok(Math.abs(result.reduce((sum, item) => sum + item.movingSeconds, 0) - 19) < 1e-9);
});

test("low-confidence samples and long GPS gaps remain incomplete", () => {
  let state = recordPaceSample(undefined, 0, 30, 3);
  state = recordPaceSample(state, 30, 45, 2, false);
  state = recordPaceSample(state, 45, 125, 20);
  state = recordPaceSample(state, 125, 200, 7.5);
  state = recordPaceSample(state, 200, 300, 10);
  assert.deepEqual(completePaceSegments(state), [
    segment(0, 30, 3, false), segment(30, 45, 2, false), segment(45, 125, 20, false),
    segment(125, 200, 7.5, false), segment(200, 300, 10, true),
  ]);
});

test("resumed tracking keeps prior samples and older runs start with an incomplete segment", () => {
  const beforePause = recordPaceSample(undefined, 0, 50, 5);
  const afterPause = recordPaceSample(JSON.parse(JSON.stringify(beforePause)), 50, 100, 5);
  assert.deepEqual(completePaceSegments(afterPause), [segment(0, 100, 10, true)]);
  assert.deepEqual(completePaceSegments(recordPaceSample(undefined, 50, 100, 5)), [
    segment(50, 100, 5, false),
  ]);
  assert.deepEqual(completePaceSegments(), []);
});
