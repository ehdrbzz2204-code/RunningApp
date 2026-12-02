	import React, { useEffect, useMemo } from "react";
import { Modal, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map as MapView,
  Marker,
  UserLocation,
} from "@maplibre/maplibre-react-native";
import { colors, radii } from "../theme/tokens";
import { PaceCalculator, type RunTrackingState } from "../types/running";

interface MeasurementScreenProps {
  trackingState: RunTrackingState;
  onStop: () => void;
  onSuspendMission?: () => void;
  onTogglePause: () => void;
  onRecenter: () => void;
}

const DEFAULT_CENTER: [number, number] = [126.978, 37.5665];
const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";
const MAP_ZOOM = 16;

export function MeasurementScreen({
  trackingState,
  onStop,
  onSuspendMission,
  onTogglePause,
  onRecenter,
}: MeasurementScreenProps) {
  const distanceKmText =
    trackingState.distanceMeters <= 0
      ? "—"
      : (trackingState.distanceMeters / 1000).toFixed(2);

  const paceText = PaceCalculator.formatPace(
    trackingState.currentPaceSecPerKm ?? trackingState.avgPaceSecPerKm,
  );

  const secTotal = Math.max(0, Math.floor(trackingState.elapsedMs / 1000));
  const timeText = `${String(Math.floor(secTotal / 60)).padStart(2, "0")}:${String(
    secTotal % 60,
  ).padStart(2, "0")}`;

  const statusText = trackingState.isPaused
    ? "일시정지"
    : trackingState.points.length === 0
      ? "GPS 연결 중"
      : "GPS 측정 중";

  const latestPoint = trackingState.points[trackingState.points.length - 1];
  const centerCoordinate: [number, number] = latestPoint
    ? [latestPoint.lng, latestPoint.lat]
    : DEFAULT_CENTER;

  // 디버그: 좌표 확인용 (확인 후 삭제)
  useEffect(() => {
    console.log(
      "points:",
      trackingState.points.length,
      "latest:",
      latestPoint ? [latestPoint.lng, latestPoint.lat] : null,
    );
  }, [trackingState.points.length, latestPoint]);

  const routeGeoJson = useMemo(() => {
    const coords = trackingState.points.map((p) => [p.lng, p.lat]);
    return {
      type: "FeatureCollection" as const,
      features:
        coords.length >= 2
          ? [
              {
                type: "Feature" as const,
                properties: {},
                geometry: {
                  type: "LineString" as const,
                  coordinates: coords,
                },
              },
            ]
          : [],
    };
  }, [trackingState.points]);

  const handleRecenterClick = () => {
    onRecenter();
  };

  return (
    <View style={styles.root}>
      <View style={styles.mapArea}>
        <MapView
          style={{ flex: 1, backgroundColor: "#00aaff" }}
          mapStyle={MAP_STYLE}
          onDidFinishLoadingMap={() => console.log("MAP LOADED")}
          onDidFailLoadingMap={() => console.log("MAP FAILED")}
        >
          <Camera center={centerCoordinate} zoom={MAP_ZOOM} duration={500} />

          <UserLocation />

          <GeoJSONSource id="run-route-source" data={routeGeoJson}>
            <Layer
              id="run-route-line"
              type="line"
              layout={{
                "line-join": "round",
                "line-cap": "round",
              }}
              paint={{
                "line-color": "#14231f",
                "line-width": 5,
              }}
            />
          </GeoJSONSource>

          {latestPoint ? (
            <Marker
              id="current-runner-marker"
              lngLat={[latestPoint.lng, latestPoint.lat]}
            >
              <View style={styles.markerOuter}>
                <View style={styles.markerInner} />
              </View>
            </Marker>
          ) : null}
        </MapView>

        <View style={styles.topControls} pointerEvents="box-none">
          <TouchableOpacity
            style={styles.roundBtnWhite}
            onPress={onStop}
            accessibilityLabel="러닝 종료"
          >
            <Text style={styles.roundBtnText}>×</Text>
          </TouchableOpacity>
          <View style={styles.titlePill}>
            <Text style={styles.titleText}>{trackingState.title}</Text>
          </View>
          <TouchableOpacity
            style={styles.roundBtnWhite}
            onPress={handleRecenterClick}
            accessibilityLabel="내 위치로 이동"
          >
            <Text style={styles.roundBtnText}>◎</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.panel}>
        <View style={styles.statusRow}>
          <View
            style={[
              styles.statusDot,
              {
                backgroundColor: trackingState.isPaused ? colors.muted : "#79c75e",
              },
            ]}
          />
          <Text style={styles.statusLabel}>{statusText}</Text>
        </View>

        <Text style={styles.currentDistCaption}>현재 거리</Text>
        <View style={styles.bigDistanceRow}>
          <Text style={styles.bigDistanceValue}>{distanceKmText}</Text>
          <Text style={styles.bigDistanceUnit}> km</Text>
        </View>

        <View style={styles.divider} />

        <View style={styles.metricsRow}>
          <View style={styles.metricCell}>
            <Text style={styles.metricName}>케이던스</Text>
            <Text style={styles.metricVal}>— spm</Text>
          </View>
          <View style={styles.vDivider} />
          <View style={styles.metricCell}>
            <Text style={styles.metricName}>현재 페이스</Text>
            <Text style={styles.metricVal}>{paceText}</Text>
          </View>
          <View style={styles.vDivider} />
          <View style={styles.metricCell}>
            <Text style={styles.metricName}>러닝 시간</Text>
            <Text style={styles.metricVal}>{timeText}</Text>
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.actionRow}>
          <TouchableOpacity
            style={styles.sideActionBtn}
            onPress={onSuspendMission ?? onStop}
            accessibilityLabel={onSuspendMission ? "미션 중단하고 저장" : "종료"}
          >
            <Text style={styles.sideActionIcon}>▢</Text>
            <Text style={styles.sideActionText}>
              {onSuspendMission ? "임시저장" : "종료"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.mainPauseBtn}
            onPress={onTogglePause}
            accessibilityLabel={trackingState.isPaused ? "계속하기" : "일시정지"}
          >
            <Text style={styles.mainPauseText}>
              {trackingState.isPaused ? "▷ 계속" : "Ⅱ 정지"}
            </Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.encouragement}>무리하지 말고 나의 페이스로 달려요</Text>
      </View>
    </View>
  );
}

interface EndRunDialogProps {
  visible: boolean;
  onDismiss: () => void;
  onSave: () => void;
}

export function EndRunDialog({ visible, onDismiss, onSave }: EndRunDialogProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.modalBackdrop}>
        <View style={styles.sheetCard}>
          <View style={styles.sheetIconBox}>
            <Text style={styles.sheetIcon}>▢</Text>
          </View>
          <Text style={styles.sheetTitle}>러닝을 종료할까요?</Text>
          <Text style={styles.sheetDesc}>지금까지의 러닝 기록과 경로를 저장해요.</Text>
          <TouchableOpacity style={styles.saveBtn} onPress={onSave}>
            <Text style={styles.saveBtnText}>종료하고 저장하기</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.cancelBtn} onPress={onDismiss}>
            <Text style={styles.cancelBtnText}>돌아가기</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#e6ece5" },
  mapArea: {
    height: 320,
    backgroundColor: "#dce6dd",
  },
  topControls: {
    position: "absolute",
    top: 16,
    left: 16,
    right: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  roundBtnWhite: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
    elevation: 3,
  },
  roundBtnText: { fontSize: 20, fontWeight: "700", color: colors.ink },
  titlePill: {
    backgroundColor: "rgba(255,255,255,0.92)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
  titleText: { fontSize: 13, fontWeight: "700", color: colors.ink },
  markerOuter: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(121, 199, 94, 0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  markerInner: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#2e7d32",
    borderWidth: 2,
    borderColor: colors.white,
  },
  panel: {
    backgroundColor: colors.paper,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingVertical: 20,
    alignItems: "center",
    gap: 10,
  },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusLabel: { fontSize: 11, fontWeight: "700", color: colors.muted },
  currentDistCaption: { fontSize: 12, color: colors.muted },
  bigDistanceRow: { flexDirection: "row", alignItems: "flex-end" },
  bigDistanceValue: { fontSize: 48, fontWeight: "800", color: colors.ink },
  bigDistanceUnit: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.muted,
    marginBottom: 8,
  },
  divider: { width: "100%", height: 1, backgroundColor: "rgba(20,35,31,0.1)" },
  metricsRow: { width: "100%", flexDirection: "row", alignItems: "center" },
  metricCell: { flex: 1, alignItems: "center", gap: 4 },
  vDivider: { width: 1, height: 32, backgroundColor: "rgba(20,35,31,0.1)" },
  metricName: { fontSize: 11, color: colors.muted },
  metricVal: { fontSize: 15, fontWeight: "700", color: colors.ink },
  actionRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginTop: 4,
  },
  sideActionBtn: {
    flex: 1,
    backgroundColor: "#ecefeb",
    borderRadius: radii.lg,
    paddingVertical: 14,
    alignItems: "center",
    gap: 2,
  },
  sideActionIcon: { fontSize: 16, fontWeight: "700", color: colors.ink },
  sideActionText: { fontSize: 12, fontWeight: "700", color: colors.ink },
  mainPauseBtn: {
    flex: 1.5,
    backgroundColor: colors.lime,
    borderRadius: radii.lg,
    paddingVertical: 16,
    alignItems: "center",
  },
  mainPauseText: { fontSize: 16, fontWeight: "800", color: colors.ink },
  encouragement: { fontSize: 11, color: colors.muted, marginTop: 2 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(20,35,31,0.45)",
    justifyContent: "flex-end",
    padding: 14,
  },
  sheetCard: {
    backgroundColor: colors.white,
    borderRadius: 26,
    padding: 20,
    alignItems: "center",
    gap: 10,
  },
  sheetIconBox: {
    width: 48,
    height: 48,
    borderRadius: 15,
    backgroundColor: "#eef1ed",
    alignItems: "center",
    justifyContent: "center",
  },
  sheetIcon: { fontSize: 21, fontWeight: "700", color: colors.ink },
  sheetTitle: { fontSize: 20, fontWeight: "800", color: colors.ink },
  sheetDesc: { fontSize: 13, color: colors.muted },
  saveBtn: {
    width: "100%",
    minHeight: 50,
    borderRadius: radii.lg,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  saveBtnText: { color: colors.white, fontSize: 15, fontWeight: "700" },
  cancelBtn: { width: "100%", paddingVertical: 10, alignItems: "center" },
  cancelBtnText: { color: colors.muted, fontSize: 15, fontWeight: "700" },
});
