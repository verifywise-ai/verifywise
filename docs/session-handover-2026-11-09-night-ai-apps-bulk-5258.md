# Session handover: #5258 AI Apps bulk import and bulk assessment (2026-11-09 night)

## Status

Safe to stop: PR #5297 is merged and issue #5258 is closed. Next action: before the next release, send one real owner notification email (the path has only run against mocks).

## Verified state

Checked at handover time in `~/verifywise-ai-apps-bulk`.

| Item | Value |
|------|-------|
| Merge commit on develop | `6bc8a0772` (PR #5297, merged 2026-11-09 20:00 UTC) |
| Worktree HEAD | `344f2f99e` on `feature/ai-apps-bulk-5258`, an ancestor of `origin/develop` |
| Unpushed commits / dirty files | 0 / 0 |
| PR CI (head `344f2f99e`) | 31 passed, 2 skipped, 0 failed |
| Backend build | 0 TS errors |
| Backend format-check | clean |
| Backend tests for this feature | 2 suites, 67 tests passed |
| Frontend typecheck | exit 0 |
| Frontend format-check | clean |
| Frontend tests, `pages/AIApps` + `application/utils` | 42 files, 669 tests passed |
| Full backend unit suite | 578 suites, 9096 passed, 5 skipped, 0 failed. Run on `c92c0b681`, before the develop merge; not rerun locally after it |
| Tenant isolation tests | 4 suites, 58 tests passed, RLS off and on. Run on `c92c0b681`; the merged head is covered by CI only |
| Semgrep 1.178.0 against develop | 0 findings, on `c92c0b681` |
| Scratch servers :3100, :5199 | not running; 0 processes from this worktree |
| Scratch databases `verifywise_it_bulk*` | 0 remain |
| Redis db 9 | 78 keys left by the scratch backend. Not flushed. Nothing consumes it |
| Dev database | `ai_app_assessments` does not exist yet. The migration has not run on dev |
| Develop CI after the merge | still in progress at handover. NOT verified |
| Website guide copy | same as the repo, uncommitted in `~/website/verifywise`, as usual for the user to commit |
| Background tasks and subagents | none running |

## What is done

- `7bbb95303` feature: import, questionnaires, assessments, owner answering, assessments page, domain doc, user guide.
- `c92c0b681` review fixes: label-derived question keys, accurate event logging, vendor change history, scoped worksheet locks, "Assigned to me" worksheets, department validation, import timeout message, empty-page clamp.
- `344f2f99e` merge of develop; `swagger.yaml` regenerated.
- `6bc8a0772` merged to develop. Issue #5258 closed.

Design and API: `docs/technical/domains/ai-apps-bulk.md`. User guide: `shared/user-guide-content/content/ai-governance/ai-apps.ts`.

## What is next

No code work remains. Pre-release, in order:

1. Pull develop in the dev checkout and run migrations (`20261109132017-create-ai-app-questionnaires-and-assessments.js` has not been applied there). Follow `local-setup-after-develop-pull` in memory. Do not disturb a running demo.
2. On a stack with a real email key, run a bulk assessment with **Notify app owners** ticked and confirm one owner gets one email linking to `/ai-apps/assessments?assigned=me`. Template: `Servers/templates/ai-app-assessments-assigned.mjml`.
3. Add a "What's new" entry for the release, with de/fr/es titles.
4. Optional cleanup, only if asked: remove worktree `~/verifywise-ai-apps-bulk` and remote branch `feature/ai-apps-bulk-5258`. It has its own `node_modules` and no running processes.

## Decisions already made: do not relitigate

| Decision | Why |
|----------|-----|
| Questionnaires are separate from intake forms | Intake has no per-option scores, needs an LLM five times per item, cannot target an existing app, and approval creates a new app |
| The browser parses the file and posts JSON; no multipart | `csv.utils.ts` only writes CSV; same approach as Risk Import |
| Dry run, then an all-or-nothing commit; existing names skipped | The preview shows what the commit will do, and re-uploading is safe |
| Owners answer their own apps without `aiApp.edit`; assignee is the live `ai_apps.owner_id` | The user chose owner answering ("lets do this"); a change of owner moves open work |
| One summary per owner per run, opt-in | A bulk action must not send hundreds of emails |
| Question keys are derived from labels | Reordering must not move answers onto other questions; a stale answer is rejected |
| Completed assessments are immutable and keep a copy of their questions | The answers are the record behind a score |
| Imported vendors have a name only; other required columns are empty | No invented data; the preview lists them |
| No reminders or escalation in this version | Needs its own schedule and settings |

## Traps and hard-won facts

- **Issue #5258 was wrong in places.** It names `csv.utils.ts` as an import parser and suggests intake reuse. The user said not to trust it.
- **Isolated live stack recipe:** `DB_NAME` set to a scratch database, `PORT=3100`, `REDIS_URL=redis://localhost:6379/9`, no `RESEND_API_KEY`, then `node dist/index.js`. Frontend: `VITE_APP_API_BASE_URL=http://localhost:3100 npx vite --port 5199 --strictPort`. The separate Redis db stops the dev worker picking up jobs and sending mail.
- **Playwright MCP's browser can be locked by another terminal.** Don't close it. Drive your own headless Chromium with `playwright` required from `Servers/node_modules`.
- **zsh aborts a whole command list on an unmatched glob** such as `--include=*.ts`, which silently drops later commands. Use `grep -r` on directories or quote the glob.
- **Merging develop into a branch that adds routes conflicts in `swagger.yaml`.** Take develop's side with `git checkout --theirs`, then run `generate:swagger` and `generate:endpoints`. The generator merges into the existing file, so this keeps both.
- **Two false alarms from my browser script:** "Select all 5" is scoped to the current lifecycle tab, and **Import** is present but disabled for non-editors. Neither is a bug.
- **The backend subagent's first report misdescribed its isolation run** and corrected it afterwards. Rerun gates rather than trusting a report.
- **The frontend brief named `useStandardModal`, which does not exist as a hook** despite `CLAUDE.md` listing it. Modals use `StandardModal` with local state.
- **`/code-review` findings are deduped but unverified.** All 10 held up against the code this time; two were only partly fixed (see below).
- `dropdb` took over two minutes on the scratch databases. It was not hung.

## Open items

All non-blocking for develop. Item 1 should be done before release.

1. Real email delivery not exercised. Integration tests mock the notification service; the send path has unit tests only.
2. Worksheet caps at 1000 apps with no on-screen notice. The guide and API doc state it.
3. A 1000-row import is about 13,000 queries in one transaction. The client timeout is 5 minutes and the error message is honest, but it was not sped up. Not load-tested.
4. Worksheet commits still run a full `updateAiAppByIdQuery` per row while holding their row locks. Only the lock scope was fixed.
5. A row failing basic validation skips the owner lookup, so two different problems on one row take two uploads.
6. Imported vendors skip the `vendor_added` automations and the onboarding trigger. Stated in the PR; the user has not objected.
7. `StandardModal` footer and answer-modal buttons are 34px, the house default, not 30px.
8. Develop CI after the merge had not finished at handover.
9. Redis db 9 holds 78 leftover scratch keys.
