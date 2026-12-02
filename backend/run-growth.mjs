import { analyzeRunSegments } from "./run-segment-analysis.mjs";

function average(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function weightedPace(runs) {
  const distance = runs.reduce((sum, run) => sum + run.distanceMeters, 0);
  const seconds = runs.reduce((sum, run) => sum + run.movingSeconds, 0);
  return distance ? seconds * 1000 / distance : null;
}

function compareMetric(runs, field, baselineValue) {
  const [latest, ...previous] = runs;
  const samples = previous.filter((run) => run[field] !== null);
  const latestValue = latest?.[field] ?? null;
  const baseline = samples.length ? baselineValue(samples) : null;
  return {
    usedRunCount: samples.length + Number(latestValue !== null),
    latest: latestValue,
    baseline,
    change: latestValue !== null && baseline !== null ? latestValue - baseline : null,
  };
}

export function summarizeGrowth(records) {
  const runs = records.map(({ id, finishedAt, distanceMeters, movingSeconds, segments }) => {
    const analysis = analyzeRunSegments(distanceMeters, segments);
    return {
      id,
      finishedAt,
      distanceMeters,
      movingSeconds,
      pace: movingSeconds * 1000 / distanceMeters,
      paceVariation: analysis.paceCoefficientOfVariation,
      lateSlowdown: analysis.latePace?.changeRatio ?? null,
      speedChanges: analysis.speedChanges,
    };
  });
  const speedSamples = runs.filter((run) => run.speedChanges !== null);
  const repeatedSpeedChanges = speedSamples.length >= 3
    ? ["acceleration", "deceleration"].flatMap((type) => {
      const runIds = speedSamples.filter((run) => run.speedChanges.some((event) => event.type === type))
        .map((run) => run.id);
      return runIds.length >= 2 ? [{ type, runIds }] : [];
    }) : [];

  return {
    status: runs.length < 2 ? "insufficient_data" : runs.length === 2 ? "comparison" : "trend",
    from: runs.at(-1)?.finishedAt ?? null,
    to: runs[0]?.finishedAt ?? null,
    runIds: runs.map((run) => run.id),
    averagePace: {
      ...compareMetric(runs, "pace", weightedPace),
      combinedSecondsPerKm: weightedPace(runs),
    },
    paceVariation: compareMetric(runs, "paceVariation", (samples) => average(samples.map((run) => run.paceVariation))),
    lateSlowdown: compareMetric(runs, "lateSlowdown", (samples) => average(samples.map((run) => run.lateSlowdown))),
    repeatedSpeedChanges: { usedRunCount: speedSamples.length, patterns: repeatedSpeedChanges },
  };
}
