import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { colors, radii } from "../theme/tokens";
import {
  formatKm,
  goalSummary,
  PaceCalculator,
  type DashboardMission,
  type RunnerData,
  type SavedMissionRun,
} from "../types/running";
import { Action, CardBox, Glyph, SectionHeading } from "./RunDesign";

export function RunningGoalCard({
  data,
  onPress,
}: {
  data: RunnerData;
  onPress: () => void;
}) {
  const goalUnlocked = data.completed >= 3;
  return (
    <TouchableOpacity
      style={styles.goalDarkCard}
      disabled={!goalUnlocked}
      onPress={onPress}
      activeOpacity={0.85}
    >
      <View style={styles.goalIconBox}>
        <Text style={styles.goalIconText}>{goalUnlocked ? "◎" : "🔒"}</Text>
      </View>
      <View style={styles.flexOne}>
        <Text style={styles.goalCaption}>나의 러닝 목표</Text>
        {goalUnlocked ? (
          <>
            <Text style={styles.goalMain}>
              {data.goal ? goalSummary(data.goal) : "목표 미설정"}
            </Text>
            <Text style={styles.goalLime}>거리 또는 페이스 목표</Text>
          </>
        ) : (
          <>
            <Text style={styles.goalMain}>초기 체력 측정 후 설정</Text>
            <Text style={styles.goalLime}>현재 {data.completed}/3회 완료</Text>
          </>
        )}
      </View>
      {goalUnlocked ? <Text style={styles.goalArrow}>›</Text> : null}
    </TouchableOpacity>
  );
}

export function SavedMissionHomeCard({
  saved,
  onResume,
}: {
  saved: SavedMissionRun;
  onResume: () => void;
}) {
  const meters = saved.run.distanceMeters;
  let targetMeters = 0;
  try {
    const parsed = JSON.parse(saved.details) as { targetDistanceMeters?: number };
    targetMeters = parsed.targetDistanceMeters ?? 0;
  } catch {
    targetMeters = 0;
  }

  const ratio =
    targetMeters > 0 ? Math.max(0, Math.min(1, meters / targetMeters)) : 0;

  return (
    <CardBox backgroundColor={colors.lime}>
      <SectionHeading kicker="오늘의 맞춤 미션" title={saved.run.title} />
      <Text style={styles.smallLabel}>지금까지 달린 거리</Text>
      {targetMeters > 0 ? (
        <>
          <Text style={styles.progressHeadline}>
            {(meters / 1000).toFixed(2)} km / {formatKm(targetMeters)} km
          </Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${ratio * 100}%` }]} />
          </View>
        </>
      ) : (
        <Text style={styles.progressHeadline}>{(meters / 1000).toFixed(2)} km</Text>
      )}
      <Action title="저장한 미션 이어 달리기" onPress={onResume} />
    </CardBox>
  );
}

export function HomeContent({
  data,
  onStartAssessment,
  onOpenRecords,
  onOpenMissions,
  onSetGoal,
  onStartFreeRun,
  savedMission,
  onResumeMission,
}: {
  data: RunnerData;
  onStartAssessment: () => void;
  onOpenRecords: () => void;
  onOpenMissions: () => void;
  onSetGoal: () => void;
  onStartFreeRun?: () => void;
  savedMission: SavedMissionRun | null;
  onResumeMission: () => void;
}) {
  const recommendation = data.missions[0];
  const progressRatio = Math.max(0, Math.min(1, data.completed / 3));
  const paceStr = PaceCalculator.formatPace(
    data.week.averagePaceSecondsPerKm,
  ).replace(" /km", "");

  return (
    <View style={styles.stackGap}>
      {data.completed >= 3 ? (
        <>
          {savedMission ? (
            <SavedMissionHomeCard saved={savedMission} onResume={onResumeMission} />
          ) : (
            <CardBox backgroundColor={colors.lime}>
              {data.achievedGoalId ? (
                <>
                  <SectionHeading
                    kicker="러닝 목표 달성"
                    title="다음 목표를 정해볼까요?"
                  />
                  <Action title="새 러닝 목표 설정" onPress={onSetGoal} />
                </>
              ) : !data.goal ? (
                <>
                  <SectionHeading
                    kicker="초기 체력 측정 완료"
                    title="어떤 목표로 달릴까요?"
                  />
                  <Text style={styles.bodyText}>
                    목표를 정하면 내 페이스에 맞는 미션을 추천해요.
                  </Text>
                  <Action title="러닝 목표 설정" onPress={onSetGoal} />
                </>
              ) : (
                <>
                  <SectionHeading
                    kicker="오늘의 맞춤 미션"
                    title="오늘은 어떻게 달려볼까요?"
                  />
                  <Action title="미션 선택하기" onPress={onOpenMissions} />
                  <Text style={styles.centerCaption}>
                    오늘 컨디션에 맞는 미션을 골라보세요.
                  </Text>
                </>
              )}
            </CardBox>
          )}

          {onStartFreeRun ? (
            <CardBox>
              <SectionHeading
                kicker="오늘의 미션 성공"
                title="조금 더 달려볼까요?"
              />
              <Action title="자율 주행 시작" onPress={onStartFreeRun} />
            </CardBox>
          ) : null}
        </>
      ) : (
        <View style={styles.limeHero}>
          <View style={styles.heroTopRow}>
            <View style={styles.heroPill}>
              <Text style={styles.heroPillText}>
                {data.completed >= 3 ? "초기 측정 완료" : "초기 체력 측정 중"}
              </Text>
            </View>
            <Text style={styles.heroCount}>{data.completed} / 3</Text>
          </View>

          <View style={styles.gapTiny}>
            <Text style={styles.heroTitle}>
              {data.completed === 0
                ? "첫 2km부터 시작해 볼까요?"
                : data.completed === 3
                  ? "오늘도 가볍게 달려요"
                  : "초기 측정을 이어가요"}
            </Text>
            <Text style={styles.heroSub}>
              {data.completed === 3
                ? "체력 측정을 완료했어요."
                : "2km 자유 주행을 세 번 마치면 맞춤 미션이 열려요."}
            </Text>
          </View>

          <View style={styles.gapSmall}>
            <View style={styles.heroBarTrack}>
              <View
                style={[styles.heroBarFill, { width: `${progressRatio * 100}%` }]}
              />
            </View>
            <View style={styles.stepRow}>
              {[1, 2, 3].map((n) => (
                <View key={n} style={styles.stepItem}>
                  <View style={styles.stepCircle}>
                    <Text style={styles.stepNum}>
                      {n <= data.completed ? "✓" : String(n)}
                    </Text>
                  </View>
                  <Text style={styles.stepLabel}>{n}회</Text>
                </View>
              ))}
            </View>
          </View>

          <TouchableOpacity
            style={styles.darkStartBtn}
            onPress={onStartAssessment}
            activeOpacity={0.85}
          >
            <View style={styles.playBadge}>
              <Text style={styles.playTriangle}>▷</Text>
            </View>
            <Text style={styles.darkStartText}>2km 자유 주행 시작</Text>
          </TouchableOpacity>

          <Text style={styles.centerCaption}>
            걷거나 쉬어도 괜찮아요. 나의 페이스 그대로 기록해요.
          </Text>
        </View>
      )}

      {data.completed >= 3 && data.goal ? (
        <RunningGoalCard data={data} onPress={onSetGoal} />
      ) : null}

      <View style={styles.weekHeaderRow}>
        <SectionHeading kicker="이번 주" title="차곡차곡 쌓인 러닝" />
        <TouchableOpacity onPress={onOpenRecords}>
          <Text style={styles.moreLink}>자세히 ›</Text>
        </TouchableOpacity>
      </View>

      <CardBox>
        <View style={styles.weekStatsRow}>
          <View style={styles.weekStatCell}>
            <Text style={styles.weekStatNum}>
              {formatKm(data.week.totalDistanceMeters)}{" "}
              <Text style={styles.weekStatUnit}>km</Text>
            </Text>
            <Text style={styles.weekStatLabel}>총 거리</Text>
          </View>
          <View style={styles.weekDivider} />
          <View style={styles.weekStatCell}>
            <Text style={styles.weekStatNum}>
              {data.week.runCount} <Text style={styles.weekStatUnit}>회</Text>
            </Text>
            <Text style={styles.weekStatLabel}>러닝 횟수</Text>
          </View>
          <View style={styles.weekDivider} />
          <View style={styles.weekStatCell}>
            <Text style={styles.weekStatNum}>
              {paceStr} <Text style={styles.weekStatUnit}>/km</Text>
            </Text>
            <Text style={styles.weekStatLabel}>평균 페이스</Text>
          </View>
        </View>
        {data.week.runCount === 0 ? (
          <Text style={styles.emptyWeekHint}>
            첫 러닝을 마치면 주간 기록이 쌓여요.
          </Text>
        ) : null}
      </CardBox>

      {data.completed < 3 ? (
        <>
          <SectionHeading kicker="맞춤 미션" title="나를 위한 다음 러닝" />
          <TouchableOpacity
            style={styles.lockedMissionRow}
            onPress={onOpenMissions}
            activeOpacity={0.85}
          >
            <View style={styles.lockedIcon}>
              <Glyph name={recommendation ? "미션" : "알림"} />
            </View>
            <View style={styles.flexOne}>
              <Text style={styles.lockedTitle}>
                {recommendation?.title ??
                  (data.completed === 3
                    ? "러닝 목표 설정하기"
                    : "아직 미션이 잠겨 있어요")}
              </Text>
              <Text style={styles.lockedDesc}>
                {recommendation?.description ??
                  (data.completed === 3
                    ? "목표를 정하면 추천 훈련을 확인할 수 있어요"
                    : "체력 측정을 완료하면 맞춤 미션이 열려요")}
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
        </>
      ) : null}
    </View>
  );
}

export function MissionContent({
  recommendation,
  onStartMission,
  completed,
}: {
  recommendation?: DashboardMission;
  onStartMission: (title: string) => void;
  completed: number;
}) {
  if (completed >= 3 && !recommendation) {
    return (
      <CardBox>
        <Text style={styles.bodyText}>현재 추천된 미션이 없어요.</Text>
      </CardBox>
    );
  }

  const remainingAssessments = Math.max(0, 3 - completed);
  const isLocked = completed < 3 && !recommendation;

  return (
    <View style={styles.stackGap}>
      <View style={styles.missionBanner}>
        {isLocked ? (
          <View style={styles.greenLockBanner}>
            <Text style={styles.greenLockIcon}>🔒</Text>
            <Text style={styles.greenLockTitle}>맞춤 미션 잠김</Text>
            <Text style={styles.greenLockSub}>
              초기 체력 측정 {remainingAssessments}회 완료 시 열려요
            </Text>
          </View>
        ) : null}

        <View style={styles.missionBadge}>
          <Text style={styles.missionBadgeText}>
            {recommendation ? "오늘의 미션" : `${remainingAssessments}회 남음`}
          </Text>
        </View>
        <Text style={styles.missionBannerTitle}>
          {recommendation?.title ?? "맞춤 미션을 준비하고 있어요"}
        </Text>
        <Text style={styles.missionBannerDesc}>
          {recommendation?.description ??
            "남은 초기 측정을 완료하면\n러닝 수준을 분석해 첫 미션을 알려드려요."}
        </Text>
        <Action
          title={
            recommendation ? "이 훈련을 미션으로 시작" : "2km 측정 시작하기"
          }
          onPress={() => onStartMission(recommendation?.title ?? "2km 자유 주행")}
        />
      </View>

      {completed < 3 ? (
        <>
          <SectionHeading kicker="미리 보기" title="이런 미션을 만나게 돼요" />
          {[
            { title: "거리 적응 러닝", desc: "편안한 페이스로 거리를 늘려요" },
            { title: "페이스 인터벌", desc: "빠르게, 천천히 리듬을 익혀요" },
            { title: "지구력 러닝", desc: "멈추지 않고 달리는 힘을 길러요" },
          ].map((item) => (
            <View key={item.title} style={styles.previewCard}>
              <Text style={styles.previewTitle}>{item.title}</Text>
              <Text style={styles.previewDesc}>{item.desc}</Text>
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}

export function ProfileContent({
  name,
  email,
  data,
  onOpenMenu,
  onLogout,
}: {
  name?: string | null;
  email?: string | null;
  data: RunnerData;
  onOpenMenu: (title: string) => void;
  onLogout: () => void;
}) {
  const totalMeters = data.history.reduce((acc, item) => acc + item.distanceMeters, 0);
  const totalSeconds = data.history.reduce((acc, item) => acc + item.movingSeconds, 0);
  const avgPace =
    totalMeters > 0 ? Math.floor((totalSeconds * 1000) / totalMeters) : null;

  return (
    <View style={styles.stackGap}>
      <View style={styles.profileTop}>
        <View style={styles.avatarBox}>
          <Glyph name="마이" />
        </View>
        <View style={styles.flexOne}>
          <Text style={styles.profileName}>{name ?? "러너"}</Text>
          <Text style={styles.profileEmail}>
            {email ?? "첫 러닝을 기다리고 있어요"}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.editPill}
          onPress={() => onOpenMenu("편집")}
        >
          <Text style={styles.editPillText}>편집</Text>
        </TouchableOpacity>
      </View>

      <RunningGoalCard data={data} onPress={() => onOpenMenu("나의 러닝 목표")} />

      <View style={styles.summaryStrip}>
        <View style={styles.summaryCell}>
          <Text style={styles.summaryNum}>{data.history.length}</Text>
          <Text style={styles.summaryCaption}>총 러닝</Text>
        </View>
        <View style={styles.vLine} />
        <View style={styles.summaryCell}>
          <Text style={styles.summaryNum}>{(totalMeters / 1000).toFixed(2)}</Text>
          <Text style={styles.summaryCaption}>누적 km</Text>
        </View>
        <View style={styles.vLine} />
        <View style={styles.summaryCell}>
          <Text style={styles.summaryNum}>
            {PaceCalculator.formatPace(avgPace)}
          </Text>
          <Text style={styles.summaryCaption}>평균 페이스</Text>
        </View>
      </View>

      <CardBox>
        {["알림 설정", "오프라인 기록 및 동기화", "앱 설정", "도움말 및 문의"].map(
          (title, idx, arr) => (
            <TouchableOpacity
              key={title}
              style={[styles.menuItem, idx < arr.length - 1 && styles.menuBorder]}
              onPress={() => onOpenMenu(title)}
            >
              <Text style={styles.menuLabel}>{title}</Text>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          ),
        )}
      </CardBox>

      <TouchableOpacity style={styles.logoutOutline} onPress={onLogout}>
        <Text style={styles.logoutOutlineText}>로그아웃</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  flexOne: { flex: 1 },
  stackGap: { gap: 12 },
  gapTiny: { gap: 3 },
  gapSmall: { gap: 7 },
  bodyText: { fontSize: 13, color: colors.ink, lineHeight: 19 },
  smallLabel: { fontSize: 12, color: colors.ink },
  centerCaption: { fontSize: 12, color: colors.ink, textAlign: "center" },
  progressHeadline: { fontSize: 19, fontWeight: "800", color: colors.ink },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: "rgba(20,35,31,0.15)",
    overflow: "hidden",
  },
  progressFill: { height: "100%", backgroundColor: colors.ink },
  limeHero: {
    backgroundColor: colors.lime,
    borderRadius: radii.card,
    padding: 18,
    gap: 12,
  },
  heroTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  heroPill: {
    backgroundColor: "rgba(20,35,31,0.07)",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  heroPillText: { fontSize: 11, fontWeight: "700", color: colors.ink },
  heroCount: { fontSize: 13, fontWeight: "700", color: colors.ink },
  heroTitle: {
    fontSize: 23,
    fontWeight: "800",
    color: colors.ink,
    letterSpacing: -0.8,
  },
  heroSub: { fontSize: 13, color: colors.ink },
  heroBarTrack: {
    height: 5,
    borderRadius: 999,
    backgroundColor: "rgba(20,35,31,0.13)",
    overflow: "hidden",
  },
  heroBarFill: { height: "100%", backgroundColor: colors.ink },
  stepRow: { flexDirection: "row", justifyContent: "space-between" },
  stepItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  stepCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(20,35,31,0.25)",
    alignItems: "center",
    justifyContent: "center",
  },
  stepNum: { fontSize: 10, fontWeight: "700", color: colors.ink },
  stepLabel: { fontSize: 11, color: colors.ink },
  darkStartBtn: {
    minHeight: 50,
    borderRadius: radii.lg,
    backgroundColor: colors.ink,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  playBadge: {
    width: 21,
    height: 21,
    borderRadius: 11,
    backgroundColor: colors.lime,
    alignItems: "center",
    justifyContent: "center",
  },
  playTriangle: { fontSize: 12, fontWeight: "700", color: colors.ink },
  darkStartText: { fontSize: 15, fontWeight: "700", color: colors.white },
  goalDarkCard: {
    backgroundColor: colors.ink,
    borderRadius: 19,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  goalIconBox: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: colors.lime,
    alignItems: "center",
    justifyContent: "center",
  },
  goalIconText: { fontSize: 16, fontWeight: "800", color: colors.ink },
  goalCaption: { fontSize: 10, color: "#cbd5e1" },
  goalMain: { fontSize: 16, fontWeight: "800", color: colors.white },
  goalLime: { fontSize: 11, fontWeight: "700", color: colors.lime },
  goalArrow: { fontSize: 19, color: colors.white },
  weekHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
  },
  moreLink: { fontSize: 12, color: colors.muted },
  weekStatsRow: { flexDirection: "row", alignItems: "center" },
  weekStatCell: { flex: 1, alignItems: "center", gap: 2 },
  weekStatNum: { fontSize: 19, fontWeight: "800", color: colors.ink },
  weekStatUnit: { fontSize: 10, fontWeight: "400", color: colors.muted },
  weekStatLabel: { fontSize: 11, color: colors.muted },
  weekDivider: { width: 1, height: 26, backgroundColor: colors.mist },
  emptyWeekHint: { fontSize: 12, color: colors.muted },
  lockedMissionRow: {
    backgroundColor: "#f0f3ef",
    borderRadius: 17,
    padding: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  lockedIcon: {
    width: 39,
    height: 39,
    borderRadius: 12,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  lockedTitle: { fontSize: 14, fontWeight: "700", color: colors.ink },
  lockedDesc: { fontSize: 12, color: colors.muted },
  chevron: { fontSize: 22, color: colors.ink },
  missionBanner: {
    backgroundColor: colors.mist,
    borderRadius: 24,
    padding: 20,
    alignItems: "center",
    gap: 12,
  },
  greenLockBanner: {
    width: "100%",
    backgroundColor: colors.lime,
    borderWidth: 1,
    borderColor: "rgba(46, 125, 50, 0.35)",
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: "center",
    gap: 3,
  },
  greenLockIcon: {
    fontSize: 16,
  },
  greenLockTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#14231f",
  },
  greenLockSub: {
    fontSize: 11,
    fontWeight: "600",
    color: "#1b5e20",
  },
  missionBadge: {
    backgroundColor: "rgba(20,35,31,0.07)",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  missionBadgeText: { fontSize: 11, fontWeight: "700", color: colors.ink },
  missionBannerTitle: { fontSize: 19, fontWeight: "800", color: colors.ink },
  missionBannerDesc: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
    textAlign: "center",
  },
  previewCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: 13,
    gap: 2,
  },
  previewTitle: { fontSize: 14, fontWeight: "700", color: colors.ink },
  previewDesc: { fontSize: 11, color: colors.muted },
  profileTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatarBox: {
    width: 52,
    height: 52,
    borderRadius: 17,
    backgroundColor: colors.lime,
    alignItems: "center",
    justifyContent: "center",
  },
  profileName: { fontSize: 19, fontWeight: "800", color: colors.ink },
  profileEmail: { fontSize: 11, color: colors.muted },
  editPill: {
    borderWidth: 1,
    borderColor: colors.borderSoft,
    borderRadius: radii.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  editPillText: { fontSize: 11, color: colors.muted },
  summaryStrip: { flexDirection: "row", alignItems: "center", paddingVertical: 4 },
  summaryCell: { flex: 1, alignItems: "center", gap: 2 },
  summaryNum: { fontSize: 18, fontWeight: "800", color: colors.ink },
  summaryCaption: { fontSize: 11, color: colors.muted },
  vLine: { width: 1, height: 35, backgroundColor: colors.borderSoft },
  menuItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    minHeight: 48,
    paddingHorizontal: 3,
  },
  menuBorder: { borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  menuLabel: { fontSize: 14, color: colors.ink },
  logoutOutline: {
    minHeight: 50,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: "rgba(158,42,43,0.3)",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
  },
  logoutOutlineText: { fontSize: 14, fontWeight: "700", color: colors.errorText },
});
