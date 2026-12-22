# Session handover: 2026-10-20 late, release fix PR #5056 open; #5045 blockers parked locally

Supersedes `docs/session-handover-2026-10-20-pr5045-ci.md` (its "Update" section is still accurate for the #5045 CI history).

## Status

Safe to stop. **Next action:** `gh pr checks 5056 --repo verifywise-ai/verifywise`. When green, tell the user; it is the only fix going into the next release on top of v2.6.2.

## Verified state (2026-10-20 ~14:36 local)

| Item | Value |
|---|---|
| PR #5056 (ours) `fix/badge-check-legacy-statuses` | HEAD `81e2d8266`, worktree `~/verifywise-approval-link`, clean, 0 unpushed. OPEN, BLOCKED (review required). CI at handover: **pass=8 pending=11 skipping=1, 0 fail**. Final result NOT known |
| PR #5045 (teammate) `chore/debora-one-fix-to-all` | Remote head `a11599170`: CI **pass=35 skipping=2**. Worktree `~/verifywise-pr5045` HEAD `2f12c0985`, clean, **4 commits UNPUSHED**: `ed607225a`, `ec44ee9a5`, `cd391b2c9`, `2f12c0985` |
| PR #5053 | MERGED into develop (`97e29ab01`) |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`, untouched this session (`.claude/scheduled_tasks.lock`, `.claude/settings.json` were already modified at session start) |
| Gates on #5056 | Migration run for real on throwaway Postgres 16 (docker, port 55439, container removed): edge-case rows in all 8 columns normalized, 8 constraints added, hand-added constraint replaced; unknown value `"Bogus"` → fails naming only that row, full rollback (0 constraints, rewrites undone). Prettier clean. `/code-review` medium on `4944c2720`: 10 low findings, addressed in `81e2d8266`; `/code-review` low on `81e2d8266`: none. **No automated test** covers this migration |
| Gates on #5045 local commits | actionlint 1.7.7 on deploy/canary/e2e workflows: exit 0. Playwright `--list`: local 310 tests/52 files (unchanged); `E2E_BASE_URL=https://app.example.com --project=canary` → 3 tests (canary-setup + 2 specs, no global setup). Strict tsc on changed e2e files: exit 0. Rollback/record/smoke SSH scripts dry-run with stubbed docker/curl: behave as intended. **Not run in CI** (unpushed) |
| Services | :5173 200, :3000 404 (alive), :8000 200, :8100 `/` 404 (alive; health is `/health`). Still run from `~/verifywise-evals-guide` |
| DB | Dev DB untouched. Only throwaway docker Postgres used (stopped, `--rm`) |

## What is done

- `4944c2720` #5056: migration `20261014115533-badge-status-check-constraints.js` normalizes legacy `"In review"` → `"Under Review"` before adding CHECKs
- `81e2d8266` #5056: match key ignores case/whitespace/`_`/`-` (JS+SQL), aliases per check (`critical` → `Very serious`), per-column rewrite counts logged, DROP IF EXISTS before ADD, `down()` transactional
- PR #5056 opened (user said "yes open it")
- `fcedd5867`, `a11599170` (#5045, pushed): E2E starts BullMQ worker; Reporting spinner aria-label; gateway test expects `ProviderCallError`; reporting spec row regex. Result: #5045 CI 35 pass
- `ed607225a` (#5045, local): rollback pins recorded digests via compose override; smoke check over SSH on `127.0.0.1:$BACKEND_PORT`; rollback only if smoke failed after successful deploy; canary needs `vars.PROD_APP_URL`
- `ec44ee9a5` (#5045, local): canary uses login-only `canary-setup` on non-localhost targets; `global.setup` refuses deployed targets unless `E2E_ALLOW_DEPLOYED_SETUP=1`; `canary.yml` skips without config
- `cd391b2c9`, `2f12c0985` (#5045, local): comment and error-message spacing only

## What is next

1. `gh pr checks 5056 --repo verifywise-ai/verifywise`. If a check fails, fix in `~/verifywise-approval-link`.
2. Report #5056 result. Release itself = `verifywise-release` skill (develop → master), user-driven.
3. When the user returns to #5045: address the 2nd review's findings on `ed607225a..ec44ee9a5` (list below), re-run `/code-review`, then `git -C ~/verifywise-pr5045 push` (user authorized pushing fixes to that branch).

## Decisions already made — do not relitigate

- **Next release = develop since v2.6.2 (#5053, #5055) + #5056 only.** User: do NOT add the dashboard-cache fix or the approval-email-link fix.
- **Editing the released migration in place** (not a new migration): it is transactional, so failed deployments rerun the edited file; succeeded ones never rerun it.
- **`critical` → `Very serious`**: `isCriticalIncidentSeverity()` already treats them as one tier.
- **Approval-link work stopped by the user** mid-investigation; its branch was deleted (no edits had been made).
- **#5045: user said "fix them"** for the 3 blockers. Fixes go on the teammate's branch.
- **Rollback trigger**: only `deploy == success && smoke == failure`. A failed deploy job needs a human.

## Traps and hard-won facts

- **Prod deploy workflow has failed at SSH since 2026-10-07**: `dial tcp ***:22: i/o timeout` (run 39449878458). Prod is not deployed by GitHub Actions; releases are deployed by hand.
- **Repo `install.sh` ends with `$DOCKER_COMPOSE_CMD logs -f`** (~L168): never exits, so the ssh-action would hit `command_timeout` and fail the deploy job. Host copy may differ; unverified.
- **Compose services use `pull_policy: always`**: re-tagging `:latest` locally does nothing; only a digest-pinned `image:` works.
- **`install.sh` uses `-f docker-compose.yml -f docker-compose.prod.yml`** but the deploy's `down` uses defaults. The rollback reads the real files from the container label `com.docker.compose.project.config_files`.
- **PR E2E CI runs every Playwright project** and sets `E2E_BASE_URL=http://localhost:5173`, so any new project must be safe there (hence `canary-setup` exists only for deployed targets).
- **ES imports are hoisted above `dotenv.config()`** in `playwright.config.ts`; env-reading helpers must read lazily (`e2eBaseUrl()`).
- **`/code-review` skipped workflow/test files** on one run because its filter excluded paths containing "test"/"spec". Tell it explicitly to include them.
- **A Monitor that greps a subagent's `.output` for `stop_reason` fires immediately** (the transcript contains that key). Wait for the agent's task-notification instead.
- **zsh**: `$PIPESTATUS` is empty and `$VAR` lists don't word-split; write commands accordingly.
- **Report job never ran in E2E** because the worker is a separate process (`Servers/jobs/worker.ts`); fixed in `fcedd5867`.

## Open items

| Item | Blocking? |
|---|---|
| #5056 CI final result unknown at handover | Blocks merge |
| **From another session (not this one):** any logged-in user can approve/reject any pending approval request. Fix is local commit `e716930e1` in `../verifywise-approval-ux` (branch `fix/approval-feedback-and-pending-filter`, unpushed). See `docs/session-handover-2026-10-20-approvals.md`. Not verified by this session | User decision: whether it joins this release |
| #5056 needs a reviewer approval | Blocks merge; not ours |
| Release notes: deployments that hand-inserted the `SequelizeMeta` row for `20261014115533` to get past the error will not get the constraints | No; one line in notes |
| #5045 local commits unpushed; 2nd review findings open: install.sh `logs -f` (deploy can't succeed → gate/rollback never run); generated override lacks `version:` (compose v1 hosts); rollback not re-checked after `up -d` and can't undo migrations; record step not filtered by compose project (duplicate service keys); any smoke-job failure (npm/browser install, bad `PROD_APP_URL`) triggers rollback; `BACKEND_PORT` parse breaks on inline comments; cancelled/timed-out smoke job → no rollback; no workflow `concurrency:`; `risk-inheritance-setup` still seeds against deployed targets; `target.helper` treats `host.docker.internal`/`0.0.0.0` as deployed | Blocks #5045; user decision on scope |
| #5045 should-fix items from the first general review (PGPASSWORD in `restore-test.yml`, alerting gaps, doc overclaims) | No |
| Approval emails: approvers land where they can't act (approve UI is the header modal, no deep link); `approvalRequest.ctrl.ts:183,445` pass the request id as use-case id; file approvals link to non-existent `/approval-requests/:id` (`notification.service.ts:242`); `getApprovalContext` joins `ar.requester_id` but the column is `requested_by` (DB check not done) | No; user excluded from this release |
| Dashboard metrics localStorage cache (`verifywise_dashboard_metrics_cache`) not scoped to user/org and not cleared on logout (`clearSession.ts`); stale data shown ≤5 min. Code-confirmed, not browser-verified | No; user excluded from this release |
| Worktree `~/verifywise-approval-link` (branch for #5056): remove after merge, ask first | No |
