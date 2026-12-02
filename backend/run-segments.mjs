import { analyzeRunSegments } from "./run-segment-analysis.mjs";
import { cadenceSpm, compareCadenceByThird, normalizeCadence } from "./cadence.mjs";

export const maxSegmentBodyBytes = 128 * 1024;
const maxSegments = 1000;

export function normalizeRunSegments(input) {
  const { clientRunId, segments } = input ?? {};
  if (typeof clientRunId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(clientRunId) ||
      !Array.isArray(segments) || segments.length === 0 || segments.length > maxSegments) {
    return null;
  }

  const normalized = [];
  let previousEnd = 0;
  for (const segment of segments) {
    const { startDistanceMeters, endDistanceMeters, movingSeconds, valid, cadence: rawCadence } = segment ?? {};
    if (!Number.isFinite(startDistanceMeters) || startDistanceMeters < previousEnd ||
        !Number.isFinite(endDistanceMeters) || endDistanceMeters <= startDistanceMeters ||
        !Number.isFinite(movingSeconds) || movingSeconds <= 0 || typeof valid !== "boolean") {
      return null;
    }
    const sample = { startDistanceMeters, endDistanceMeters, movingSeconds, valid };
    if (rawCadence != null) {
      const cadence = normalizeCadence(rawCadence, Math.round(movingSeconds * 1000));
      if (!valid || !cadence) return null;
      sample.cadence = cadence;
    }
    normalized.push(sample);
    previousEnd = endDistanceMeters;
  }
  return { clientRunId, segments: normalized };
}

export function createRunSegments(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS run_segments (
      run_id TEXT PRIMARY KEY NOT NULL REFERENCES runs(id),
      payload TEXT NOT NULL
    ) STRICT;
  `);
  const findRun = db.prepare("SELECT client_run_id, payload FROM runs WHERE id = ? AND user_id = ?");
  const insert = db.prepare(`
    INSERT INTO run_segments (run_id, payload) VALUES (?, ?)
    ON CONFLICT (run_id) DO NOTHING
  `);
  const findSegments = db.prepare("SELECT payload FROM run_segments WHERE run_id = ?");
  const findOwnedSegments = db.prepare(`
    SELECT runs.payload AS summary, run_segments.payload AS segments
    FROM runs LEFT JOIN run_segments ON run_segments.run_id = runs.id
    WHERE runs.id = ? AND runs.user_id = ?
  `);

  return {
    analyze(userId, runId) {
      const saved = findOwnedSegments.get(runId, userId);
      if (!saved) return null;
      const { distanceMeters, cadence } = JSON.parse(saved.summary);
      const segments = JSON.parse(saved.segments ?? "[]");
      return {
        ...analyzeRunSegments(distanceMeters, segments),
        cadence: cadence ?? null,
        cadenceSpm: cadenceSpm(cadence),
        cadenceComparison: compareCadenceByThird(distanceMeters, segments),
        segments: segments.map((segment) => ({ ...segment,
          cadence: segment.cadence ?? null, cadenceSpm: cadenceSpm(segment.cadence),
        })),
      };
    },
    save(userId, runId, { clientRunId, segments }) {
      const run = findRun.get(runId, userId);
      if (!run) return { status: 404, body: { error: "not_found" } };
      if (run.client_run_id !== clientRunId) {
        return { status: 409, body: { error: "client_run_id_conflict" } };
      }

      const { distanceMeters, movingSeconds } = JSON.parse(run.payload);
      const segmentSeconds = segments.reduce((sum, segment) => sum + segment.movingSeconds, 0);
      // The mobile summary rounds distance and truncates elapsed time to whole units.
      if (distanceMeters <= 0 || segments.at(-1).endDistanceMeters > distanceMeters + 0.5 ||
          segmentSeconds >= movingSeconds + 1) {
        return { status: 400, body: { error: "invalid_run_segments" } };
      }

      const payload = JSON.stringify(segments);
      const { changes } = insert.run(runId, payload);
      if (!changes && findSegments.get(runId).payload !== payload) {
        return { status: 409, body: { error: "run_segments_conflict" } };
      }
      return { status: changes ? 201 : 200, body: { runId, clientRunId, segmentCount: segments.length } };
    },
  };
}
