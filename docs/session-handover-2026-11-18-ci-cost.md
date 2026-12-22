# Handover: GitHub Actions cost and speed — 2026-11-18

Supersedes `docs/session-handover-2026-11-17-demo-loader-2.md` (demo loader #5428 is now MERGED).

## Status
Safe to stop. Single next action: confirm the halton-labs "Tests" and "Server tests" runs at commits `3592c7506` (civicoffice) and `7afaabd52` (civicdesk) passed, then watch PR #5436's own CI run.

## Verified state (2026-11-18 ~12:00 UTC)
| Item | Value |
|---|---|
| PR #5436 `ci/reduce-queue-time` | OPEN, worktree `~/verifywise-ci-speed`, HEAD `fd3d9863a3`, 0 unpushed, tree clean. CI: 25 pending, 2 skipping, 0 fail at last check |
| civicoffice master | `3592c7506` pushed (worktree `~/civicoffice-ci`, detached, clean). Security Checks success, Docs success, Tests + Server tests in progress at last check |
| civicdesk master | `7afaabd52` pushed (worktree `~/civicdesk-ci`, detached, clean). Security Checks, Docs, Tests success; Server tests in progress at last check |
| PR #5434 picomatch allowlist | MERGED |
| PRs merged since morning | #5424, #5426, #5428, #5432, #5433 |
| Still open | #5425 (27 pending), #5427 (1 fail, see Open items), #5140 LL144 (parked, untouched) |
| Gates | Workflow-only changes. YAML parsed for every edited file; moved job bodies verified identical by parsed-YAML comparison (halton). actionlint NOT installed, not run. No app gates run (no app code changed) |
| Running processes | None from this session. Ports 3000/5173/8000/8100 all down (killed earlier by memory pressure; not restarted, user not asked) |
| Background tasks/agents | None (halton watcher stopped). 4 peer sessions exist (civicdesk-08, verifywise-38, mp-1b, mp-1f), not mine |

## What is done
- `#5434` fix(ci): picomatch GHSA-fc5q-39xc-vjpf allowlisted (no patched release) + `scripts/security/**` added to backend/frontend workflow paths. Merged.
- Merged origin/develop into #5424–#5429, #5433 so they picked up #5434 (all pushed).
- Removed worktrees `~/verifywise-dashboard-loop`, `~/verifywise-audit-picomatch` and their local branches.
- civicoffice `3592c7506` / civicdesk `7afaabd52`: tests.yml skips docs-only pushes; server suite moved to `server-tests.yml` (paths `server/**`); docs job moved to `docs.yml` (every push); security.yml skips docs-only + concurrency; frontend shards 4→2 (civicoffice) / 4→1 (civicdesk); pre-commit hook comment line ref updated.
- PR #5436 (`0360b87b05`, `fd3d9863a3`): concurrency cancel on PRs (non-PR runs grouped by sha); backend 9→6 jobs, frontend 9→6 (quick checks merged, each step guarded `!cancelled() && steps.install.outcome == 'success'`); heavy suites skipped on push + nightly schedule on develop; E2E only into develop/master, not drafts, runs on base retarget; ZAP baseline off PRs; `always()`→`!cancelled()`. /code-review medium ran; 6 findings fixed, 2 kept (below).
- Memory: `ci-cost-and-speed-2026-11-18.md` (measurements).

## What is next
1. Check halton runs: `gh run list -R halton-labs/civicoffice --limit 6` and same for civicdesk; all four workflows at those shas should be success. If "Tests" fails in civicoffice on frontend shard timing, raise shards back (comment in tests.yml explains the cost choice).
2. Watch #5436 CI (`gh pr checks 5436`). It exercises the new backend/frontend/E2E structure. Expected job count per push: backend 6, frontend 6, E2E 5. Fix any workflow error, then the user merges (never merge yourself).
3. After ~1 week of runs: re-measure (method in memory file) — halton billing `gh api "/organizations/halton-labs/settings/billing/usage/summary?year=2026&month=11"`; verifywise queue times.
4. Remaining to-do (not started): VerifyWise item 6 CodeQL paths-ignore docs (keep push trigger), item 7 backend Coverage Gate 13.5 min (try `@swc/jest` or 2 shards), item 8 profile slowest test files, item 9 hourly test-image build only on develop change, ZAP API scan nightly→weekly, item 10 Team plan (user decision). halton: item 3 profile civicoffice 22-min server suite, item 4 ARM runners (check postgis arm64), item 5 the $20/mo GHAS secret-protection licence (user decision).

## Decisions already made — do not relitigate
- Stay on GitHub-hosted runners: no VPS, self-hosted, or third-party runner services (user).
- civicoffice/civicdesk keep committing straight to master (user wants instant deploy). CI changes are designed around that.
- Twitter-paste links (ci-speed skill repo, celesto, boat.dev, depot) not opened or used (user flagged the paste as untrusted).
- CodeQL keeps its push-to-develop run: PR code scanning compares against the base branch's latest analysis.
- Kept from review: (a) merge skew surfaces up to 24 h late via the nightly run — accepted cost of lighter develop pushes; master only receives develop PRs, which run everything. (b) The 4 older workflows (codeql, aigateway, grsmodule, python-sdk) keep their own `cancel-in-progress: true` concurrency; not unified.
- picomatch fix lives in its own PR (#5434), not in #5428.

## Traps and hard-won facts
- verifywise-ai is public on the Free plan: Actions billing is $0 net. The "$400" on the billing page is gross before the public-repo discount. Real money is halton-labs (Team, private): Oct $87, Nov ~$150 projected + $20 GHAS.
- Billing usage API: `unitType` is `Minutes`/`GigabyteHours` on `/settings/billing/usage` but `minutes` on `/usage/summary`. Product is `actions` (lowercase) on the detailed endpoint.
- The runs API caps at 1000 results per query; the 14–18 Nov sample is 4.1 days, not 7.
- GitHub concurrency keeps one running + one pending per group; a new pending run cancels the old pending one regardless of `cancel-in-progress`. Hence non-PR runs are grouped by `github.sha`.
- `pull_request: edited` fires on title/body edits too; #5436 gives such edits a unique group (`-edit-<run_id>`) so they don't cancel E2E.
- Workflow `paths` filters: a PR touching only `scripts/security/**` never ran the audit (fixed in #5434).
- civicoffice/civicdesk: `src/` imports from `server/src` (37/13 files), so frontend tests must run on server changes; server imports nothing outside `server/`. civicoffice's `core.hooksPath` is absolute `~/mp/scripts/hooks`.
- The /code-review on #5434 reported "584 files changed": it diffed against the stale local `develop` (main checkout `~/verifywise` is at `2a3ed8c341`, far behind origin). Always diff against `origin/develop`.
- Background shells get killed under memory pressure (happened 3×: dev servers, CI watcher). Don't rely on long watchers.

## Open items
- #5427 "Unit & Component Tests (shard 4/4)" failed at head `6ffb0347eb` (a commit pushed after my develop merge, likely by another session). The blob reporter hides the failing test name; run `cd Clients && npx vitest run --shard=4/4` on that branch to find it. Not caused by the CI work. Not blocking #5436.
- halton "Tests"/"Server tests" at the new shas not yet seen complete. Blocking confirmation of the halton change.
- #5436 CI not yet complete; workflow syntax only validated by YAML parse (no actionlint). Blocking merge.
- Savings figures (halton ~−52%/−68% per push, VerifyWise queue) are estimates from commit mix and job counts, not measured. Not blocking.
- Local dev stack is down; restart only when the user asks. Not blocking.
- Demo loader leftovers from the 11-17 handover: minimum display time (undecided), What's new entry, worktree `~/verifywise-demo-loader` can be removed now that #5428 is merged (clean, nothing runs from it). Not blocking.
