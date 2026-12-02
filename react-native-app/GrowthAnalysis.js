import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { clock, dayKey, request } from "./api";
import { Btn, Card, T, mist, muted } from "./ui";
import AIExplanation from "./AIExplanation";

const paceLabel = (value) => `${clock(Math.round(value))}/km`;
const percentLabel = (value) => `${(value * 100).toFixed(1)}%`;

function Comparison({ label, metric, format }) {
  return (
    <View style={{ borderTopWidth: 1, borderColor: "#14231f20", paddingTop: 8, gap: 3 }}>
      <T bold>{label}</T>
      <T>{metric.change == null ? "최신 러닝과 비교할 데이터가 부족해요." :
        `${format(metric.baseline)} → ${format(metric.latest)}`}</T>
      <T size={11} color={muted}>사용한 기록 {metric.usedRunCount}건</T>
    </View>
  );
}

export default function GrowthAnalysis({ token, refreshKey, onApplyFocus }) {
  const [state, setState] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setState(null);
    request("/analysis/growth", token).then(
      value => { if (active) setState({ value }); },
      () => { if (active) setState({ failed: true }); },
    );
    return () => { active = false; };
  }, [token, refreshKey, retry]);

  const growth = state?.value;
  const patterns = growth?.repeatedSpeedChanges.patterns ?? [];
  const lateImproved = growth?.lateSlowdown.change < 0 && growth.lateSlowdown.baseline > 0;
  const lateWorsened = growth?.lateSlowdown.change > 0 && growth.lateSlowdown.latest > 0;
  return (
    <Card color={mist}>
      <T size={18} bold>러닝 성장 분석</T>
      {!state ? <T color={muted}>비교 가능한 러닝을 확인하고 있어요.</T> : state.failed ? (
        <>
          <T color={muted}>성장 분석을 불러오지 못했어요.</T>
          <Btn light onPress={() => setRetry(retry + 1)}>다시 시도</Btn>
        </>
      ) : growth.status === "insufficient_data" ? (
        <T>비슷한 거리와 유형의 러닝이 2건부터 비교할 수 있어요. 현재 {growth.runIds.length}건이에요.</T>
      ) : (
        <>
          <T bold>{growth.runIds.length}건 {growth.status === "comparison" ? "비교" : "비교한 변화"} · {dayKey(growth.from)} ~ {dayKey(growth.to)}</T>
          <T size={12} color={muted}>이전 비교 기록 → 가장 최근 러닝</T>
          {lateImproved && <T>최근 러닝에서 후반 페이스 저하 폭이 줄었어요.</T>}
          {lateWorsened && <T>최근 러닝의 후반 페이스 저하 폭이 커졌어요. 다음에는 초반을 편한 페이스로 시작해 보세요.</T>}
          <Comparison label="평균 페이스" metric={growth.averagePace} format={paceLabel} />
          <Comparison label="구간별 페이스 변동" metric={growth.paceVariation} format={percentLabel} />
          <Comparison label="후반 페이스 변화" metric={growth.lateSlowdown} format={percentLabel} />
          {patterns.length > 0 && (
            <View style={{ gap: 4 }}>
              <T bold>반복된 패턴</T>
              {patterns.map(pattern => (
                <T key={pattern.type}>{pattern.type === "acceleration" ? "지속적인 급가속" : "지속적인 급감속"} · {growth.repeatedSpeedChanges.usedRunCount}건 중 {pattern.runIds.length}건</T>
              ))}
            </View>
          )}
        </>
      )}
      {growth && growth.status !== "insufficient_data" && (
        <AIExplanation key={JSON.stringify(growth)} path="/analysis/growth" token={token} analysis={growth} onApplyFocus={onApplyFocus} />
      )}
    </Card>
  );
}
