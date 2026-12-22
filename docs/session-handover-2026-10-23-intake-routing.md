# Handover: AI intake part 2 (routing, second review, oversight), 2026-10-23

Source of truth: `~/verifywise-intake-routing/.superpowers/sdd/2026-10-22-intake-routing-oversight/progress.md`. Read its tail first; this file summarises it.

## Status

Safe to stop. Next action: task-review the M2 commit `7cbb277e5` (second-review discoverability), which is committed but unreviewed.

## Verified state (2026-10-23 ~06:50)

| Item | Value |
|---|---|
| Worktree / branch | `~/verifywise-intake-routing`, `feature/intake-routing` |
| HEAD | `7cbb277e5` |
| Unpushed | 16 commits; origin is still at `d81076795` |
| Tree | Clean |
| Clients (on HEAD's content) | `npx vitest run src/presentation/pages/IntakeFormBuilder` 191 passed; `npm run typecheck` no errors; `i18n:audit:strict` DE/FR/ES 6568/6568, 0 gaps; `format-check` clean |
| Servers (on HEAD's content) | `npx tsc --noEmit -p .` no errors; `format-check` clean; `npx jest controllers/__tests__/intakeForm services/tests/intakeFormEmail services/intakeRouting --testPathIgnorePatterns=/tests/integration/` 15 suites, 330 passed (jest warns a worker did not exit gracefully) |
| NOT re-run since `08bde77ef` | Full Servers suite (last 505 suites / 7517 pass), Clients `npm run build` and full `npx vitest run`, Semgrep 1.178.0 (last 0 findings) |
| Processes | Nothing on 3000/5173/8000/8100; no subagents running. Postgres 5432 up |
| DB | Migration `20261022094123-intake-routing.js` proven up/up/down in a rolled-back transaction, left unapplied (dev DB shared with the main checkout). Guard SQL proven 7/7 on Postgres (scratchpad `routing-guard-proof.js`) |
| User guide | `shared/user-guide-content/.../ai-governance/intake-forms.ts` identical to `~/website/verifywise/content/user-guide/content/ai-governance/intake-forms.ts` |

## What is done

- Tasks 1–9 reviewed clean: `d81076795` … `d7594b553` (per-task shas in the ledger).
- Task 10 docs, swagger, endpoints, full gates: `08bde77ef`.
- Final whole-branch review (opus), then fix wave (C1 stale reviewer ids, I2 doc, M3 translations, LaneChip variants, lane_empty order, name fallback): `156237c4f`.
- I1: only Admins can change a form's routing (403 otherwise), with a before/after audit log: `709aba67b`.
- M2: second-review email deep link, "Second review" filter, "Assigned to me" covers second reviews, row chip: `7cbb277e5` (UNREVIEWED; its implementer died, the controller verified and committed it).

## What is next

1. Task-review M2: `git -C ~/verifywise-intake-routing diff 709aba67b 7cbb277e5 --output=<SDD dir>/review-709aba67b..7cbb277e5.diff`, then dispatch a reviewer (sonnet) with `reviewer-instructions.md`. Fix and re-review as needed.
2. Re-run the gates not run since `08bde77ef`: `cd Servers && npm run test`, `cd Clients && npm run build && npx vitest run`, and Semgrep (memory `feedback_semgrep_before_push.md`).
3. `/code-review` on the branch, fix the findings, then `git push` (in the background), then ask "Should I open a PR?".
4. At finish: list every ledger "Ruling:" line for the user; ask the user to delete the SDD dir and the stray `~/verifywise/.superpowers/sdd/2026-10-22-intake-routing-oversight/`.

## Decisions already made — do not relitigate

- Subagent-driven; reviewers may be dispatched without asking. Dispatches run outside auto mode, because the auto-mode classifier refused them 3 times.
- Lane is null only when routing is off (spec over brief, Task 4). Second-review and escalation writes are guarded; a lost race returns 409.
- Routing toggled off resets invalid numbers to 50/10/10 (Task 7). Routing-off rows show "Routing off" and appear only under "All" (Task 8).
- Routing changes are Admin-only, with an audit log. An Editor could otherwise self-promote to senior or switch routing off (user, 2026-10-23).
- M2 was the user's request: seniors could not find a fresh second review.
- Final review deferred M1 (an override is ignored when routing is enabled later; UX only) and M4 ("Not routed yet: scoring still running" wording).
- The migration stays unapplied locally (shared dev DB). It has been proven in a rolled-back transaction.

## Traps and hard-won facts

- The SDD `task-brief` / `review-package` scripts write into the CWD's `.superpowers/`. The session CWD is the main checkout, so write briefs by hand and use `git diff A B --output=<worktree SDD dir>/review-A..B.diff`.
- Subagents die with the session; two implementers (Task 10, M2) left uncommitted work this way. Check `git status` before trusting a ledger "dispatched" line.
- The `i18n:audit:strict` audit misses lowercase fragments; `domTranslator` matches trimmed, case-sensitive text exactly. Grep the literals in `translations.ts`.
- Never run bare `npx jest <pattern>` in Servers: an integration test TRUNCATEs the dev DB. Always add `--testPathIgnorePatterns=/tests/integration/`.
- The website copy lives at `~/website/verifywise/content/user-guide/content/...` (note the extra `content/`).

## Open items

- BLOCKING: M2 `7cbb277e5` not task-reviewed.
- BLOCKING: the full Servers suite, Clients build/full vitest and Semgrep were not re-run after `156237c4f`, `709aba67b` and `7cbb277e5`. `/code-review` not run. Nothing pushed since `d81076795`.
- Not blocking: M1, M4 and the Task 3–9 minors listed in the ledger (e.g. the select minHeight 34 vs 30px rule, the Forms tab flash on direct `/intake-forms/oversight`, stale Oversight figures with no loading cue).
- Not blocking: the jest "worker failed to exit gracefully" warning in the intake suites (pre-existing or new; not investigated).
- Not intake: the LL 144 customer deck is done (https://claude.ai/artifact/83X3RMKKyGFiAT9Jfm5QDB, private, humanized). No repo changes.
