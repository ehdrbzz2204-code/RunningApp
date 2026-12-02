const segmentMeters = 100;
const speedChangeThreshold = 0.2;
const lateSlowdownThreshold = 0.1;
const minimumBaselineSegments = 2;
const maximumBaselineSegments = 3;
const minimumEventSegments = 2;

function average(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function measuredSegments(segments) {
  return segments.filter((segment) => {
    const { startDistanceMeters: start, endDistanceMeters: end, movingSeconds, valid } = segment ?? {};
    return valid === true && Number.isFinite(start) && start >= 0 && end - start === segmentMeters &&
      Number.isFinite(movingSeconds) && movingSeconds > 0 &&
      Number.isFinite(segmentMeters / movingSeconds) && Number.isFinite(movingSeconds * 10);
  });
}

function splitContinuous(segments) {
  const groups = [];
  for (const segment of segments) {
    const current = groups.at(-1);
    if (current?.at(-1).endDistanceMeters === segment.startDistanceMeters) current.push(segment);
    else groups.push([segment]);
  }
  return groups;
}

function speedChange(speed, baseline) {
  const ratio = speed / baseline;
  if (ratio >= 1 + speedChangeThreshold) return "acceleration";
  if (ratio <= 1 - speedChangeThreshold) return "deceleration";
  return null;
}

function detectSpeedChanges(groups) {
  const events = [];
  for (const group of groups) {
    const speeds = group.map(({ movingSeconds }) => segmentMeters / movingSeconds);
    let recent = speeds.slice(0, minimumBaselineSegments);
    for (let i = minimumBaselineSegments; i < group.length;) {
      const baseline = average(recent);
      const type = speedChange(speeds[i], baseline);
      if (!type) {
        recent = [...recent, speeds[i]].slice(-maximumBaselineSegments);
        i++;
        continue;
      }

      let end = i + 1;
      while (end < group.length && speedChange(speeds[end], baseline) === type) end++;
      if (end - i >= minimumEventSegments) {
        const changed = speeds.slice(i, end);
        const averageSpeed = average(changed);
        events.push({
          id: `event-${events.length + 1}`,
          type,
          startDistanceMeters: group[i].startDistanceMeters,
          endDistanceMeters: group[end - 1].endDistanceMeters,
          baselineSpeedMetersPerSecond: baseline,
          averageSpeedMetersPerSecond: averageSpeed,
          changeRatio: averageSpeed / baseline - 1,
        });
        recent = changed.slice(-maximumBaselineSegments);
      }
      // A one-segment change does not alter the reference pace.
      i = end;
    }
  }
  return events;
}

function compareLatePace(distanceMeters, segments) {
  if (segments.length < 6 || !Number.isFinite(distanceMeters) || distanceMeters <= 0) return null;
  const early = segments.filter((segment) => segment.endDistanceMeters <= distanceMeters / 3);
  const late = segments.filter((segment) => segment.startDistanceMeters >= distanceMeters * 2 / 3);
  if (early.length < 2 || late.length < 2) return null;

  const earlyPaceSecondsPerKm = average(early.map(({ movingSeconds }) => movingSeconds * 10));
  const latePaceSecondsPerKm = average(late.map(({ movingSeconds }) => movingSeconds * 10));
  const ratio = latePaceSecondsPerKm / earlyPaceSecondsPerKm;
  return {
    earlyPaceSecondsPerKm,
    latePaceSecondsPerKm,
    earlySegmentCount: early.length,
    lateSegmentCount: late.length,
    changeRatio: ratio - 1,
    slowedDown: ratio >= 1 + lateSlowdownThreshold,
  };
}

export function analyzeRunSegments(distanceMeters, segments = []) {
  const valid = measuredSegments(segments);
  const paceValues = valid.map(({ movingSeconds }) => movingSeconds * 10);
  const meanPace = paceValues.length ? average(paceValues) : null;
  const standardDeviation = paceValues.length >= 2
    ? Math.sqrt(average(paceValues.map((pace) => (pace - meanPace) ** 2))) : null;
  const groups = splitContinuous(valid);
  const canDetectSpeedChanges = groups.some((group) =>
    group.length >= minimumBaselineSegments + minimumEventSegments);

  return {
    status: valid.length >= 2 ? "ready" : "insufficient_data",
    validSegmentCount: valid.length,
    excludedSegmentCount: segments.length - valid.length,
    meanPaceSecondsPerKm: meanPace,
    paceStandardDeviationSecondsPerKm: standardDeviation,
    paceCoefficientOfVariation: standardDeviation === null ? null : standardDeviation / meanPace,
    latePace: compareLatePace(distanceMeters, valid),
    speedChanges: canDetectSpeedChanges ? detectSpeedChanges(groups) : null,
  };
}
