import {
  getRedisClient,
  getRedisStatus,
  isCircuitOpen,
  markRedisFailure,
  markRedisSuccess,
} from './redisClient.mjs';
import {
  recordCacheError,
  recordCacheHit,
  recordCacheInvalidation,
  recordCacheMiss,
  recordDuplicateEventDropped,
  recordSingleFlightCoalesced,
} from './metrics.mjs';

const LOG_CACHE_EVENTS = process.env.CACHE_DEBUG_LOGS === '1';

// Bounded in-process single-flight deduplication map (prevents cache stampedes)
const inFlightLoads = new Map();

// Fast in-process fallback version counter (used when Redis is absent/degraded)
const localVersions = new Map();

function logEvent(level, event, meta = {}) {
  if (!LOG_CACHE_EVENTS && level === 'debug') return;
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    scope: 'redis-cache',
    level,
    event,
    ...meta,
  });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

function withJitter(ttlSeconds, jitterSeconds = 0) {
  const base = Math.max(1, Math.floor(ttlSeconds));
  const jitter = jitterSeconds > 0 ? Math.floor(Math.random() * jitterSeconds) : 0;
  return base + jitter;
}

function safeRedis() {
  if (isCircuitOpen()) return null;
  return getRedisClient();
}

export async function getCache(key) {
  const client = safeRedis();
  if (!client) return null;

  const start = performance.now();
  try {
    const value = await client.get(key);
    const ms = performance.now() - start;
    markRedisSuccess();
    if (value !== null && value !== undefined) {
      recordCacheHit(ms);
      logEvent('debug', 'cache_hit', { key, ms: Number(ms.toFixed(2)) });
      return value;
    }
    recordCacheMiss(ms);
    logEvent('debug', 'cache_miss', { key, ms: Number(ms.toFixed(2)) });
    return null;
  } catch (err) {
    const ms = performance.now() - start;
    markRedisFailure();
    recordCacheError(ms);
    logEvent('warn', 'cache_get_error', {
      key,
      ms: Number(ms.toFixed(2)),
      error: err instanceof Error ? err.message : 'redis_get_failed',
    });
    return null;
  }
}

export async function setCache(key, value, ttlSeconds = 60, jitterSeconds = 0) {
  const client = safeRedis();
  if (!client) return false;

  const ex = withJitter(ttlSeconds, jitterSeconds);
  const start = performance.now();
  try {
    await client.set(key, value, { ex });
    markRedisSuccess();
    const ms = performance.now() - start;
    logEvent('debug', 'cache_set', { key, ttl: ex, ms: Number(ms.toFixed(2)) });
    return true;
  } catch (err) {
    const ms = performance.now() - start;
    markRedisFailure();
    recordCacheError(ms);
    logEvent('warn', 'cache_set_error', {
      key,
      ms: Number(ms.toFixed(2)),
      error: err instanceof Error ? err.message : 'redis_set_failed',
    });
    return false;
  }
}

export async function deleteCache(key) {
  const client = safeRedis();
  if (!client) return false;

  const start = performance.now();
  try {
    await client.del(key);
    markRedisSuccess();
    recordCacheInvalidation(1);
    logEvent('debug', 'cache_delete', { key });
    return true;
  } catch (err) {
    const ms = performance.now() - start;
    markRedisFailure();
    recordCacheError(ms);
    logEvent('warn', 'cache_delete_error', {
      key,
      ms: Number(ms.toFixed(2)),
      error: err instanceof Error ? err.message : 'redis_del_failed',
    });
    return false;
  }
}

/**
 * Invalidates exact keys (preferred) or a glob pattern using bounded SCAN (never KEYS).
 */
export async function invalidateCache(target) {
  const client = safeRedis();
  if (!client) return 0;

  try {
    if (Array.isArray(target)) {
      const keys = target.filter(Boolean);
      if (keys.length === 0) return 0;
      const deleted = await client.del(...keys);
      markRedisSuccess();
      recordCacheInvalidation(keys.length);
      logEvent('info', 'cache_invalidate_keys', { count: keys.length, deleted });
      return deleted;
    }

    const pattern = String(target || '');
    if (!pattern) return 0;
    if (!pattern.includes('*')) {
      const ok = await deleteCache(pattern);
      return ok ? 1 : 0;
    }

    let cursor = '0';
    let totalDeleted = 0;
    let iterations = 0;
    do {
      const [nextCursor, keys] = await client.scan(cursor, { match: pattern, count: 100 });
      cursor = String(nextCursor);
      if (Array.isArray(keys) && keys.length > 0) {
        totalDeleted += await client.del(...keys);
      }
      iterations += 1;
    } while (cursor !== '0' && iterations < 10);

    markRedisSuccess();
    recordCacheInvalidation(Math.max(1, totalDeleted));
    logEvent('info', 'cache_invalidate_pattern', { pattern, deleted: totalDeleted });
    return totalDeleted;
  } catch (err) {
    markRedisFailure();
    recordCacheError(0);
    logEvent('warn', 'cache_invalidate_error', {
      error: err instanceof Error ? err.message : 'redis_invalidate_failed',
    });
    return 0;
  }
}

/**
 * Cache-aside with in-process single-flight request deduplication.
 * If Redis is unavailable, transparently executes fetcher() directly.
 */
export async function getOrSetCache(key, fetcher, options = {}) {
  const { ttlSeconds = 30, jitterSeconds = 5, skipCache = false } = options;

  if (!skipCache) {
    const cached = await getCache(key);
    if (cached !== null && cached !== undefined) {
      return { value: cached, source: 'redis' };
    }
  }

  const existing = inFlightLoads.get(key);
  if (existing) {
    recordSingleFlightCoalesced();
    const value = await existing;
    return { value, source: 'single-flight' };
  }

  const promise = (async () => {
    const value = await fetcher();
    if (!skipCache && value !== null && value !== undefined) {
      void setCache(key, value, ttlSeconds, jitterSeconds);
    }
    return value;
  })().finally(() => {
    inFlightLoads.delete(key);
  });

  inFlightLoads.set(key, promise);
  const value = await promise;
  return { value, source: 'database' };
}

/**
 * Short-lived atomic idempotency / coordination lock using SET NX EX.
 * Degrades gracefully when Redis is unavailable (DB RPCs remain authoritative).
 */
export async function acquireIdempotencyLock(lockKey, ttlSeconds = 5) {
  const client = safeRedis();
  if (!client) {
    return { acquired: true, degraded: true };
  }
  try {
    const result = await client.set(lockKey, '1', { nx: true, ex: Math.max(1, ttlSeconds) });
    markRedisSuccess();
    const acquired = result === 'OK';
    if (!acquired) recordDuplicateEventDropped();
    return { acquired, degraded: false };
  } catch (err) {
    markRedisFailure();
    recordCacheError(0);
    logEvent('warn', 'idempotency_lock_error', {
      key: lockKey,
      error: err instanceof Error ? err.message : 'redis_lock_failed',
    });
    return { acquired: true, degraded: true };
  }
}

export async function getQuestionBankVersion(gameId) {
  const vKey = `sat:questions:${gameId}:version`;
  const client = safeRedis();
  if (client) {
    try {
      const val = await client.get(vKey);
      markRedisSuccess();
      if (val !== null && val !== undefined) {
        const num = Number(val) || 1;
        localVersions.set(gameId, num);
        return num;
      }
      return localVersions.get(gameId) || 1;
    } catch {
      markRedisFailure();
      recordCacheError(0);
    }
  }
  return localVersions.get(gameId) || 1;
}

export async function bumpQuestionBankVersion(gameId) {
  const vKey = `sat:questions:${gameId}:version`;
  const nextLocal = (localVersions.get(gameId) || 1) + 1;
  localVersions.set(gameId, nextLocal);

  const client = safeRedis();
  if (!client) return nextLocal;
  try {
    const next = await client.incr(vKey);
    markRedisSuccess();
    localVersions.set(gameId, Number(next));
    recordCacheInvalidation(1);
    return Number(next);
  } catch {
    markRedisFailure();
    recordCacheError(0);
    return nextLocal;
  }
}

export async function healthCheck() {
  const status = getRedisStatus();
  if (!status.configured) {
    return { ok: false, mode: 'fallback-supabase', ...status, latencyMs: null };
  }
  const client = safeRedis();
  if (!client) {
    return { ok: false, mode: 'circuit-open', ...status, latencyMs: null };
  }
  const start = performance.now();
  try {
    const res = await client.ping();
    const latencyMs = Number((performance.now() - start).toFixed(2));
    markRedisSuccess();
    return {
      ok: res === 'PONG',
      mode: 'connected',
      ...getRedisStatus(),
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Number((performance.now() - start).toFixed(2));
    markRedisFailure();
    recordCacheError(latencyMs);
    return {
      ok: false,
      mode: 'error-fallback',
      ...getRedisStatus(),
      latencyMs,
      error: err instanceof Error ? err.message : 'ping_failed',
    };
  }
}
