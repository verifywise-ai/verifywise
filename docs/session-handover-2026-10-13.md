# Session handover: 2026-10-13

## Status

Safe to stop. Next action: fix the three `/code-review` correctness findings on PR #4967 in `~/wt-sync-engine` (see "What is next"), then re-run `/code-review 4967`. The user said to hold the merge until then.

## Verified state (checked at handover time)

| Item | State |
|---|---|
| Sync-engine worktree | `/Users/gorkemcetin/wt-sync-engine`, branch `feat/extension-sync-engine`, HEAD `24e184540` (merge of origin/develop) |
| Pushed | yes; 0 unpushed; 0 behind `origin/develop` |
| Tree | clean |
| PR #4967 | OPEN, MERGEABLE, head `24e184540`, CI 24/24 pass |
| Gates at `24e184540` (run this session, nothing changed since) | Servers: build exit 0, format-check clean, `npm run test` 445 suites / 6367 passed / 5 skipped, `check:api-drift` clean, `checkExtensionSyncMigration.js` passed. Clients: typecheck exit 0, `i18n:audit:strict` 0 gaps de/fr/es, format-check clean, `npx vitest run` 854 files / 8591 passed / 5 skipped. Fresh throwaway PG: migrations 20261012165625 then 20261012200000 apply, `extensionRuns.isolation.test.ts` 4/4, `auditTenantIsolationCoverage.ts` status ok |
| Main checkout | `/Users/gorkemcetin/verifywise` on `develop` @ `58fb5ac1c`, 0 behind (switched from `fix/invitation-expiry-one-month` this session; no tracked changes) |
| Local app (from main checkout, started this session) | backend+worker :3000 (pid 48859), frontend :5173 (200), EvalServer :8000, AI Gateway :8100 (200). Started as background tasks of this session: they may die when the session ends; restart with `/run-verifywise` |
| Dev DB | Homebrew **postgresql@16 on :5432**, DB `verifywise`; 0 pending Sequelize migrations (latest `20261012165625-jira-assets-link-same-org-fk.js`). AIGateway alembic at a0011, EvalServer alembic at head. The sync-engine migration is NOT applied (it is only on the PR branch) |
| Other services | postgresql@17 on :5433 (CivicOne + an old `verifywise` copy from March; not the dev DB), Redis :6379, Docker 29.3.1 healthy |
| Disk | **Data volume 99% full, 7.7 GB free.** This caused last night's crashes (see Traps) |
| Not verified | `/code-review 4967` findings were not reproduced by tests; CI on PR head not re-checked after the review |

## What is done

- PR #4967 opened (`feat(sync-engine): shared extension sync engine, with Jira Assets as its first provider`), body in GitHub; spec `docs/superpowers/specs/2026-10-12-extension-sync-engine-design.md`, plan `docs/superpowers/plans/2026-10-12-extension-sync-engine.md`.
- Plan Tasks 1–11 implemented, each reviewed: `a0dc6913f` (T1), `d8c7fe061`+`480c4f930` (T2), `ed716e7c4` (T3), `1c95776af` (T4), `c958d320c` (T5), `9783787b9` (T6a), `01e321a71` (T6b), `19cdfa98c` (T7), `cea0fce5d` (T8), `58514b317` (T9), `10a5053d6` (T10), `c4be4d09a`+`3442baef7` (T11).
- Final whole-branch review fixes: `c7c144d8a`. First `/code-review` (branch) fix: `abe6e36a1`. develop merged in: `24e184540`.
- PRs #4965 and #4966: fixed through 3 review rounds, CI fixed (`07bf544a5`), both MERGED by the user.
- Local env repaired: Docker restarted, postgresql@16 started, 10 pending migrations applied, gateway deps installed CI-style (FastAPI 0.143.0), both alembic upgrades run.
- Answered "how do calculations work in the intake form" (automatic weighted risk score, `Servers/services/intakeRiskScoring.service.ts`; no user-defined formulas exist).

## What is next

1. In `~/wt-sync-engine` (branch `feat/extension-sync-engine`), fix the three correctness findings from `/code-review 4967`:
   - **Deploy regression (blocking).** `Servers/extensions/sync-engine/sql.ts` ~line 105, `DUE_RUNS_SQL`: `last_run` only counts runs with `run_token IS NOT NULL`. Jira history from before migration `20261012062548` has NULL tokens and is copied as NULL (migration `20261012200000-extension-sync-engine.js` ~line 97), so on the first tick after deploy every org with sync enabled looks never-synced and syncs at once. The old scheduler used `GREATEST(c.last_sync_at, MAX(tokened started_at))`. Suggested fix: filter `status <> 'skipped'` instead of `run_token IS NOT NULL` (skipped rows are the only token-less non-runs), and add a case to `scripts/checkExtensionSyncEngineSql.js` with a migrated token-less completed row.
   - **`POST /config` resets the other sync field.** `Servers/extensions/jira-assets/jiraAssets.service.ts` ~line 370 (`saveConfig`): `enabled: body.sync_enabled ?? false` and `parseSyncIntervalHours(undefined)` → 24. Pass only the fields given (undefined → unchanged in `saveSchedule`); consider one transaction for config upsert + schedule.
   - **Backoff lags one failure.** `Servers/extensions/sync-engine/claim.ts` ~line 78: abandoned scheduled runs are only counted at the next `claimRun`. Suggested: close stale runs (and record the failure) in the tick before `findDueRuns`.
2. Run gates from package dirs: `cd Servers && npm run build && npm run format-check && npx jest -i extensions/sync-engine/__tests__ extensions/jira-assets/__tests__ services/automations && npm run check:api-drift && node scripts/checkExtensionSyncEngineSql.js`; then `cd Clients && npm run typecheck && npm run format-check`. Commit, push (check `gh pr view 4967 --json state` first), then `/code-review 4967`.
3. Optional cleanups from the same review (non-blocking): double polling during Sync now (`useExtensionSync.ts` ~74), duplicated schedule-patch validation (`updateSyncSettings` ~386), extra queries in `jiraReadiness`/legacy `getSyncStatus` (~521), duplicated `CONTROL_HEIGHT_SX`.
4. Optional: user guide `shared/user-guide-content/content/ai-governance/intake-forms.ts` line ~471 says dimension scores are "1 to 10"; code scores 0–100. Offered to the user, not yet approved. If changed, mirror to `~/website/verifywise/content/user-guide/`.

## Decisions already made — do not relitigate

- **Old Jira sync routes deprecated in code comments and docs only**, never by hand-editing `swagger.yaml` (generated) — user decision; overrides the spec's "marked deprecated in swagger".
- **No visible change on the Jira Assets page** except "Failing since", Sync now in the sync section, sentence-case labels. The Sync now spinner was restored to honour this.
- **`VWToggle`/`VWSelect` (whole `VWComponents.tsx`) live in `Clients/src/presentation/components/VWComponents/`** — user decision.
- **Deploy API and worker together**; the in-flight-run 15-minute 409 after deploy is spec-intended and documented, not a bug.
- **Implementation runs inline in the controller session** because auto mode blocks many Agent launches; reviews still go to agents when allowed, else inline. User-approved; do not route around the classifier.
- **Merge `develop` into the PR branch** (not rebase): the branch is pushed.
- **Never open a PR or merge without explicit permission**; the user explicitly chose "Push and create a PR" for #4967.
- All per-task rulings and the 38 deferred minors (all judged OK TO DEFER by the final review): `docs/sync-engine-ledger-2026-10-13.md`.

## Traps and hard-won facts

- **Disk is nearly full (99%, 7.7 GB free).** Last night it hit 0: Docker's engine crashed (`no space left on device` writing `vm/init.log`) and its backend could not recover until force-killed (`osascript quit` was ignored; `kill -KILL` on `com.docker.backend` then `open -a Docker` worked). Shell commands also failed with ENOSPC. Free space before heavy work.
- **The VerifyWise dev DB is postgresql@16 on :5432, not Docker.** postgresql@17 runs on :5433 (its `postgresql.conf` says "CivicOne test DB; PG16 keeps 5432") and holds a stale `verifywise` copy from March — do not point the app at it. PG16 had been stopped cleanly at 2026-10-12 08:23 and needed `brew services start postgresql@16`.
- **`docker ps` hangs forever when the Docker backend is wedged** — always wrap it in a timeout.
- **AIGateway deps:** plain `pip install -r requirements.txt` fails (presidio-anonymizer caps cryptography <49, repo needs >=50). Install like CI: `grep -v '^presidio-anonymizer' requirements.txt > /tmp/r.txt && venv/bin/python -m pip install -r /tmp/r.txt && venv/bin/python -m pip install --no-deps 'presidio-anonymizer>=2.2.364'`. The AIGateway venv has no `alembic` script: use `../venv/bin/python -m alembic upgrade head`.
- **Auto mode blocks Agent launches intermittently** with "[Auto-Mode Bypass]" (implementers and some reviewers); Skill (`/code-review`) launches were never blocked.
- **Integration tests locally:** the worktree has no `Servers/.env`, so exporting CI's `DB_*` env (backend-checks.yml) at a throwaway initdb cluster (TCP only, `-c unix_socket_directories=''` — scratchpad paths exceed the 103-byte socket limit) is safe; never run the integration suite or sequelize CLI from the main checkout (its `.env` is the dev DB).
- **Python anchored edits:** a 12-space anchor also matches inside a 14-space line — match whole lines (regex `^`/`$`) when indentation varies.
- **`/code-review` keeps finding new real issues on concurrency/deploy code** (each pass found 1–3). The per-task reviews and the final review missed the token-less-history deploy regression; it needs a migrated-data test, not just unit tests.
- **Login with an empty JSON body returns 500** (`Named replacement ":email" has no entry`) on develop — pre-existing, not ours.
- **The weekly digest email fails locally** (`dist/templates/weekly-...` missing) — pre-existing build-asset gap, not blocking.

## Open items

| Item | Blocking? |
|---|---|
| PR #4967: token-less migrated history → every org syncs on first tick after deploy | **yes (merge)** |
| PR #4967: `POST /config` with one sync field resets the other | yes (merge) |
| PR #4967: failure backoff lags one run; "Failing since" hidden while a run is stuck | should fix before merge |
| PR #4967: cleanup findings (double poll, duplicated validation/constants, extra queries) | no |
| User guide intake risk score scale "1 to 10" vs code 0–100 | no |
| Disk 99% full | not for code, yes for running Docker/builds |
| Deferred: drop old Jira history table/columns and deprecated routes after one release | no |
| Pre-existing: empty-body login 500; weekly digest template missing in dist | no |
| Not investigated (carried over): authz bypass in `Servers/controllers/approvalRequest.ctrl.ts` (user declined earlier) | no |
| Housekeeping: `git worktree prune`; old worktrees removable | no |
