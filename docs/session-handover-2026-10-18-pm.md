# Handover: 2026-10-18 (pm)

Supersedes `docs/session-handover-2026-10-18.md`. Source of truth for LL 144 is the ledger `.superpowers/sdd/2026-10-14-bias-module-intake-and-stance/progress.md` (git-excluded; identical copies in the main checkout and `../verifywise-ll144-12b`, both end with the "Task 14 (2026-10-18, controller)" entry).

## Status

Safe to stop. Next action: fix the 9 README findings from the Task 14 review (listed in "What is next" 1), re-review, push `feat/ll144-task-14`, then do the manual journey on a throwaway DB (user chose this; nothing set up yet).

## Verified state (checked at handover)

| Item | Value |
|---|---|
| `../verifywise-ll144-12b` | branch `feat/ll144-task-14`, HEAD `110fde298`, **no upstream (not pushed)**, tree clean |
| `feat/ll144-task-13` | `fb779e529`, = origin |
| `feat/ll144-task-13b` | `78e1c8451`, = origin |
| `../verifywise-ll144-leaks` | `fix/ll144-stance-pdf-leaks` `e70e197f5`, = origin, clean |
| `../verifywise-file-delete-fixes` | `fix/lifecycle-detach-and-report-delete` `b8646b591`, = origin, clean (off develop `02d371e0a`) |
| Main checkout | `feat/ll144-self-service-module` `78ed2e1ec`, 37 behind origin; only `.claude/*` modified (never commit) |
| Gates 13b @ `78e1c8451` (run by me) | Clients vitest 293 files 3470/3470, typecheck 0, i18n:audit:strict 0 gaps de/fr/es, format clean; Servers build 0, jest biasAudit+ctrl+route+utils 27 suites 698/698, format clean, api-drift 857 |
| Gates 14 @ `110fde298` (run by agent, not me; README-only diff) | Servers test:unit 28 suites 715/715, tenantIsolation.coverage 38/38, build 0, lint 0 errors, api-drift 857; Clients 11 files 124/124, typecheck 0, lint 0 errors, i18n 0 gaps; EvalServer absent: 24 suites 535/535 |
| Gates leaks @ `e70e197f5` (me) | build 0, full `npm run test` 502 suites 7440 passed / 5 skipped, format clean, api-drift 857; agent: lint 0 errors, semgrep 1.178.0 0 findings |
| Gates delete-fixes @ `6b46d3c29`+test/docs commit (me) | build 0, full `npm run test` 478 suites 7051 passed / 5 skipped, format clean, api-drift 854; Clients model-lifecycle 3/3, typecheck 0 |
| Processes | nothing listening on 3000, 3100, 5173, 5180, 8000, 8100. Postgres :5432 and Redis :6379 up |
| DB | No DB changes this session. No integration tests run anywhere |
| NOT verified | integration tests (all branches); DB-backed tenant-isolation tests; any UI in a browser (trend chart never seen) |

## What is done

- Task 13 round 8 + 2 whitespace/overwrite fixes: `e025276a2`, `8d8180852`, `d6eb7c057`, `fb779e529` — pushed `feat/ll144-task-13`.
- Stance-PDF leaks, 4 rounds, hide-by-default: `94af2e121..e70e197f5` — pushed `fix/ll144-stance-pdf-leaks` (off `e73b2a43e`). Report: `../verifywise-ll144-leaks/.superpowers/leaks-report.md`.
- Lifecycle detach + report delete: `6f7baf5be..b8646b591` — pushed `fix/lifecycle-detach-and-report-delete`.
- Task 13b ratio trend: `72630b1a3..78e1c8451` — pushed `feat/ll144-task-13b`.
- Task 14 README + verification: `110fde298` — local only.

## What is next

1. **The Task 14 `/code-review` DID finish (after this handover was first written): 9 README findings.** Fix the README (`Servers/services/biasAudit/README.md` in the 12b worktree), recommit, push `feat/ll144-task-14`:
   - l.160 "raw results stay on the server" is false: `GET /runs/:id` returns the whole run row (`SELECT *`, incl. `result_json`); only the trend withholds it.
   - l.9 the I/O layer also reads `projects`, `projects_members`, `users` and writes `files` (stance PDF).
   - l.164 org **Admin skips the membership check** (`projectAccess.ts:35`, `stanceService.ts:310`) — say so.
   - l.158 the job-description break can't fire today (see open item 11) — say so, don't claim it.
   - l.224 `moduleRules.test.ts` only checks the string `organization_id` appears, not a WHERE filter — describe it truthfully.
   - l.136 section checker checks presence, not order (order comes from `compose.ts`).
   - l.118/122 derived basis is stored only when `data.held` and `data.basis` are answered; else null basis/trigger and confirm → 409.
   - l.79 tier-2 questions apply while in scope **or undetermined**.
   - l.5 name the unlisted pure files (datasetParser, applicability, profileDecision, idOrderCheck, index, stance/sectionChecker, vocabulary, labels) and add `stance/labels.ts` to the Structure table.
   Then `/code-review 110fde298..<new>` (README fact-check), then `git -C /Users/gorkemcetin/verifywise-ll144-12b push -u origin feat/ll144-task-14`.
2. Manual journey on a throwaway stack (plan in the ledger's Task 14 entry):
   - `createdb verifywise_ll144_check`; in the worktree's `Servers/.env` set `DB_NAME=verifywise_ll144_check`, `PORT=3100`, `BACKEND_URL=http://localhost:3100`, `FRONTEND_URL=http://localhost:5180`, `REDIS_URL=redis://localhost:6379/5`. Note the original values and restore them afterwards.
   - `cd Servers && npm run build && npm run migrate-db` (reads the worktree `.env` → throwaway DB). Then `node dist/index.js` and `node dist/jobs/worker.js`.
   - Copy `Clients/vite.config.ts` → untracked `Clients/vite.config.check.ts` with proxy target `http://localhost:3100`; `VITE_APP_PORT=5180 npx vite --config vite.config.check.ts`. Delete it afterwards.
   - Check: 4 vetoes block the score and name themselves; "one of several" → scope determination; vendor answer → blank distribution-date field; upload with a missing mapped column names the mapping; flagged ratio finding states 0.80 provenance; stance PDF downloads and regenerating gives v2; trend chart at desktop + phone width (break markers between runs, hollow caveat points).
   - Afterwards: stop the processes, `dropdb verifywise_ll144_check`, restore `.env`, confirm `git status` clean.
3. Then plan 3 (10 tasks, not started; plan path in the ledger folder `plan-path`).

## Decisions already made — do not relitigate

- Task 13 open items in the summary follow the **draft**, not the attested version (user).
- Task 13 fixing stopped after round 8; whitespace fixes were regressions/data loss only (user's "simplify and stop").
- Stance PDFs: **hide by default** — shared file readers/writers apply `VISIBLE_FILE_SQL`; only `getStanceDownloadQuery` sees them; stance answers exactly as missing (user).
- Non-stance bugs (lifecycle detach, report delete role) on a **separate branch off develop** (user).
- Manual journey: **throwaway DB + ports 3100/5180**, never the dev DB/demo (user).
- Advisor use-case delete = `lockProjectForDelete` + `deleteProjectWithSideEffects`, same as the UI delete (it now also withdraws approvals, writes history, enqueues `project_deleted` after commit).
- Lifecycle detach only unlinks, never deletes the file (attach accepts any org file; FK-less references make "delete if unused" unsafe).
- Report delete = `reporting.admin` + the 9 generated report sources (`REPORT_FILE_SOURCES`); "Reference controls group" (ISO 42001 evidence) excluded even though mid-2025 builds saved some annex reports under it.
- `validateId` bounded to INT4 max centrally (all callers address SERIAL keys).
- Trend: series built server-side; `fairness_metrics` runs give no point and don't break; caveat = `!mayExportStoredRun`; client fails closed on missing caveat; ratios truncated, never rounded (client 3dp, stance text 2dp).
- `TrendPoint.category` kept (category of the lowest-ratio table) — deliberate deviation from amendments T13b, on my instruction.
- No claims about prior work/clients anywhere (dropped the brief's r = +0.9324 corpus passage; README's "passed" history removed).
- Earlier decisions in `docs/session-handover-2026-10-18.md` still stand (strict URL ports, server owns veto counting, 409 for out-of-scope/open cutoff, unredacted audit CSV).

## Traps and hard-won facts

- **`--testPathIgnorePatterns` on the jest CLI replaces the config's `/helpers/` ignore** — pass both `/tests/integration/` and `/helpers/`, or a helper file "fails" as an empty suite. A reviewer also found the flag swallows following positional patterns and ran the whole suite.
- **Fixing review findings one at a time keeps spawning new edge cases** (Task 13: 8 rounds; leaks: 4; 13b: 3). Converge by asking for regressions only, and prefer fixes that remove code.
- **My own fix instructions were wrong twice this session**: the trimmed-compare whitespace fix (d6eb7c057) caused an overwrite; round-1 leaks brief told the advisor delete to keep stance PDFs (orphans). Check the server's actual behaviour before instructing.
- **Subagent tests with in-memory fakes can pass without their fix** (fake applied filters regardless of SQL; fake keyed on the wrong replacement). Always demand a revert check.
- `/code-review <a>..HEAD` from the main checkout resolves HEAD there — always pass explicit hashes for worktree work.
- Sessions can end with background agents mid-work; on resume check `git status` in each worktree and resume the agent by id (its transcript survives).
- Semgrep scratch venv only runs 1.178.0 if its `bin` is first on PATH; otherwise the global 1.156.0 runs silently.
- Machine is heavily loaded; two full jest suites in parallel caused a reviewer's run to show unrelated failures. Rerun alone before believing a failure.
- `vite.config.ts` hard-codes the proxy target `localhost:3000`; `REDIS_URL` defaults to db 0 (shared with the dev worker); `migrate-db` is the sequelize CLI reading `.env`.
- `index.tsx`'s `StancePanel` is only the out-of-scope panel; the run stance panel is in `RunDetail.tsx` (trend renders there).

## Open items

1. Task 14 README has 9 false/misleading statements (review result, see "What is next" 1); branch not pushed. **Blocking** the Task 14 push.
11. **Product gap (found by the README review):** `job_description_key` is never set — `createRun` calls `createRunQuery` without it (`runService.ts:278-300`, utils `:409` stores null) — so the trend's job-description break never fires and runs on different job descriptions plot as one line. Needs a decision: capture the job description per run, or drop that break reason. **Not blocking Task 14, but should be settled before LL 144 ships.**
12. `moduleRules.test.ts` tenant check is a substring test for `organization_id`, not a WHERE-filter check. Not blocking.
2. Manual journey + trend chart never seen in a browser. **Blocking** calling LL 144 done.
3. Merge conflict ahead: both `fix/ll144-stance-pdf-leaks` and `fix/lifecycle-detach-and-report-delete` change `deleteReportByIdQuery` in `Servers/utils/reporting.utils.ts`. Not blocking.
4. File Manager upload accepts any `source` (`fileManager.ctrl.ts:237`): a user can label an upload as a report. Not blocking.
5. Lifecycle phase/item delete hard-deletes linked files; lifecycle writes have no role check; lifecycle `attachFile` cross-org check exists only on the leaks branch (develop still lacks it). Not blocking.
6. Pre-fix stance PDFs keep `expiry_date` (dev/review data only; sweep hides them). No cascade integration test. `deleteFileById` keeps a needless transaction. Not blocking.
7. Flagged ratio whose round6 storage hits exactly 0.8 still displays "0.80". Accepted, not blocking.
8. Report page shows delete to non-Admins (page unreferenced); lifecycle non-404 detach errors silent. Not blocking.
9. de/fr/es strings from Tasks 13/13b unreviewed by native speakers. Not blocking.
10. Older items still open: redaction follow-ups (JSON field-level, whitespace passwords, IPv6), DailyRotateFile `'error'` listener, `getLogsQuery` sync/rotation, gateway follow-ups, evidence-AI WIP in `../verifywise-evidence-ai`, PRs #5014/#4198, cleanup of `../verifywise-logs-admin` + `backup/port-widening-b2e7c935b` (needs user OK). No PRs opened for any LL 144 branch (user hasn't asked).
