const MAX_SAMPLES = 250;

function createLatencyWindow() {
  return {
    samples: [],
    count: 0,
    totalMs: 0,
    maxMs: 0,
  };
}

function recordSample(win, ms) {
  const safeMs = Number.isFinite(ms) && ms >= 0 ? ms : 0;
  win.count += 1;
  win.totalMs += safeMs;
  if (safeMs > win.maxMs) win.maxMs = safeMs;
  if (win.samples.length < MAX_SAMPLES) {
    win.samples.push(safeMs);
  } else {
    win.samples[win.count % MAX_SAMPLES] = safeMs;
  }
}

function summarizeWindow(win) {
  if (win.count === 0) {
    return { count: 0, avgMs: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  }
  const sorted = [...win.samples].sort((a, b) => a - b);
  const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  const p99Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99));
  return {
    count: win.count,
    avgMs: Number((win.totalMs / win.count).toFixed(2)),
    p95Ms: Number(sorted[p95Idx].toFixed(2)),
    p99Ms: Number(sorted[p99Idx].toFixed(2)),
    maxMs: Number(win.maxMs.toFixed(2)),
  };
}

const state = {
  startedAt: Date.now(),
  cacheHits: 0,
  cacheMisses: 0,
  cacheErrors: 0,
  cacheInvalidations: 0,
  singleFlightCoalesced: 0,
  duplicateEventsDropped: 0,
  failedApiRequests: 0,
  roomCreateCount: 0,
  roomJoinCount: 0,
  roomStartCount: 0,
  questionTransitionCount: 0,
  answerSubmissionCount: 0,
  questionCompletionCount: 0,
  recentRooms: new Map(), // roomCode -> lastSeenMs
  redisLatency: createLatencyWindow(),
  dbLatency: createLatencyWindow(),
  apiLatency: createLatencyWindow(),
  roomJoinLatency: createLatencyWindow(),
  transitionLatency: createLatencyWindow(),
};

const ACTIVE_ROOM_TTL_MS = 10 * 60 * 1000;

export function recordCacheHit(ms = 0) {
  state.cacheHits += 1;
  if (ms > 0) recordSample(state.redisLatency, ms);
}

export function recordCacheMiss(ms = 0) {
  state.cacheMisses += 1;
  if (ms > 0) recordSample(state.redisLatency, ms);
}

export function recordCacheError(ms = 0) {
  state.cacheErrors += 1;
  if (ms > 0) recordSample(state.redisLatency, ms);
}

export function recordCacheInvalidation(count = 1) {
  state.cacheInvalidations += Math.max(1, count);
}

export function recordSingleFlightCoalesced() {
  state.singleFlightCoalesced += 1;
}

export function recordDuplicateEventDropped() {
  state.duplicateEventsDropped += 1;
}

export function recordDbLatency(ms) {
  recordSample(state.dbLatency, ms);
}

export function recordApiLatency(ms, failed = false) {
  recordSample(state.apiLatency, ms);
  if (failed) state.failedApiRequests += 1;
}

export function recordRoomActivity(roomCode) {
  if (!roomCode) return;
  const now = Date.now();
  state.recentRooms.set(String(roomCode), now);
  if (state.recentRooms.size > 500) {
    for (const [code, seen] of state.recentRooms) {
      if (now - seen > ACTIVE_ROOM_TTL_MS) state.recentRooms.delete(code);
    }
  }
}

export function recordRoomCreate() {
  state.roomCreateCount += 1;
}

export function recordRoomJoinLatency(ms) {
  state.roomJoinCount += 1;
  recordSample(state.roomJoinLatency, ms);
}

export function recordRoomStart() {
  state.roomStartCount += 1;
}

export function recordTransitionLatency(ms) {
  state.questionTransitionCount += 1;
  recordSample(state.transitionLatency, ms);
}

export function recordAnswerSubmission(completedQuestion = false) {
  state.answerSubmissionCount += 1;
  if (completedQuestion) {
    state.questionCompletionCount += 1;
  }
}

export function getMetricsSnapshot() {
  const now = Date.now();
  let activeSessions = 0;
  for (const [, seen] of state.recentRooms) {
    if (now - seen <= ACTIVE_ROOM_TTL_MS) activeSessions += 1;
  }

  const totalLookups = state.cacheHits + state.cacheMisses;
  const hitRatio = totalLookups > 0 ? Number((state.cacheHits / totalLookups).toFixed(4)) : 0;

  return {
    uptimeSeconds: Math.round((now - state.startedAt) / 1000),
    cache: {
      hits: state.cacheHits,
      misses: state.cacheMisses,
      errors: state.cacheErrors,
      invalidations: state.cacheInvalidations,
      singleFlightCoalesced: state.singleFlightCoalesced,
      hitRatio,
    },
    multiplayer: {
      activeRoomsEstimated: activeSessions,
      roomCreateCount: state.roomCreateCount,
      roomJoinCount: state.roomJoinCount,
      roomStartCount: state.roomStartCount,
      questionTransitionCount: state.questionTransitionCount,
      answerSubmissionCount: state.answerSubmissionCount,
      questionCompletionCount: state.questionCompletionCount,
      duplicateEventsDropped: state.duplicateEventsDropped,
    },
    errors: {
      failedApiRequests: state.failedApiRequests,
    },
    latency: {
      redis: summarizeWindow(state.redisLatency),
      database: summarizeWindow(state.dbLatency),
      api: summarizeWindow(state.apiLatency),
      roomJoin: summarizeWindow(state.roomJoinLatency),
      questionTransition: summarizeWindow(state.transitionLatency),
    },
  };
}
