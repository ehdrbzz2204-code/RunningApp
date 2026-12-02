import { summarizeGrowth } from "./run-growth.mjs";
import { cadenceSpm } from "./cadence.mjs";

const sortTime = "COALESCE(json_extract(runs.payload, '$.finishedAt'), '')";
const runIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function normalizeFinishedAt(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) {
    return null;
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const expected = value.length === 20 ? value.replace("Z", ".000Z") : value;
  return date.toISOString() === expected ? expected : null;
}

export function readHistoryQuery(search) {
  const query = new URLSearchParams(search);
  const limit = query.get("limit") ?? "20";
  const cursor = query.get("cursor");
  if (!/^(?:[1-9]\d?|100)$/.test(limit) || (cursor !== null && !runIdPattern.test(cursor)) ||
      query.getAll("limit").length > 1 || query.getAll("cursor").length > 1) {
    return null;
  }
  return { limit: Number(limit), cursor };
}

const koreaOffsetMs = 9 * 60 * 60 * 1000;

export function readStatsQuery(search, now = Date.now()) {
  const query = new URLSearchParams(search);
  const period = query.get("period");
  const date = query.get("date") ?? new Date(now + koreaOffsetMs).toISOString().slice(0, 10);
  if ((period !== "week" && period !== "month") || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      query.getAll("period").length !== 1 || query.getAll("date").length > 1) return null;

  const midnight = normalizeFinishedAt(date + "T00:00:00Z");
  if (midnight === null) return null;
  const start = new Date(midnight);
  if (period === "week") {
    start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  } else {
    start.setUTCDate(1);
  }
  const end = new Date(start);
  if (period === "week") {
    end.setUTCDate(end.getUTCDate() + 7);
  } else {
    end.setUTCMonth(end.getUTCMonth() + 1);
  }

  const from = new Date(start.getTime() - koreaOffsetMs).toISOString();
  const to = new Date(end.getTime() - koreaOffsetMs).toISOString();
  if (start.toISOString().length !== 24 || end.toISOString().length !== 24 ||
      from.length !== 24 || to.length !== 24) return null;
  return {
    period,
    timeZone: "Asia/Seoul",
    startDate: start.toISOString().slice(0, 10),
    endDateExclusive: end.toISOString().slice(0, 10),
    from,
    to,
  };
}

export function createRunHistory(db) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS runs_history_order
    ON runs(user_id, COALESCE(json_extract(payload, '$.finishedAt'), '') DESC, id DESC)
  `);
  const findCursor = db.prepare(`
    SELECT ${sortTime} AS sortTime FROM runs WHERE user_id = ? AND id = ?
  `);
  const select = `
    SELECT runs.id, runs.payload, mission_attempts.outcome
    FROM runs
    LEFT JOIN mission_attempts ON mission_attempts.run_id = runs.id
      AND mission_attempts.user_id = runs.user_id
    WHERE runs.user_id = ?
  `;
  const order = `ORDER BY ${sortTime} DESC, runs.id DESC LIMIT ?`;
  const firstPage = db.prepare(`${select} ${order}`);
  const nextPage = db.prepare(`${select} AND (${sortTime}, runs.id) < (?, ?) ${order}`);
  const summarize = db.prepare(`
    SELECT count(*) AS runCount,
           total(json_extract(payload, '$.distanceMeters')) AS totalDistanceMeters,
           total(json_extract(payload, '$.movingSeconds')) AS totalMovingSeconds
    FROM runs
    WHERE user_id = ? AND ${sortTime} >= ? AND ${sortTime} < ?
  `);
  const growthRecords = db.prepare(`
    WITH candidates AS NOT MATERIALIZED (
      SELECT runs.id, runs.user_id, ${sortTime} AS finished_at,
             json_extract(runs.payload, '$.type') AS run_type,
             json_extract(runs.payload, '$.distanceMeters') AS distance,
             json_extract(runs.payload, '$.movingSeconds') AS seconds,
             mission_attempts.mission, mission_attempts.goal
      FROM runs
      LEFT JOIN mission_attempts ON mission_attempts.run_id = runs.id AND mission_attempts.user_id = runs.user_id
      WHERE runs.user_id = ? AND ${sortTime} > ''
        AND json_extract(runs.payload, '$.distanceMeters') >= 100
        AND json_extract(runs.payload, '$.movingSeconds') > 0
    ), latest AS (
      SELECT * FROM candidates ORDER BY finished_at DESC, id DESC LIMIT 1
    ), comparable AS (
      SELECT c.* FROM candidates c CROSS JOIN latest l
      WHERE c.run_type = l.run_type AND c.distance BETWEEN l.distance * 0.8 AND l.distance * 1.2
        AND (c.id = l.id OR c.run_type <> 'mission' OR (
          json_extract(c.mission, '$.type') = json_extract(l.mission, '$.type')
          AND json_extract(c.goal, '$.type') = json_extract(l.goal, '$.type')
          AND json_extract(c.mission, '$.targetDistanceMeters')
            BETWEEN json_extract(l.mission, '$.targetDistanceMeters') * 0.8
            AND json_extract(l.mission, '$.targetDistanceMeters') * 1.2
          AND json_extract(c.mission, '$.maxPaceSecondsPerKm')
            BETWEEN json_extract(l.mission, '$.maxPaceSecondsPerKm') * 0.8
            AND json_extract(l.mission, '$.maxPaceSecondsPerKm') * 1.2
          AND (json_extract(c.mission, '$.minPaceSecondsPerKm') IS NULL) =
              (json_extract(l.mission, '$.minPaceSecondsPerKm') IS NULL)
          AND (json_extract(l.mission, '$.minPaceSecondsPerKm') IS NULL OR
            json_extract(c.mission, '$.minPaceSecondsPerKm')
              BETWEEN json_extract(l.mission, '$.minPaceSecondsPerKm') * 0.8
              AND json_extract(l.mission, '$.minPaceSecondsPerKm') * 1.2)
        ))
      ORDER BY c.finished_at DESC, c.id DESC LIMIT 5
    )
    SELECT c.id, c.finished_at, c.distance, c.seconds, run_segments.payload AS segments
    FROM comparable c LEFT JOIN run_segments ON run_segments.run_id = c.id
    ORDER BY c.finished_at DESC, c.id DESC
  `);

  function list(userId, { limit, cursor }) {
    const anchor = cursor === null ? null : findCursor.get(userId, cursor);
    if (cursor !== null && !anchor) return null;

    const rows = anchor
      ? nextPage.all(userId, anchor.sortTime, cursor, limit + 1)
      : firstPage.all(userId, limit + 1);
    const items = rows.slice(0, limit).map(({ id, payload, outcome }) => {
      const run = JSON.parse(payload);
      return {
        id,
        ...run,
        finishedAt: run.finishedAt ?? null,
        cadence: run.cadence ?? null,
        cadenceSpm: cadenceSpm(run.cadence),
        averagePaceSecondsPerKm: run.distanceMeters > 0
          ? Math.round(run.movingSeconds / (run.distanceMeters / 1000))
          : null,
        missionResult: outcome === null ? null : JSON.parse(outcome),
      };
    });
    return { items, nextCursor: rows.length > limit ? items.at(-1).id : null };
  }

  function stats(userId, { from, to, ...period }) {
    const totals = summarize.get(userId, from, to);
    const { totalDistanceMeters, totalMovingSeconds } = totals;
    return {
      ...period,
      ...totals,
      averagePaceSecondsPerKm: totalDistanceMeters > 0
        ? Math.round(totalMovingSeconds / (totalDistanceMeters / 1000))
        : null,
    };
  }

  function growth(userId) {
    const records = growthRecords.all(userId).map((row) => ({
      id: row.id,
      finishedAt: row.finished_at,
      distanceMeters: row.distance,
      movingSeconds: row.seconds,
      segments: JSON.parse(row.segments ?? "[]"),
    }));
    return summarizeGrowth(records);
  }

  return { list, stats, growth };
}
