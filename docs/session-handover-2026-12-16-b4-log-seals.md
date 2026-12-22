# Session handover — 2026-12-16 — B4 (RFI 6.4) tamper-evident gateway logs

## Status

Safe to stop: both B4 PRs (#5761, #5762) are merged into `develop`. Nothing is uncommitted or running. Next action: mirror the merged guide page to the website and deploy it, then start the Agent Control audit export (B4 part 2).

## Verified state (2026-12-16, checked with commands)

| Item | State |
|---|---|
| `origin/develop` HEAD | `88ab23fd3f` (merge of #5762); `e371a0fca3` is the merge of #5761 |
| PR #5761 | MERGED 2026-12-16T00:59:56Z |
| PR #5762 | MERGED 2026-12-16T01:00:07Z (retargeted to develop) |
| Remote branches `feat/gateway-log-seals`, `feat/gateway-log-seal-anchor` | deleted on origin |
| Local branches of the same names | still exist in `~/verifywise` (fully merged; safe to `git branch -d`) |
| Worktrees `~/verifywise-b4`, `~/verifywise-b4a` | removed |
| `~/verifywise` (the demo checkout) | on `develop`, 50 commits behind `origin/develop`; only the usual `.claude/*` changes. Not touched. |
| Dev DB `verifywise`: gateway migration | `a0020`. Not migrated to `a0022`, and the local gateway does not run this code yet. |
| Gates | All run on the PR branches before merge: gateway CI list 1628 passed; DB tests 10 passed; Settings vitest 70 passed; Clients typecheck, i18n strict (0 gaps de/fr/es), format and build all clean; Servers build and format clean; helm lint clean; Semgrep 1.178.0 0 findings. **Not re-run on merged develop.** |
| Running processes / subagents | none from this session (checked with ListAgents; the code reviews and pushes all finished) |
| Scratch DBs (local only) | `verifywise_it_b4_seals` (a0022, test data incl. load-test org 61 and a deliberately rewritten org 1), `verifywise_it_b4_anchor`, `verifywise_it_b4_anchor2`; role `vw_anchor_test`. Drop them when no longer needed. |
| Website guide mirror | **NOT done.** `~/website/verifywise/content/user-guide/content/ai-gateway/settings.ts` lacks the Log integrity section and its overview sentence. The website repo also has unrelated uncommitted changes from others (`app/user-guide/[collectionId]/page.tsx`, `integrations/automations.ts`, `scripts/validate-blog.js`): do not commit those. |

## What is done

- #5761 `feat(ai-gateway): tamper-evident gateway logs; refuse proxied calls to job routes`. Its commits:
  - `7cb2f0b832` seals
  - `9f3d1bdcea` 10-minute seal job + demo removals
  - `737b341244` Log integrity card
  - `068e49ff79` docs
  - `ed16eb40bf` write/seal advisory lock, bounds, indexes
  - `a09237e1a3` job-only routes refuse `x-verifywise-proxy`
  - `80d0dbffaa` per-type seal sizes, seal deadline, late tool result answers `sealed`
- #5762 `feat(ai-gateway): keep a copy of every log seal in a second database`:
  - `2682a3c09f` adds `LOG_SEAL_ANCHOR_DATABASE_URL`, `AIGateway/scripts/log_seal_anchor.sql`, the `copy_mismatch` / `seals_missing` verify results, and the card states.
  - `389077922b` copies the seals that have no copy (gap-based, not max seq), counts `copies_beyond`, and shows when the copy was not checked.
- Load test of write latency during sealing (no code change; script at `/private/tmp/claude-501/s/985431977698/scratchpad/seal_load.py`). Agent Control writes during a 360k-row backlog seal:

  | | p50 | p99 | Worst |
  |---|---|---|---|
  | During the backlog seal | 0.6 ms | 46 ms | 183 ms |
  | No sealing | 1.1 ms | 42 ms | 76 ms |

  Spend batches (background writes) were 811 ms at worst. The backlog sealed at about 7,800 rows/s, in one 46 s run. Measured on a local Mac with PG16, so a managed database will be slower.

## What is next

1. **Mirror the guide to the website and deploy it** (rule: merged-only guide files, I commit, push, and `vercel --prod` from a clean worktree):
   ```bash
   cd ~/verifywise && git show origin/develop:shared/user-guide-content/content/ai-gateway/settings.ts \
     > ~/website/verifywise/content/user-guide/content/ai-gateway/settings.ts
   ```
   Diff it first (memory: never copy blindly, website-only lines exist; today the only differences are the overview sentence and the Log integrity section). Then commit only that file in `~/website/verifywise`, push, and deploy with `git worktree add --detach /private/tmp/vw-web-deploy main && cp -R .vercel /private/tmp/vw-web-deploy/`. Run `vercel --prod` there, then `git worktree remove --force /private/tmp/vw-web-deploy`.
2. **B4 part 2: Agent Control audit export.** Make a new worktree off `origin/develop` with its own `npm ci`, as a `feat/` branch. Start by reading:
   - `AIGateway/src/routers/mcp_audit.py` and `AIGateway/src/crud/mcp_audit.py` (the existing audit list/filters)
   - `docs/technical/domains/agent-control.md`
   - any existing gateway CSV export, e.g. grep `text/csv` / `StreamingResponse` in `AIGateway/src`

   The scope is not decided yet. Probably a CSV/JSON export of the Agent Control audit log with the current filters. It could include each row's seal (seq + seal hash) so an exported range can be checked against Log integrity. That is a design choice for the user if it isn't obvious.
3. **B4 part 3: optional retention lock** (an org can freeze retention deletes for a period / legal hold). Not designed yet.
4. Update `~/Desktop/ATB-RFI-27.62-gaps.md` (B4 currently `[~]`, part 1 + anchor listed as PRs; mark them MERGED). Customer name: never in git.

## Decisions already made — do not relitigate

- **Wording:** "tamper-evident", never "immutable". A DB admin can rewrite rows and seals together; the optional second database narrows that to someone who also controls the second database, or a rewrite within the 10 minutes before a seal is copied.
- **Order of B4 parts:** seals (done) → outside copy (done) → Agent Control export → retention lock. The user picked gateway work first and said "just dive in".
- **One sealing mechanism for spend, guardrail and Agent Control logs**, in the same DB, with an optional anchor DB. The anchor came as a separate PR (user said yes).
- **The proxy gap fix** (any signed-in user could call the cross-org job routes through `/api/ai-gateway/*`) went into #5761, at the user's request. All job-only routes call `require_internal_job`; the proxy always sets `x-verifywise-proxy: 1`.
- **ON DELETE SET NULL FKs on the three log tables were dropped**, because SET NULL rewrote sealed rows. This is noted as an exception in `AIGateway/CLAUDE.md`.
- **The load test showed no code change is needed** for write pauses. The lock is per org + log type, so a slow spend transaction never blocks Agent Control writes.

## Traps and hard-won facts

- **asyncpg vs intervals:** asyncpg refuses `'1 hour'` strings as interval params. Pass `timedelta`, and use `now() - $3::interval` in raw asyncpg.
- **FakeDB in `tests/test_log_seals.py`:** it calls a handler unless the handler is a `MagicMock` (MagicMocks are callable). Its `_result` also has to answer `.mappings().fetchone()`.
- **Settle ordering:** a seal stops at the first unsettled id. Fresh rows written before an old-dated backlog block it, which is correct behaviour. My load-test scenario sealed 0 rows until I shortened the settle time for that run.
- **Local Postgres trusts localhost:** a wrong anchor password still connects, so to test "unavailable" use a missing database name.
- **Scratch DB psql:** schema is `verifywise` — qualify tables or `SET search_path`.
- **New worktrees have no node_modules:** `npx prettier` then silently fetched prettier 3.10.3. Run `npm ci` first and use `./node_modules/.bin/prettier`.
- **`uvx ruff` is blocked** by the auto-mode classifier; don't retry. I checked unused imports with an AST script instead.
- **Semgrep:** the old venv was 1.156; a 1.178.0 venv lives at `/private/tmp/claude-501/s/985431977698/scratchpad/semgrep-venv`, and its `bin` must be first on PATH. The scratchpad can be wiped.
- **Gateway test runner:** `/private/tmp/claude-501/s/985431977698/scratchpad/gw-test.sh <worktree> [files]` runs the CI list from `ci_tests.txt`; `dbenv.sh` sets the DB env. Both are scratchpad files, so recreate them if gone (the CI list is in `.github/workflows/aigateway-checks.yml`).
- **Code reviews were right** every time (3 rounds, 10 findings, all real). One was a security hole in my own anchor cursor: a stray high copy stopped all later copying.

## Open items

- Guide mirror + website deploy — **not done** (not blocking code; blocking "guide matches app" rule).
- After pulling develop locally (whenever the demo may be updated, ask/never touch the demo): `alembic upgrade head` in `AIGateway/src` applies `a0022` (builds `(organization_id, id)` indexes CONCURRENTLY; seal backlog then runs in 90 s windows every 10 min). Not blocking.
- Not built (by design, documented): no seal for rows in the up to 10 minutes before copy; anchor DB shared by several deployments is unsupported (one per deployment). Not blocking.
- Scratch DBs + `vw_anchor_test` role still exist locally. Not blocking.
- Local branches `feat/gateway-log-seals`, `feat/gateway-log-seal-anchor` can be deleted. Not blocking.
