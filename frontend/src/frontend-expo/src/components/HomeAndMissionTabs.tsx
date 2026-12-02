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

function formatShortPace(secondsPerKm?: number | null): string | null {
  if (
    typeof secondsPerKm !== "number" ||
    !Number.isFinite(secondsPerKm) ||
    secondsPerKm <= 0
  ) {
    return null;
  }
  return `${PaceCalculator.formatPace(secondsPerKm).replace(" /km", "")}/km`;
}

export function RunningGoalCard({
  data,
  onPress,
  readOnly = false,
}: {
  data: RunnerData;
  onPress: () => void;
  readOnly?: boolean;
}) {
  const goalUnlocked = data.completed >= 3;
  const interactive = goalUnlocked && !readOnly;
  return (
    <TouchableOpacity
      style={styles.goalDarkCard}
      disabled={!interactive}
      onPress={onPress}
      activeOpacity={0.85}
    >
      <View style={styles.goalIconBox}>
        <Text style={styles.goalIconText}>{goalUnlocked ? "◎" : "🔒"}</Text>
      </View>
      <View style={styles.flexOne}>
        <Text style={styles.goalCaption}>
          {readOnly ? "최종 러닝 목표" : "나의 러닝 목표"}
        </Text>
        {goalUnlocked ? (
          <>
            <Text style={styles.goalMain}>
              {data.goal ? goalSummary(data.goal) : "목표 미설정"}
            </Text>
            <Text style={styles.goalLime}>
              {readOnly ? "현재 설정된 목표" : "거리 또는 페이스 목표"}
            </Text>
          </>
        ) : (
          <>
            <Text style={styles.goalMain}>초기 체력 측정 후 설정</Text>
            <Text style={styles.goalLime}>현재 {data.completed}/3회 완료</Text>
          </>
        )}
      </View>
      {interactive ? <Text style={styles.goalArrow}>›</Text> : null}
    </TouchableOpacity>
  );
}

export function SavedMissionHomeCard({
  saved,
  onResume,
  onStartFreeRun,
}: {
  saved: SavedMissionRun;
  onResume: () => void;
  onStartFreeRun?: () => void;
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
      {onStartFreeRun ? (
        <View style={styles.dualBtnRow}>
          <View style={styles.flexOne}>
            <Action title="미션 수행하기" onPress={onResume} />
          </View>
          <View style={styles.flexOne}>
            <Action title="그냥 달리기" onPress={onStartFreeRun} />
          </View>
        </View>
      ) : (
        <Action title="미션 수행하기" onPress={onResume} />
      )}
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
  const miniMissions = data.missions.slice(0, 2);
  const progressRatio = Math.max(0, Math.min(1, data.completed / 3));
  const paceStr = PaceCalculator.formatPace(
    data.week.averagePaceSecondsPerKm,
  ).replace(" /km", "");

  const weekComment =
    data.week.runCount === 0
      ? "이번 주 첫 러닝을 시작해 보세요."
      : data.week.runCount >= 3
        ? "이번 주 러닝 리듬을 아주 잘 이어가고 있어요."
        : "페이스 리듬을 잘 유지하고 있어요.";

  return (
    <View style={styles.stackGap}>
      {data.completed >= 3 ? (
        savedMission ? (
          <SavedMissionHomeCard
            saved={savedMission}
            onResume={onResumeMission}
            onStartFreeRun={onStartFreeRun}
          />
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
                {miniMissions.length > 0 ? (
                  <View style={styles.miniMissionList}>
                    {miniMissions.map((item, idx) => {
                      const distText =
                        typeof item.targetDistanceMeters === "number"
                          ? `${formatKm(item.targetDistanceMeters)} km`
                          : null;
                      const paceText = formatShortPace(
                        item.recommendedPaceSecondsPerKm,
                      );
                      const metaText = [distText, paceText]
                        .filter(Boolean)
                        .join(" · ");
                      const tagLabel =
                        item.type === "tempo" || item.type === "goal_pace"
                          ? "페이스"
                          : idx === 0
                            ? "장거리"
                            : "추천";

                      return (
                        <View
                          key={item.id ?? `${item.title}-${idx}`}
                          style={styles.miniMissionItem}
                        >
                          <View style={styles.miniMissionTop}>
                            <Text style={styles.miniMissionTag}>{tagLabel}</Text>
                            {metaText ? (
                              <Text style={styles.miniMissionMeta}>{metaText}</Text>
                            ) : null}
                          </View>
                          <Text style={styles.miniMissionTitle} numberOfLines={1}>
                            {item.title}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ) : null}
                <Action title="미션 선택하기" onPress={onOpenMissions} />
                <Text style={styles.centerCaption}>
                  오늘 컨디션에 맞는 미션을 골라보세요.
                </Text>
              </>
            )}
          </CardBox>
        )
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
        <Text style={styles.emptyWeekHint}>{weekComment}</Text>
      </CardBox>

      {data.completed >= 3 && data.goal ? (
        <CardBox>
          <SectionHeading kicker="최종 러닝 목표" title={goalSummary(data.goal)} />
        </CardBox>
      ) : null}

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
  goal,
  achievedGoalId,
}: {
  recommendation?: DashboardMission;
  onStartMission: (title: string) => void;
  completed: number;
  goal?: RunnerData["goal"];
  achievedGoalId?: string | null;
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

  const minPaceText = formatShortPace(recommendation?.minPaceSecondsPerKm);
  const maxPaceText = formatShortPace(recommendation?.maxPaceSecondsPerKm);
  const paceRangeText =
    minPaceText && maxPaceText ? `${minPaceText} ~ ${maxPaceText}` : null;

  const tipText =
    recommendation?.type === "tempo" || recommendation?.type === "goal_pace"
      ? "처음 5분은 가볍게 워밍업한 뒤 숨이 살짝 차는 페이스 구간을 일정하게 유지해 보세요."
      : recommendation?.type === "easy"
        ? "옆 사람과 짧은 문장을 나눌 수 있을 만큼 여유로운 페이스로 끝까지 리듬을 지켜보세요."
        : "초반 1km는 무리하지 않고 몸을 풀면서 목표 거리와 페이스 감각을 익혀 보세요.";

  const goalStatusLine = achievedGoalId
    ? "현재 목표를 달성했어요. 새 목표를 설정하면 다음 도전 미션이 이어져요."
    : goal
      ? `최종 목표(${goalSummary(goal)}) 진행 중 · 같은 쪽 미션 성공으로 목표 도전에 가까워져요.`
      : "초기 측정 완료 후 목표를 설정하면 맞춤 미션과 목표 도전이 열려요.";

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

      {recommendation ? (
        <>
          <View style={styles.specChipsRow}>
            {typeof recommendation.targetDistanceMeters === "number" ? (
              <View style={styles.specChip}>
                <Text style={styles.specChipLabel}>목표 거리</Text>
                <Text style={styles.specChipValue}>
                  {formatKm(recommendation.targetDistanceMeters)} km
                </Text>
              </View>
            ) : null}

            {typeof recommendation.recommendedPaceSecondsPerKm === "number" ? (
              <View style={styles.specChip}>
                <Text style={styles.specChipLabel}>권장 페이스</Text>
                <Text style={styles.specChipValue}>
                  {PaceCalculator.formatPace(
                    recommendation.recommendedPaceSecondsPerKm,
                  )}
                </Text>
              </View>
            ) : null}

            {paceRangeText ? (
              <View style={styles.specChip}>
                <Text style={styles.specChipLabel}>허용 구간</Text>
                <Text style={styles.specChipValue}>{paceRangeText}</Text>
              </View>
            ) : null}
          </View>

          <Text style={styles.ruleHintText}>
            GPS 오차 2% 허용 · 90% 이상 달리면 같은 거리 재도전, 같은 쪽 2회 연속 미달성 시 회복 러닝 전환
          </Text>

          <CardBox>
            <SectionHeading kicker="목표 진행 상황" title={goalStatusLine} />
          </CardBox>

          <CardBox>
            <SectionHeading kicker="러닝 팁" title="이렇게 달려보세요" />
            <Text style={styles.bodyText}>{tipText}</Text>
          </CardBox>
        </>
      ) : null}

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
  dualBtnRow: { flexDirection: "row", gap: 8, alignItems: "center" },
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
  miniMissionList: {
    gap: 6,
  },
  miniMissionItem: {
    backgroundColor: "rgba(20,35,31,0.06)",
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
    gap: 2,
  },
  miniMissionTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  miniMissionTag: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.ink,
  },
  miniMissionMeta: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
  },
  miniMissionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.ink,
  },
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
  emptyWeekHint: { fontSize: 12, color: colors.muted, marginTop: 6 },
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
  specChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  specChip: {
    flexGrow: 1,
    minWidth: "30%",
    backgroundColor: colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    paddingVertical: 11,
    paddingHorizontal: 12,
    gap: 3,
  },
  specChipLabel: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
  },
  specChipValue: {
    fontSize: 14,
    color: colors.ink,
    fontWeight: "800",
  },
  ruleHintText: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.muted,
    paddingHorizontal: 2,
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
