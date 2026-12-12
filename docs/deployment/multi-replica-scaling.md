# Multi-replica scaling scenario

How to run VerifyWise with more than one backend replica behind a load
balancer, and what to expect (#4677). The harness is
`docker-compose.multireplica.yml` at the repo root (docker-compose.yml is
untouched) plus the k6 scenario `Servers/tests/perf/multireplica.k6.js`.

## Architecture

```
                 ┌─────────────┐
   client ─────▶ │  nginx (lb) │  :8080, least_conn upstream,
                 │  X-Backend  │  X-Backend response header
                 └──┬───────┬──┘
              :3000 │       │ :3000
              ┌─────┴──┐ ┌──┴─────┐
              │backend-│ │backend-│   same image, same env,
              │   1    │ │   2    │   no sticky sessions
              └──┬───┬─┘ └──┬───┬─┘
                 │   │      │   │
            ┌────┴┐ └──────┴┐ └──────┐
            │ PG  │   Redis │  (AI gateway NOT required for this test)
            └─────┘         │
```

- Both replicas are the **same image with the same env** — Postgres, Redis,
  and JWT auth are shared/stateless; anything that only worked with one
  process (in-process caches, per-process limiter counters) shows up here.
- nginx is configured inline in the compose file and adds an
  `X-Backend: <upstream addr>` response header, because the application has
  no hostname-revealing endpoint of its own and one must not be added just
  for testing.

## Running it

Prereqs: Docker with the compose plugin, k6, and a `.env` file with the
same variables docker-compose.yml requires
(`DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_PORT`, `JWT_SECRET`,
`ENCRYPTION_KEY`, `AI_GATEWAY_INTERNAL_KEY`, `SUPERADMIN_EMAIL`,
`SUPERADMIN_PASSWORD`).

```bash
# 1. Bring the stack up (postgres + redis + 2 backends + lb on :8080)
docker compose -f docker-compose.multireplica.yml --env-file .env up -d

# 2. Wait for health
curl -sf http://localhost:8080/health/ready

# 3. Run the scenario test
k6 run -e BASE_URL=http://localhost:8080 \
       -e PERF_EMAIL="$SUPERADMIN_EMAIL" \
       -e PERF_PASSWORD="$SUPERADMIN_PASSWORD" \
       Servers/tests/perf/multireplica.k6.js

# 4. Tear down
docker compose -f docker-compose.multireplica.yml --env-file .env down
```

## Expected results

1. **Request distribution** — the k6 script samples the `X-Backend` header
   over 40 requests and requires **≥ 2 distinct upstreams**. With
   `least_conn` and one client this reduces to round-robin, so you should
   see the two upstream addresses roughly alternating.

2. **Cross-replica rate limiting** — `Servers/middleware/rateLimit.middleware.ts`
   keeps every limiter's counts in Redis (`rate-limit-redis`, one key prefix
   per limiter), so limits are **shared by all replicas** and survive restarts:

   | Store | 1000 rapid requests, 2 replicas, 600/min generalApi limit |
   |-------|----------------------------------------------------------|
   | Redis (production default) | **559 × 200, 441 × 429** — the login and the 40 distribution requests spend 41 of the one shared 600/min budget; the rest is refused on either replica. |
   | In-memory (dev/test only) | **0 × 429** — each replica counts ~500 requests under its own 600/min, so the client gets N_replicas × 600. |

   The script asserts the Redis row. Run the replicas without
   `NODE_ENV=development|test|local` (which relaxes the limits and selects
   the in-memory store) and without `RATE_LIMIT_STORE=memory` (refused
   outside dev/test anyway). If the script ever sees no 429, the limiters
   stopped sharing their counts. The harness pulls
   `verifywise-backend:latest`, so an image built before the Redis store
   shows the in-memory row; build the image from your branch to test a change.

3. **No local state assumptions** — the script never sets cookies/affinity
   and reuses one JWT across replicas (JWT auth is stateless, verified by
   the login-through-LB step).

## Rate limiting with several replicas

Before the Redis store, each replica counted on its own, so N
replicas gave a client N × each limit, and every deploy reset the counts.
They now share one count per client in Redis. When Redis cannot answer, the
brute-force, email and paid-AI limiters answer 503 and the high-volume ones
(the global ceiling, health, webhooks, `/v1`, MRM ingestion, files) let
requests through; see "Rate Limiting" in `docs/claude/middleware.md`.

## Not covered by this scenario

- Horizontal scaling of the **worker** (`node dist/jobs/worker.js`): BullMQ
  already coordinates through Redis, so multiple workers are safe by
  design, but this harness only scales the HTTP backend.
- WebSocket/SSE-style stateful connections (the app currently has none).
- The AI Gateway / Eval Server — the scenario runs the backend with a
  placeholder `AI_GATEWAY_URL`; gateway calls are not exercised.
