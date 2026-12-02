import assert from "node:assert/strict";
import { test } from "node:test";
import { createOpenAIRunningAnalysis } from "./openai-running-analysis.mjs";

const segmentAnalysis = {
  status: "ready",
  email: "private@example.test",
  coordinates: [37, 127],
  speedChanges: [{ id: "event-1", type: "acceleration", startDistanceMeters: 400, endDistanceMeters: 600, changeRatio: 0.25 }],
};
const sentence = "중반부터 앞 구간보다 빠른 속도를 유지했어요.";
const options = { apiKey: "mock-key", model: "mock-model" };

function completed(text) {
  return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text }] }] });
}

test("segment requests send only selected statistics and validate structured output", async () => {
  const client = createOpenAIRunningAnalysis({ ...options, fetchImpl: async (url, request) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(request.headers.Authorization, "Bearer mock-key");
    const body = JSON.parse(request.body);
    assert.equal(body.model, "mock-model");
    assert.equal(body.store, false);
    assert.equal(body.text.format.strict, true);
    assert.deepEqual(body.text.format.schema.properties.featureId.enum, ["event-1"]);
    assert.deepEqual(JSON.parse(body.input), { kind: "segments", features: segmentAnalysis.speedChanges });
    return completed(JSON.stringify({ featureId: "event-1", explanation: sentence }));
  } });
  assert.deepEqual(await client.explainSegments(segmentAnalysis), { status: "ready", featureId: "event-1", explanation: sentence });
});

test("growth sends evidence counts without exposing run identifiers", async () => {
  const client = createOpenAIRunningAnalysis({ ...options, fetchImpl: async (_url, request) => {
    const body = JSON.parse(request.body);
    assert.equal(body.text.format.name, "running_growth_explanation");
    assert.deepEqual(JSON.parse(body.input).features, [
      { id: "average-pace", type: "average-pace", latest: 400, baseline: 430, usedRunCount: 3 },
      { id: "repeated-acceleration", type: "acceleration", occurrences: 2, usedRunCount: 3 },
    ]);
    return completed(JSON.stringify({ featureId: "average-pace", explanation: "최근에는 비슷한 거리에서 페이스가 빨라졌어요." }));
  } });
  const result = await client.explainGrowth({
    status: "trend", runIds: ["private-id"], averagePace: { latest: 400, baseline: 430, change: -30, usedRunCount: 3 },
    repeatedSpeedChanges: { usedRunCount: 3, patterns: [{ type: "acceleration", runIds: ["private-id", "private-id-2"] }] },
  });
  assert.equal(result.status, "ready");
});

test("missing configuration and absent features do not call OpenAI", async () => {
  const client = createOpenAIRunningAnalysis({ apiKey: "", model: "", fetchImpl: async () => assert.fail("unexpected request") });
  assert.deepEqual(await client.explainSegments(segmentAnalysis), { status: "unavailable", reason: "missing_configuration" });
  assert.deepEqual(await client.explainSegments({ status: "ready", speedChanges: [] }), { status: "no_features" });
  assert.deepEqual(await client.explainGrowth({ status: "insufficient_data" }), { status: "no_features" });
});

test("rate limits and timeouts return unavailable without retrying", async () => {
  let calls = 0;
  const limited = createOpenAIRunningAnalysis({ ...options, fetchImpl: async () => {
    calls++;
    return new Response(null, { status: 429 });
  } });
  assert.deepEqual(await limited.explainSegments(segmentAnalysis), { status: "unavailable", reason: "rate_limited" });
  assert.equal(calls, 1);

  const timed = createOpenAIRunningAnalysis({ ...options, timeoutMs: 5, fetchImpl: async (_url, { signal }) => {
    const response = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(new Response()), 1000);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(signal.reason);
      }, { once: true });
    });
    return response;
  } });
  assert.deepEqual(await timed.explainSegments(segmentAnalysis), { status: "unavailable", reason: "timeout" });
});

test("malformed, invented or unsupported explanations are rejected", async () => {
  for (const makeResponse of [
    () => completed("not JSON"),
    () => completed("null"),
    () => completed(JSON.stringify({ featureId: "event-2", explanation: sentence })),
    () => completed(JSON.stringify({ featureId: "event-1", explanation: "속도가 99퍼센트 빨라졌어요." })),
    () => completed(JSON.stringify({ featureId: "event-1", explanation: "빨라졌어요. 후반에는 느려졌어요." })),
    () => Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "refusal" }] }] }),
    () => Response.json({ status: "incomplete", output: [] }),
  ]) {
    const client = createOpenAIRunningAnalysis({ ...options, fetchImpl: async () => makeResponse() });
    assert.deepEqual(await client.explainSegments(segmentAnalysis), { status: "failed", reason: "invalid_response" });
  }
});
