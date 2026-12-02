import assert from "node:assert/strict";
import { test } from "node:test";
import { syncRunQueue } from "./run-sync.mjs";

const summary = { clientRunId: "run-1", distanceMeters: 100, movingSeconds: 30, type: "free" };
const paceSegments = [{ startDistanceMeters: 0, endDistanceMeters: 100, movingSeconds: 30, valid: true }];
const run = { ...summary, paceSegments };

test("a failed segment upload resumes after restart without reposting the summary", async () => {
  const calls = [];
  let persisted = [run];
  const saveQueue = async (queue) => { persisted = structuredClone(queue); };
  await syncRunQueue(persisted, {
    uploadRun: async (body) => {
      assert.deepEqual(body, summary);
      calls.push("summary");
      return { id: "server-1" };
    },
    uploadSegments: async () => {
      assert.equal(persisted[0].serverRunId, "server-1");
      calls.push("segment attempt");
      throw new Error("offline");
    },
    saveQueue,
  });
  assert.deepEqual(persisted, [{ ...run, serverRunId: "server-1" }]);

  await syncRunQueue(persisted, {
    uploadRun: async () => assert.fail("summary already saved"),
    uploadSegments: async (id, body) => {
      assert.equal(id, "server-1");
      assert.deepEqual(body, { clientRunId: "run-1", segments: paceSegments });
      calls.push("segment retry");
    },
    saveQueue,
  });
  assert.deepEqual(calls, ["summary", "segment attempt", "segment retry"]);
  assert.deepEqual(persisted, []);
});

test("a segment conflict retains local data and does not block a legacy queued run", async () => {
  const legacy = { ...summary, clientRunId: "legacy" };
  const uploaded = [];
  let persisted = [run, legacy];
  const handlers = {
    uploadRun: async (body) => {
      uploaded.push(body);
      return { id: "server-" + body.clientRunId };
    },
    uploadSegments: async () => { throw Object.assign(new Error(), { status: 409, code: "run_segments_conflict" }); },
    saveQueue: async (queue) => { persisted = queue; },
  };
  await syncRunQueue(persisted, handlers);
  assert.deepEqual(persisted, [{ ...run, serverRunId: "server-run-1", segmentUploadError: "run_segments_conflict" }]);
  await syncRunQueue(persisted, handlers);
  assert.deepEqual(uploaded, [summary, legacy]);
});

test("retrying one run leaves other queue items unchanged", async () => {
  const other = { ...summary, clientRunId: "other" };
  await syncRunQueue([run, other], {
    onlyRunId: "run-1",
    uploadRun: async (body) => {
      assert.deepEqual(body, summary);
      return { id: "server-1" };
    },
    uploadSegments: async () => {},
    saveQueue: async (queue) => { assert.deepEqual(queue.at(-1), other); },
  });
});
