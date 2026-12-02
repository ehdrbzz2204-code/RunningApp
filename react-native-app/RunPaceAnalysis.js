import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { clock, km, pace, request } from "./api";
import { Btn, Card, T, ink, mist, muted } from "./ui";
import AIExplanation from "./AIExplanation";

const pageSize = 12;
const chartHeight = 126;
const eventStyles = {
  acceleration: { label: "빨라진 구간", color: "#006751", background: "#d9efe6" },
  deceleration: { label: "느려진 구간", color: "#974412", background: "#f9e7d6" },
};

function sampleSpm(sample) {
  return sample?.measuredMilliseconds > 0 ? Math.round(sample.steps * 60_000 / sample.measuredMilliseconds) : null;
}

function SegmentChart({ segments, events = [], cadence = false }) {
  const [width, setWidth] = useState(0);
  const points = segments.flatMap((segment) => {
    const length = segment.endDistanceMeters - segment.startDistanceMeters;
    const value = cadence ? segment.cadenceSpm ?? sampleSpm(segment.cadence) : segment.movingSeconds * 1000 / length;
    return segment.valid && Number.isFinite(value) && value > 0
      ? [{ start: segment.startDistanceMeters, end: segment.endDistanceMeters, value }] : [];
  });
  if (!points.length) return <T color={muted}>그래프에 표시할 유효 구간이 없어요.</T>;

  const values = points.map(point => point.value);
  const interval = cadence ? 5 : 30;
  const lower = Math.floor(Math.min(...values) / interval) * interval;
  const upper = Math.max(lower + interval * 2, Math.ceil(Math.max(...values) / interval) * interval);
  const labels = cadence ? [upper, Math.round((lower + upper) / 2), lower] : [lower, Math.round((lower + upper) / 2), upper];
  const distance = segments.at(-1).endDistanceMeters;
  const positioned = points.map(point => ({
    ...point,
    x: (point.start + point.end) / 2 / distance * width,
    y: (cadence ? upper - point.value : point.value - lower) / (upper - lower) * chartHeight,
  }));

  return (
    <View accessible accessibilityLabel={cadence ? "구간 케이던스 그래프. 가로축은 거리, 세로축은 분당 걸음 수예요." :
      "구간 페이스 그래프. 가로축은 거리, 위쪽일수록 빠른 페이스예요. 정확한 수치는 표 보기에서 확인할 수 있어요."}>
      <T size={11} color={muted}>{cadence ? "케이던스 (걸음/분)" : "페이스 (/km) · 위로 갈수록 빠름"}</T>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 }}>
        <View style={{ justifyContent: "space-between", height: chartHeight + 16, width: 34 }}>
          {labels.map(label => <T key={label} size={11} color={muted}>{cadence ? label : clock(label)}</T>)}
        </View>
        <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)} style={{ flex: 1, height: chartHeight }}>
          {width > 0 && events.map(event => (
            <View key={event.id} style={{ position: "absolute", top: 0, bottom: 0,
              left: event.startDistanceMeters / distance * width,
              width: (event.endDistanceMeters - event.startDistanceMeters) / distance * width,
              backgroundColor: eventStyles[event.type].background }} />
          ))}
          {[0, chartHeight / 2, chartHeight].map(top => (
            <View key={top} style={{ position: "absolute", left: 0, right: 0, top, height: 1, backgroundColor: "#14231f26" }} />
          ))}
          {width > 0 && positioned.map((point, index) => {
            const previous = positioned[index - 1];
            if (previous?.end !== point.start) {
              return <View key={point.start} style={{ position: "absolute", left: point.x - 2, top: point.y - 2,
                width: 4, height: 4, borderRadius: 2, backgroundColor: ink }} />;
            }
            const dx = point.x - previous.x;
            const dy = point.y - previous.y;
            const length = Math.hypot(dx, dy);
            const event = events.find(item => item.startDistanceMeters <= point.start && item.endDistanceMeters >= point.end);
            return <View key={point.start} style={{ position: "absolute", backgroundColor: event ? eventStyles[event.type].color : ink, height: 3,
              width: length, left: (previous.x + point.x - length) / 2, top: (previous.y + point.y) / 2 - 1.5,
              transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }] }} />;
          })}
        </View>
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginLeft: 42 }}>
        <T size={11} color={muted}>0 km</T>
        <T size={11} color={muted}>{km(distance / 2)} km</T>
        <T size={11} color={muted}>{km(distance)} km</T>
      </View>
    </View>
  );
}

function PaceRow({ segment, speedChanges }) {
  const event = speedChanges?.find(({ startDistanceMeters, endDistanceMeters }) =>
    startDistanceMeters <= segment.startDistanceMeters && endDistanceMeters >= segment.endDistanceMeters);
  const note = !segment.valid ? "불완전" : event?.type === "acceleration" ? "급가속" :
    event?.type === "deceleration" ? "급감속" : "—";
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <T size={12} style={{ flex: 1 }}>{km(segment.startDistanceMeters)}–{km(segment.endDistanceMeters)}</T>
      <T size={12} style={{ width: 75 }}>{segment.valid ? pace(segment.endDistanceMeters - segment.startDistanceMeters, segment.movingSeconds) : "—"}</T>
      <T size={12} bold={Boolean(event)} color={event ? undefined : muted} style={{ width: 54 }}>{note}</T>
    </View>
  );
}

export default function RunPaceAnalysis({ runId, token, localSegments, localCadence, pending = false, onApplyFocus }) {
  const [analysis, setAnalysis] = useState(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const [showTable, setShowTable] = useState(false);
  const [showCadence, setShowCadence] = useState(false);
  const canLoad = Boolean(runId && token && !pending);

  useEffect(() => {
    if (!canLoad) return;
    let active = true;
    setFailed(false);
    request(`/runs/${encodeURIComponent(runId)}/analysis`, token).then(
      (data) => { if (active) setAnalysis(data); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [canLoad, runId, token, retry]);

  const segments = analysis?.segments?.length ? analysis.segments : localSegments ?? [];
  const averageCadence = analysis?.cadenceSpm ?? sampleSpm(localCadence);
  const cadenceComparison = analysis?.cadenceComparison;
  const slowedWithCadenceDrop = cadenceComparison &&
    cadenceComparison.late.paceSecondsPerKm > cadenceComparison.early.paceSecondsPerKm &&
    cadenceComparison.late.cadenceSpm < cadenceComparison.early.cadenceSpm;
  const hasCadenceSegments = segments.some(segment => segment.cadenceSpm != null || segment.cadence);
  const changes = analysis?.speedChanges ?? [];
  const highlights = Object.keys(eventStyles).flatMap(type => {
    const strongest = changes.filter(event => event.type === type)
      .reduce((best, event) => !best || Math.abs(event.changeRatio) > Math.abs(best.changeRatio) ? event : best, null);
    return strongest ? [strongest] : [];
  }).sort((a, b) => a.startDistanceMeters - b.startDistanceMeters);
  const late = analysis?.latePace;
  const lateDifference = late ? Math.round(late.latePaceSecondsPerKm - late.earlyPaceSecondsPerKm) : 0;
  const halfway = (segments.at(-1)?.endDistanceMeters ?? 0) / 2;
  const earlySurge = late?.slowedDown && changes.find(event => event.type === "acceleration" &&
    event.endDistanceMeters <= halfway && 1000 / event.averageSpeedMetersPerSecond < late.earlyPaceSecondsPerKm);
  let feedback;
  if (earlySurge) {
    feedback = {
      title: "초중반 오버페이스 가능성",
      detail: `${km(earlySurge.startDistanceMeters)}–${km(earlySurge.endDistanceMeters)}km에서 속도를 높인 뒤, 후반 페이스는 초반보다 ${lateDifference}초/km 느려졌어요.`,
      action: "다음에는 초중반 페이스를 일정하게 유지하고, 후반에 여유가 있으면 속도를 높여 보세요.",
    };
  } else if (late?.slowedDown) {
    feedback = {
      title: "후반 페이스 저하",
      detail: `후반에 초반보다 ${lateDifference}초/km 느려졌어요.`,
      action: "다음에는 초반 페이스를 한층 편하게 잡고 끝까지 유지해 보세요.",
    };
  } else if (changes.length >= 3 && highlights.length === 2) {
    feedback = {
      title: "페이스 변화가 잦았어요",
      detail: `속도를 크게 높이거나 낮춘 구간이 ${changes.length}번 있었어요.`,
      action: "일정한 페이스가 목표라면 다음에는 속도를 조금씩 조절해 보세요.",
    };
  }
  return (
    <Card color={mist}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}><Btn light={showCadence} onPress={() => setShowCadence(false)}>구간 페이스</Btn></View>
        <View style={{ flex: 1 }}><Btn light={!showCadence} onPress={() => setShowCadence(true)}>케이던스</Btn></View>
      </View>
      {showCadence ? (
        <>
          {averageCadence != null ? <T size={17} bold>측정 구간 평균 {averageCadence}걸음/분</T> :
            <T color={muted}>이 러닝에 저장된 케이던스 측정값이 없어요.</T>}
          {cadenceComparison ? (
            <View style={{ backgroundColor: "white", borderRadius: 12, padding: 12, gap: 4 }}>
              <T bold>{slowedWithCadenceDrop ? "후반에 속도와 케이던스가 함께 낮아졌어요" : "초반과 후반 비교"}</T>
              <T>케이던스 {cadenceComparison.early.cadenceSpm} → {cadenceComparison.late.cadenceSpm}걸음/분</T>
              <T>같은 구간의 페이스 {clock(cadenceComparison.early.paceSecondsPerKm)}/km → {clock(cadenceComparison.late.paceSecondsPerKm)}/km</T>
              <T size={12} color={muted}>거리 {km(cadenceComparison.early.startDistanceMeters)}–{km(cadenceComparison.early.endDistanceMeters)}km와 {km(cadenceComparison.late.startDistanceMeters)}–{km(cadenceComparison.late.endDistanceMeters)}km의 실측 구간을 비교했어요.</T>
            </View>
          ) : averageCadence != null && <T color={muted}>초반과 후반을 비교할 구간 측정값이 부족해요.</T>}
          {hasCadenceSegments && <SegmentChart segments={segments} cadence />}
        </>
      ) : <>
      {feedback ? (
        <View style={{ backgroundColor: "white", borderRadius: 12, padding: 12, gap: 4 }}>
          <T bold>{feedback.title}</T>
          <T>{feedback.detail}</T>
          <T size={13} color={muted}>{feedback.action}</T>
        </View>
      ) : late && (
        <T>
          초반 {clock(Math.round(late.earlyPaceSecondsPerKm))}/km → 후반 {clock(Math.round(late.latePaceSecondsPerKm))}/km
        </T>
      )}
      {highlights.map(event => {
        const style = eventStyles[event.type];
        const before = clock(Math.round(1000 / event.baselineSpeedMetersPerSecond));
        const after = clock(Math.round(1000 / event.averageSpeedMetersPerSecond));
        return (
          <View key={event.id} style={{ backgroundColor: style.background, borderRadius: 12, padding: 10, gap: 2 }}>
            <T bold color={style.color}>{style.label} · {km(event.startDistanceMeters)}–{km(event.endDistanceMeters)} km</T>
            <T size={13}>이전 {before}/km → 이 구간 {after}/km</T>
          </View>
        );
      })}
      {segments.length > 0 && !showTable && <SegmentChart segments={segments} events={highlights} />}
      {segments.length > 0 && (
        <Btn light onPress={() => setShowTable(!showTable)}>{showTable ? "그래프 보기" : "표 보기"}</Btn>
      )}
      {segments.length > 0 && showTable ? (
        <>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <T bold size={12} style={{ flex: 1 }}>구간 (km)</T>
            <T bold size={12} style={{ width: 75 }}>페이스</T>
            <T bold size={12} style={{ width: 54 }}>변화</T>
          </View>
          {segments.slice(0, visibleCount).map((segment) => (
            <PaceRow key={segment.startDistanceMeters} segment={segment} speedChanges={analysis?.speedChanges} />
          ))}
          {visibleCount < segments.length && (
            <Btn light onPress={() => setVisibleCount(visibleCount + pageSize)}>구간 더 보기</Btn>
          )}
        </>
      ) : analysis && segments.length === 0 && <T color={muted}>이 러닝에는 저장된 구간 데이터가 없어요.</T>}
      {analysis && segments.length > 0 && !late && (
        <T color={muted}>초반과 후반을 비교할 유효 구간이 부족해요.</T>
      )}
      </>}
      {pending ? <T color={muted}>서버 분석은 구간 전송이 끝나면 표시돼요.</T> : failed ? (
        <>
          <T color={muted}>구간 분석을 불러오지 못했어요.</T>
          <Btn light onPress={() => setRetry(retry + 1)}>다시 시도</Btn>
        </>
      ) : canLoad && !analysis && <T color={muted}>구간 분석을 불러오는 중이에요.</T>}
      {canLoad && !showCadence && analysis?.status === "ready" && (changes.length > 0 || late?.slowedDown) && (
        <AIExplanation key={runId} path={`/runs/${encodeURIComponent(runId)}/analysis`} token={token} analysis={analysis} onApplyFocus={onApplyFocus} />
      )}
    </Card>
  );
}
