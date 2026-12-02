const segmentMeters = 100;
const maxGpsAgeMs = 3000;

export function cadenceObservation(run, steps, time) {
  const gpsIsRecent = run.last && !run.paceSampleUncertain && time >= run.lastTime && time - run.lastTime <= maxGpsAgeMs;
  return { steps, time, bucket: gpsIsRecent ? Math.floor((run.meters - run.baseMeters) / segmentMeters) : null };
}

function addSample(total, steps, measuredMilliseconds) {
  return { steps: (total?.steps ?? 0) + steps, measuredMilliseconds: (total?.measuredMilliseconds ?? 0) + measuredMilliseconds };
}

export function recordCadenceInterval(state, previous, next) {
  const steps = next.steps - previous.steps;
  const milliseconds = next.time - previous.time;
  if (!Number.isSafeInteger(steps) || steps <= 0 || milliseconds <= 0 || milliseconds > 10_000 ||
      steps * 1000 / milliseconds > 6) return state;
  const total = addSample(state?.total, steps, milliseconds);
  const bySegment = state?.bySegment ?? {};
  if (next.bucket !== null && previous.bucket === next.bucket) {
    bySegment[next.bucket] = addSample(bySegment[next.bucket], steps, milliseconds);
  }
  return { total, bySegment };
}

export function measuredCadence(sample, maxMilliseconds) {
  return sample?.measuredMilliseconds >= 5000 && sample.measuredMilliseconds <= maxMilliseconds ? sample : null;
}

export function withSegmentCadence(segments, cadence) {
  return segments.map(segment => {
    if (!segment.valid || segment.startDistanceMeters % segmentMeters !== 0 ||
        segment.endDistanceMeters - segment.startDistanceMeters !== segmentMeters) return segment;
    const duration = Math.round(segment.movingSeconds * 1000);
    const sample = measuredCadence(cadence?.bySegment?.[segment.startDistanceMeters / segmentMeters], duration);
    return sample && sample.measuredMilliseconds >= duration / 2 ? { ...segment, cadence: sample } : segment;
  });
}
