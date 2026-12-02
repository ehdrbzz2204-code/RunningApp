import * as Location from "expo-location";
import * as Tasks from "expo-task-manager";
import { read, write } from "./api";
const TASK = "running-position";
let chain = Promise.resolve();
function locked(fn) {
  const next = chain.then(fn);
  chain = next.catch(() => {});
  return next;
}
export const currentRun = () => read("active-run", null);
export const elapsed = (r) =>
  r.elapsedMs + (r.since ? Date.now() - r.since : 0);
function distance(a, b) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((a.latitude - b.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      Math.sin(((a.longitude - b.longitude) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}
Tasks.defineTask(TASK, ({ data, error }) =>
  locked(async () => {
    if (error || !data) return;
    const r = await currentRun();
    if (!r?.since) return;
    for (const loc of data.locations) {
      if (
        loc.timestamp < r.since ||
        loc.timestamp <= r.lastTime ||
        loc.coords.accuracy > 50
      )
        continue;
      const point = {
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
      };
      const delta = r.last ? distance(r.last, point) : 0;
      if (
        r.last &&
        (delta < 2 || delta / ((loc.timestamp - r.lastTime) / 1000) > 12)
      )
        continue;
      if (r.last) r.currentPaceSeconds = Math.round((loc.timestamp - r.lastTime) / delta);
      r.meters += delta;
      r.last = point;
      r.lastTime = loc.timestamp;
      r.segments[r.segments.length - 1].push(point);
    }
    await write("active-run", r);
  }),
);
export async function startRun(userId, type, mission, base) {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) throw Error("위치 권한을 허용해 주세요.");
  const r = base || {
    userId,
    type,
    mission,
    id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2),
    meters: 0,
    elapsedMs: 0,
    segments: [],
    baseMeters: 0,
    baseMs: 0,
  };
  await locked(() =>
    write("active-run", {
      ...r,
      suspended: false,
      currentPaceSeconds: null,
      since: Date.now(),
      last: null,
      lastTime: 0,
      segments: [...r.segments, []],
    }),
  );
  try {
    await Location.startLocationUpdatesAsync(TASK, {
      accuracy: Location.Accuracy.High,
      timeInterval: 1000,
      distanceInterval: 2,
      foregroundService: {
        notificationTitle: "러닝 측정 중",
        notificationBody: "거리와 경로를 기록하고 있어요.",
      },
    });
  } catch (e) {
    await write("active-run", base || null);
    throw e;
  }
  return currentRun();
}
export async function pauseRun(suspended = false) {
  if (await Location.hasStartedLocationUpdatesAsync(TASK))
    await Location.stopLocationUpdatesAsync(TASK);
  return locked(async () => {
    const r = await currentRun();
    if (!r) return null;
    const paused = {
      ...r,
      elapsedMs: elapsed(r),
      since: null,
      suspended,
      last: null,
    };
    await write("active-run", paused);
    return paused;
  });
}
