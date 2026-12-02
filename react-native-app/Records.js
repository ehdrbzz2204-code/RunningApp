import React, { useState } from "react";
import { View, Pressable } from "react-native";
import { Btn, T, Card, lime, mist, ink } from "./ui";
import { dayKey, km, pace } from "./api";
import GrowthAnalysis from "./GrowthAnalysis";
const DAY = 86400000;
export function stats(items) {
  return items.reduce(
    (a, r) => ({ m: a.m + r.distanceMeters, s: a.s + r.movingSeconds }),
    { m: 0, s: 0 },
  );
}
export function weekStart() {
  const t = Date.parse(dayKey());
  return t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
}
export default function Records({ history, open, token, refreshKey, onApplyFocus }) {
  const [monthly, mode] = useState(false),
    [offset, move] = useState(0),
    [selected, select] = useState(null);
  const [showGrowth, setShowGrowth] = useState(false);
  const today = new Date(dayKey());
  const start = monthly
    ? Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + offset, 1)
    : weekStart() + offset * 7 * DAY;
  const end = monthly
    ? Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + offset + 1, 1)
    : start + 7 * DAY;
  const items = history.filter(
    (r) =>
      r.finishedAt &&
      Date.parse(dayKey(r.finishedAt)) >= start &&
      Date.parse(dayKey(r.finishedAt)) < end,
  );
  const totals = stats(items);
  const groups = {};
  items.forEach((r) => {
    const k = dayKey(r.finishedAt);
    (groups[k] ??= []).push(r);
  });
  const first = (new Date(start).getUTCDay() + 6) % 7,
    days = (end - start) / DAY;
  return (
    <>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {["주간", "월간"].map((x, i) => (
          <Btn
            key={x}
            light={monthly !== !!i}
            onPress={() => {
              mode(!!i);
              move(0);
              select(null);
            }}
          >
            {x}
          </Btn>
        ))}
      </View>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Btn
          light
          onPress={() => {
            move(offset - 1);
            select(null);
          }}
        >
          이전
        </Btn>
        <T bold>{new Date(start).toISOString().slice(0, monthly ? 7 : 10)}</T>
        <Btn
          light
          disabled={!offset}
          onPress={() => {
            move(offset + 1);
            select(null);
          }}
        >
          다음
        </Btn>
      </View>
      <Card color={ink}>
        <T color="white">총 거리</T>
        <T size={30} bold color="white">
          {km(totals.m)} km
        </T>
        <T color={lime}>
          러닝 {items.length}회 · 평균 {pace(totals.m, totals.s)}
        </T>
      </Card>
      {monthly ? (
        <Card>
          <View style={{ flexDirection: "row" }}>
            {Array.from("월화수목금토일").map((x) => (
              <T key={x} style={{ flex: 1, textAlign: "center" }}>
                {x}
              </T>
            ))}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {Array.from({ length: first + days }, (_, i) => {
              const date = new Date(start + (i - first) * DAY)
                .toISOString()
                .slice(0, 10);
              return (
                <Pressable
                  key={i}
                  disabled={i < first}
                  onPress={() => select(selected === date ? null : date)}
                  style={{
                    width: "14.28%",
                    height: 44,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {i >= first && (
                    <T
                      style={{
                        backgroundColor:
                          selected === date
                            ? mist
                            : groups[date]
                              ? lime
                              : "transparent",
                        padding: 6,
                        borderRadius: 12,
                      }}
                    >
                      {Number(date.slice(-2))}
                    </T>
                  )}
                </Pressable>
              );
            })}
          </View>
        </Card>
      ) : (
        <WeekCharts start={start} groups={groups} />
      )}
      <Btn light onPress={() => setShowGrowth(!showGrowth)}>
        {showGrowth ? "성장 분석 접기" : "성장 분석 확인하기"}
      </Btn>
      {showGrowth && <GrowthAnalysis token={token} refreshKey={refreshKey} onApplyFocus={onApplyFocus} />}
      <T size={21} bold>
        {selected || "최근 활동"}
      </T>
      {(selected ? groups[selected] || [] : items).map((r) => (
        <Pressable key={r.clientRunId} onPress={()=>open(r)} style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center",paddingVertical:12,borderBottomWidth:1,borderColor:mist}}><View><T size={12}>{dayKey(r.finishedAt)}</T><T size={17} bold>{km(r.distanceMeters)} km</T></View><T>{pace(r.distanceMeters,r.movingSeconds)}　›</T></Pressable>
      ))}
      {!(selected ? groups[selected]?.length : items.length) && (
        <T>이 기간에 완료한 러닝이 없어요.</T>
      )}
    </>
  );
}

function WeekCharts({ start, groups }) {
  const days = Array.from({ length: 7 }, (_, i) =>
    stats(groups[new Date(start + i * DAY).toISOString().slice(0, 10)] || []),
  );
  return ["거리 (km)", "평균 페이스 (/km)"].map((title, index) => {
    const values = days.map((d) =>
      index ? (d.m ? (d.s * 1000) / d.m : 0) : d.m / 1000,
    );
    const max = Math.max(...values, 0.001);
    return (
      <Card key={title}>
        <T bold>{title}</T>
        <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
          {values.map((v, i) => (
            <View key={i} style={{ flex: 1, alignItems: "center", gap: 4 }}>
              <T size={10}>
                {v
                  ? index
                    ? pace(days[i].m, days[i].s).split(" ")[0]
                    : v.toFixed(1)
                  : "—"}
              </T>
              <View
                style={{
                  height: Math.max(2, (v / max) * 55),
                  width: 11,
                  borderRadius: 5,
                  backgroundColor: v ? lime : mist,
                }}
              />
              <T size={12}>{"월화수목금토일"[i]}</T>
            </View>
          ))}
        </View>
      </Card>
    );
  });
}
