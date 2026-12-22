# Session handover: 2026-10-08 (PM)

## Status
Safe to stop. Nothing is uncommitted or unpushed. **Next action:** implement the EU AI Act intake risk step, subagent-driven, from `docs/superpowers/plans/2026-10-08-intake-eu-ai-act-risk-step.md` (Task 1 first), in a **new** feature branch worktree off current `origin/develop`.

## Verified state (checked just before writing)

| Item | State |
|---|---|
| develop | `699683748` (merge of #4902, landed this afternoon; the spec/plan were written against `d75bbeda6`) |
| Main checkout `~/verifywise` | branch `fix/invitation-expiry-one-month`, 0 modified tracked files. **Do not work in it.** |
| Spec + plan branch | `docs/intake-eu-ai-act-risk-step-spec` @ `3d733b8b9`, 0 unpushed, clean. Worktree `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/8d0d4a87-992e-4f79-8045-f8c945939450/scratchpad/specwt`. No PR. |
| PR #4903 (members fix) | `fix/project-partial-update-keeps-members` @ `137b4c642`, 0 unpushed, CI **pass=24** (all), MERGEABLE, no conflicts with develop `699683748`; state BLOCKED = awaiting review approval. Worktree `.../145c9082-.../scratchpad/membersfix` (no node_modules symlink / .env left in it). |
| PR #4902 | **MERGED** |
| Gates, #4903, last run this session (no code changed since) | Servers: `tsc --noEmit` 0; clean `npm run build` 0; `format-check` clean; `i18n:audit:strict` 0 missing de/fr; `npx jest controllers utils middleware advisor` **2600/2601** — the 1 failure was `vwmailer.route.test.ts` timing out under the parallel run; it passes alone **4/4** and CI is green. Gates were NOT re-run for this handover. |
| Spec/plan gates | Docs only. Prettier flags the spec markdown; not a gate (format-check covers Servers/Clients only). |
| Dev servers | none running (3000/5173/8000/8100 have no listener) |
| Local DB baseline | project 18 (org 2): owner 3, 0 members, 15 use-case history rows; test history rows and notification #99 I created were deleted. `aigateway_alembic_version` = `a0008`. |
| Scratch worktree `.../8d0d4a87-.../scratchpad/dev` | detached at `d75bbeda6`, read-only reference used for fact-checks; safe to remove (`git worktree remove`). |
| Q&A docx | `~/Desktop/VerifyWise-customer-questions-answers-corrected.docx` (original untouched next to it) |

## What is done
- #4903 third-review fixes `b963cd186`: cross-tenant member ids rejected (create/update + AI Advisor add-member tool), member changes in use case history, `updateProjectStatus` vanished row → 404.
- #4903 /code-review fixes `137b4c642`: owner must be in org (create/update), row lock (`SELECT … FOR UPDATE`) before member writes, en/de/fr messages, `findUsersNotInOrganization` moved to `user.utils` (re-exported from `eu.utils`), advisor uses the checked user id.
- Customer Q&A docx: all 13 questions + issues list fact-checked against develop; ~31 note/answer fixes (Q1 19/19 categories mapped; Q3 update never starts approval; Q11 logins in file log only; Q12 spend purge deletes nothing; Q13 no custom-roles UI, 146 routes/44 keys; Q4 discovery gap + empty-state tip; etc.).
- Intake EU AI Act risk step spec `96ee8eb60` (approved) and implementation plan `3d733b8b9` (14 tasks, self-reviewed + independent review, fixes applied).
- Memory: `silent-revert-pr4265-merge.md` added + indexed.

## What is next
1. **Implement the plan** (user's instruction: next session = code implementation).
   - Create the branch from current develop: `cd ~/verifywise && git fetch origin && git worktree add -b feature/intake-eu-ai-act-risk-step <scratchpad>/riskstep origin/develop`, then bring the spec + plan in: `git -C <scratchpad>/riskstep merge --no-ff origin/docs/intake-eu-ai-act-risk-step-spec` (or cherry-pick `96ee8eb60 3d733b8b9`).
   - Symlink `Servers/node_modules` and `Clients/node_modules` from `~/verifywise`, copy `Servers/.env`; remove the symlinks before committing.
   - Execute with `superpowers:subagent-driven-development` (standing preference — do not ask which mode), Task 1 → Task 14 in order. Each task lists its files, tests, gate commands and commit.
   - develop moved from `d75bbeda6` to `699683748` (#4902 merged): line numbers in the plan may be off by a few lines; names/paths were verified on `d75bbeda6`.
2. **#4903:** merge is the user's call (CI 24/24, /code-review ran; review-fix commit `137b4c642` was not re-reviewed). Offer a final `/code-review 4903` if they want one on the last commit.
3. **Silent revert (see memory `silent-revert-pr4265-merge.md`):** user has NOT decided how to restore. Ask before touching.

## Decisions already made — do not relitigate
- **Intake risk step (spec, approved):** required first step, per-form toggle, use case forms only (server forces it off elsewhere); scoring server-only; submitter does **not** see the result; reviewer changing the computed level **must** give a justification (≥10 chars); existing levels not reclassified; runs store `questionnaire_version`; GPAI out of scope.
- **Plan deltas (decided while planning, listed at the end of the plan):** extra `POST /api/eu-ai-act-classification/score` (no write) for the wizard preview; `role` nullable on runs; declarative `showWhen` condition groups (JSON-servable) with a client-side visibility mirror only; turning the step on **unmaps** an existing `ai_risk_classification` question (default template has one) instead of blocking; approval accepts only the 5 questionnaire levels; unknown questionnaire version → no review panel, not a 500.
- **Execution:** subagent-driven, always; no "which mode" question.
- **"Output quality" guardrail rules:** no migration. Recommendation given: run the read-only count query on prod first (query is in this session's answer: match names `JSON output enforcement` / `Response length limit` / `Executable code in output` or their regexes); act only if rows exist. User said "not sure" before; this is the recommendation, not yet confirmed.
- PR rules: ask before every PR; no test plan section; no assignees; offer /code-review before merges.

## Traps and hard-won facts
- **Silent revert:** merge `70123fb1e` (PR #4265, 2026-07-23) via branch merge `9870b68fd` dropped content from ~14 July PRs (#4319 AI Agents detail page, #4320 incl. AIGateway alembic `a0009`, MRM follow-ups #4272, …). 95 files still identical to the reverted state on develop. Don't trust "merged" for those PRs; check the tree. A DB that ran `a0009` would fail `alembic upgrade`; local is `a0008`, prod unknown.
- **Auto-mode classifier** blocked two fact-check subagents (reasons "Auto-Mode Bypass" / "Data Exfiltration") until the user said yes. Don't route around a denial; ask.
- **Intake controller throws at import** without `JWT_SECRET`/`ENCRYPTION_KEY` and its token helpers are private — the plan's Task 7 test sets the env and `require()`s the controller, and reproduces the HMAC token format.
- **`createTestProject`** lives in `Servers/tests/factories` (not `tests/integration/helpers`) and returns a **number**. The first plan draft got this wrong; fixed.
- **Client i18n is DOM-based:** raw English JSX is translated from `Clients/src/i18n/translations.ts`; composite strings (template literals, "Applies from {date}") cannot be matched — keep whole literals and split dynamic parts into separate nodes. Server-served text is invisible to `i18n:audit:strict`; the plan adds a vitest that checks the questionnaire strings.
- **Backend `Servers/locales/en.json` is ~200 keys behind source on develop**; no CI gate checks it. Don't regenerate it inside a feature PR (bloats the diff).
- `Clients/src/application/mappers/project.mapper.ts` maps unknown risk strings to **Minimal risk** — "Out of scope" needs an explicit entry (plan Task 3).
- `Servers/swagger.yaml` enum schemas are hand-maintained (generator only merges endpoints); `npm run check:enum-drift` covers the enum manifest.
- zsh: `--include=*.ts` and unmatched globs abort commands — quote globs; use `${=VAR}` to word-split a command held in a variable.
- **WebFetch and `curl` are blocked by a hook;** use `ctx_fetch_and_index` or a scratchpad `node` script with `fetch` for local API checks.
- Local API/browser tests: `demo-admin@verifywise.local` / `DemoAdmin#1` (org 2). `gorkem.cetin@verifywise.ai` has `organization_id` NULL locally.
- LibreOffice is not installed: the docx skill's render step fails; verify with `pandoc -t plain` diffs.

## Open items
- **#4903:** merge pending user decision; commit `137b4c642` not re-reviewed by /code-review. Not blocking.
- **#4903 follow-ups (deferred, not blocking):** members and full project re-read twice per update (review items 3/4); a members-only PATCH doesn't bump `last_updated` (item 9, behaviour change, user's call).
- **Silent revert of ~14 July PRs:** unfixed, needs the user's decision and a prod `aigateway_alembic_version` check. Blocking for anyone relying on AI Agents detail/Agent Control a0009 features.
- **Spend log purge deletes nothing** (AIGateway `spend.py` aborted-transaction bug) and other bugs listed in the Q&A doc's issues section: documented, not fixed.
- **Prod "Output quality" guardrail rule count:** not run (needs prod access).
- **Older open items** (from 2026-10-07): Advisor-invite audit; super-admin last-Admin rule; 60 s permission cache.
