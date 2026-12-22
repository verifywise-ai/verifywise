# PR checks speed-up (parked, revisit later)

Status: not started. Agreed 2026-10-15 to revisit after the release workflow change (PR #4984).

## Where the time goes today

Measured on PR #4982's checks. Jobs already run in parallel and no PR check builds a Docker image,
so the wall clock (~10 min) is set by the two slowest jobs:

| Job | Total | Breakdown |
|---|---|---|
| E2E tests, slowest of 3 shards (`E2E Tests` workflow) | 9.5 min | ~6 min tests (`Run full E2E test suite`, 367s), ~3 min setup: AIGateway deps 43s, backend build 37s, backend deps 28s, containers 24s, frontend deps 21s, Playwright browsers 20s |
| Tenant Isolation Integration Tests (`Backend Checks` workflow) | 9 min | three suites in series: tenant-isolation matrix 297s, DB-backed regression suites 113s, deadline-summary smoke 63s; setup ~1 min |
| Everything else | ≤ 6 min | Coverage Gate 6m, ZAP 3.9m, CodeQL JS 2.4m, rest ≤ 1m |

## Proposed changes

1. **Split the tenant isolation job into three parallel jobs**, one per suite.
   Estimate: 9 → ~6 min (largest suite + setup). Cost: more runner minutes (free on this public repo).
2. **Raise E2E shards from 3 to 5.** Tests per shard ~6 → ~3.5 min, setup (~3 min) stays per shard.
   Estimate: 9.5 → ~6.5 min. More than 5 shards barely helps because setup dominates.
3. **Cache dependency installs and the backend build between runs** (npm caches per package,
   Playwright browsers, possibly the backend `dist`). Would cut part of the ~3 min setup on every
   shard. Smaller and less certain gain: cache restores cost time too.

1 + 2 together: ~10 → ~6–7 min per PR. These are estimates from step timings, not measured.

## How to verify when we do it

- Re-time the same jobs on a test PR and compare against the table above.
- Check that every split/sharded job still runs the full set of tests (count tests before and after),
  so a split never silently drops a suite.
- Coverage Gate and any job that aggregates results must still see all shards.
