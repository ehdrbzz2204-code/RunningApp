import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import type { SavedSession } from "../api/authApi";
import { createEmptyRunnerData, RunnerApiClient } from "../api/runnerApi";
import { GoalDialog } from "../components/GoalDialog";
import {
  HomeContent,
  MissionContent,
  ProfileContent,
} from "../components/HomeAndMissionTabs";
import { RecordsContent } from "../components/RecordsContent";
import { MissionCheckpointStore } from "../storage/missionCheckpointStore";
import { RunOutboxStore } from "../storage/runOutboxStore";
import { colors, radii } from "../theme/tokens";
import {
  LocationTracker,
  type LocationTrackerSnapshot,
} from "../tracking/locationTracker";
import {
  createClientRunId,
  createInitialTrackingState,
  PaceCalculator,
  type RunnerData,
  type RunRecordItem,
  type RunTrackingState,
  type SavedMissionRun,
} from "../types/running";
import { EndRunDialog, MeasurementScreen } from "./MeasurementScreen";
import { RunResultScreen } from "./RunResultScreen";

type TabKey = "홈" | "미션" | "기록" | "마이";

interface RunningHomeScreenProps {
  session: SavedSession | null;
  onLogout: () => void;
}

const runnerApi = new RunnerApiClient("http://10.0.2.2:3000");

export function RunningHomeScreen({ session, onLogout }: RunningHomeScreenProps) {
  const [tab, setTab] = useState<TabKey>("홈");
  const [data, setData] = useState<RunnerData>(() => createEmptyRunnerData());
  const [savedMission, setSavedMission] = useState<SavedMissionRun | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [endDialogOpen, setEndDialogOpen] = useState(false);
  const [goalDialogOpen, setGoalDialogOpen] = useState(false);
  const [infoDialogTitle, setInfoDialogTitle] = useState<string | null>(null);
  const [activeMissionId, setActiveMissionId] = useState<string | null>(null);
  const [activeMissionDetails, setActiveMissionDetails] = useState<string>("{}");

  const [finishedRun, setFinishedRun] = useState<RunRecordItem | null>(null);
  const [finishedRunTitle, setFinishedRunTitle] = useState<string>("2km 자유 주행");
  const [resultPending, setResultPending] = useState(false);
  const [resultError, setResultError] = useState<string | null>(null);

  const [tracking, setTracking] = useState<RunTrackingState>(() =>
    createInitialTrackingState("2km 자유 주행"),
  );

  const runStartMsRef = useRef<number>(0);
  const baseElapsedRef = useRef<number>(0);
  const trackerRef = useRef<LocationTracker | null>(null);

  if (!trackerRef.current) {
    trackerRef.current = new LocationTracker(
      (snap: LocationTrackerSnapshot) => {
        setTracking((prev) => {
          const avgPaceSecPerKm = PaceCalculator.computeAvgPaceSecPerKm(
            snap.distanceMeters,
            prev.elapsedMs,
          );
          return {
            ...prev,
            distanceMeters: snap.distanceMeters,
            points: snap.points,
            currentPaceSecPerKm: prev.isPaused
              ? null
              : snap.currentPaceSecPerKm,
            avgPaceSecPerKm,
          };
        });
      },
    );
  }

  const userKey = session?.userId ?? "guest";

  const checkpointStore = useMemo(
    () => new MissionCheckpointStore(userKey),
    [userKey],
  );

  const outboxStore = useMemo(() => new RunOutboxStore(), []);

  const flushOutbox = useCallback(async () => {
    if (!session?.accessToken) return;
    const queued = await outboxStore.load(userKey);
    if (queued.length === 0) return;

    const sorted = [...queued].sort((a, b) =>
      (a.record.finishedAt ?? a.queuedAt).localeCompare(
        b.record.finishedAt ?? b.queuedAt,
      ),
    );

    for (const item of sorted) {
      try {
        const runType =
          item.record.type === "mission" ||
          item.record.type === "assessment" ||
          item.record.type === "free"
            ? item.record.type
            : "free";
        await runnerApi.submitRun(session.accessToken, {
          clientRunId: item.record.clientRunId,
          distanceMeters: item.record.distanceMeters,
          movingSeconds: item.record.movingSeconds,
          finishedAt: item.record.finishedAt ?? item.queuedAt,
          type: runType,
          missionId:
            runType === "mission"
              ? (item.record as { missionId?: string | null }).missionId ?? null
              : null,
        });
        await outboxStore.remove(userKey, item.record.clientRunId);
      } catch (err) {
        if (err instanceof Error && err.message.includes("세션이 만료")) {
          break;
        }
      }
    }
  }, [session?.accessToken, outboxStore, userKey]);

  const refreshDashboard = useCallback(async () => {
    if (!session?.accessToken) return;
    try {
      await flushOutbox();
      const next = await runnerApi.fetchDashboard(session.accessToken);
      setData(next);
      setResultError(null);
    } catch (e) {
      setResultError(
        e instanceof Error ? e.message : "서버 데이터를 불러오지 못했어요.",
      );
    }
  }, [session?.accessToken, flushOutbox]);

  useEffect(() => {
    void refreshDashboard();
    void checkpointStore.load().then((cp) => {
      if (cp) setSavedMission(cp);
    });
  }, [refreshDashboard, checkpointStore]);

  useEffect(() => {
    return () => {
      void trackerRef.current?.stopUpdates();
    };
  }, []);

  useEffect(() => {
    if (!measuring || !tracking.isActive || tracking.isPaused) return;
    const timer = setInterval(() => {
      const now = Date.now();
      const elapsedMs =
        baseElapsedRef.current + Math.max(0, now - runStartMsRef.current);
      const avgPaceSecPerKm = PaceCalculator.computeAvgPaceSecPerKm(
        tracking.distanceMeters,
        elapsedMs,
      );
      setTracking((prev) => ({
        ...prev,
        elapsedMs,
        avgPaceSecPerKm,
        currentPaceSecPerKm: prev.isPaused ? null : prev.currentPaceSecPerKm,
      }));
    }, 250);
    return () => clearInterval(timer);
  }, [measuring, tracking.isActive, tracking.isPaused, tracking.distanceMeters]);

  const openRunSession = async (
    title: string,
    missionId: string | null = null,
    details = "{}",
    existingState?: RunTrackingState,
  ) => {
    let resolvedMissionId = missionId;
    let resolvedDetails = details;

    if (missionId && !existingState && session?.accessToken) {
      try {
        const started = await runnerApi.startMission(
          session.accessToken,
          missionId,
        );
        if (started?.id) {
          resolvedMissionId = started.id;
        }
        resolvedDetails = JSON.stringify(started ?? JSON.parse(details || "{}"));
      } catch (e) {
        Alert.alert(
          "미션 시작 안내",
          e instanceof Error ? e.message : "미션을 시작하지 못했어요.",
        );
        return;
      }
    }

    const now = Date.now();
    const state = existingState ?? {
      ...createInitialTrackingState(title, createClientRunId()),
      isActive: true,
      isPaused: false,
    };
    baseElapsedRef.current = state.elapsedMs;
    runStartMsRef.current = now;
    setFinishedRun(null);
    setResultPending(false);
    setResultError(null);
    setActiveMissionId(resolvedMissionId);
    setActiveMissionDetails(resolvedDetails);
    setTracking({
      ...state,
      isActive: true,
      isPaused: false,
    });
    setEndDialogOpen(false);
    setMeasuring(true);

    trackerRef.current?.reset(state.distanceMeters, state.points);
    const perm = await trackerRef.current?.requestAndStart();
    if (perm && !perm.granted && perm.message) {
      Alert.alert("위치 권한 안내", perm.message);
    }
  };

  const handleTogglePause = () => {
    const now = Date.now();
    if (tracking.isPaused) {
      runStartMsRef.current = now;
      trackerRef.current?.setPaused(false);
      setTracking((prev) => ({ ...prev, isPaused: false }));
    } else {
      const currentElapsed =
        baseElapsedRef.current + Math.max(0, now - runStartMsRef.current);
      baseElapsedRef.current = currentElapsed;
      trackerRef.current?.setPaused(true);
      setTracking((prev) => ({
        ...prev,
        isPaused: true,
        elapsedMs: currentElapsed,
        currentPaceSecPerKm: null,
      }));
    }
  };

  const handleSuspendMission = async () => {
    const now = Date.now();
    const elapsedMs = tracking.isPaused
      ? baseElapsedRef.current
      : baseElapsedRef.current + Math.max(0, now - runStartMsRef.current);
    const snapshot: RunTrackingState = {
      ...tracking,
      elapsedMs,
      isPaused: true,
      currentPaceSecPerKm: null,
    };
    trackerRef.current?.setPaused(true);
    await trackerRef.current?.stopUpdates();

    if (activeMissionId) {
      const cp: SavedMissionRun = {
        missionId: activeMissionId,
        details: activeMissionDetails,
        run: snapshot,
      };
      await checkpointStore.save(cp);
      setSavedMission(cp);
    }
    setTracking(snapshot);
    setMeasuring(false);
  };

  const submitFinishedRecord = async (
    record: RunRecordItem,
    title: string,
    missionId: string | null = null,
  ) => {
    const runType: "mission" | "assessment" | "free" =
      record.type === "mission" ||
      record.type === "assessment" ||
      record.type === "free"
        ? record.type
        : "free";
    const finishedAt = record.finishedAt ?? new Date().toISOString();
    const payloadRecord: RunRecordItem & { missionId?: string | null } = {
      ...record,
      type: runType,
      finishedAt,
      ...(runType === "mission" && missionId ? { missionId } : {}),
    };

    if (!session?.accessToken) {
      await outboxStore.enqueue(userKey, {
        title,
        record: payloadRecord,
      });
      setResultPending(true);
      setResultError(null);
      setData((prev) => ({
        ...prev,
        completed:
          runType === "assessment" ? prev.completed + 1 : prev.completed,
        history: prev.history.some((h) => h.clientRunId === record.clientRunId)
          ? prev.history
          : [payloadRecord, ...prev.history],
      }));
      return;
    }

    setResultPending(true);
    setResultError(null);
    try {
      await runnerApi.submitRun(session.accessToken, {
        clientRunId: record.clientRunId,
        distanceMeters: record.distanceMeters,
        movingSeconds: record.movingSeconds,
        finishedAt,
        type: runType,
        missionId: runType === "mission" ? missionId : null,
      });
      await outboxStore.remove(userKey, record.clientRunId);
      setResultPending(false);
      await refreshDashboard();
    } catch (e) {
      await outboxStore.enqueue(userKey, {
        title,
        record: payloadRecord,
      });
      setResultPending(true);
      setResultError(
        e instanceof Error ? e.message : "서버 전송에 실패했어요.",
      );
      setData((prev) => ({
        ...prev,
        completed:
          runType === "assessment" ? prev.completed + 1 : prev.completed,
        history: prev.history.some((h) => h.clientRunId === record.clientRunId)
          ? prev.history
          : [payloadRecord, ...prev.history],
      }));
    }
  };

  const handleConfirmFinish = async () => {
    const now = Date.now();
    const finalElapsedMs = tracking.isPaused
      ? baseElapsedRef.current
      : baseElapsedRef.current + Math.max(0, now - runStartMsRef.current);
    const movingSeconds = Math.max(1, Math.round(finalElapsedMs / 1000));
    const distanceMeters = Math.round(tracking.distanceMeters);
    const avgPace = PaceCalculator.computeAvgPaceSecPerKm(
      tracking.distanceMeters,
      finalElapsedMs,
    );

    const runType: "mission" | "assessment" | "free" = activeMissionId
      ? "mission"
      : data.completed < 3
        ? "assessment"
        : "free";

    const finishedMissionId = activeMissionId;
    const finishedTitle = tracking.title;

    const newRecord: RunRecordItem & { missionId?: string | null } = {
      clientRunId: tracking.clientRunId,
      type: runType,
      distanceMeters,
      movingSeconds,
      averagePaceSecondsPerKm: avgPace,
      finishedAt: new Date().toISOString(),
      ...(runType === "mission" && finishedMissionId
        ? { missionId: finishedMissionId }
        : {}),
    };

    await trackerRef.current?.stopUpdates();

    if (finishedMissionId) {
      await checkpointStore.clear();
      setSavedMission(null);
    }

    setEndDialogOpen(false);
    setMeasuring(false);
    setActiveMissionId(null);
    setFinishedRunTitle(finishedTitle);
    setFinishedRun(newRecord);
    setTracking(createInitialTrackingState("2km 자유 주행"));

    await submitFinishedRecord(newRecord, finishedTitle, finishedMissionId);
  };

  const handleSaveGoal = async (distanceMode: boolean, value: number) => {
    const nextGoal = distanceMode
      ? { type: "distance" as const, targetDistanceMeters: value }
      : { type: "pace" as const, targetPaceSecondsPerKm: value };

    if (session?.accessToken) {
      const saved = await runnerApi.saveGoal(session.accessToken, nextGoal);
      setData((prev) => ({ ...prev, goal: saved }));
    } else {
      setData((prev) => ({ ...prev, goal: nextGoal }));
    }
  };

  const handleRecenter = async () => {
    const latest = tracking.points[tracking.points.length - 1];
    if (latest) {
      setTracking((prev) => ({
        ...prev,
        points: [...prev.points],
      }));
      return;
    }

    const coords = await trackerRef.current?.fetchCurrentOrLastCoords();
    const target = coords ?? { lat: 37.5665, lng: 126.978 };
    setTracking((prev) => ({
      ...prev,
      points: [
        {
          lat: target.lat,
          lng: target.lng,
          timestampMs: Date.now(),
          speedMps: null,
        },
      ],
    }));
  };

  if (measuring) {
    return (
      <View style={styles.flexOne}>
        <MeasurementScreen
          trackingState={tracking}
          onStop={() => setEndDialogOpen(true)}
          onSuspendMission={activeMissionId ? handleSuspendMission : undefined}
          onTogglePause={handleTogglePause}
          onRecenter={() => {
            void handleRecenter();
          }}
        />
        <EndRunDialog
          visible={endDialogOpen}
          onDismiss={() => setEndDialogOpen(false)}
          onSave={() => {
            void handleConfirmFinish();
          }}
        />
      </View>
    );
  }

  if (finishedRun) {
    const retryMissionId =
      (finishedRun as RunRecordItem & { missionId?: string | null })
        .missionId ?? null;
    return (
      <RunResultScreen
        run={finishedRun}
        data={data}
        pending={resultPending}
        error={resultError}
        onRetry={() => {
          void submitFinishedRecord(
            finishedRun,
            finishedRunTitle,
            retryMissionId,
          );
        }}
        onClose={() => {
          setFinishedRun(null);
          setResultError(null);
        }}
        onStartFreeRun={() => {
          setFinishedRun(null);
          setResultError(null);
          void openRunSession("자유 주행");
        }}
        onOpenGoalSetting={() => {
          setFinishedRun(null);
          setResultError(null);
          setGoalDialogOpen(true);
        }}
      />
    );
  }

  const headers: Record<TabKey, { kicker: string; title: string }> = {
    홈: { kicker: "러닝을 시작해요", title: "반가워요, 러너님!" },
    미션: { kicker: "내 페이스에 꼭 맞는", title: "러닝 미션" },
    기록: { kicker: "조금씩, 분명하게", title: "나의 성장 기록" },
    마이: { kicker: "내 러닝을 한눈에", title: "마이 페이지" },
  };

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.kicker}>{headers[tab].kicker}</Text>
            <Text style={styles.headerTitle}>{headers[tab].title}</Text>
          </View>
          <TouchableOpacity
            style={styles.bellBtn}
            onPress={() => setInfoDialogTitle("알림")}
          >
            <Text style={styles.bellText}>◔ 알림</Text>
          </TouchableOpacity>
        </View>

        {tab === "홈" && (
          <HomeContent
            data={data}
            onStartAssessment={() => {
              void openRunSession("2km 자유 주행");
            }}
            onOpenRecords={() => setTab("기록")}
            onOpenMissions={() => setTab("미션")}
            onSetGoal={() => setGoalDialogOpen(true)}
            onStartFreeRun={
              data.completed >= 3
                ? () => {
                    void openRunSession("자유 주행");
                  }
                : undefined
            }
            savedMission={savedMission}
            onResumeMission={() => {
              if (!savedMission) return;
              void openRunSession(
                savedMission.run.title,
                savedMission.missionId,
                savedMission.details,
                savedMission.run,
              );
            }}
          />
        )}

        {tab === "미션" && (
          <MissionContent
            recommendation={data.missions[0]}
            completed={data.completed}
            onStartMission={(missionTitle) => {
              void openRunSession(
                missionTitle,
                data.missions[0]?.id ?? null,
                JSON.stringify(data.missions[0] ?? {}),
              );
            }}
          />
        )}

        {tab === "기록" && <RecordsContent data={data} />}

        {tab === "마이" && (
          <ProfileContent
            name={session?.name}
            email={session?.email}
            data={data}
            onOpenMenu={(menuTitle) => {
              if (menuTitle === "나의 러닝 목표") {
                setGoalDialogOpen(true);
              } else {
                setInfoDialogTitle(menuTitle);
              }
            }}
            onLogout={onLogout}
          />
        )}
      </ScrollView>

      <View style={styles.bottomBar}>
        {(["홈", "미션", "기록", "마이"] as TabKey[]).map((key) => {
          const selected = tab === key;
          return (
            <TouchableOpacity
              key={key}
              style={styles.tabBtn}
              onPress={() => setTab(key)}
            >
              <View
                style={[styles.tabBarLine, selected && styles.tabBarLineActive]}
              />
              <Text style={[styles.tabText, selected && styles.tabTextActive]}>
                {key}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <GoalDialog
        visible={goalDialogOpen}
        goal={data.goal}
        onClose={() => setGoalDialogOpen(false)}
        onSave={handleSaveGoal}
      />

      <Modal
        visible={infoDialogTitle !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setInfoDialogTitle(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>{infoDialogTitle}</Text>
            <Text style={styles.infoDesc}>
              {infoDialogTitle} 기능 화면을 준비 중입니다.
            </Text>
            <TouchableOpacity
              style={styles.infoBtn}
              onPress={() => setInfoDialogTitle(null)}
            >
              <Text style={styles.infoBtnText}>닫기</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flexOne: { flex: 1 },
  container: { flex: 1, backgroundColor: colors.paper },
  scrollContent: { padding: 20, gap: 16, paddingBottom: 32 },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  kicker: { fontSize: 12, fontWeight: "700", color: colors.muted },
  headerTitle: {
    fontSize: 25,
    fontWeight: "800",
    color: colors.ink,
    letterSpacing: -0.6,
  },
  bellBtn: {
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  bellText: { fontSize: 12, fontWeight: "700", color: colors.ink },
  bottomBar: {
    flexDirection: "row",
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    paddingBottom: 10,
  },
  tabBtn: { flex: 1, alignItems: "center" },
  tabBarLine: {
    width: 26,
    height: 3,
    borderRadius: 2,
    backgroundColor: "transparent",
    marginBottom: 8,
  },
  tabBarLineActive: { backgroundColor: colors.lime },
  tabText: { fontSize: 11, color: colors.muted },
  tabTextActive: { color: colors.ink, fontWeight: "700" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(20,35,31,0.45)",
    justifyContent: "center",
    padding: 20,
  },
  infoCard: {
    backgroundColor: colors.white,
    borderRadius: radii.xl,
    padding: 20,
    gap: 12,
  },
  infoTitle: { fontSize: 18, fontWeight: "800", color: colors.ink },
  infoDesc: { fontSize: 13, color: colors.muted },
  infoBtn: {
    minHeight: 46,
    borderRadius: radii.lg,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  infoBtnText: { color: colors.white, fontSize: 14, fontWeight: "700" },
});
