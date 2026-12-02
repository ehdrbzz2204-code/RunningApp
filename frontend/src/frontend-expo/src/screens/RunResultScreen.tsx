import React from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { CardBox, Action, SectionHeading, Stats } from "../components/RunDesign";
import { colors, radii } from "../theme/tokens";
import {
  formatKm,
  PaceCalculator,
  type RunnerData,
  type RunRecordItem,
} from "../types/running";

const ASSESSMENT_MIN_DISTANCE_METERS = 2000;

interface RunResultScreenProps {
  run: RunRecordItem;
  data: RunnerData | null;
  pending: boolean;
  error: string | null;
  onRetry: () => void;
  onClose: () => void;
  onStartFreeRun: () => void;
  onOpenGoalSetting: () => void;
}

function formatDurationClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function RunResultScreen({
  run,
  data,
  pending,
  error,
  onRetry,
  onClose,
  onStartFreeRun,
  onOpenGoalSetting,
}: RunResultScreenProps) {
  const synced = data?.history.find((item) => item.clientRunId === run.clientRunId) ?? null;
  const meters = run.distanceMeters;
  const seconds = run.movingSeconds;
  const paceSecPerKm =
    meters > 0
      ? Math.round((seconds * 1000) / meters)
      : run.averagePaceSecondsPerKm ?? null;
  const type = run.type ?? "free";

  const missionResult =
    synced?.missionResult && typeof synced.missionResult === "object"
      ? synced.missionResult
      : null;

  const outcome =
    typeof missionResult?.outcome === "string" ? missionResult.outcome : null;
  const failReason =
    typeof missionResult?.failReason === "string" ? missionResult.failReason : null;
  const goalAchieved = missionResult?.goalAchieved === true;

  const feedbackObj =
    missionResult?.feedback && typeof missionResult.feedback === "object"
      ? (missionResult.feedback as Record<string, unknown>)
      : null;

  const feedbackTitle =
    typeof feedbackObj?.title === "string" && feedbackObj.title.trim().length > 0
      ? feedbackObj.title
      : outcome === "success"
        ? "미션 성공"
        : outcome === "failed"
          ? "미션 미달성"
          : "미션 결과";

  const feedbackMessage =
    typeof feedbackObj?.message === "string" && feedbackObj.message.trim().length > 0
      ? feedbackObj.message
      : null;

  const nextHint =
    typeof feedbackObj?.nextHint === "string" && feedbackObj.nextHint.trim().length > 0
      ? feedbackObj.nextHint
      : null;

  const failReasonText =
    failReason === "distance_short"
      ? "목표 거리 기준을 채우지 못했어요."
      : failReason === "pace_too_slow"
        ? "목표 페이스 기준을 충족하지 못했어요."
        : failReason === "both"
          ? "거리와 페이스 기준을 모두 충족하지 못했어요."
          : null;

  const canContinueFreeRun =
    (type === "mission" && outcome === "success") ||
    (type === "assessment" && meters >= ASSESSMENT_MIN_DISTANCE_METERS);

  const kicker =
    type === "mission"
      ? "미션 주행"
      : type === "assessment"
        ? "초기 체력 측정"
        : "자유 주행";

  const syncStatusText =
    synced != null
      ? "서버 저장 완료"
      : pending
        ? "기기에 저장됨 · 서버 전송 대기"
        : "기기에 저장됨 · 서버 결과 확인 중";

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <SectionHeading kicker={kicker} title="러닝을 마쳤어요" />

      <CardBox backgroundColor={colors.mist}>
        <Text style={styles.caption}>달린 거리</Text>
        <Text style={styles.heroDistance}>{formatKm(meters)} km</Text>
        <Stats
          items={[
            { value: formatDurationClock(seconds), name: "러닝 시간" },
            { value: PaceCalculator.formatPace(paceSecPerKm), name: "평균 페이스" },
          ]}
        />
      </CardBox>

      {type === "assessment" ? (
        <CardBox>
          <Text style={styles.cardTitle}>초기 측정 결과</Text>
          <Text style={styles.bodyText}>
            {meters < ASSESSMENT_MIN_DISTANCE_METERS
              ? "2km 미만으로 종료해 기록만 저장했어요."
              : "2km 완주 조건을 충족했어요."}
          </Text>
          {synced != null && data != null ? (
            <>
              <Text style={styles.bodyText}>완료한 초기 측정  {data.completed} / 3회</Text>
              {typeof (data as RunnerData & { baseline?: number | null }).baseline ===
              "number" ? (
                <Text style={styles.strongLine}>
                  기준 페이스{" "}
                  {PaceCalculator.formatPace(
                    (data as RunnerData & { baseline?: number | null }).baseline,
                  )}
                </Text>
              ) : null}
            </>
          ) : null}
        </CardBox>
      ) : null}

      {type === "mission" ? (
        <CardBox>
          <Text style={styles.cardTitle}>미션 결과</Text>
          {missionResult != null ? (
            <View style={styles.feedbackStack}>
              <Text style={styles.feedbackTitle}>{feedbackTitle}</Text>
              {feedbackMessage ? (
                <Text style={styles.bodyText}>{feedbackMessage}</Text>
              ) : null}
              {failReasonText ? (
                <Text style={styles.failLine}>미달성 사유 · {failReasonText}</Text>
              ) : null}
              {nextHint ? (
                <View style={styles.hintBox}>
                  <Text style={styles.hintLabel}>다음 훈련</Text>
                  <Text style={styles.bodyText}>{nextHint}</Text>
                </View>
              ) : null}
            </View>
          ) : (
            <Text style={styles.bodyText}>서버 확인 후 결과가 표시돼요.</Text>
          )}
        </CardBox>
      ) : null}

      <Text style={styles.syncStatus}>{syncStatusText}</Text>

      {error != null && synced == null ? (
        <View style={styles.errorRow}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity onPress={onRetry}>
            <Text style={styles.retryText}>다시 시도</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {canContinueFreeRun ? (
        <View style={styles.actionsStack}>
          {data?.achievedGoalId != null && goalAchieved ? (
            <Action
              title="새 러닝 목표 설정"
              onPress={() => {
                onClose();
                onOpenGoalSetting();
              }}
            />
          ) : null}
          <Action title="자율 주행 이어 달리기" onPress={onStartFreeRun} />
          <TouchableOpacity style={styles.confirmTextBtn} onPress={onClose}>
            <Text style={styles.confirmText}>확인</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <Action title="확인" onPress={onClose} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  content: {
    padding: 20,
    gap: 18,
    paddingBottom: 32,
  },
  caption: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "600",
  },
  heroDistance: {
    fontSize: 32,
    fontWeight: "800",
    color: colors.ink,
    letterSpacing: -0.6,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.ink,
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.ink,
  },
  strongLine: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.ink,
  },
  feedbackStack: {
    gap: 8,
  },
  feedbackTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: colors.ink,
  },
  failLine: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.errorText,
  },
  hintBox: {
    marginTop: 4,
    gap: 2,
  },
  hintLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.muted,
  },
  syncStatus: {
    fontSize: 13,
    color: colors.muted,
  },
  errorRow: {
    backgroundColor: colors.errorBg,
    borderRadius: radii.md,
    padding: 12,
    gap: 8,
  },
  errorText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.errorText,
  },
  retryText: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.ink,
  },
  actionsStack: {
    gap: 10,
  },
  confirmTextBtn: {
    paddingVertical: 10,
    alignItems: "center",
  },
  confirmText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.muted,
  },
});
