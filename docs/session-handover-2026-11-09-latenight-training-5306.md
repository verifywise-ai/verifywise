# Session handover: 2026-11-09 late night, training assignments PR #5306

Supersedes `docs/session-handover-2026-11-09-late-training-5260.md`. Its Decisions and Traps sections still hold except where this file changes them. The Traps and Open items in `docs/session-handover-2026-11-09-night-v267-docs.md` also still apply.

**Status:** Safe to stop. Next action: wait for CI on PR #5306, fix anything red, then the user merges it.

## Verified state

Checked at the end of this session.

| Item | Value |
|---|---|
| PR #5306 `feat/training-assignments` into `develop` | OPEN, MERGEABLE, head `a616c7c7e`. CI: 0 failed, 0 passed, all pending, 3 skipped at the time of writing |
| Worktree `~/verifywise-training-assign` | Clean, 0 unpushed. `.superpowers/` (spec and briefs) is ignored by `.git/info/exclude`, so it is not in the PR |
| Commits | `5e49ab4b6` feature, `06724f6dc` history and first review fixes, `a616c7c7e` second review fixes |
| Issue #5260 | OPEN, assigned to MuhammadKhalilzadeh. PR says `Refs #5260`, so it does not close it |
| Website repo | `cec3877b` pushed earlier. 2 uncommitted files from this PR's guide work: `content/user-guide/content/training/training-tracking.ts`, `content/user-guide/userGuideConfig.ts`. Claude does not commit there unless asked |
| Subagents and background tasks | None |
| Ports 3000, 5173, 5002, 8000, 8100 | 0 listeners |
| Databases | `verifywise` dev DB unchanged (migration confirmed absent there). Browser test copy `verifywise_browser_training` dropped. Scratch `verifywise_it_trainassign` kept, used by the integration tests |
| PR #5140 LL144 | OPEN, head `95f2c79f8` |
| Disk | 6.6 GB free, 99% used. Builds may start failing |
| Customer email | `~/Desktop/verifywise-v2.6.7-customer-email.txt`, unsent, humanized, with how-tos |

Gates on the final code `a616c7c7e`, run locally, exit 0:

| Gate | Result |
|---|---|
| Servers `npm run build`, `format-check`, `check:api-drift` | Pass. 941 endpoints, 941 operations |
| Servers `npm run test` | 583 suites, 9194 passed, 5 skipped |
| Integration `trainingAssignments` + `training-assignments` | 3 suites, 34 tests passed |
| Isolation with `RLS_ENFORCEMENT_ENABLED=true` | 1 suite, 5 passed (run on `06724f6dc`, not re-run after `a616c7c7e`) |
| Clients typecheck, `i18n:audit:strict` (0 gaps), format-check, build | Pass |
| Clients `npx vitest run` | 953 files passed, 1 skipped; 9934 tests passed, 5 skipped |
| Semgrep 1.178.0, CI rulesets, baseline `origin/develop` | 0 findings, 127 rules (run on `06724f6dc`) |
| `/code-review medium` | Run twice, on `5e49ab4b6` and `06724f6dc`. Not run on `a616c7c7e` (3 small fixes from the second review) |
| Browser check | Done on `5e49ab4b6` plus the date field fix, on a DB copy with email off. Not repeated after the history work |

Gates run concurrently once failed with timeouts in unrelated suites (`llmKey.route`, `intakeLiveChecks`, ModelInventory, AITrustCenter). Each passed when run alone. Run the two packages' gates one after the other.

## What is done

- Website guide commit `cec3877b` pushed (remote is `github`).
- v2.6.7 GitHub release notes rewritten in the v2.6.6 layout.
- Discord post, customer-sheet mapping, customer email with how-tos.
- #5260 training assignments built and opened as PR #5306: table, API, notices, reminder sweep at 08:30, Assigned column, assignments modal, My training tab, change history, user guide, domain doc.
- Browser check found two real bugs the mocked tests missed: typed dates saving after one digit, and focus hops saving partial dates. Fixed by making row dates calendar-only.
- Review fixes from two `/code-review` runs and one security note: listed in the PR and commit bodies.

## What is next

1. `gh pr checks 5306 --repo verifywise-ai/verifywise`. Fix anything red on the branch in `~/verifywise-training-assign`, run the gates for the package you touched, push.
2. Optional: `/code-review medium feat/training-assignments` on `a616c7c7e` (the standing order: last fixes are unreviewed). Do not touch the worktree while it runs.
3. After the user merges: remove the worktree `~/verifywise-training-assign` (check no process uses it first) and drop `verifywise_it_trainassign`.
4. The user commits the 2 website guide files, or asks Claude to.
5. Customer sheet row 10 can say "Available" for named people with due dates, per-person completion, reminders and history, once #5306 ships in a release. Groups remain open (#5253).

## Decisions already made (do not relitigate)

- Build #5260 here and open the PR: user asked "Implement ... as a PR". The note about another terminal owning it is closed.
- Assignment history goes into the existing `training_change_history` (Activity tab) and audit ledger: user asked to implement the side note about missing history.
- Completion stays self-reported; the guide says so and points to Evidence. Proof upload per person was not asked for.
- Row due dates change from the calendar only (typing broke saves in MUI 9.17).
- Due dates accept one day before UTC today; overdue and reminders stay on UTC. No org time zone exists.
- History write failures are logged, not returned as errors, since the change is already saved.
- Out of PR: groups, AI app training picker, advisor tools, bulk notification inserts, RLS-mode fixes.
- The website commit earlier was a one-off. Default: Claude does not commit in the website repo.

## Traps and hard-won facts

- MUI X 9.17 `DatePicker` fires `onAccept` for every valid change typed in the field, with `context.source === "field"`. The house `DatePicker` wrapper now filters those out.
- A focus hop between the month, day and year sections of the MUI field fires blur. Do not save on blur in a date field.
- Mocked component tests (`vi.mock` of Datepicker and Autocomplete) hid both bugs. Check real pickers in a browser.
- `ConfirmationModal` renders `role="presentation"`, not `dialog`. Select it by its text.
- The i18n audit cuts a string at an apostrophe inside a double-quoted literal ("This person's" became "This person"). Avoid apostrophes in new UI strings or check the audit.
- Playwright MCP can only write screenshots under `~/verifywise` (used `.playwright-mcp/`). The dev server's first load shows a full-page spinner for several seconds; wait before screenshotting.
- `source ~/verifywise/Servers/.env` breaks on unquoted values with spaces. Use `node -r dotenv/config` with `DOTENV_CONFIG_PATH`, or `eval` only the `DB_*` lines.
- `/code-review <branch>` needs a current local `develop`: `git -C ~/verifywise fetch -q origin develop:develop`.
- `notifyTrainingAssigned` already had a caller (new training notice to admins); the brief said otherwise. It now takes an optional link.
- An automated security note flagged raw request values in log descriptions; they are now static.

## Open items

| Item | Blocking? |
|---|---|
| CI on #5306 pending | Blocks merge |
| Last 3 fixes (`a616c7c7e`) not reviewed by `/code-review`; RLS isolation and Semgrep not re-run on it | Not blocking; CI covers Semgrep and isolation |
| History work not checked in a browser (Activity tab entries) | Not blocking; integration test covers the rows |
| RLS-mode limits (notification insert aborts transaction, ledger not deferred to commit, sweep sets no `app.current_org`) | Not blocking while RLS enforcement is off; shared with #5258 |
| Reminder email can repeat if a later step fails; due-soon stamp assumes the assignment notice arrived | Not blocking |
| Real emails never sent (assignment, reminder, plus earlier external owner and #5258) | Test before telling the customer |
| Website: 2 guide files uncommitted | User's call |
| Disk 99% full | Could fail builds |
| Groups (#5253), AI app training picker | Future work; #5260 stays open |
