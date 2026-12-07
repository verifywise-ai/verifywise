# AI Gateway load test

Measures what the gateway adds on top of a provider call: requests per second
and latency at a fixed concurrency, against a fake upstream that answers at
once. Use it to compare a change with the commit before it, or to size
workers, replicas and the database pool for a deployment.

It needs a running gateway with its Postgres and Redis. Use a scratch or
staging database, never production: the seeded virtual key has no rate limit
and no budget, and each run writes one spend row per request.

The fake upstream listens on 127.0.0.1, so the gateway under test has to run
on the same host as it, not inside a container.

## Run

From `AIGateway/`, with the gateway's virtualenv active and its `DB_*`
variables set (the same ones the gateway uses):

```bash
# 1. Fake provider on port 9100 (add FAKE_UPSTREAM_DELAY_MS=300 for a slow one)
python scripts/loadtest/fake_upstream.py &

# 2. Key, endpoint and virtual key for one organization; prints the virtual key
python scripts/loadtest/seed.py create --org-id 1

# 3. The test, straight at the gateway
export LOADTEST_KEY=sk-vw-...
python scripts/loadtest/loadtest.py --concurrency 1,16,64 --seconds 15
python scripts/loadtest/loadtest.py --concurrency 16 --seconds 15 --stream

# 4. Remove the seeded rows and the spend rows the test wrote
python scripts/loadtest/seed.py remove --org-id 1
```

`--url` points the test somewhere else, for example at the backend's `/v1`
to include the Express hop (its per-IP limit of 3,000 requests a minute then
applies).

`--pids` takes the gateway's process ids and adds the CPU time the gateway
spent per request:

```bash
python scripts/loadtest/loadtest.py --concurrency 32 --seconds 15 \
  --pids "$(pgrep -f 'uvicorn app:app' | paste -sd, -)"
```

## Reading the result

| Column | Meaning |
|--------|---------|
| `conc` | Requests in flight at once |
| `req/s` | Successful requests per second |
| `p50` / `p95` / `p99 ms` | Latency of successful requests |
| `errors` | Requests that did not return 200 |
| `cpu ms/req` | With `--pids`: gateway CPU time per request |

At concurrency 1 the p50 is the gateway's added latency per request. The
`req/s` at higher concurrency is the ceiling of the setup under test.

Numbers only compare within one machine and one setup. Run the generator on
cores the gateway is not using, and on a quiet machine: a busy laptop can
move the result several times over. `cpu ms/req` moves far less, so it is the
figure to compare when the machine cannot be kept quiet.

## Reference numbers

One gateway process, the fake upstream with no delay, an unpriced
`custom_openai` endpoint, no guardrail rules, 12-second runs, Apple M2 Pro.
The machine was busy with other work, so read the CPU column first. Each
figure is the median of three runs that alternated between the two setups.

| Setup | conc | req/s | p50 ms | cpu ms/req |
|-------|------|-------|--------|------------|
| Every lookup from the database, spend written before the response (`LOOKUP_CACHE_TTL_SECONDS=0 SPEND_LOG_ASYNC=false`) | 32 | 130 | 220 | 7.4 |
| Defaults (lookup cache, spend writer) | 32 | 175 | 156 | 5.6 |
| Every lookup from the database, spend written before the response | 1 | 84 | 10.4 | 7.6 |
| Defaults | 1 | 132 | 6.9 | 6.2 |

Measured on 2026-12-05. A change to the `/v1` request path should not raise
`cpu ms/req` for the defaults; rerun both rows on your own machine to compare.

## What to change when the ceiling is too low

One gateway process uses one CPU core, so throughput grows with processes:

- `AI_GATEWAY_WORKERS`: processes per container (Compose, a single host).
- Replicas, or `aiGateway.autoscaling` in the Helm chart (Kubernetes).
- `DB_POOL_SIZE` and `DB_MAX_OVERFLOW`: connections per process. Requests
  queue for a connection when concurrency per process exceeds their sum.

See "AI Gateway" in `docs/deployment/CONFIGURATION_REFERENCE.md`.
