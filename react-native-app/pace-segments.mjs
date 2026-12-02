const segmentMeters = 100;
const maxSampleGapSeconds = 10;

function addSegment(segments, startDistanceMeters, endDistanceMeters, movingSeconds, valid) {
  segments.push({ startDistanceMeters, endDistanceMeters, movingSeconds, valid });
}

export function completePaceSegments({ completed = [], pending } = {}) {
  return pending ? [...completed, { ...pending, valid: false }] : completed;
}

export function recordPaceSample(state, start, end, seconds, reliable = true) {
  if (!state) state = { completed: [], pending: null };
  if (!reliable || seconds > maxSampleGapSeconds) {
    if (state.pending) state.completed.push({ ...state.pending, valid: false });
    addSegment(state.completed, start, end, seconds, false);
    state.pending = null;
    return state;
  }

  let from = start;
  while (from < end) {
    const boundary = (Math.floor(from / segmentMeters) + 1) * segmentMeters;
    const to = Math.min(end, boundary);
    const partSeconds = seconds * ((to - from) / (end - start));
    const pending = state.pending ?? {
      startDistanceMeters: from,
      movingSeconds: 0,
    };
    pending.endDistanceMeters = to;
    pending.movingSeconds += partSeconds;

    if (to === boundary) {
      const valid = pending.startDistanceMeters === boundary - segmentMeters;
      state.completed.push({ ...pending, valid });
      state.pending = null;
    } else {
      state.pending = pending;
    }
    from = to;
  }
  return state;
}
