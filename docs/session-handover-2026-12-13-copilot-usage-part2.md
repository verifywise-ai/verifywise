# Handover: Copilot usage extension, part 2 in progress (2026-12-13)

Follows `session-handover-2026-12-13-copilot-usage.md` (part 1, test tenant, 40 earlier rulings; still valid except "Status" and "Pushed").

## Status
Safe to stop: no builder or reviewer is running and everything is committed. Next action: review part 2 Task 2 (approvals), which is built but **not reviewed**.

## Verified state
| Item | Value |
|---|---|
| Worktree, branch | `/Users/gorkemcetin/verifywise-copilot-usage`, `feature/copilot-usage` |
| HEAD | `53fd794b47`, 36 commits above base `0c47a50bf0` |
| Pushed | Nothing. No such branch on origin. **Never push, open a PR or merge until the user says so** |
| Tree | Clean |
| Gates | Run by the controller on `53fd794b47`: `tsc --noEmit` exit 0; Servers format clean; Copilot unit and route tests 678 passed, 11 suites; Copilot integration and isolation with row-level security on: 118 passed. Reported by the builder, not rerun: 1,661 unit tests; 247 integration and isolation tests with row-level security off and again on; build, locale and API drift checks clean. In the builder's first run with it off, 6 hooks timed out under machine load; the 3 files passed when rerun |
| Not run for part 2 | Full Servers and Clients unit suites, Semgrep, Clients checks (Task 7) |
| Preview | API on localhost:3055 and web on localhost:5190 both answered 200. Started by this session, so they stop with it |
| Preview database | `verifywise_it_copilot_usage`: live Microsoft connection, teams, audit ledger on for org 1. Not re-read today. It does not have the part 2 migration |
| Test database | `verifywise_it_copilot_usage_p2`: scratch, wiped by every integration run |
| PRs | #5707 and #5709 are merged |

## What is done
- Live prompt preview and its review fixes: `1a0064fb21`, `afb593c7c8`, `886afdffb7`, `e4bce10633`
- Report page under Shadow AI (`/shadow-ai/copilot`): `20668301bb`, `4657c34c68`
- Part 2 plan: `1ab37d9fca`
- Design: suggested risks, approved and actual use: `b567f1470b`, `cfcdb345ac`
- Part 2 Task 1, purposes on the server: `3f8bfd48af`, reviewed, 0 critical, 0 important, 6 minor
- Task 1 follow-ups, all 6 minors: `f159158741`
- Part 2 Task 2, approvals on the server: `53fd794b47`, **not reviewed**
- Purview comparison for the user: `~/Desktop/copilot-purview-vs-verifywise.html`

## What is next
1. Dispatch a task reviewer for Task 2 with `task-2-brief.md`, `task-2-dispatch.md`, `task-2-report.md` and `review-3f8bfd48af..53fd794b47.diff` (all in the workspace below). Template: `task-reviewer-prompt.md` in the skill folder. Ask it to judge two disclosed points: a PUT links an unlinked use case again even when only dates change, and a possible deadlock when the saving person's whole account is deleted at that moment.
2. Fix loop if needed, then add the completion line to the ledger.
3. Task 3, fixed rules (`outcome.ts`): `task-3-brief.md` is ready and includes `approvalId`.

Plan: `docs/superpowers/plans/2026-12-13-copilot-usage-2-purposes.md`. Order: 2 approvals, 3 fixed rules, 4 recognition, 5 Purposes tab, 6 labelled prompts, 7 docs and full gates.

Source of truth: `.superpowers/sdd/2026-12-13-copilot-usage-2-purposes/progress.md` in the worktree (git-ignored), with briefs, reports and `it.sh`. Use superpowers:subagent-driven-development; for each task run its `task-brief`, build with one agent, then `review-package` and a separate reviewer. One build or test process at a time.

Carry into later tasks:
- Task 5: an approval is sent with `project_id` and answered with `use_case`.
- Task 5: send only changed fields. Resending the old `owner_id` while `owner_needed` is true gives `invalid_owner`.
- Task 6: import `starterPurposes.ts`; do not make a second copy.
- Task 7: `extensions.md` still says every Copilot route needs `extension.admin`; correct the spec's sentence on `callModelOnce`.

## Decisions already made, do not reopen
- User: local only; build part 2 (yes, 2026-12-13); results live under Shadow AI, setup stays under Extensions; keep updates short and do not ask them to read specs.
- User: suggested risks and approved versus actual use are the new part 4. The old part 4 is part 5. No automatic risks, no employee scores.
- `decideOutcome` returns `approvalId`, and `ApprovalForCheck` has `id`: part 3 must count approved use per approval.
- Starter purposes carry `starter_key`, so adding the list in two languages gives 6, not 12. The migration is edited in place because it never left this machine.
- Enabling without an owner is `owner_required`. An approval's `created_by` is never shown and is cleared when the member leaves.
- Prompts are never stored; a shortened prompt with no purpose found counts as not checked.

## Traps
- Never run integration tests on `verifywise_it_copilot_usage`: they wipe the live connection. Use only `it.sh [rls] tests/integration/<file>`.
- Never run `npx jest` in Servers: it can wipe the dev database.
- The preview API loads `Servers/dist`. Builds replace that folder, so a restarted preview runs part 2 code against a database without the part 2 tables. Apply the migration to the preview database first, with `DB_NAME` exported and checked.
- Preview scripts are copied to `~/verifywise-private/copilot-test/preview/`. `env3.sh` still points at the session's scratch folder; change those paths if that folder is gone. Start: source `env3.sh`, then `node serve.js` from `Servers`; web: `VITE_APP_API_BASE_URL=http://localhost:3055 node_modules/.bin/vite --host localhost --port 5190 --strictPort` from `Clients`.
- `advisor/llmSelfCorrect.ts` logs validation details and provider messages itself, so an option on `callModelOnce` alone would leak prompt text. Task 4 adds `quiet`.
- The permission to create a risk is `risks.edit`; `risks.create` does not exist.
- Jest integration runs print a dotenv trace before passing; read the totals.

## Open items
- **Blocks accuracy claims:** recognition is not measured. It needs an AI key the user sets in their own terminal; tell them the number of calls first.
- **Blocks a pilot:** a fluent reader must check the German and French starter texts; lawyer's sign-off and privacy review; certificate storage on hosted deployments.
- **Date:** cancel the Microsoft trial by January 12, 2027, or it becomes a paid one-year plan.
- Not blocking: the account deletion deadlock above, if the reviewer agrees it is minor.
- Not blocking, untested with Microsoft: non-admin refused, consent declined or withdrawn, disconnect and reconnect, prompts from Word and other apps.
