# Session handover — 2026-12-09 (RLS follow-ups after #5684)

## Status
Safe to stop. Next action: make explicit `sequelize.transaction()` calls carry `app.current_org` while RLS is on, then rerun the RLS + app-role isolation suite locally.

## Verified state (2026-12-09)

| Item | Value |
|---|---|
| Worktree | `~/verifywise-rls`, branch `fix/rls-ci-policies-and-scan-scope` (off develop `bd75c8a9a3`) |
| HEAD | `3f061c6efd` wip(rls): app-role CI harness and per-query scope for AI detection scans |
| Pushed | yes, `origin/fix/rls-ci-policies-and-scan-scope` = `3f061c6efd`, 0 unpushed. **No PR.** |
| Tree | clean |
| Servers `tsc --noEmit` | 0 errors |
| Servers `format-check` | "All matched files use Prettier code style!" |
| Unit: `rls.middleware.test.ts` + `rlsScope.utils.test.ts` | 24/24 pass |
| Integration, RLS on + `DB_APP_USER=verifywise_app` | **FAILING.** Stopped after 28 suites, 28 FAIL. Partial log: `docs/rls-it-run1-partial-2026-12-09.log` (untracked) |
| Integration, RLS on, owner (current CI leg) | **NOT run** with this branch's changes (the bypass now calls `rlsEnforcement`). Unverified. |
| Integration, RLS off | **NOT run** with this branch. Unverified. |
| Full Servers unit suite | **NOT run** on this branch |
| Processes | none (integration jest killed; no dev servers started by this session) |
| DB | only scratch `verifywise_it_rls` touched (rebuilt by globalSetup each run). Dev DB `verifywise` untouched. The run did `ALTER ROLE verifywise_app ... PASSWORD` cluster-wide (harmless; dev `.env` has no DB_APP_USER). |
| Peer session | `verifywise-rls-b1` started at handover time; may be using the same worktree. Check `ListAgents` / `git status` before editing. |

## What is done
- PR #5684 (RLS background-job scoping): reviewed, fixed (`f23b6bcdd8`), merged by user as `3212c0c3dc`.
- PR #5682 (retire repository pattern, ADR 0002): reviewed, CLAUDE.md date fix (`a82eec66fe`), merged by me on user request as `5ed670fb46`.
- develop CI after both merges: Backend Checks success on `3212c0c3dc`, `5ed670fb46`, `bd75c8a9a3`.
- WIP for the two open RLS items: `3f061c6efd` (see commit message for the full list).

## What is next
1. **Explicit transactions in request paths.** Many app paths open `sequelize.transaction()` inside a request; that new transaction has no `app.current_org`, so inserts fail `WITH CHECK` under the app role (`report_templates` x14, `imported_frameworks` x8, `files` x5, `vendor_research_settings` x4, `mrm_validations` x3, `mrm_org_settings` x2, `tasks` x1, plus many 500/404). Proposed systemic fix: in `enableRlsQueryScoping` (`Servers/middleware/rls.middleware.ts`), also wrap `sequelizeInstance.transaction` so that, when RLS is on and the ALS store has an organization (`store.transaction` request org, or `rlsOrganizationId`), the new transaction runs `SET LOCAL app.current_org` right after BEGIN (both the managed-callback and unmanaged forms). Then the per-site `setOrganizationScope` calls become redundant but harmless. Needs the request's org in the store: `rlsEnforcement` has `req.organizationId`; store `organizationId` is set by auth.
2. Rerun locally, RLS + app role, and iterate on the remaining failures:
   `/private/tmp/claude-501/s/117301922333/scratchpad/run-it.sh on on --testPathPatterns=tenant-isolation`
   (scratchpad may be cleared; the script is: export DB_HOST/PORT/USER/PASSWORD from `~/verifywise/Servers/.env`, `DB_NAME=verifywise_it_rls`, the CI env from `.github/workflows/backend-checks.yml` incl. `DB_APP_PASSWORD`, `RLS_ENFORCEMENT_ENABLED=true`, `DB_APP_USER=verifywise_app`, then the `test:integration` jest command; see memory `local-integration-tests-scratch-db.md`.)
3. Also run the suite RLS on WITHOUT `DB_APP_USER` (current CI leg) and RLS off, to prove the bypass change breaks nothing.
4. When green: add `DB_APP_USER: ${{ matrix.rls == 'on' && 'verifywise_app' || '' }}` to the isolation-matrix step in `.github/workflows/backend-checks.yml`; update `docs/technical/security/rls-rollout.md` (item 3 "Still open" executeScan paragraph and item 4 "Not yet in CI" → done); run full unit suite, Semgrep 1.178.0, `/code-review`; then open the PR (user asked for a new PR).

## Decisions already made — do not relitigate
- New PR for these two items (user, 2026-12-09).
- Test code gets an owner connection by routing (rlsOwnerRouting.ts), not by editing ~68 test files' imports. Request queries stay on the app role, so policies are what is tested.
- Test bypass auth goes through `rlsEnforcement`, so bypass-auth matrix tests are scoped like real logins.
- Superadmin / no-org requests stay out of scope (runbook: owner/bypass role design is separate). In tests their unscoped queries reach the owner connection.
- AI detection scans use per-query scoping (`inOrganizationQueryScope`), NOT one long transaction: a single transaction would hide scan progress from the UI until commit and hold a connection for minutes.
- `inOrganizationScope` is a direct call while RLS is off (pool safety, merged in #5684).

## Traps and hard-won facts
- zsh does not word-split `$files`: jest got one path and ran EVERYTHING (incl. integration). Use `xargs` or `${=files}`. Also `--include=*.ts` glob errors in zsh: quote it.
- `pkill -f "<worktree>/node_modules/jest"` does not match: the integration jest runs with a relative `node_modules/jest/bin/jest.js` path. Kill by matching `jest.js --config jest.config.js --globalSetup`.
- `config.js` switches EVERY connection (incl. `db:migrate`) to `DB_APP_USER` when the flag is on; migrations must run without it.
- Policies are fail-closed on unset `app.current_org`; the app role has no TRUNCATE.
- Fire-and-forget work started inside an ALS transaction scope reuses that transaction after commit. Use `outsideOrganizationScope` / `inOrganizationQueryScope`.
- My first review claim for #5684 ("just run migrations as owner + set password") was incomplete; the harness also needed owner routing and the bypass change.

## Open items
- **Blocking (this branch):** explicit-transaction GUC gap above; RLS + app-role suite not green.
- **Blocking (this branch):** RLS-on/owner and RLS-off integration runs not done with the bypass change.
- Not blocking: memory says the user merges PRs; I merged #5682 only because the user asked explicitly.
