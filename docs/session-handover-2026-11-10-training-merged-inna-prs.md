# Session handover: 2026-11-10, #5306 merged, Inna's palette PRs fixed and merged

Supersedes `docs/session-handover-2026-11-09-latenight-training-5306.md`. That file's Traps still hold. Its "What is next" is done except the website files and the customer sheet row.

**Status:** Safe to stop. No code work is in flight. Next action: before the next release, migrate the dev DB and test the real training emails (see What is next).

## Verified state

Checked at the end of this session.

| Item | Value |
|---|---|
| `origin/develop` | `e654dc800` (merge of #5305). Below it: `e5aa6a9ce` (#5301 merge), `efaefc67f` (#5306 merge) |
| PR #5306 training assignments | MERGED 2026-11-10 01:59 UTC, head `bd81f4744` |
| PR #5301 ProjectView palette tokens (Inna) | MERGED 02:32 UTC, head `47a3e44aa` (Claude's fix commit on top of Inna's `6b14de4b8`) |
| PR #5305 tables palette tokens (Inna) | MERGED 02:34 UTC, head `d6e225347` (Claude's fix commit on top of Inna's `1bda066c9`) |
| PR #5140 LL144 | OPEN, head `95f2c79f8`, untouched this session |
| Main checkout `~/verifywise` | On `feat/ll144-self-service-module`, behind origin by 37, 0 unpushed. Only `.claude/scheduled_tasks.lock` and `.claude/settings.json` modified (not by this session) plus the usual untracked docs |
| Worktrees from this session | All removed: `verifywise-training-assign`, `verifywise-pr5301`, `verifywise-pr5305`, `verifywise-devbase`. Local branches deleted |
| Scratch DB `verifywise_it_trainassign` | Dropped |
| Ports 3000, 5173–5175, 5002, 8000, 8100 | 0 listeners |
| Dev DB `verifywise` | Unchanged. It does NOT yet have the #5306 migrations (`20261109183214-create-training-assignments.js`, `20261109183215-training-reminder-notification-types.js`) |
| Website repo | 2 uncommitted files from #5306: `content/user-guide/content/training/training-tracking.ts`, `content/user-guide/userGuideConfig.ts` |
| Disk | 84 GB free |
| Subagents and background tasks | None |

Gates, final runs:

| What | Result |
|---|---|
| #5306 final head `bd81f4744`, local | Servers build, format-check, api-drift (941/941) pass; `npm run test` 583 suites, 9194 passed, 5 skipped; integration training suites 3 suites / 35 tests; RLS-enforced isolation 2 suites / 6 tests; Clients typecheck, i18n strict 0 gaps, format-check, build pass; targeted vitest 125 files / 825 tests. Semgrep 0 findings but on 1.156.0, not the pinned 1.178.0 |
| #5306 CI on `bd81f4744` | 7 workflows success (31 pass, 2 skipped) |
| #5301 fix `47a3e44aa` | Subagent-reported: typecheck, lint 0 errors, i18n 0 gaps, format, build, vitest 43 files / 391 tests. CI 21 pass, 2 skipped |
| #5305 fix `d6e225347` | Subagent-reported: same gates, vitest 50 files / 593 tests. CI 21 pass, 2 skipped |
| Browser check of #5301/#5305 vs pre-#5301 develop `efaefc67f` | Pixel diff of full-page screenshots. Identical: Activity, FRIA, Settings, Files, Evals overview, Model Inventory datasets. Frameworks and Policies differ only by the pulsing joyride beacon. Real differences: see Open items |

## What is done

- `bd81f4744` fix(training): third `/code-review medium` fixes on #5306: completed assignments refuse due date change (409), due date update locks the row and returns the previous date, delete records history only when a row was removed, reminders get `training_due_soon` / `training_overdue` notification types (enum migration), admin notice uses `buildEntityUrl`, nullable client fields.
- #5306 merged by the user; worktree and scratch DB cleaned up.
- Reviewed Inna's #5301 and #5305: both claimed "no visual change" but halved widths, broke spacing (theme spacing is 2px), and recoloured many elements.
- `47a3e44aa` fix(projectview) and `d6e225347` fix(tables): pushed directly to Inna's branches at the user's request, restoring original px values and colours; small same-hue drifts kept and listed in each commit body.
- Browser comparison of both PRs against the pre-merge baseline.

## What is next

1. Before the next release: run the migrations on the dev DB (`cd Servers && npx sequelize-cli db:migrate` is the dev path, or let the app's startup migrate) and send one real assignment email and one reminder (needs a recipient and the Resend key). Real training emails have never been sent.
2. The user commits the 2 website guide files, or asks Claude to (default: Claude does not commit in the website repo).
3. Customer sheet row 10 can say "Available" for named people, due dates, per-person completion, reminders and history once #5306 ships in a release. Groups remain open (#5253).
4. Every release needs a "What's new" entry; #5306 is user visible, so the next release notes should cover training assignments.
5. Optional: browser-check the screens this session could not reach (see Open items).

## Decisions already made (do not relitigate)

- Pushing fixes directly onto Inna's PR branches: user asked "directly fix them on the pr".
- Restore rule used on both PRs: exact original px strings for all spacing and sizes; tokens kept only where the value is identical; hue changes restored; small same-hue shade drifts kept as token normalisation.
- #5305 Events/Logs keep `StatusBadge` (24px, border, gradient) with the old colours: it is the house badge (`components/Chip.tsx` re-exports it).
- #5305 dropped Inna's shared `datasetBadgeVariants.ts`: Datasets and Templates use different colours for the same type.
- CE marking "NOT STARTED" chip text is now grey, not dark: develop's `"status.default.text"` string never resolved (theme `palette.status` has no `default`), so dark was an accident. Grey is the intended token. Kept.
- #5301 Delete use case button now hovers dark red instead of green: kept, it is destructive.
- #5306 review findings not fixed (RLS-mode transaction handling, per-person inserts, one-day due date allowance, repeat reminder email): already tracked as PR Known limits.

## Traps and hard-won facts

- Theme spacing is 2px (`Clients/src/presentation/themes/light.ts:17`). In MUI `sx`, numeric `p`/`m`/`gap` = N×2px, but numeric `width`/`minWidth`/`right` = plain px. Inna's PRs halved widths by treating them as spacing. House rule: pixel strings only.
- `sx` colour strings like `"status.default.text"` silently fall back to inherit when the theme path does not exist. Converting them to real tokens changes visuals.
- Subagent reviews of #5301/#5305 were accurate on every claim spot-checked (widths, progress bar, Remove button). The pixel diff found one thing they missed (CE chip text colour).
- Agent tool calls get rejected by auto mode once, because a context-mode hook rewrites the prompt; re-issuing the identical call (with the hook's appended block) goes through.
- `curl` in Bash is blocked by the context-mode hook; use its ctx tools or check logs instead. An empty-body login returns 500 (`:email has no entry in the replacement map`), not 400; that is not a dead backend.
- `/event-tracker/logs` redirected to `/event-tracker` in the screenshot run, so the Logs table was never seen.
- Local Semgrep venv at `/private/tmp/claude-501/semgrep-venv` is 1.156.0, not the CI pin 1.178.0.

## Open items

| Item | Blocking? |
|---|---|
| Dev DB lacks the #5306 migrations | Not blocking; needed before local use of training assignments |
| Real training emails (assignment, reminder) never sent | Test before telling the customer |
| Not browser-checked: Logs table, Evals Datasets/Arena/Models/Templates tables, hover states, Add framework modal | Not blocking; already merged |
| Events/Logs badges now have a border and 24px height (StatusBadge) | Accepted; mention to Inna/design if anyone asks |
| Events/Logs sorted header uses `"primary.main"` in an inline `style` (invalid CSS, renders inherit) | Pre-existing on develop, not fixed |
| Website: 2 guide files uncommitted | User's call |
| #5260 stays open: groups (#5253), AI app training picker, advisor tools | Future work |
| #5140 LL144: 8 unverified review findings | Deferred by user earlier |
