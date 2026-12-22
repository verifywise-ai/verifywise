# Session handover — 2026-11-11 (keyword-score fallback)

Supersedes `docs/session-handover-2026-11-11-late-night.md` for the items below. That file's
item 2 (#5262) now belongs to another terminal (see "Other sessions").

## Done

- **Develop backend build fixed: PR #5320 MERGED** (merge `11e9203ae`). Branch
  `fix/develop-build-permission-mocks`: `630e402f0` (roleHasPermission mock signature, the TS2554)
  and `d9918723f` (the two route-test mocks now resolve against the real `BUILTIN_ROLE_PERMISSIONS`;
  a mutation to `useCase.view` fails 7 tests). Worktree `~/verifywise-build-fix` can be removed
  (check no process runs there first).
- Review follow-ups NOT done (listed in the #5320 body): `Servers/tsconfig.json` excludes only
  `controllers/__tests__`, so route/extension/middleware tests compile into the production build;
  the `rolePermissions.utils` mock is copy-pasted across ~9 test files.

## In progress: intake keyword-score fallback (customer report)

**Customer question:** an approved intake submission used to show "Intake risk score 51/100 HIGH"
with six dimension bars; now it shows "No score yet. AI scoring isn't set up for this form. Not
rule-checked." Cause, verified in code: v2.6.4 (#5077, merged 2026-10-22) replaced the keyword
6-dimension scorer with max(EU AI Act rule minimum, median of 5 AI runs). No LLM key + EU AI Act
step off → `combineScore` returns null (`scoreMath.ts:67-69`). The old scorer
(`Servers/services/intakeRiskScoring.service.ts`, `calculateSubmissionRisk`) has no callers.
Decided submissions keep their old v1 score (the v2 write only touches pending rows,
`intakeForm.utils.ts:675`). A draft customer reply was given to the user in chat.

**User decisions (do not relitigate):**
1. When the form has no LLM key (`ai_not_configured`), the old keyword score is the REAL score:
   final = max(rule minimum, keyword). It drives band, risk tier column, routing, override floor,
   emails. Not used on `ai_failed`. Forms with a key: unchanged.
2. The score card must tell the reviewer: no LLM key on this form, this is a basic keyword score,
   results are much better with an LLM key.
3. API contract: the dimension breakdown goes out ONLY on #5262's new v1 route
   `GET /api/v1/intake-submissions/:id/preview` and is STRIPPED from the frozen legacy
   `/api/intake` preview (`Servers/CLAUDE.md:174`). Rebase onto #5262 to do this.

**State:** worktree `~/verifywise-intake-fallback`, branch `feat/intake-keyword-score-fallback`
off develop `11e9203ae`, NOT pushed, clean tree. Built by a subagent that was stopped before it
reported, so NOTHING is verified or reviewed:
- `239fcd119` feat(intake): basic keyword score for forms with no LLM key
- `994989a3c` feat(intake): show the basic keyword score in the review modal
- `59fa7cd09` docs(intake): describe the basic keyword score for forms with no LLM key

The brief it worked from (scope, copy, rules, gates):
`/private/tmp/claude-501/-Users-gorkemcetin-verifywise/22da5ba4-db18-4916-ad31-868061b1a360/scratchpad/intake-keyword-fallback-plan.md`
(scratchpad — may be gone; summary: server keyword fallback in `assessmentJob.ts` runScoringStage
+ `approvalRisks.ts` recompute + backfill of PENDING ai_not_configured rows with re-routing;
`combineScore` gains optional `keywordScore` with source "keyword", both byte-identical scoreMath
copies + `scoreMathCases.json`; `IRiskAssessmentV2.keyword`; shared `assessment/DimensionBars.tsx`
used by old RiskSection and ScoreSection; notice "Basic keyword score" + "This form has no LLM key,
so the score comes from matching keywords in the answers. Add an LLM key to the form for a much
more accurate score and suggested risks."; builder hint at `IntakeFormBuilder/index.tsx:~1508`
updated; de/fr/es; `docs/technical/domains/intake-forms.md`.)

Last thing the subagent said: six test failures "in files this branch doesn't touch, all slow
(14–21s), probably timeouts from running alongside Jest" — unconfirmed.

## What is next

1. Review the 3 commits against the decisions above (read the diff; check the scoreMath copies
   are byte-identical: `diff Servers/services/intakeScoring/scoreMath.ts Clients/src/application/utils/intakeScoring/scoreMath.ts`).
2. Run every gate yourself, unfiltered, one at a time (not in parallel — that's what caused the
   timeouts): `cd Servers && npm run build && npm run test && npm run format-check`;
   `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npx vitest run`.
   Investigate the six failures for real.
3. /code-review the branch (NOT while tests run in that worktree), fix, recommit.
4. When verifywise-76 pushes `feature/5262-intake-custom-field-mapping`: rebase onto it, return
   `keyword` only from the v1 preview, strip it from the legacy preview, parity test that legacy is
   unchanged, `generate:swagger` + `generate:endpoints`.
5. User guide (`shared/user-guide-content/`, intake forms page) + mirror to
   `~/website/verifywise/content/user-guide/` (never commit website). Humanize copy.
6. Semgrep gate, push, ask the user before opening a PR (PR targets develop; it will depend on #5262).
7. Next release What's new: add this fix.

## Other sessions (coordinate via SendMessage, ListAgents)

- **verifywise-76** owns #5262 in `~/verifywise-5262` (19+ commits, not pushed when last heard).
  It overlaps this work in `SubmissionPreviewModal.tsx`, `intakeForm.ctrl.ts`, server locales and
  `translations.ts`, and is adding the v1 routes above. It promised to message when pushed.
- **verifywise-d6**: started later, purpose unknown.
- **The main checkout `~/verifywise` was switched from `feat/ll144-self-service-module` to
  `develop` by another session** (not this one). Check before committing there.

## Traps

- `/code-review <branch>` can hard-reset that branch's worktree — never run it during tests there.
- `npx jest <pattern>` must have `--testPathIgnorePatterns=/tests/integration/` AFTER the pattern.
- Routing: `finalScore === null` → senior lane "no_score" (`intakeRouting/routingRules.ts:24`);
  the fallback deliberately changes that for no-key forms.
