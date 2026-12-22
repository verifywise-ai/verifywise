# Session handover: 2026-10-22, AI intake part 1 built and reviewed twice

Supersedes `docs/session-handover-2026-10-21-ai-intake-build.md`.

## Status

Safe to stop. All 12 plan tasks are built and pushed, and two review rounds are fixed. Single next action: run `/code-review` on commit `8e8e3434a` (the round-2 fixes, not yet reviewed), fix anything real, then **ask the user** whether to open a PR.

## Verified state (checked at handover)

| Item | Value |
|---|---|
| Worktree | `~/verifywise-ai-intake`, branch `feature/ai-intake-classification`, base `origin/develop` @ `2454c4785` |
| HEAD | `8e8e3434a`, pushed (`origin/feature/ai-intake-classification..HEAD` = 0) |
| Tree | clean |
| Servers gates @ HEAD | build 0, `tsc --noEmit` 0, `npm run test` 496 suites / 7340 passed / 5 skipped, format-check clean, `i18n:audit:strict` 0 missing |
| Clients gates @ HEAD | typecheck 0, `i18n:audit:strict` 0 gaps (de/fr/es), format-check clean, build 0, `npx vitest run` 895 files / 9118 passed / 5 skipped |
| Semgrep | 1.178.0 (CI pin, venv in session scratchpad), CI rulesets, `--baseline-commit origin/develop`: 0 findings, 81 files |
| Competitor grep over `git diff origin/develop --name-only` | clean |
| Real Postgres check | scratchpad `verify-intake-sql.js`, 14/14 PASS, run in a transaction that is always rolled back |
| Dev DB | untouched: `suggested_risks` / `notification_sent_at` columns do NOT exist (0). Migration `20261021120000-intake-ai-assessment.js` never applied |
| Services | nothing on 3000 / 5173 / 8000 / 8100 |
| Browser check | NOT done (needs the migration applied; dev DB is shared) |
| Main checkout `~/verifywise` | on `feat/ll144-self-service-module`, untouched except handover files (untracked) and pre-existing `.claude/*` changes |

## What is done

Ledger with every ruling: `~/verifywise-ai-intake/.superpowers/sdd/2026-10-21-ai-intake-classification/progress.md` (source of truth).

- Spec + plan: `docs/superpowers/specs/2026-10-21-ai-intake-classification-design.md`, `docs/superpowers/plans/2026-10-21-ai-intake-classification.md`
- T1 score maths `c6f436a18`; T2 AI runner `dcc82fcf5` + prompt-injection fix `11199278a`
- T3 suggestions `2f3db54b9`; drafted mitigation/impact/implementation strategy (user asked) `fe4d362d0`
- T4 storage + migration `9cb780002`
- T5 job, enqueue, email, backfill `0950db917`
- T6 submit handlers enqueue `98440199c`
- T7 retry / suggestion actions / override floor `a0b6d3161`
- T8 approve creates risks, holds floor `ecc92b092`
- T9–T11 client (one commit) `92b54c803`
- T12 docs + guide `b86a0c03c` (guide mirrored to `~/website/verifywise/content/user-guide/content/ai-governance/intake-forms.ts`, website NOT committed)
- Review round 1 fixes `4d4cc2d3f` (incl. BullMQ jobId blocker)
- Review round 2 fixes `8e8e3434a`

## What is next

1. `cd ~/verifywise-ai-intake` and run `/code-review 8e8e3434a` (it reviews the commit; the level is sticky at high).
2. Fix real findings, re-run gates (commands in table above; server jest only via `npm run test` or with `--testPathIgnorePatterns=/tests/integration/`), commit, push in background.
3. Ask the user: "Should I open a PR?" (no test plan section, no assignee, no mention of AI).
4. Optional before/after PR, with user OK: apply the migration and browser-check the review modal (score section, suggested risks, override floor, list chip, use case card, form-builder notice).
5. After the PR: delete the SDD workspace dir; update MEMORY.md entry.

## Decisions already made — do not relitigate

- Scope order (user): part 1 = classification + score + suggested risks; part 2 routing/dashboard; part 3 live checks/emails.
- Final = max(rule minimum, median of 5 AI runs); ≥3 valid runs; minimums 90/70/30/0/0 (user). Floor also binds reviewers (user).
- Bands Low 0–25 / Medium 26–50 / High 51–75 / Critical 76–100 everywhere (user).
- Every suggested risk gets a drafted impact, mitigation plan and implementation strategy; nothing can be accepted without a mitigation plan, enforced in the atomic SQL (user: "a risk requires the plan").
- Execution switched to in-session after the auto-mode classifier denied Agent dispatches 4 times (user said "continue"). /code-review (a forked skill) still works.
- Reads (preview, list) keep today's access; only new writes need `intakeForm.edit`.
- No-recipient forms: public-id route skips the email; legacy slug route emails org admins (`adminFallback`), unchanged per route.
- Job writes apply only while the submission is pending; approve AND reject close a running stage (rules-only score, suggestions `ai_failed`).
- Use-case risks go through `createRiskService` (not raw `createRiskQuery`); default category "Strategic risk".
- Modal polls 5 s for up to 11 minutes (past the 10-minute stale threshold).
- All other rulings: ledger lines starting `Ruling`.

## Traps and hard-won facts

- **BullMQ 6.3.15 rejects a custom jobId containing `:` unless it splits into exactly 3 parts** ("Custom Id cannot contain :"). The plan mandated a 4-part id; every enqueue threw and unit tests (mocked queue) passed. Fixed + pinned by `enqueue.test.ts`. Any new queue id: 3 colon parts max.
- Auto-mode classifier denies Agent dispatches unpredictably ("Auto-Mode Bypass", "Data Exfiltration"), even after the user chose "allow". Don't reword to get past it.
- Jest: never `npx jest <pattern>` without `--testPathIgnorePatterns=/tests/integration/` (can TRUNCATE the dev DB).
- Server `.env` lives only in the main checkout (`~/verifywise/Servers/.env`); the worktree has none.
- Client imports the button as `components/button/customizable-button` (lowercase); `Button/` fails TS1149.
- Tests that `vi.mock` the intake repository wholesale break if helpers live there; `isAssessmentV2` is in `Clients/src/application/utils/intakeScoring/isAssessmentV2.ts` for that reason.
- Client `i18n:audit` misses strings in ternaries/props/constants; check new strings against `translations.ts` yourself.
- Prettier on the whole of `Servers/controllers` etc. was a no-op; still check `git status` after broad `--write`.
- Full client vitest occasionally times out `AITrustCenterOverview.test.tsx` under load; it passes alone (9/9).
- jest "worker failed to exit gracefully" on intake suites is pre-existing (present before this branch).

## Open items

| Item | Blocking? |
|---|---|
| Round-2 fixes `8e8e3434a` not yet reviewed | Yes, before PR (standing order) |
| Competitor name in pushed commit `ad543853a` (plan's gate line; reworded since). Squash merge keeps it out of develop; else history rewrite needs user OK | Yes, user decision before merge |
| No browser check; migration never applied anywhere | No for PR, yes before release |
| No real-Postgres concurrency test for per-item updates (static + rolled-back single-session check only) | No |
| Deferred minors for triage (ledger `minor (deferred)`): v1 scorer `calculateSubmissionRisk` + `updateSubmissionRiskQuery` now unused; list payload carries `suggested_risks`; nonce-stripping untested; catalog/AI suggestion dedupe; `data` keyword → Data Quality; malformed `stageStartedAt` aborts backfill; model default false vs DB default true | No |
| Demo artifact v3 still public: https://claude.ai/artifact/NbqsjFHhQSxQqVxiCKN66A | No |
