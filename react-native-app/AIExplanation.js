import React, { useRef, useState } from "react";
import { Alert, View } from "react-native";
import { request } from "./api";
import { Btn, T, muted } from "./ui";
import { clock, km } from "./api";

function paceLabel(seconds) {
  return `${clock(Math.round(seconds))}/km`;
}

function evidenceFor(id, analysis) {
  const event = analysis.speedChanges?.find(item => item.id === id);
  if (event) {
    return `${km(event.startDistanceMeters)}–${km(event.endDistanceMeters)}km · ${paceLabel(1000 / event.baselineSpeedMetersPerSecond)} → ${paceLabel(1000 / event.averageSpeedMetersPerSecond)}`;
  }
  if (id === "late-slowdown" && analysis.latePace) {
    const { earlyPaceSecondsPerKm, latePaceSecondsPerKm } = analysis.latePace;
    return `초반 ${paceLabel(earlyPaceSecondsPerKm)} → 후반 ${paceLabel(latePaceSecondsPerKm)}`;
  }
  const metrics = {
    "average-pace": ["평균 페이스", analysis.averagePace],
    "pace-variation": ["구간 페이스 변동", analysis.paceVariation],
    "late-slowdown": ["후반 페이스 변화", analysis.lateSlowdown],
  };
  const [label, metric] = metrics[id] ?? [];
  if (metric?.change != null) {
    const format = id === "average-pace" ? paceLabel : value => `${(value * 100).toFixed(1)}%`;
    return `${label} · ${format(metric.baseline)} → ${format(metric.latest)}`;
  }
  const repeated = analysis.repeatedSpeedChanges;
  const pattern = repeated?.patterns.find(item => `repeated-${item.type}` === id);
  if (pattern) return `${pattern.type === "acceleration" ? "급가속" : "급감속"} · ${repeated.usedRunCount}건 중 ${pattern.runIds.length}건`;
  return null;
}

function missionFocusFor(id, analysis) {
  const event = analysis.speedChanges?.find(item => item.id === id);
  if (id === "late-slowdown") return "초반은 편한 페이스로 시작하고 후반까지 일정하게 유지하기";
  if (event?.type === "acceleration" || id === "repeated-acceleration" || id === "pace-variation") {
    return "초반과 중반에는 속도를 갑자기 올리지 않고 일정한 리듬 유지하기";
  }
  if (event?.type === "deceleration" || id === "repeated-deceleration") {
    return "초반부터 끝까지 유지할 수 있는 편한 페이스로 시작하기";
  }
  if (id === "average-pace") return "출발 직후 속도를 서두르지 않고 편한 리듬 찾기";
  return null;
}

export default function AIExplanation({ path, token, analysis, onApplyFocus }) {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const pending = useRef(false);
  const current = result?.analysis ?? analysis;
  const explanation = result?.explanation ?? analysis.aiExplanation;

  async function generate() {
    if (pending.current) return;
    pending.current = true;
    setLoading(true);
    try {
      const generated = await request(path, token, undefined, "POST");
      setResult({ analysis: generated, explanation: generated.aiExplanation ?? { status: "failed" } });
    } catch (error) {
      setResult({ explanation: { status: "unavailable", reason: error.status === 429 ? "request_limit" : "network_error" } });
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  function confirmRequest() {
    Alert.alert("AI 추가 설명", "설명을 만들기 위해 러닝 요약 통계를 OpenAI로 보냅니다. GPS 경로와 계정 정보는 보내지 않아요.", [
      { text: "취소", style: "cancel" },
      { text: "설명 요청", onPress: generate },
    ], { cancelable: true });
  }

  if (explanation?.status === "ready") {
    const evidence = evidenceFor(explanation.featureId, current);
    const focus = missionFocusFor(explanation.featureId, current);
    return (
      <View style={{ backgroundColor: "white", borderRadius: 12, padding: 12, gap: 6 }}>
        <T bold>AI 추가 설명</T>
        {evidence && <T size={13} color={muted}>{evidence}</T>}
        <T bold>다음 러닝에서</T>
        <T>{explanation.explanation}</T>
        {focus && onApplyFocus && (
          <Btn light disabled={applying} onPress={async () => {
            setApplying(true);
            try {
              await onApplyFocus(focus);
              Alert.alert("다음 미션에 적용했어요", focus);
            } catch {
              Alert.alert("저장하지 못했어요", "잠시 후 다시 시도해 주세요.");
            } finally {
              setApplying(false);
            }
          }}>다음 미션에 적용</Btn>
        )}
      </View>
    );
  }
  if (explanation?.status === "no_features") {
    return <T color={muted}>추가로 설명할 변화가 없어요.</T>;
  }
  const limited = ["request_limit", "rate_limited"].includes(explanation?.reason);
  return (
    <View style={{ gap: 6 }}>
      {explanation && !loading && <T color={muted}>{limited ? "요청 한도에 도달했어요. 잠시 후 다시 시도해 주세요." :
        "AI 설명을 불러오지 못했어요. 기본 분석은 계속 볼 수 있어요."}</T>}
      <Btn light disabled={loading} onPress={confirmRequest}>
        {loading ? "AI 설명을 만드는 중…" : explanation ? "AI 설명 다시 요청" : "AI 추가 설명"}
      </Btn>
    </View>
  );
}
