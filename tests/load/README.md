# EduGames Arena — k6 Load Testing

These scripts test the SAT Multiplayer API against a **staging or local** environment only. Do not run load tests against live production sessions.

## Prerequisites

- Install [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) or run via Grafana Cloud k6.
- Start your staging/local API server (`npm run server` or deploy a preview branch on Vercel).
- Optionally provide a test room code (`TEST_ROOM_CODE=123456`) created on staging.

## Scenarios

| Scenario | Command | Description |
| :--- | :--- | :--- |
| **A (10 users)** | `k6 run -e BASE_URL=http://localhost:3001 -e SCENARIO=10 tests/load/sat-load-test.js` | Baseline classroom load |
| **B (25 users)** | `k6 run -e BASE_URL=https://YOUR-STAGING-URL -e SCENARIO=25 tests/load/sat-load-test.js` | Single full class |
| **C (50 users)** | `k6 run -e BASE_URL=https://YOUR-STAGING-URL -e SCENARIO=50 tests/load/sat-load-test.js` | Concurrent rooms |
| **D (100 users)** | `k6 run -e BASE_URL=https://YOUR-STAGING-URL -e SCENARIO=100 tests/load/sat-load-test.js` | Peak stress ramp |
| **All staged** | `k6 run -e BASE_URL=https://YOUR-STAGING-URL -e SCENARIO=all tests/load/sat-load-test.js` | Full 10 → 25 → 50 → 100 ramp |

## Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `BASE_URL` | `http://localhost:3001` | Staging or local API origin |
| `SCENARIO` | `10` | `10`, `25`, `50`, `100`, or `all` |
| `DURATION` | scenario-specific | Override steady-state duration (e.g. `60s`) |
| `TEST_ROOM_CODE` | empty | 6-digit staging room code to test `/api/rooms/sat/:code` |
| `ENABLE_WRITES` | `0` | Set to `1` to also exercise `POST /api/games/sat_challenge/evaluate` |

## Thresholds Enforced

- `http_req_failed` < 2%
- `http_req_duration` p95 < 800ms, p99 < 1500ms
- `question_latency_ms` p95 < 400ms
- `leaderboard_latency_ms` p95 < 500ms
- `games_summary_latency_ms` p95 < 500ms

## Checking Server-Side Cache Metrics

After a run, inspect Redis cache hits/misses, latency percentiles, and database query times at:

```bash
curl http://localhost:3001/api/admin/metrics
```
