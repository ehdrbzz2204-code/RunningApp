import * as Location from "expo-location";
import {
  PaceCalculator,
  type TrackPoint,
} from "../types/running";

export interface LocationTrackerSnapshot {
  distanceMeters: number;
  points: TrackPoint[];
  currentPaceSecPerKm: number | null;
  lastKnownCoords: { lat: number; lng: number } | null;
}

function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000; // 지구 반지름 (m)
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export class LocationTracker {
  private subscription: Location.LocationSubscription | null = null;
  private lastAcceptedLocation: Location.LocationObject | null = null;
  private isPaused = false;
  private distanceMeters = 0;
  private points: TrackPoint[] = [];
  private currentPaceSecPerKm: number | null = null;
  private lastKnownCoords: { lat: number; lng: number } | null = null;

  constructor(
    private readonly onUpdate: (snapshot: LocationTrackerSnapshot) => void,
  ) {}

  private emit() {
    this.onUpdate({
      distanceMeters: this.distanceMeters,
      points: this.points,
      currentPaceSecPerKm: this.currentPaceSecPerKm,
      lastKnownCoords: this.lastKnownCoords,
    });
  }

  private isValidLocation(loc: Location.LocationObject): boolean {
    const acc = loc.coords.accuracy;
    // 에뮬레이터 가짜 GPS 대응: 정확도 값이 있으면 100m 이하만 허용
    if (typeof acc === "number" && acc > 0 && acc > 100) {
      return false;
    }
    return true;
  }

  private handleLocation(loc: Location.LocationObject) {
    this.lastKnownCoords = {
      lat: loc.coords.latitude,
      lng: loc.coords.longitude,
    };

    if (this.isPaused) {
      this.emit();
      return;
    }

    if (!this.isValidLocation(loc)) {
      return;
    }

    const point: TrackPoint = {
      lat: loc.coords.latitude,
      lng: loc.coords.longitude,
      timestampMs: typeof loc.timestamp === "number" ? loc.timestamp : Date.now(),
      speedMps:
        typeof loc.coords.speed === "number" && loc.coords.speed >= 0
          ? loc.coords.speed
          : null,
    };

    const prev = this.lastAcceptedLocation;
    if (prev) {
      const deltaMeters = haversineMeters(
        prev.coords.latitude,
        prev.coords.longitude,
        loc.coords.latitude,
        loc.coords.longitude,
      );
      const rawDtMs = loc.timestamp - prev.timestamp;
      const dtSec = (rawDtMs > 0 ? rawDtMs : 1000) / 1000;

      if (deltaMeters >= 0.5) {
        this.distanceMeters += deltaMeters;
        const kmDelta = deltaMeters / 1000;
        const rawPace = Math.floor(dtSec / kmDelta);
        this.currentPaceSecPerKm = Math.max(90, Math.min(2400, rawPace));
      }
    }

    this.lastAcceptedLocation = loc;
    this.points = [...this.points, point];
    this.emit();
  }

  setPaused(paused: boolean) {
    this.isPaused = paused;
    if (paused) {
      this.lastAcceptedLocation = null;
      this.currentPaceSecPerKm = null;
      this.emit();
    }
  }

  reset(distanceMeters = 0, points: TrackPoint[] = []) {
    this.isPaused = false;
    this.lastAcceptedLocation = null;
    this.distanceMeters = distanceMeters;
    this.points = points;
    this.currentPaceSecPerKm = null;
    this.emit();
  }

  async requestAndStart(): Promise<{ granted: boolean; message?: string }> {
    const fgPerm = await Location.requestForegroundPermissionsAsync();
    if (fgPerm.status !== "granted") {
      return {
        granted: false,
        message: "위치 권한이 거부되어 GPS 거리 측정을 시작할 수 없어요.",
      };
    }

    try {
      const last = await Location.getLastKnownPositionAsync();
      if (last) {
        this.lastKnownCoords = {
          lat: last.coords.latitude,
          lng: last.coords.longitude,
        };
        this.emit();
      }
    } catch {
      // ignore if unavailable on emulator
    }

    await this.stopUpdates();
    this.subscription = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 1000,
        distanceInterval: 0.5,
      },
      (loc) => this.handleLocation(loc),
    );

    return { granted: true };
  }

  async fetchCurrentOrLastCoords(): Promise<{ lat: number; lng: number } | null> {
    if (this.lastKnownCoords) return this.lastKnownCoords;
    try {
      const pos = await Location.getLastKnownPositionAsync();
      if (pos) {
        const coords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        this.lastKnownCoords = coords;
        return coords;
      }
    } catch {
      // ignore
    }
    return null;
  }

  async stopUpdates() {
    if (this.subscription) {
      this.subscription.remove();
      this.subscription = null;
    }
  }
}

export function computeEffectivePace(
  currentPaceSecPerKm: number | null,
  distanceMeters: number,
  elapsedMs: number,
): string {
  const avg = PaceCalculator.computeAvgPaceSecPerKm(distanceMeters, elapsedMs);
  return PaceCalculator.formatPace(currentPaceSecPerKm ?? avg);
}
