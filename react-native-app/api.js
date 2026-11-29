import Storage from "@react-native-async-storage/async-storage";
export const apiRoot =
  process.env.EXPO_PUBLIC_API_URL || "http://10.0.2.2:3000";
export const dayKey = (time = Date.now()) =>
  new Date(new Date(time).getTime() + 9 * 3600000).toISOString().slice(0, 10);
export async function request(
  path,
  token,
  body,
  method = body ? "POST" : "GET",
) {
  const response = await fetch(apiRoot + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "서버 연결을 확인해 주세요.");
  return data;
}
export const read = async (key, fallback) =>
  JSON.parse(await Storage.getItem(key)) ?? fallback;
export const write = (key, value) =>
  Storage.setItem(key, JSON.stringify(value));
export async function dashboard(session) {
  const {
    accessToken: t,
    user: { id },
  } = session;
  const queueKey = "queue:" + id;
  let queue = await read(queueKey, []);
  while (queue.length) {
    await request("/runs", t, queue[0]);
    queue = queue.slice(1);
    await write(queueKey, queue);
  }
  const [assessment, goal, offers] = await Promise.all([
    request("/assessment", t),
    request("/goals/active", t),
    request("/missions/recommend", t, { date: dayKey() }),
  ]);
  let cursor,
    history = [];
  do {
    const page = await request(
      "/runs?limit=100" +
        (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
      t,
    );
    history.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  const result = {
    assessment,
    ...goal,
    missions: offers.missions || [],
    history,
    sync: Date.now(),
  };
  await write("dashboard:" + id, result);
  return result;
}
export const km = (meters) => (meters / 1000).toFixed(2);
export function clock(seconds) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}
export const pace = (meters, seconds) =>
  meters > 0 ? clock(Math.round((seconds * 1000) / meters)) + " /km" : "— /km";
export const goalText = (g) =>
  g?.type === "distance"
    ? km(g.targetDistanceMeters) + " km 완주"
    : g
      ? clock(g.targetPaceSecondsPerKm) + " /km"
      : "목표 미설정";
