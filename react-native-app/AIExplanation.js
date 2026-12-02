import React, { useRef, useState } from "react";
import { Alert, View } from "react-native";
import { request } from "./api";
import { Btn, T, muted } from "./ui";

export default function AIExplanation({ path, token, cached }) {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const pending = useRef(false);
  const explanation = result ?? cached;

  async function generate() {
    if (pending.current) return;
    pending.current = true;
    setLoading(true);
    try {
      const analysis = await request(path, token, undefined, "POST");
      setResult(analysis.aiExplanation ?? { status: "failed" });
    } catch (error) {
      setResult({ status: "unavailable", reason: error.status === 429 ? "request_limit" : "network_error" });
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
    return <View style={{ gap: 4 }}><T bold>AI 추가 설명</T><T>{explanation.explanation}</T></View>;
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
