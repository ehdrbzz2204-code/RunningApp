import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { colors, radii } from "../theme/tokens";
import {
  formatKm,
  PaceCalculator,
  type RunnerGoal,
} from "../types/running";

interface GoalDialogProps {
  visible: boolean;
  goal: RunnerGoal | null;
  onClose: () => void;
  onSave: (distanceMode: boolean, value: number) => Promise<void>;
}

export function GoalDialog({ visible, goal, onClose, onSave }: GoalDialogProps) {
  const initialDistance = goal?.type !== "pace";
  const initialValue = goal
    ? String(
        initialDistance
          ? goal.targetDistanceMeters ?? ""
          : goal.targetPaceSecondsPerKm ?? "",
      )
    : "";

  const [distanceMode, setDistanceMode] = useState(initialDistance);
  const [rawValue, setRawValue] = useState(initialValue);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      const nextDist = goal?.type !== "pace";
      setDistanceMode(nextDist);
      setRawValue(
        goal
          ? String(
              nextDist
                ? goal.targetDistanceMeters ?? ""
                : goal.targetPaceSecondsPerKm ?? "",
            )
          : "",
      );
      setConfirming(false);
      setBusy(false);
      setError(null);
    }
  }, [visible, goal]);

  const parsedNumber = Number.parseInt(rawValue.trim(), 10);
  const validNumber = Number.isFinite(parsedNumber) && parsedNumber > 0 ? parsedNumber : null;
  const hasChanges = distanceMode !== initialDistance || rawValue !== initialValue;

  const handleRequestClose = () => {
    if (busy) return;
    if (hasChanges) {
      setConfirming(true);
    } else {
      onClose();
    }
  };

  const handleSubmit = async () => {
    if (busy || validNumber == null) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(distanceMode, validNumber);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "목표 저장에 실패했어요.");
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleRequestClose}
    >
      <View style={styles.backdrop}>
        {confirming ? (
          <View style={styles.card}>
            <Text style={styles.title}>목표 변경사항을 저장할까요?</Text>
            <View style={styles.colGap}>
              <TouchableOpacity
                style={[styles.primaryBtn, (validNumber == null || busy) && styles.disabled]}
                disabled={validNumber == null || busy}
                onPress={handleSubmit}
              >
                <Text style={styles.primaryBtnText}>저장</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.secondaryBtn}
                disabled={busy}
                onPress={() => setConfirming(false)}
              >
                <Text style={styles.secondaryBtnText}>계속 작성</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.ghostBtn} disabled={busy} onPress={onClose}>
                <Text style={styles.ghostBtnText}>변경사항 버리기</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.title}>나의 러닝 목표</Text>
            <ScrollView contentContainerStyle={styles.bodyGap}>
              <View style={styles.chipRow}>
                {[
                  { dist: true, label: "거리 목표" },
                  { dist: false, label: "페이스 목표" },
                ].map((opt) => {
                  const selected = distanceMode === opt.dist;
                  return (
                    <TouchableOpacity
                      key={opt.label}
                      style={[styles.chip, selected && styles.chipSelected]}
                      disabled={busy}
                      onPress={() => {
                        if (distanceMode !== opt.dist) {
                          setDistanceMode(opt.dist);
                          setRawValue(opt.dist === initialDistance ? initialValue : "");
                          setError(null);
                        }
                      }}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.inputLabel}>
                {distanceMode ? "목표 거리 (m)" : "목표 페이스 (초/km)"}
              </Text>
              <TextInput
                style={[
                  styles.input,
                  rawValue.length > 0 && validNumber == null && styles.inputError,
                ]}
                value={rawValue}
                onChangeText={(txt) => {
                  setRawValue(txt.replace(/[^0-9]/g, ""));
                  setError(null);
                }}
                editable={!busy}
                keyboardType="number-pad"
                placeholder={distanceMode ? "5000" : "390"}
                placeholderTextColor={colors.muted}
              />
              <Text style={styles.helper}>
                {distanceMode
                  ? "예: 5000 m = 5 km"
                  : `예: 390초/km = ${PaceCalculator.formatPace(390)}`}
              </Text>

              {goal ? (
                <Text style={styles.currentHint}>
                  현재 설정:{" "}
                  {goal.type === "pace" && goal.targetPaceSecondsPerKm
                    ? PaceCalculator.formatPace(goal.targetPaceSecondsPerKm)
                    : `${formatKm(goal.targetDistanceMeters ?? 0)} km 완주`}
                </Text>
              ) : null}

              {error ? <Text style={styles.errorText}>{error}</Text> : null}
            </ScrollView>

            <View style={styles.footerRow}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                disabled={busy}
                onPress={handleRequestClose}
              >
                <Text style={styles.secondaryBtnText}>닫기</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, (validNumber == null || busy) && styles.disabled]}
                disabled={validNumber == null || busy}
                onPress={handleSubmit}
              >
                {busy ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <Text style={styles.primaryBtnText}>저장</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(20,35,31,0.45)",
    justifyContent: "center",
    padding: 20,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: radii.xl,
    padding: 20,
    gap: 14,
    maxHeight: "82%",
  },
  title: { fontSize: 18, fontWeight: "800", color: colors.ink },
  bodyGap: { gap: 10 },
  colGap: { gap: 8 },
  chipRow: { flexDirection: "row", gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.mist,
  },
  chipSelected: { backgroundColor: colors.lime },
  chipText: { fontSize: 13, fontWeight: "600", color: colors.ink },
  chipTextSelected: { fontWeight: "800" },
  inputLabel: { fontSize: 13, fontWeight: "700", color: colors.ink },
  input: {
    borderWidth: 1,
    borderColor: colors.borderInput,
    borderRadius: radii.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.ink,
  },
  inputError: { borderColor: colors.errorText },
  helper: { fontSize: 12, color: colors.muted },
  currentHint: { fontSize: 12, fontWeight: "700", color: colors.ink },
  errorText: { fontSize: 12, fontWeight: "700", color: colors.errorText },
  footerRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  primaryBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: radii.lg,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: { color: colors.white, fontSize: 14, fontWeight: "700" },
  secondaryBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: radii.lg,
    backgroundColor: colors.mist,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: { color: colors.ink, fontSize: 14, fontWeight: "700" },
  ghostBtn: { paddingVertical: 8, alignItems: "center" },
  ghostBtnText: { color: colors.muted, fontSize: 13, fontWeight: "700" },
  disabled: { opacity: 0.45 },
});
