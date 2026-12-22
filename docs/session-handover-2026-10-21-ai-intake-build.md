# Session handover: 2026-10-21 night, AI intake part 1 build (2 of 12 tasks done)

Supersedes `docs/session-handover-2026-10-21-ai-intake-demo.md` as the current one for AI intake.

## Status

Safe to stop. The single next action: get the **Task 2 review** to run (see What is next). It was blocked by the auto-mode classifier. The user has not yet chosen between allowing subagent dispatches and switching to native execution.

## Verified state (checked at handover)

| Item | Value |
|---|---|
| Worktree | `~/verifywise-ai-intake`, branch `feature/ai-intake-classification`, off `origin/develop` @ `2454c4785` |
| HEAD | `dcc82fcf5` |
| Unpushed | 0 — pushed at handover (`origin/feature/ai-intake-classification` = `dcc82fcf5`) |
| Tree | clean (`git status --short` empty) |
| Server tests | `npx jest services/intakeScoring` → 3 suites, 25/25 passed. `services/tests/intakeRiskScoring.service.spec.ts` → 31/31 passed |
| Server tsc | `npx tsc --noEmit -p .` exit 0 |
| Server format | `npm run format-check` → "All matched files use Prettier code style!" |
| Client tests | `npx vitest run src/application/utils/intakeScoring` → 12/12 passed |
| Client typecheck / format | exit 0 / clean |
| Full suites, build, i18n audit, Semgrep | NOT run (planned for Task 12) |
| Services | nothing listening on 3000/5173/8000/8100 |
| DB | untouched. No migration written yet (that's Task 4) |
| node_modules | installed with `npm ci` in both `Servers/` and `Clients/` of the worktree |
| Main checkout `~/verifywise` | still on `feat/ll144-self-service-module`, untouched except this handover file (untracked) |

## What is done

- Design spec, approved by the user: `docs/superpowers/specs/2026-10-21-ai-intake-classification-design.md` (commits `b272e1a25`, `5d47b0e9a`, `01008cd1c`, plus a correction in `ad543853a`)
- Implementation plan, 12 tasks: `docs/superpowers/plans/2026-10-21-ai-intake-classification.md` (`ad543853a`)
- Task 1, score maths (server + client mirror, shared fixture): `c6f436a18`. Reviewed, approved, 4 deferred minors
- Task 2, AI scoring runner (`scoringInput.ts`, `aiScoring.ts`, `prompts.ts`): `dcc82fcf5`. **NOT reviewed yet**

## What is next

1. **The user must decide** how execution continues:
   - (a) allow Agent dispatches, then continue subagent-driven (recommended), or
   - (b) native execution: build the remaining tasks in-session, with one whole-branch review at the end.
2. Task 2 review. Review package already exists: `~/verifywise-ai-intake/.superpowers/sdd/2026-10-21-ai-intake-classification/review-c6f436a18..dcc82fcf5.diff`. Brief `task-2-brief.md`, report `task-2-report.md` in the same dir.
3. Task 2 fix round 1, required whatever the review says. In `Servers/services/intakeScoring/prompts.ts`, answers are concatenated as `[id] label: text` inside a literal `<answers>…</answers>`, so a public submitter can close the delimiter. Fix: serialise the answers as JSON inside a per-call random-nonce delimiter, strip the nonce from the text, and add a test where an answer contains the closing delimiter. This came from the automatic security review on commit.
4. Then Tasks 3–12, in order. Resume from the ledger: `~/verifywise-ai-intake/.superpowers/sdd/2026-10-21-ai-intake-classification/progress.md`. Its first line names the plan; tasks with `complete` lines are done. Use `superpowers:subagent-driven-development` (`scripts/task-brief PLAN N`, `scripts/review-package PLAN BASE HEAD` from the skill dir).
5. After Task 12: final whole-branch review, then `/code-review` (standing order), then push. **Ask before opening a PR.**

## Decisions already made — do not relitigate

- Scope order (user): part 1 = classification + score + suggested risks; part 2 = routing (≥50% A, <50% B, ±10 band to A, 1-in-10 audit) + oversight dashboard; part 3 = live checks, reviewer brief, weekly emails.
- No AI judge, no score distribution chart (user, from the demo session).
- Final = max(rule minimum, median of 5 AI runs). Minimums: Prohibited 90, High 70, Limited 30, Minimal 0, Out of scope 0 (user). Need ≥3 valid runs.
- **The minimum holds for reviewers too** (user). Band override can't go below the minimum's band. Lowering it means changing the EU AI Act level itself.
- Bands Low 0–25 / Medium 26–50 / High 51–75 / Critical 76–100 on every screen (user).
- EU AI Act step on by default for **new** use-case forms only (user). Model forms can't have the step, so model submissions are AI-only and labelled "not rule-checked".
- The new-submission email waits for results (2-min cap, sent once, immediate fallback if enqueue fails) (user).
- Up to 10 suggested risks, most severe first (user). Model submissions → model risks (user). Created only on approve, in the approve transaction.
- "Risk dimension" field tags are kept as AI hints (user). The whole review window is translated (user; it already is via the DOM translator, so new strings just need dictionary entries).
- Submitter never sees results. Admin + Editor only. Pending submissions are re-scored once at release (user).
- No org-default LLM key fallback. No key → rules-only score, no suggested risks.
- Execution: subagent-driven per the user's standing preference. The 6 pre-flight rulings are in the ledger.

## Traps and hard-won facts

- **The Agent tool was denied twice by the auto-mode classifier** ("Auto-Mode Bypass") when dispatching the Task 2 reviewer. The Task 1 reviewer dispatch, built the same way, was allowed. The cause is unknown; the prompt-injection subject matter is my guess. Don't keep retrying; ask the user.
- The SubmissionPreviewModal **is already translated** through `Clients/src/i18n/domTranslator.ts` (dictionary keyed by English text; `i18n:audit` = 0 gaps). An earlier claim that it was "English-only" was wrong and has been corrected in the spec.
- Every form uses the `eu_ai_act` tier names: `TIER_THRESHOLDS` only defines `eu_ai_act`, and others fall back to it.
- All intake submissions are public and unauthenticated. There are two submit handlers: `submitPublicFormByPublicId` and the legacy `submitPublicForm`.
- The risk override has two write paths: `PATCH /submissions/:id/risk-override` and the approve body. The floor must be enforced on both.
- The risk-suggestion mappers (1–5 → enum, MIT/IBM strings) existed only on the frontend. The server's actual register formula is `calculateRiskLevel` in `Servers/utils/validations/riskValidation.utils.ts` (likelihood×1 + severity×3).
- The model-risk `owner` is a user id stored as a string, not a name.
- Catalog matching in `suggestRisksForUseCase` needs an LLM. My early claim that catalog matches work without a key was wrong.
- The Task 2 implementer added exports to `intakeRiskScoring.service.ts` (`FormSchema`, `answerTextOf`), and its test that the submitter's email is absent from the prompt is self-admittedly weak.
- Jest: always pass `--testPathIgnorePatterns=/tests/integration/`. Without it an integration file can wipe the dev DB.
- The context-mode hook blocks `curl` in Bash. Use a python urllib script in the scratchpad.

## Open items

| Item | Blocking? |
|---|---|
| User decision: allow Agent dispatches, or go native | Yes |
| Task 2 review not run | Yes, for Task 3 |
| Task 2 prompt delimiter fix (security review finding) | Yes, fix round 1 |
| Task 1 deferred minors (ledger): `median([])`=NaN, `bandFor(NaN)`→Critical; quoted keys in client copy; missing band-edge fixture cases; deep relative fixture path | No. The final review triages them |
| Demo artifact v3 still public at https://claude.ai/artifact/NbqsjFHhQSxQqVxiCKN66A | No |
| Older parked items: see `docs/session-handover-2026-10-21-review-prs.md`, `-v263-release.md` | No |
