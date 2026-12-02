import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createAnalysisCache } from "./analysis-cache.mjs";

const key = { userId: "runner", target: "growth", version: "1", input: { runIds: ["new", "old"], pace: 400 } };
const ready = { status: "ready", explanation: "페이스가 빨라졌어요." };

test("concurrent generation shares one result and persisted cache keys isolate changes", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const cache = createAnalysisCache(db);
    let calls = 0;
    const generate = async () => { calls++; return ready; };
    const results = await Promise.all(Array.from({ length: 5 }, () => cache.getOrGenerate(key, generate)));
    assert.equal(calls, 1);
    assert.deepEqual(results[0].result, ready);
    assert.ok(results[0].createdAt);
    assert.deepEqual(results, Array(5).fill(results[0]));
    const reopened = createAnalysisCache(db);
    assert.deepEqual(reopened.get({ ...key, input: { pace: 400, runIds: ["new", "old"] } }), results[0]);
    for (const change of [
      { userId: "other" }, { target: "run:1" }, { version: "2" },
      { input: { ...key.input, pace: 401 } },
      { input: { ...key.input, runIds: ["newest", "new", "old"] } },
      { input: { ...key.input, runIds: ["old", "new"] } },
    ]) {
      assert.equal(reopened.get({ ...key, ...change }), null);
    }
    await reopened.getOrGenerate({ ...key, input: { ...key.input, runIds: ["newest", "new", "old"] } }, generate);
    assert.equal(calls, 2);
  } finally {
    db.close();
  }
});

test("failed or rejected generation leaves the key available for a later retry", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const cache = createAnalysisCache(db);
    const result = { status: "unavailable", reason: "timeout" };
    assert.deepEqual(await cache.getOrGenerate(key, async () => result), { result, createdAt: null });
    await assert.rejects(cache.getOrGenerate(key, async () => { throw Error("interrupted"); }), /interrupted/);
    assert.equal(cache.get(key), null);
    assert.deepEqual((await cache.getOrGenerate(key, async () => ready)).result, ready);
  } finally {
    db.close();
  }
});
