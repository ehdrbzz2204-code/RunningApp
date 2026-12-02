export function normalizeCadence(value, maxMeasuredMilliseconds) {
  const { steps, measuredMilliseconds } = value ?? {};
  if (!Number.isSafeInteger(steps) || steps <= 0 ||
      !Number.isSafeInteger(measuredMilliseconds) || measuredMilliseconds < 5000 ||
      measuredMilliseconds > maxMeasuredMilliseconds || steps * 1000 / measuredMilliseconds > 6) return null;
  return { steps, measuredMilliseconds };
}

export function cadenceSpm(cadence) {
  return cadence ? Math.round(cadence.steps * 60_000 / cadence.measuredMilliseconds) : null;
}

export function compareCadenceByThird(distanceMeters, segments) {
  const usable = segments.filter(segment => segment.valid && segment.cadence &&
    segment.endDistanceMeters - segment.startDistanceMeters === 100);
  const early = usable.filter(segment => segment.endDistanceMeters <= distanceMeters / 3);
  const late = usable.filter(segment => segment.startDistanceMeters >= distanceMeters * 2 / 3);
  // Require multiple measured splits per part. This is an app data-coverage rule.
  if (early.length < 2 || late.length < 2) return null;

  function summarize(group) {
    const totals = group.reduce((sum, { cadence, movingSeconds }) => ({
      steps: sum.steps + cadence.steps,
      measuredMilliseconds: sum.measuredMilliseconds + cadence.measuredMilliseconds,
      movingSeconds: sum.movingSeconds + movingSeconds,
    }), { steps: 0, measuredMilliseconds: 0, movingSeconds: 0 });
    return {
      startDistanceMeters: group[0].startDistanceMeters,
      endDistanceMeters: group.at(-1).endDistanceMeters,
      segmentCount: group.length,
      cadenceSpm: cadenceSpm(totals),
      paceSecondsPerKm: Math.round(totals.movingSeconds * 10 / group.length),
    };
  }

  return { early: summarize(early), late: summarize(late) };
}
