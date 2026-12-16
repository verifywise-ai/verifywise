/**
 * Multi-replica scenario test (k6) — issue #4677.
 *
 * Run against docker-compose.multireplica.yml (see
 * docs/deployment/multi-replica-scaling.md for the full walkthrough):
 *
 *   docker compose -f docker-compose.multireplica.yml --env-file .env up -d
 *   k6 run -e BASE_URL=http://localhost:8080 \
 *          -e PERF_EMAIL=... -e PERF_PASSWORD=... \
 *          Servers/tests/perf/multireplica.k6.js
 *
 * BASE_URL must point at the nginx load balancer, not a backend container.
 *
 * What this verifies:
 *
 *  1. REQUEST DISTRIBUTION — the nginx upstream (least_conn; equivalent to
 *     round-robin for this single-client test) actually spreads
 *     requests across backend-1 and backend-2. The compose stack's nginx
 *     adds an `X-Backend` response header with the upstream address (the
 *     application has no hostname-revealing endpoint of its own, and we may
 *     not add one just for this test). We collect the header across requests
 *     and require >= 2 distinct upstreams.
 *
 *  2. CROSS-REPLICA RATE-LIMIT BEHAVIOR — Servers/middleware/rateLimit.middleware.ts
 *     keeps every limiter's counts in Redis (rate-limit-redis), so a limit is
 *     SHARED by all replicas, not multiplied by them:
 *
 *       generalApiLimiter = 600 req/min/IP across the whole deployment. It is
 *       mounted ahead of every route, so the login and the distribution probe
 *       below count against it too. 1000 rapid requests after those 41 must be
 *       answered with 600 - 41 = 559 x 200 and the rest x 429, whichever
 *       replica each one lands on.
 *
 *     Before the Redis store, counts were per process: each replica allowed
 *     its own 600, and this probe saw no 429 at all. If it ever sees none
 *     again, the limiters stopped sharing their counts.
 *
 *     The replicas must run with the strict limits and the Redis store: no
 *     NODE_ENV=development/test/local and no RATE_LIMIT_STORE=memory.
 *
 *  3. NO LOCAL IN-PROCESS STATE ASSUMPTIONS — every request in this script
 *     goes through the LB with no affinity/cookies, so any feature that
 *     silently depended on per-process state (sessions, caches, limiter
 *     counters) breaks visibly here. Auth is stateless JWT (Bearer header),
 *     which is why the login token works against ANY replica.
 */

import http from "k6/http";
import { check } from "k6";

const BASE_URL = __ENV.BASE_URL || "http://localhost:8080";
const EMAIL = __ENV.PERF_EMAIL || "admin@verifywise-test.com";
const PASSWORD = __ENV.PERF_PASSWORD || "TestAdmin!Str0ng";

// generalApiLimiter's production cap, shared by every replica.
const GENERAL_API_LIMIT = 600;
// Over the shared cap and under two replicas' worth (2 x 600), so per-replica
// counting would show no 429 and shared counting must.
const RATE_LIMIT_PROBE_REQUESTS = 1000;

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: {
    // Report-only: this scenario is about observed behavior, not SLAs.
    checks: ["rate>0.99"],
  },
};

function login() {
  const res = http.post(
    `${BASE_URL}/api/users/login`,
    JSON.stringify({ email: EMAIL, password: PASSWORD }),
    { headers: { "Content-Type": "application/json" } },
  );
  const body = res.json() || {};
  const token = (body.data && body.data.token) || body.token;
  if (res.status !== 202 || !token) {
    throw new Error(`login through LB failed: HTTP ${res.status} ${res.body}`);
  }
  return token;
}

export default function () {
  const token = login();
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  // --- 1. Request distribution across replicas ---------------------------
  const upstreams = new Set();
  const DISTRIBUTION_SAMPLES = 40;
  for (let i = 0; i < DISTRIBUTION_SAMPLES; i++) {
    const res = http.get(`${BASE_URL}/api/projects/`, { headers });
    const upstream = res.headers["X-Backend"] || res.headers["x-backend"];
    if (upstream) upstreams.add(upstream);
    check(res, { "distribution probe 2xx": (r) => r.status === 200 });
  }
  console.log(`Observed ${upstreams.size} upstream(s): ${[...upstreams].join(", ")}`);
  check(upstreams.size, {
    "requests reached >= 2 distinct replicas": (n) => n >= 2,
  });

  // --- 2. Cross-replica rate-limit behavior ------------------------------
  let ok = 0;
  let throttled = 0;
  for (let i = 0; i < RATE_LIMIT_PROBE_REQUESTS; i++) {
    const res = http.get(`${BASE_URL}/api/projects/`, { headers });
    if (res.status === 429) throttled++;
    else if (res.status === 200) ok++;
  }
  console.log(
    `Rate probe: ${RATE_LIMIT_PROBE_REQUESTS} requests -> ${ok} x 200, ${throttled} x 429`,
  );

  // Shared limiter: the login and the distribution probe already spent part of
  // the 600/min budget, the probe gets the rest (559), and every request past
  // it is a 429, on either replica. The window starts at the login and the run
  // takes seconds; one that outlasts a minute gets a second window and fails
  // the second check, so rerun it rather than loosen the check.
  const alreadySpent = 1 + DISTRIBUTION_SAMPLES;
  const budgetLeft = GENERAL_API_LIMIT - alreadySpent;
  check(throttled, {
    "429s once the shared budget is spent (Redis store)": (t) => t > 0,
  });
  check(ok, {
    "both replicas together allow one budget, not two": (n) => n <= budgetLeft,
  });
  check(ok + throttled, {
    "every probe request was a 200 or a 429": (n) => n === RATE_LIMIT_PROBE_REQUESTS,
  });
}
