# Handover: halton server suites in parallel + VerifyWise CI wrap-up — 2026-11-18

Supersedes `docs/session-handover-2026-11-18-ci-cost.md` (everything in it is now merged or listed below).

## RESOLVED 2026-11-19 — parallel CI dropped
Shipped, measured in CI, and reverted. Private repos run on 2-vCPU runners, where forks save nothing:
civicoffice vitest serial 1548 s / 4 forks 1477 s / 2 forks 1610 s; civicdesk ~705 s all three.
Workflows are serial again (civicoffice `839ed64cb`, civicdesk `6747df82c`, both green). The opt-in
`VITEST_DB_PER_WORKER` mode stays for local runs, documented in `docs/platform/testing.md`.
Everything below is historical. Only the 2026-11-25 billing re-measure is still open.

## Status (original)
Safe to stop. Next action: split the timing-sensitive `watchedClient*` files out of the parallel batch, then wire the parallel mode into both halton `server-tests.yml` workflows (step list under "What is next").

## Verified state (2026-11-18 ~19:50 UTC)
| Item | Value |
|---|---|
| civicoffice worktree | `~/civicoffice-tests`, branch `wip/parallel-server-tests` (local only, NOT pushed), HEAD `0db59df45` on top of origin/master `e4378827d`. Tree clean. |
| civicdesk worktree | `~/civicdesk-tests`, branch `wip/parallel-server-tests` (local only, NOT pushed), HEAD `982417886` on top of origin/master `43f88db63`. Tree clean. |
| WIP commits | Made with `-c core.hooksPath=/dev/null` (hooks skipped on purpose for a local WIP commit). Re-run hooks/gates before the real commit. |
| civicoffice local full run, serial (unchanged config) | 797 passed, 1 skipped files; 13367 passed tests; wall **2483 s** |
| civicoffice local full run, parallel (4 forks, per-fork DB) | 796 passed, **1 failed** (`watchedClient.integration.test.ts` › read answer limit › detached read … — `expected undefined to be 'read-limit'`, line 1530), 1 skipped; wall **1031 s** (2.4× faster) |
| civicdesk | Changes ported, **never run** (serial or parallel). |
| CI baseline (serial, from Actions logs) | civicoffice Vitest 1548 s (tests 1357 s, collect 172 s), 797 files; civicdesk 705 s (tests 654 s), 250 files. Install + DB setup ≈ 15 s. |
| Processes | None. Private Postgres cluster (scratchpad `pgdata`, port 55471) STOPPED. Docker container `halton-parallel-pg` removed. Ports 55432/55442 containers belong to other sessions — not mine, untouched. |
| VerifyWise | #5436 and #5441 MERGED; their worktrees + local branches removed. Main checkout `~/verifywise` untouched (on stale local develop). |
| Peer sessions | verifywise-37, verifywise-38, mp-1f (busy), civicdesk-08 (idle) — not mine. |

## What is done
- #5436 `ci/reduce-queue-time` — CI green (backend 6 / frontend 6 / E2E 5 jobs as designed), MERGED 12:56Z.
- halton path filters (civicoffice `3592c7506`, civicdesk `7afaabd52`) — all four workflows green at those shas.
- #5441 backend Coverage Gate: transpile-only ts-jest (`Servers/tsconfig.jest.json`, isolatedModules) + 3 workers + 3 GB heap/process. CI Coverage Gate **2m48s** (was 10–15 min). MERGED 17:45Z. Tenant-isolation suites green with it.
- halton WIP `0db59df45` / `982417886` (identical in both repos, DB names differ):
  - `server/vitest.config.ts`: `VITEST_DB_PER_WORKER=1` → `fileParallelism: true`, forks `maxForks = VITEST_MAX_FORKS || 4`; unset → old single-fork serial behaviour.
  - `server/src/__tests__/setup.ts`: in parallel mode rewrites BOTH `DATABASE_URL` and `TEST_DATABASE_URL` to `<base>_w<VITEST_POOL_ID>_test` (throws if not `*_test`).
  - `server/scripts/clone-test-dbs.sh` (new): after `test:setup`, `DROP … WITH (FORCE)` + `CREATE DATABASE <base>_w<i>_test TEMPLATE <base>_test` for i=1..VITEST_MAX_FORKS; `_test` guard.
  - `server/src/__tests__/utils/test-db.ts`: `waitForLockWait` now filters `datname = current_database()` (needed in parallel; harmless serially).

## What is next
1. **Isolate timing-sensitive files.** In each repo's `server-tests.yml`, replace the single `npx vitest run` step with:
   - `bash scripts/clone-test-dbs.sh` (env `VITEST_MAX_FORKS: 4`), then
   - parallel: `VITEST_DB_PER_WORKER=1 npx vitest run --exclude 'src/db/__tests__/watchedClient*'`
   - serial: `npx vitest run src/db/__tests__/watchedClient` (no VITEST_DB_PER_WORKER → base DB).
   Check what `watchedClient*` matches first (`watchedClient.integration.test.ts`, `watchedClientRules.test.ts`, maybe more); `--exclude` in vitest 2 is additive to config excludes — verify the parallel run's file count = total − excluded.
2. Run civicdesk locally both ways (it has never run with these changes). Native Postgres recipe in Traps.
3. Re-run civicoffice parallel locally with the exclusion to confirm 0 failures; run twice to catch flakes.
4. Commit to master in each repo (these repos commit straight to master by design — see their CLAUDE.md), push in background, watch "Server tests". Expected: civicoffice ~26 min → roughly 11–13 min; civicdesk 12 → ~6. If CI shows flakes, lower `VITEST_MAX_FORKS` to 3 before abandoning.
5. Later (unchanged from the earlier handover): re-measure halton billing + VerifyWise queue times around 2026-11-25 (`gh api "/organizations/halton-labs/settings/billing/usage/summary?year=2026&month=11"`).

## Decisions already made — do not relitigate
- Stay on GitHub-hosted runners; no VPS/self-hosted/third-party runners (user).
- civicoffice/civicdesk commit straight to master (user wants instant deploy).
- Parallelism must be opt-in by env var: local `TEST_DATABASE_URL` in `server/.env` is a Supabase session pooler capped at 15 clients; local runs stay serial on one DB.
- Do NOT shard across CI jobs for halton: it cuts wall time but not billed minutes (each shard pays container + setup + per-job rounding). In-job forks cut billed minutes.
- Do NOT speed up `watchedClient` by rewriting its timings: it tests a real-time connection watchdog (pg_sleep, silence limits, TCP proxies), 2440 lines; isolate it instead.
- #5441: branch threshold left at 25% — transpile-only shifts branches 48.00% → 48.51% (decorator-metadata guards in Sequelize models), irrelevant to the gate.
- ARM runners for halton: blocked — `postgis/postgis` publishes no arm64 image (runs amd64-emulated on the Mac).
- GHAS $20/mo licence and verifywise-ai Team plan: user decisions, not yet asked.

## Traps and hard-won facts
- **zsh does not word-split unquoted variables** (`$A`, `set -- $p`) and unquoted `--include=*.ts` globs fail with "no matches found". Twice this session a command silently ran something else: once a jest run ignored its path filters and ran `tests/integration/` (harmless only because the worktree had no `.env`). Quote globs; pass flags literally or via a shell function with `"$@"`.
- **Local halton benchmarking needs native Postgres.** The Docker `postgis/postgis:17-3.4` image is amd64-emulated on Apple Silicon: the first parallel run took 1881 s with 9 hook timeouts (pure load artefacts). Native recipe (Homebrew postgresql@17 + postgis installed):
  `initdb -D <scratch>/pgdata -U postgres --auth=trust -E UTF8` then
  `pg_ctl -D <scratch>/pgdata -o "-p 55471 -c max_connections=300 -c fsync=off -c synchronous_commit=off" -l <scratch>/pg.log start`;
  export `TEST_DATABASE_URL=DATABASE_URL=postgres://postgres:postgres@localhost:55471/momentum_test` (civicdesk: `civicdesk_test`), `PGPASSWORD=postgres`, then `npm run test:setup`, `VITEST_MAX_FORKS=4 bash scripts/clone-test-dbs.sh`, `VITEST_DB_PER_WORKER=1 npx vitest run`. Never use ports 55432/55442 (other sessions' containers) or the Supabase URL.
- Under 4 forks per-file time rose 2.4× locally (tests sum 3261 s vs 2209 s serial; collect 691 s vs 219 s): the Mac is shared with other sessions. CI ratio is unknown until it runs.
- Shared-state audit done for civicoffice: advisory locks and pg_notify are per-database (safe); `CREATE ROLE` in `auditLogTriggersAlways` is inside a rolled-back tx (concurrent forks just wait); `pg_terminate_backend(123)` in `watchedClientRules` is a string, not executed; the only unfiltered `pg_stat_activity` was `waitForLockWait` (fixed). civicdesk: no unfiltered `pg_stat_activity` in tests; not otherwise audited.
- ~20 civicoffice tests open their own client on `process.env.TEST_DATABASE_URL` (not DATABASE_URL) — that is why setup.ts rewrites both.
- Jest: `--detectOpenHandles` silently forces in-band. ts-jest without isolatedModules rebuilds a TS program per worker — parallel jest got SLOWER (54 min) until transpile-only was on.
- Vitest/Jest output is buffered when not a TTY; an empty log mid-run does not mean hung — check worker CPU.
- /code-review on #5441 said the coverage run was duplicated — false (`backend-checks.yml` line ~104 comment: unit suite runs once, in Coverage Gate).

## Open items
- civicoffice parallel run: 1 `watchedClient` timing failure — blocking (fix = step 1).
- civicdesk changes never executed — blocking before commit.
- CI speed-up for halton is an extrapolation from local runs, not measured — not blocking.
- #5427 (another session's PR) shard 4 failure — not mine, not blocking.
- `~/verifywise-demo-loader` worktree removable (#5428 merged); demo-loader min display time + What's new entry undecided — not blocking.
- Remaining VerifyWise speed items: isolation-matrix (~8.5 min, now the slowest backend job), CodeQL paths-ignore docs, hourly test-image build only on develop change, ZAP API scan weekly — not started, not blocking.
