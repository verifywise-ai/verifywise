# Handover 2026-10-22: AI intake part 2 (routing and oversight), mid-build

## Status
Safe to stop. Next action: finish and review **Task 3** of the plan (its implementer stopped before reporting; work is committed as WIP `d81076795`), then continue subagent-driven with Task 4.

## Verified state

| Item | Value |
|---|---|
| Worktree | `~/verifywise-intake-routing`, branch `feature/intake-routing` |
| HEAD | `d81076795` (pushed to `origin/feature/intake-routing`, 0 unpushed) |
| Commits on top of develop | 5 (spec, plan, Task 1, Task 2, Task 3 WIP) |
| Tree | clean (`.superpowers/` is git-ignored) |
| Servers `npx tsc --noEmit -p .` | exit 0 |
| Intake jest (`npx jest services/intakeScoring services/intakeRouting controllers/__tests__/intakeForm utils/__tests__/intakeForm --testPathIgnorePatterns=/tests/integration/`) | 21 suites, 357 tests passed |
| Full Servers suite, Clients gates, Semgrep | NOT run this session for part 2 |
| Migration `Servers/database/migrations/20261022094123-intake-routing.js` | written, never applied to any DB |
| DB | untouched by part 2 |
| Running processes | none started; no dev servers needed so far |
| PR | none. Do not open one without the user's explicit OK |

## What is done
- Part 1 merged: PR #5077 (merge `4bc840658`), CI 29/29.
- `bb497b244` design: `docs/superpowers/specs/2026-10-22-intake-routing-oversight-design.md`
- `e7631c30e` plan: `docs/superpowers/plans/2026-10-22-intake-routing-oversight.md` (10 tasks)
- `78bb62bdb` Task 1: routing storage, types, pure lane rules. Reviewed clean.
- `d69f97ff8` Task 2: routing settings per form, eligible reviewers endpoint, re-route on save. Reviewed clean.
- `d81076795` Task 3 WIP: route when scoring settles, raise lane on band override, guarded routing write. **Unreviewed, no report.**

## What is next
1. Read the ledger: `~/verifywise-intake-routing/.superpowers/sdd/2026-10-22-intake-routing-oversight/progress.md` (source of truth; pre-flight rulings at the top).
2. Task 3: compare `d69f97ff8..d81076795` with `task-3-brief.md` in that directory. The brief wants tests for: job routes after scoring success and failure, suggestions-only job doesn't route, a routeSubmission throw doesn't fail the job, override High on standard → senior `override_raised`, Low on senior unchanged, routing off unchanged; plus the controller ruling's lost-race test (present). Dispatch a fresh implementer (rules file `implementer-common.md`) to fill gaps and write `task-3-report.md`, then task review with BASE `d69f97ff8` using `reviewer-instructions.md`.
3. Continue Tasks 4–10 per the superpowers subagent-driven-development skill; per-task brief via `bash ~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.0/skills/subagent-driven-development/scripts/task-brief <plan> N`, review package via `scripts/review-package <plan> BASE HEAD`.
4. After Task 10: final whole-branch review (most capable model), then `/code-review`, gates, push, ask "Should I open a PR?".

## Decisions already made — do not relitigate
- Part 2 scope = routing + second review + Oversight tab. The user skipped the design questions ("do it"); design was written from the demo + part 1 spec, my calls marked in the spec.
- Routing is opt-in per form; settings stored in `intake_forms.routing` JSONB. Lanes on `intake_submissions.routing`; `intake_submissions.decision_record` for dashboard figures.
- Lane rules (first match): Prohibited → senior; no score or `ai_failed` → senior; |score − threshold| < margin → senior close call; ≥ threshold → senior; else standard. Defaults 50 / 10 / 10%.
- Only the assigned lane decides (senior can decide both), Admins always can. Approve re-runs the rules on the reviewer's level/band overrides inside the transaction (403 for a standard reviewer if it would be senior). Reject checks the stored lane only.
- Lane never moves down automatically; band override can raise it (`override_raised`); manual escalation to senior only.
- Second review: random share of standard-lane approvals by non-seniors; outcome agreed/missed; a miss never undoes the approval; explicit "resolve" with note.
- No integration with the approval-workflows module; no new decision options; no weekly email (part 3); no AI decision suggestion.
- Reviewer pickers list only users whose role has `intakeForm.edit`.
- Part 1 backfill cost is one-time; user was told; left as is.
- Pre-flight rulings in the ledger: Task 5 (not 4) adds the second-review email call; Task 8 owns the server change returning `laneReviewerIds`.

## Traps and hard-won facts
- **Never run bare `npx jest <pattern>` in Servers** — an integration test TRUNCATEs the dev DB. Always `--testPathIgnorePatterns=/tests/integration/`.
- The Task 3 implementer was cut off by the session ending, not by an error; its code was committed by the controller after tsc + intake tests passed. Treat it as unreviewed.
- `rm -rf` is blocked by a security hook; ask the user to delete directories.
- The Task 2 implementer skipped the TDD RED step (tests written after code). Reviewers flagged it as minor.
- Migration timestamps must come from `date`; the Task 1 migration is `20261022094123`.
- Part 1 lesson: review rounds stopped converging after 6 rounds — fix correctness only, park hardening.
- The `RequestorApprovalModal.approvers` client test flakes under load (passes alone).

## Open items
- Task 3 unreviewed (blocking further tasks only by process).
- Deferred minors from Tasks 1–2 listed in the ledger (not blocking).
- Part 1 leftovers (not blocking): migrations `20261021120000` + `20261022001648` never applied locally; review modal never browser-checked; SDD dir `~/verifywise-ai-intake/.superpowers/sdd/2026-10-21-ai-intake-classification/` not deleted (hook-blocked; user to delete); worktree `~/verifywise-ai-intake` + remote `feature/ai-intake-classification` remain (remove only on user OK); demo artifact public at https://claude.ai/artifact/NbqsjFHhQSxQqVxiCKN66A.
- Demo-only ideas outside parts 2/3 (user hasn't decided): free-text rule checks, GDPR Art. 22 flag, "add anyway" without mitigation, model/prompt version in audit trail (recommended as smallest win).
