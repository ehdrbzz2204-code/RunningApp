import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { colors, radii } from "../theme/tokens";

export function Label({
  value,
  size = 14,
  bold = false,
  color = colors.ink,
}: {
  value: string;
  size?: number;
  bold?: boolean;
  color?: string;
}) {
  return (
    <Text
      style={{
        fontSize: size,
        lineHeight: size + 6,
        fontWeight: bold ? "700" : "400",
        color,
      }}
    >
      {value}
    </Text>
  );
}

export function CardBox({
  backgroundColor = colors.white,
  children,
}: {
  backgroundColor?: string;
  children: React.ReactNode;
}) {
  return (
    <View
      style={[
        styles.cardBox,
        {
          backgroundColor,
          borderColor:
            backgroundColor === colors.ink ? "transparent" : colors.borderSoft,
        },
      ]}
    >
      {children}
    </View>
  );
}

export function Action({
  title,
  onPress,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.actionBtn, disabled && styles.disabledBtn]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
    >
      <Text style={styles.actionText}>{title}</Text>
    </TouchableOpacity>
  );
}

export function SectionHeading({
  kicker,
  title,
}: {
  kicker: string;
  title: string;
}) {
  return (
    <View style={styles.headingWrap}>
      <Text style={styles.kicker}>{kicker}</Text>
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
  );
}

export function Stats({
  items,
}: {
  items: Array<{ value: string; name: string }>;
}) {
  return (
    <View style={styles.statsRow}>
      {items.map((item) => (
        <View key={item.name} style={styles.statCol}>
          <Text style={styles.statValue}>{item.value}</Text>
          <Text style={styles.statName}>{item.name}</Text>
        </View>
      ))}
    </View>
  );
}

export function WeekChart() {
  const bars = [24, 5, 38, 5, 58, 5, 5];
  const days = ["월", "화", "수", "목", "금", "토", "일"];
  return (
    <View style={styles.weekRow}>
      {bars.map((h, i) => (
        <View key={days[i]} style={styles.weekCol}>
          <View style={styles.weekTrack}>
            <View
              style={[
                styles.weekBar,
                {
                  height: h,
                  backgroundColor: h > 5 ? colors.lime : colors.mist,
                },
              ]}
            />
          </View>
          <Text style={styles.weekDay}>{days[i]}</Text>
        </View>
      ))}
    </View>
  );
}

export function Glyph({
  name,
  color = colors.ink,
  size = 20,
}: {
  name: string;
  color?: string;
  size?: number;
}) {
  const symbolMap: Record<string, string> = {
    홈: "⌂",
    마이: "☺",
    기록: "▮",
    알림: "◔",
    미션: "◎",
  };
  return (
    <Text style={{ fontSize: size, color, fontWeight: "700", lineHeight: size + 2 }}>
      {symbolMap[name] ?? "◎"}
    </Text>
  );
}

const styles = StyleSheet.create({
  cardBox: {
    width: "100%",
    borderRadius: radii.card,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  actionBtn: {
    width: "100%",
    minHeight: 50,
    borderRadius: radii.lg,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  disabledBtn: {
    opacity: 0.45,
  },
  actionText: {
    color: colors.white,
    fontSize: 15,
    fontWeight: "700",
  },
  headingWrap: {
    gap: 2,
  },
  kicker: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
  },
  sectionTitle: {
    fontSize: 21,
    fontWeight: "800",
    color: colors.ink,
    letterSpacing: -0.5,
  },
  statsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  statCol: {
    gap: 2,
  },
  statValue: {
    fontSize: 18,
    fontWeight: "800",
    color: colors.ink,
  },
  statName: {
    fontSize: 12,
    color: colors.muted,
  },
  weekRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "flex-end",
  },
  weekCol: {
    alignItems: "center",
    gap: 6,
  },
  weekTrack: {
    height: 64,
    justifyContent: "flex-end",
    alignItems: "center",
  },
  weekBar: {
    width: 8,
    borderRadius: 999,
  },
  weekDay: {
    fontSize: 11,
    color: colors.muted,
  },
});
