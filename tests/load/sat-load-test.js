import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

/**
 * EduGames Arena — SAT Multiplayer Load Test (k6)
 *
 * Scenarios:
 *   SCENARIO=10   -> 10 simultaneous virtual users (Scenario A)
 *   SCENARIO=25   -> 25 simultaneous virtual users (Scenario B)
 *   SCENARIO=50   -> 50 simultaneous virtual users (Scenario C)
 *   SCENARIO=100  -> 100 simultaneous virtual users (Scenario D)
 *   SCENARIO=all  -> Staged ramp: 10 -> 25 -> 50 -> 100 users
 *
 * Target safety:
 *   Always point BASE_URL at a staging or local environment.
 *   Example: k6 run -e BASE_URL=https://staging.example.com -e SCENARIO=25 tests/load/sat-load-test.js
 */

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:3001').replace(/\/+$/, '');
const SCENARIO = String(__ENV.SCENARIO || '10').toLowerCase();
const TEST_ROOM_CODE = (__ENV.TEST_ROOM_CODE || '').replace(/\D/g, '').slice(0, 6);
const ENABLE_WRITES = __ENV.ENABLE_WRITES === '1';

const SCENARIO_CONFIGS = {
  '10': {
    executor: 'constant-vus',
    vus: 10,
    duration: __ENV.DURATION || '30s',
  },
  '25': {
    executor: 'constant-vus',
    vus: 25,
    duration: __ENV.DURATION || '45s',
  },
  '50': {
    executor: 'constant-vus',
    vus: 50,
    duration: __ENV.DURATION || '60s',
  },
  '100': {
    executor: 'ramping-vus',
    startVUs: 10,
    stages: [
      { duration: '20s', target: 50 },
      { duration: '30s', target: 100 },
      { duration: '30s', target: 100 },
      { duration: '15s', target: 0 },
    ],
  },
  all: {
    executor: 'ramping-vus',
    startVUs: 0,
    stages: [
      { duration: '15s', target: 10 },
      { duration: '25s', target: 25 },
      { duration: '30s', target: 50 },
      { duration: '35s', target: 100 },
      { duration: '20s', target: 100 },
      { duration: '15s', target: 0 },
    ],
  },
};

const selectedScenario = SCENARIO_CONFIGS[SCENARIO] || SCENARIO_CONFIGS['10'];

export const options = {
  scenarios: {
    sat_multiplayer_load: selectedScenario,
  },
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<800', 'p(99)<1500'],
    question_latency_ms: ['p(95)<400'],
    leaderboard_latency_ms: ['p(95)<500'],
    games_summary_latency_ms: ['p(95)<500'],
    custom_error_rate: ['rate<0.02'],
  },
};

const cacheHits = new Counter('redis_cache_hits');
const cacheMisses = new Counter('redis_cache_misses');
const errorRate = new Rate('custom_error_rate');
const healthLatency = new Trend('health_latency_ms', true);
const questionLatency = new Trend('question_latency_ms', true);
const leaderboardLatency = new Trend('leaderboard_latency_ms', true);
const gamesSummaryLatency = new Trend('games_summary_latency_ms', true);
const roomLookupLatency = new Trend('room_lookup_latency_ms', true);

function trackCacheHeader(res) {
  const source = String(res.headers['X-Cache'] || res.headers['x-cache'] || '').toLowerCase();
  if (source === 'redis' || source === 'single-flight') {
    cacheHits.add(1);
  } else if (source === 'database') {
    cacheMisses.add(1);
  }
}

export default function () {
  // 1. Health check (verifies API + Redis state)
  const healthRes = http.get(`${BASE_URL}/api/health`, {
    tags: { endpoint: 'health' },
  });
  healthLatency.add(healthRes.timings.duration);
  const healthOk = check(healthRes, {
    'health status 200': (r) => r.status === 200,
  });
  errorRate.add(!healthOk);

  // 2. Question retrieval (primary hot cached endpoint)
  const qRes = http.get(`${BASE_URL}/api/games/sat_challenge/questions`, {
    tags: { endpoint: 'questions' },
  });
  questionLatency.add(qRes.timings.duration);
  trackCacheHeader(qRes);
  const qOk = check(qRes, {
    'questions status 200': (r) => r.status === 200,
  });
  errorRate.add(!qOk);

  // 3. Leaderboard / game scores retrieval
  const lbRes = http.get(`${BASE_URL}/api/games/sat_challenge/scores`, {
    tags: { endpoint: 'leaderboard' },
  });
  leaderboardLatency.add(lbRes.timings.duration);
  trackCacheHeader(lbRes);
  const lbOk = check(lbRes, {
    'leaderboard status 200': (r) => r.status === 200,
  });
  errorRate.add(!lbOk);

  // 4. Games summary retrieval
  const gamesRes = http.get(`${BASE_URL}/api/games`, {
    tags: { endpoint: 'games_summary' },
  });
  gamesSummaryLatency.add(gamesRes.timings.duration);
  trackCacheHeader(gamesRes);
  const gamesOk = check(gamesRes, {
    'games summary status 200': (r) => r.status === 200,
  });
  errorRate.add(!gamesOk);

  // 5. Optional read-only room metadata lookup (when TEST_ROOM_CODE is provided)
  if (TEST_ROOM_CODE.length === 6) {
    const roomRes = http.get(`${BASE_URL}/api/rooms/sat/${TEST_ROOM_CODE}`, {
      tags: { endpoint: 'room_lookup' },
    });
    roomLookupLatency.add(roomRes.timings.duration);
    trackCacheHeader(roomRes);
    const roomOk = check(roomRes, {
      'room lookup status 200': (r) => r.status === 200,
    });
    errorRate.add(!roomOk);
  }

  // 6. Optional safe synthetic answer evaluation (no DB mutation)
  if (ENABLE_WRITES) {
    const evalPayload = JSON.stringify({
      questionId: 1,
      selectedOption: 'A',
      selectedText: '',
    });
    const evalRes = http.post(`${BASE_URL}/api/games/sat_challenge/evaluate`, evalPayload, {
      headers: { 'Content-Type': 'application/json' },
      tags: { endpoint: 'evaluate' },
    });
    const evalOk = check(evalRes, {
      'evaluate status 200 or 404': (r) => r.status === 200 || r.status === 404,
    });
    errorRate.add(!evalOk);
  }

  // Simulated player think time (prevents unrealistic tight-loop hammering)
  sleep(1 + Math.random() * 1.5);
}

export function handleSummary(data) {
  const hits = data.metrics.redis_cache_hits?.values?.count || 0;
  const misses = data.metrics.redis_cache_misses?.values?.count || 0;
  const total = hits + misses;
  const ratio = total > 0 ? ((hits / total) * 100).toFixed(2) : '0.00';

  const summary = {
    scenario: SCENARIO,
    baseUrl: BASE_URL,
    requests: data.metrics.http_reqs?.values?.count || 0,
    throughputRps: Number((data.metrics.http_reqs?.values?.rate || 0).toFixed(2)),
    errorRate: Number(((data.metrics.http_req_failed?.values?.rate || 0) * 100).toFixed(2)),
    latencyMs: {
      avg: Number((data.metrics.http_req_duration?.values?.avg || 0).toFixed(2)),
      p95: Number((data.metrics.http_req_duration?.values?.['p(95)'] || 0).toFixed(2)),
      p99: Number((data.metrics.http_req_duration?.values?.['p(99)'] || 0).toFixed(2)),
    },
    redisCache: {
      hits,
      misses,
      hitRatioPercent: Number(ratio),
    },
  };

  return {
    stdout: `\n=== EduGames Arena SAT Load Test Summary ===\n${JSON.stringify(summary, null, 2)}\n`,
  };
}
