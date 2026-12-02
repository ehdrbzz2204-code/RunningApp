import React, { useMemo, useState } from "react";
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { colors, radii } from "../theme/tokens";
import {
  formatKm,
  PaceCalculator,
  type RunnerData,
  type RunRecordItem,
} from "../types/running";
import { CardBox, SectionHeading } from "./RunDesign";

interface DayBucket {
  meters: number;
  seconds: number;
}

export function RecordsContent({ data }: { data: RunnerData }) {
  const [monthly, setMonthly] = useState(false);
  const [offset, setOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [detailRun, setDetailRun] = useState<RunRecordItem | null>(null);

  const parsedRuns = useMemo(() => {
    return data.history.map((run) => {
      const timeMs = run.finishedAt ? Date.parse(run.finishedAt) : Number.NaN;
      return {
        run,
        timeMs: Number.isFinite(timeMs) ? timeMs : null,
      };
    });
  }, [data.history]);

  const baseAnchor = useMemo(() => {
    const rawDate = monthly ? data.month.startDate : data.week.startDate;
    const parsed = Date.parse(`${rawDate}T00:00:00Z`);
    const anchor = Number.isFinite(parsed) ? new Date(parsed) : new Date();
    if (monthly) {
      anchor.setUTCMonth(anchor.getUTCMonth() + offset);
      anchor.setUTCDate(1);
    } else {
      anchor.setUTCDate(anchor.getUTCDate() + offset * 7);
    }
    anchor.setUTCHours(0, 0, 0, 0);
    return anchor;
  }, [monthly, offset, data.month.startDate, data.week.startDate]);

  const periodEnd = useMemo(() => {
    const end = new Date(baseAnchor.getTime());
    if (monthly) {
      end.setUTCMonth(end.getUTCMonth() + 1);
    } else {
      end.setUTCDate(end.getUTCDate() + 7);
    }
    return end;
  }, [baseAnchor, monthly]);

  const periodLabel = useMemo(() => {
    if (monthly) {
      return `${baseAnchor.getUTCFullYear()}년 ${baseAnchor.getUTCMonth() + 1}월`;
    }
    const last = new Date(periodEnd.getTime() - 1);
    const fmt = (d: Date) =>
      `${String(d.getUTCMonth() + 1).padStart(2, "0")}.${String(
        d.getUTCDate(),
      ).padStart(2, "0")}`;
    const yy = String(baseAnchor.getUTCFullYear()).slice(-2);
    return `${yy}.${fmt(baseAnchor)} ~ ${fmt(last)}`;
  }, [baseAnchor, periodEnd, monthly]);

  const visibleRuns = useMemo(() => {
    return parsedRuns.filter(
      (item) =>
        item.timeMs !== null &&
        item.timeMs >= baseAnchor.getTime() &&
        item.timeMs < periodEnd.getTime(),
    );
  }, [parsedRuns, baseAnchor, periodEnd]);

  const buckets = useMemo(() => {
    const daysInMonth = new Date(
      Date.UTC(baseAnchor.getUTCFullYear(), baseAnchor.getUTCMonth() + 1, 0),
    ).getUTCDate();
    const count = monthly ? Math.ceil(daysInMonth / 7) : 7;
    const list: DayBucket[] = Array.from({ length: count }, () => ({
      meters: 0,
      seconds: 0,
    }));

    visibleRuns.forEach(({ run, timeMs }) => {
      if (timeMs == null) return;
      const dayIdx = Math.max(
        0,
        Math.floor((timeMs - baseAnchor.getTime()) / 86400000),
      );
      const bucketIdx = monthly ? Math.floor(dayIdx / 7) : dayIdx;
      if (bucketIdx < list.length) {
        list[bucketIdx].meters += run.distanceMeters;
        list[bucketIdx].seconds += run.movingSeconds;
      }
    });
    return list;
  }, [visibleRuns, monthly, baseAnchor]);

  const totals = useMemo(() => {
    const meters = buckets.reduce((s, b) => s + b.meters, 0);
    const seconds = buckets.reduce((s, b) => s + b.seconds, 0);
    const pace = meters > 0 ? Math.round((seconds * 1000) / meters) : null;
    return { meters, seconds, pace };
  }, [buckets]);

  const dayCounts = useMemo(() => {
    const map = new Map<number, RunRecordItem[]>();
    visibleRuns.forEach(({ run, timeMs }) => {
      if (timeMs == null) return;
      const dayNum = Math.floor((timeMs - baseAnchor.getTime()) / 86400000) + 1;
      const existing = map.get(dayNum) ?? [];
      existing.push(run);
      map.set(dayNum, existing);
    });
    return map;
  }, [visibleRuns, baseAnchor]);

  const listedRuns = useMemo(() => {
    if (selectedDay != null) {
      return dayCounts.get(selectedDay) ?? [];
    }
    return visibleRuns.map((x) => x.run);
  }, [selectedDay, dayCounts, visibleRuns]);

  const maxDistKm = Math.max(
    0.001,
    ...buckets.map((b) => b.meters / 1000),
  );

  return (
    <View style={styles.stack}>
      <View style={styles.chipRow}>
        {[
          { isMonth: false, label: "주간" },
          { isMonth: true, label: "월간" },
        ].map((opt) => {
          const active = monthly === opt.isMonth;
          return (
            <TouchableOpacity
              key={opt.label}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => {
                if (monthly !== opt.isMonth) {
                  setMonthly(opt.isMonth);
                  setOffset(0);
                  setSelectedDay(null);
                }
              }}
            >
              <Text
                style={[
                  styles.filterChipText,
                  active && styles.filterChipTextActive,
                ]}
              >
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.navRow}>
        <TouchableOpacity onPress={() => { setOffset((o) => o - 1); setSelectedDay(null); }}>
          <Text style={styles.navBtnText}>이전</Text>
        </TouchableOpacity>
        <Text style={styles.periodText}>{periodLabel}</Text>
        <TouchableOpacity
          disabled={offset >= 0}
          onPress={() => { setOffset((o) => Math.min(0, o + 1)); setSelectedDay(null); }}
        >
          <Text style={[styles.navBtnText, offset >= 0 && styles.disabledText]}>
            다음
          </Text>
        </TouchableOpacity>
      </View>

      <CardBox backgroundColor={colors.ink}>
        <Text style={styles.darkCaption}>총 거리</Text>
        <Text style={styles.darkBig}>{(totals.meters / 1000).toFixed(2)} km</Text>
        <Text style={styles.darkLime}>
          러닝 {visibleRuns.length}회   ·   평균{" "}
          {PaceCalculator.formatPace(totals.pace)}
        </Text>
      </CardBox>

      {monthly ? (
        <CardBox>
          <Text style={styles.cardHeading}>월간 활동일 선택</Text>
          <View style={styles.daysGrid}>
            {Array.from({ length: 31 }, (_, idx) => idx + 1).map((day) => {
              const count = dayCounts.get(day)?.length ?? 0;
              const isSelected = selectedDay === day;
              return (
                <TouchableOpacity
                  key={day}
                  style={[
                    styles.dayCell,
                    count > 0 && styles.dayCellActive,
                    isSelected && styles.dayCellSelected,
                  ]}
                  onPress={() =>
                    setSelectedDay((prev) => (prev === day ? null : day))
                  }
                >
                  <Text
                    style={[
                      styles.dayText,
                      isSelected && styles.dayTextSelected,
                    ]}
                  >
                    {day}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </CardBox>
      ) : null}

      {!monthly && visibleRuns.length > 0 ? (
        <CardBox>
          <Text style={styles.cardHeading}>거리 (km)</Text>
          <View style={styles.chartRow}>
            {buckets.map((b, i) => {
              const kmVal = b.meters / 1000;
              const barH = kmVal > 0 ? Math.max(6, (kmVal / maxDistKm) * 52) : 0;
              const dayLabels = ["월", "화", "수", "목", "금", "토", "일"];
              return (
                <View key={dayLabels[i]} style={styles.barCol}>
                  <Text style={styles.barVal}>
                    {kmVal > 0 ? kmVal.toFixed(2) : "—"}
                  </Text>
                  <View style={styles.barTrack}>
                    {barH > 0 ? (
                      <View style={[styles.barFill, { height: barH }]} />
                    ) : null}
                  </View>
                  <Text style={styles.barDay}>{dayLabels[i]}</Text>
                </View>
              );
            })}
          </View>
        </CardBox>
      ) : null}

      <SectionHeading
        kicker={
          selectedDay != null
            ? `${baseAnchor.getUTCMonth() + 1}월 ${selectedDay}일`
            : "최근 활동"
        }
        title="러닝 기록"
      />

      {selectedDay != null ? (
        <TouchableOpacity onPress={() => setSelectedDay(null)}>
          <Text style={styles.clearDayLink}>전체 보기</Text>
        </TouchableOpacity>
      ) : null}

      {listedRuns.length === 0 ? (
        <Text style={styles.emptyText}>
          {selectedDay == null
            ? "이 기간에 완료한 러닝이 없어요."
            : "이날은 러닝 기록이 없어요."}
        </Text>
      ) : (
        listedRuns.map((run) => (
          <TouchableOpacity
            key={run.clientRunId}
            style={styles.recordRow}
            onPress={() => setDetailRun(run)}
          >
            <View>
              <Text style={styles.recordDate}>
                {run.finishedAt
                  ? new Date(run.finishedAt).toLocaleString("ko-KR")
                  : "날짜 미기록"}
              </Text>
              <Text style={styles.recordDist}>
                {formatKm(run.distanceMeters)} km
              </Text>
            </View>
            <Text style={styles.recordPace}>
              {PaceCalculator.formatPace(run.averagePaceSecondsPerKm)}  ›
            </Text>
          </TouchableOpacity>
        ))
      )}

      <Modal
        visible={detailRun !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setDetailRun(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.detailCard}>
            <Text style={styles.detailTitle}>러닝 기록 상세</Text>
            {detailRun ? (
              <ScrollView contentContainerStyle={styles.detailBody}>
                <Text style={styles.detailLine}>
                  {detailRun.finishedAt
                    ? new Date(detailRun.finishedAt).toLocaleString("ko-KR")
                    : "날짜 미기록"}
                </Text>
                <Text style={styles.detailSubTitle}>
                  {detailRun.type === "mission"
                    ? "미션 주행"
                    : detailRun.type === "assessment"
                      ? "초기 체력 측정"
                      : "자유 주행"}
                </Text>
                <Text style={styles.detailLine}>
                  거리 {formatKm(detailRun.distanceMeters)} km
                </Text>
                <Text style={styles.detailLine}>
                  시간 {Math.floor(detailRun.movingSeconds / 60)}분{" "}
                  {String(detailRun.movingSeconds % 60).padStart(2, "0")}초
                </Text>
                <Text style={styles.detailLine}>
                  평균 페이스{" "}
                  {PaceCalculator.formatPace(detailRun.averagePaceSecondsPerKm)}
                </Text>
              </ScrollView>
            ) : null}
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => setDetailRun(null)}
            >
              <Text style={styles.closeBtnText}>닫기</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  chipRow: { flexDirection: "row", gap: 8 },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.mist,
  },
  filterChipActive: { backgroundColor: colors.lime },
  filterChipText: { fontSize: 13, fontWeight: "600", color: colors.ink },
  filterChipTextActive: { fontWeight: "800" },
  navRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  navBtnText: { fontSize: 13, fontWeight: "700", color: colors.ink },
  disabledText: { opacity: 0.3 },
  periodText: { fontSize: 14, fontWeight: "700", color: colors.ink },
  darkCaption: { fontSize: 12, color: colors.white },
  darkBig: { fontSize: 30, fontWeight: "800", color: colors.white },
  darkLime: { fontSize: 14, color: colors.lime },
  cardHeading: { fontSize: 15, fontWeight: "700", color: colors.ink },
  daysGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  dayCell: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  dayCellActive: { backgroundColor: colors.lime },
  dayCellSelected: { backgroundColor: colors.ink },
  dayText: { fontSize: 13, fontWeight: "600", color: colors.ink },
  dayTextSelected: { color: colors.white, fontWeight: "800" },
  chartRow: { flexDirection: "row", alignItems: "flex-end" },
  barCol: { flex: 1, alignItems: "center", gap: 4 },
  barVal: { fontSize: 10, color: colors.ink },
  barTrack: { height: 54, justifyContent: "flex-end", alignItems: "center" },
  barFill: { width: 10, borderRadius: 5, backgroundColor: colors.lime },
  barDay: { fontSize: 11, color: colors.muted },
  clearDayLink: { fontSize: 13, fontWeight: "700", color: colors.ink },
  emptyText: { fontSize: 14, color: colors.muted },
  recordRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  recordDate: { fontSize: 12, color: colors.muted },
  recordDist: { fontSize: 17, fontWeight: "700", color: colors.ink },
  recordPace: { fontSize: 14, fontWeight: "600", color: colors.ink },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(20,35,31,0.45)",
    justifyContent: "center",
    padding: 20,
  },
  detailCard: {
    backgroundColor: colors.white,
    borderRadius: radii.xl,
    padding: 20,
    gap: 14,
    maxHeight: "75%",
  },
  detailTitle: { fontSize: 18, fontWeight: "800", color: colors.ink },
  detailBody: { gap: 8 },
  detailSubTitle: { fontSize: 16, fontWeight: "700", color: colors.ink },
  detailLine: { fontSize: 14, color: colors.ink },
  closeBtn: {
    minHeight: 46,
    borderRadius: radii.lg,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  closeBtnText: { color: colors.white, fontSize: 14, fontWeight: "700" },
});
