const endpoint = "https://api.openai.com/v1/responses";
const instructions = [
  "RunningApp에서 초보 러너에게 서버가 확인한 러닝 변화 한 가지를 설명합니다.",
  "개선에 가장 도움이 될 특징 하나를 골라 그 ID를 반환하세요. 후반 감속이나 잦은 속도 변화처럼 다음 러닝에서 확인할 수 있는 특징을 우선하세요.",
  "explanation에는 그 특징에 맞춰 다음 러닝에서 시도할 구체적인 행동만 한국어 존댓말 한 문장으로 써 주세요. 관측 내용을 반복하거나 막연히 노력하라고 하지 마세요.",
  "거리나 페이스 수치는 화면에서 별도로 표시하므로 숫자를 쓰지 마세요.",
  "제공되지 않은 특징이나 원인을 추측하거나 체력을 평가하지 마세요. 목표 수치, 강도 처방, 미션 변경, 의학적 조언을 추가하지 마세요.",
].join(" ");

function segmentFeatures(analysis) {
  const features = (analysis.speedChanges ?? []).slice(0, 3).map((event) => ({
    id: event.id,
    type: event.type,
    startDistanceMeters: event.startDistanceMeters,
    endDistanceMeters: event.endDistanceMeters,
    changeRatio: event.changeRatio,
  }));
  if (analysis.latePace?.slowedDown) {
    const { earlyPaceSecondsPerKm, latePaceSecondsPerKm } = analysis.latePace;
    features.push({ id: "late-slowdown", type: "late_slowdown", earlyPaceSecondsPerKm, latePaceSecondsPerKm });
  }
  return features;
}

function growthFeatures(analysis) {
  const features = [];
  for (const [id, metric] of [
    ["average-pace", analysis.averagePace],
    ["pace-variation", analysis.paceVariation],
    ["late-slowdown", analysis.lateSlowdown],
  ]) {
    if (!Number.isFinite(metric?.change) || metric.change === 0) continue;
    const { latest, baseline, usedRunCount } = metric;
    features.push({ id, type: id, latest, baseline, usedRunCount });
  }
  for (const pattern of analysis.repeatedSpeedChanges?.patterns ?? []) {
    features.push({ id: `repeated-${pattern.type}`, type: pattern.type, occurrences: pattern.runIds.length,
      usedRunCount: analysis.repeatedSpeedChanges.usedRunCount });
  }
  return features;
}

function parseExplanation(result, featureIds) {
  if (result?.status !== "completed" || !Array.isArray(result.output)) return null;
  const content = result.output.filter(item => item?.type === "message").flatMap(item => item.content ?? []);
  if (content.length !== 1 || content[0]?.type !== "output_text") return null;
  const parsed = JSON.parse(content[0].text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const { featureId, explanation, ...extra } = parsed;
  if (Object.keys(extra).length || !featureIds.includes(featureId) || typeof explanation !== "string") return null;
  const sentence = explanation.trim();
  if (sentence.length > 120 || !/[가-힣]/u.test(sentence) || /[\r\n\p{N}]/u.test(sentence) ||
      !/^[^.!?。！？]+[.。]$/u.test(sentence)) return null;
  return { featureId, explanation: sentence };
}

export function createOpenAIRunningAnalysis({
  apiKey = process.env.OPENAI_API_KEY,
  model = process.env.OPENAI_MODEL,
  fetchImpl = fetch,
  timeoutMs = 8000,
} = {}) {
  async function explain(kind, features) {
    if (!features.length) return { status: "no_features" };
    if (!apiKey?.trim() || !model?.trim()) return { status: "unavailable", reason: "missing_configuration" };

    const featureIds = features.map(({ id }) => id);
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey.trim()}`, "Content-Type": "application/json" },
        signal,
        body: JSON.stringify({
          model: model.trim(),
          store: false,
          max_output_tokens: 300,
          instructions,
          input: JSON.stringify({ kind, features }),
          text: { format: {
            type: "json_schema",
            name: `running_${kind}_explanation`,
            strict: true,
            schema: {
              type: "object",
              properties: { featureId: { type: "string", enum: featureIds }, explanation: { type: "string" } },
              required: ["featureId", "explanation"],
              additionalProperties: false,
            },
          } },
        }),
      });
      if (response.status === 429) return { status: "unavailable", reason: "rate_limited" };
      if (!response.ok) return { status: "unavailable", reason: "api_error" };

      const result = parseExplanation(await response.json(), featureIds);
      return result ? { status: "ready", ...result } : { status: "failed", reason: "invalid_response" };
    } catch (error) {
      if (signal.aborted) return { status: "unavailable", reason: "timeout" };
      if (error instanceof SyntaxError) {
        return { status: "failed", reason: "invalid_response" };
      }
      return { status: "unavailable", reason: "network_error" };
    }
  }

  return {
    explainSegments: (analysis) => explain("segments", analysis?.status === "ready" ? segmentFeatures(analysis) : []),
    explainGrowth: (analysis) => explain("growth", ["comparison", "trend"].includes(analysis?.status) ? growthFeatures(analysis) : []),
  };
}
