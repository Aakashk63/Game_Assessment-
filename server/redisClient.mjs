import { Redis } from '@upstash/redis';

const DEFAULT_TIMEOUT_MS = Number(process.env.UPSTASH_REDIS_TIMEOUT_MS || 2500);
const CIRCUIT_BREAKER_THRESHOLD = 3;
const CIRCUIT_BREAKER_COOLDOWN_MS = 15_000;

let cachedClient = null;
let cachedKey = '';
let consecutiveFailures = 0;
let circuitOpenUntil = 0;

function readCredentials() {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();
  if (!url || !token || url.includes('your-redis') || token.includes('your-token')) {
    return null;
  }
  return { url, token };
}

export function isRedisConfigured() {
  return Boolean(readCredentials());
}

export function isCircuitOpen() {
  return Date.now() < circuitOpenUntil;
}

export function markRedisSuccess() {
  consecutiveFailures = 0;
  circuitOpenUntil = 0;
}

export function markRedisFailure() {
  consecutiveFailures += 1;
  if (consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
    circuitOpenUntil = Date.now() + CIRCUIT_BREAKER_COOLDOWN_MS;
  }
}

/**
 * Returns a single shared Upstash Redis REST client instance.
 * Never logs or exposes credentials. Returns null if unconfigured.
 */
export function getRedisClient() {
  const creds = readCredentials();
  if (!creds) return null;

  const id = `${creds.url}::${creds.token.length}`;
  if (cachedClient && cachedKey === id) {
    return cachedClient;
  }

  cachedClient = new Redis({
    url: creds.url,
    token: creds.token,
    enableAutoPipelining: true,
    cache: 'no-store',
    keepAlive: true,
    retry: {
      retries: 2,
      backoff: (retryCount) => {
        const base = Math.min(400, 50 * Math.pow(2, retryCount));
        const jitter = Math.floor(Math.random() * 50);
        return base + jitter;
      },
    },
    signal: () => AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
  });
  cachedKey = id;
  return cachedClient;
}

export function getRedisStatus() {
  const configured = isRedisConfigured();
  const open = isCircuitOpen();
  return {
    configured,
    circuitState: !configured ? 'unconfigured' : open ? 'open' : 'closed',
    consecutiveFailures,
    retryAfterMs: open ? Math.max(0, circuitOpenUntil - Date.now()) : 0,
  };
}
