import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

/**
 * EduGames Arena — 4-Player Open World Racing Multiplayer Load Test (k6)
 *
 * Safety:
 *   - Writes are DISABLED by default (ENABLE_WRITES=0).
 *   - To run the full 4-player write lifecycle against staging/local:
 *     k6 run -e BASE_URL=http://localhost:3001 -e ENABLE_WRITES=1 tests/load/racing-4player-load.js
 *   - Never run against production without explicit approval.
 */

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:3001').replace(/\/+$/, '');
const ENABLE_WRITES = __ENV.ENABLE_WRITES === '1';

export const options = {
  scenarios: {
    four_player_race: {
      executor: 'per-vu-iterations',
      vus: 1,
      iterations: Number(__ENV.ITERATIONS || 1),
      maxDuration: '5m',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<1000', 'p(99)<2000'],
    custom_error_rate: ['rate<0.02'],
  },
};

const errorRate = new Rate('custom_error_rate');
const joinLatency = new Trend('racing_join_latency_ms', true);
const transitionLatency = new Trend('racing_transition_latency_ms', true);
const answerLatency = new Trend('racing_answer_latency_ms', true);
const syncChecks = new Counter('racing_sync_checks');

function postJson(path, payload) {
  return http.post(`${BASE_URL}${path}`, JSON.stringify(payload), {
    headers: { 'Content-Type': 'application/json' },
  });
}

export default function () {
  // Read-only safety mode when ENABLE_WRITES !== '1'
  if (!ENABLE_WRITES) {
    const qRes = http.get(`${BASE_URL}/api/racing/question-sets`);
    const ok = check(qRes, { 'question-sets 200': (r) => r.status === 200 });
    errorRate.add(!ok);
    const mRes = http.get(`${BASE_URL}/api/admin/metrics`);
    const mOk = check(mRes, { 'metrics 200': (r) => r.status === 200 });
    errorRate.add(!mOk);
    return;
  }

  const runId = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const players = [
    { playerId: `k6_p1_${runId}`, studentName: 'K6_Host', carType: 'sports', carColor: '#2563eb' },
    { playerId: `k6_p2_${runId}`, studentName: 'K6_Driver2', carType: 'supercar', carColor: '#f97316' },
    { playerId: `k6_p3_${runId}`, studentName: 'K6_Driver3', carType: 'muscle', carColor: '#10b981' },
    { playerId: `k6_p4_${runId}`, studentName: 'K6_Driver4', carType: 'sedan', carColor: '#dc2626' },
  ];

  // 1. Room creation (Player 1)
  const createRes = postJson('/api/racing/room/create', {
    ...players[0],
    questionCount: 2,
    category: 'ALL',
    weatherMode: 'dynamic',
  });
  const createOk = check(createRes, { 'room created 201': (r) => r.status === 201 });
  errorRate.add(!createOk);
  if (!createOk) return;

  const createdRoom = createRes.json('room');
  const roomCode = createdRoom.roomCode;

  // 2 & 3. Players 2, 3, 4 join independently and ready up
  for (let i = 1; i < players.length; i += 1) {
    const jRes = postJson('/api/racing/room/join', { roomCode, ...players[i] });
    joinLatency.add(jRes.timings.duration);
    const jOk = check(jRes, { [`p${i + 1} joined 200`]: (r) => r.status === 200 });
    errorRate.add(!jOk);

    const rRes = postJson('/api/racing/room/ready', { roomCode, ...players[i], isReady: true });
    const rOk = check(rRes, { [`p${i + 1} ready 200`]: (r) => r.status === 200 });
    errorRate.add(!rOk);
  }

  // 4. Start race
  const startRes = postJson('/api/racing/room/start', { roomCode, playerId: players[0].playerId });
  const startOk = check(startRes, {
    'race started 200': (r) => r.status === 200,
    'no question during countdown': (r) => r.json('session.currentQuestion') === null,
    '20s countdown preserved': (r) => r.json('session.driveDurationSeconds') === 20,
  });
  errorRate.add(!startOk);
  if (!startOk) return;

  // 5. Verify all 4 players share identical questionIds & no premature transition
  const earlyRes = postJson('/api/racing/phase-advance', { roomCode, playerId: players[0].playerId });
  check(earlyRes, { 'early phase-advance blocked 409': (r) => r.status === 409 });

  const stateReqs = players.map((p) => ({
    method: 'GET',
    url: `${BASE_URL}/api/racing/room/${roomCode}/state?playerId=${encodeURIComponent(p.playerId)}`,
  }));
  const stateResponses = http.batch(stateReqs);
  const expectedQIds = JSON.stringify(startRes.json('room.questionIds'));
  for (let i = 0; i < stateResponses.length; i += 1) {
    const ok = check(stateResponses[i], {
      [`p${i + 1} identical questionIds`]: (r) =>
        JSON.stringify(r.json('session.assignedQuestionIds')) === expectedQIds,
    });
    errorRate.add(!ok);
    syncChecks.add(1);
  }

  // 6. Wait for existing 20s countdown to reach 00:00
  sleep(20.2);

  // 7. Concurrent phase-advance across all 4 players
  const advReqs = players.map((p) => ({
    method: 'POST',
    url: `${BASE_URL}/api/racing/phase-advance`,
    body: JSON.stringify({ roomCode, playerId: p.playerId }),
    params: { headers: { 'Content-Type': 'application/json' } },
  }));
  const advResponses = http.batch(advReqs);
  const firstQId = advResponses[0].json('session.currentQuestion.id');
  for (let i = 0; i < advResponses.length; i += 1) {
    transitionLatency.add(advResponses[i].timings.duration);
    const ok = check(advResponses[i], {
      [`p${i + 1} phase-advance 200`]: (r) => r.status === 200,
      [`p${i + 1} same questionId`]: (r) => r.json('session.currentQuestion.id') === firstQId,
    });
    errorRate.add(!ok);
  }

  // 8 & 9. Concurrent answer submissions across all 4 players
  const ansReqs = players.map((p, idx) => ({
    method: 'POST',
    url: `${BASE_URL}/api/racing/answer`,
    body: JSON.stringify({
      roomCode,
      playerId: p.playerId,
      questionId: firstQId,
      selectedOption: idx === 0 ? 'A' : 'B',
    }),
    params: { headers: { 'Content-Type': 'application/json' } },
  }));
  const ansResponses = http.batch(ansReqs);
  for (let i = 0; i < ansResponses.length; i += 1) {
    answerLatency.add(ansResponses[i].timings.duration);
    const ok = check(ansResponses[i], {
      [`p${i + 1} answer 200`]: (r) => r.status === 200,
    });
    errorRate.add(!ok);
  }

  // 10 & 11. Verify leaderboard consistency
  const finalState = http.get(
    `${BASE_URL}/api/racing/room/${roomCode}/state?playerId=${encodeURIComponent(players[0].playerId)}`,
  );
  check(finalState, {
    'leaderboard has 4 players': (r) => (r.json('room.progressBoard') || []).length === 4,
  });
}
