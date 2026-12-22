# Session handover — 2026-11-11 late night

Supersedes `docs/session-handover-2026-11-11-night.md`.

## Status

Safe to stop. No subagents, no background tasks. **Next action: fix develop's broken backend build (item 1 below), then resume #5262 at "plan".**

## Verified state

| Item | Value |
|---|---|
| #5262 worktree | `~/verifywise-5262`, branch `feature/5262-intake-custom-field-mapping`, HEAD `c23689c0e` (= origin/develop), 0 commits, branch not pushed |
| Worktree tree | one untracked file: `docs/plans/2026-11-11-5262-intake-custom-field-mapping-spec.md` (deliberately uncommitted, like other `docs/plans/*`) |
| Worktree deps | `npm ci` done in `Servers` and `Clients` (exit 0) |
| `cd Servers && npm run build` in worktree (= develop `c23689c0e`) | **FAILS**: 2 errors, `routes/v1/__tests__/frameworkImport.route.test.ts(35,63)` and `importedFrameworkAssessment.route.test.ts(35,63)`, TS2554 "Expected 2 arguments, but got 3" |
| Develop E2E run 43114658094 (`c23689c0e`) | failure, all 5 shards at step "Build backend" (same TS2554) |
| Clients typecheck / tests for #5262 | not run (no code written yet) |
| Main checkout `~/verifywise` | branch `feat/ll144-self-service-module`, untouched this session |
| Website `~/website/verifywise` | `d7f055e0` pushed to `github main` |
| Dev servers / DB | not started or touched this session |

## What is done

- #5317 and #5318: CI failures were a GitHub Artifacts outage (only `upload-artifact` steps failed); reran; both green (21 pass/2 skip, 26 pass/1 skip); user merged both.
- Website: `content/user-guide/content/developers/automations-api.ts` synced (byte-identical to develop) → `d7f055e0`, pushed.
- `~/verifywise-i18n-call-sites` worktree + local branch `fix/backend-i18n-call-sites` removed.
- Answered: target DBs migrate automatically on upgrade — `Servers/start.sh:18` runs `sequelize db:migrate && exec node ...`; EvalServer/AIGateway `start.sh:40` run `alembic upgrade head`. A failed migration stops the backend from starting. Helm chart not opened (assumed to use the image CMD).
- #5262: issue description rewritten on GitHub (2026-11-11T23:03Z) with verified scope + user decisions; spec written (path above).

## What is next

1. **Fix develop build (blocking every PR's E2E).** In both files, line ~28: `jest.fn(async (_org: number, role: string) => ...)` → add a third param `_key?: string`. Files: `Servers/routes/v1/__tests__/frameworkImport.route.test.ts`, `Servers/routes/v1/__tests__/importedFrameworkAssessment.route.test.ts`. Cause: `cbef2d5ec` (#5319) added `requestHasPermission` calling the 2-param mock with 3 args. Branch `fix/…` off develop, `cd Servers && npm run build`, run those two tests with `npx jest routes/v1/__tests__/frameworkImport --testPathIgnorePatterns=/tests/integration/`, commit, push, ask user before PR. Could live on the #5262 branch instead — ask.
2. **#5262**: ask the user the two open questions at the bottom of the spec (Q1 reviewer edits of custom values, Q2 textarea→text). Then `superpowers:writing-plans` from the spec → subagent-driven build in `~/verifywise-5262`. Then /code-review, gates (`cd Servers && npm run build && npm run test`; `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npx vitest run`; both `format-check`), integration tests on scratch DB, user guide + website mirror, push, ask before PR.
3. Next release (none planned): What's new entry for #5306, #5308, #5311, #5317?, #5318, #5319 (see previous handover).

## Decisions already made — do not relitigate (#5262)

All recorded in the spec's "Decisions" section and on the issue:
- AI apps get custom fields (new `ai_app` entity type); UI = NewAIApp modal section + required gate + AI apps table columns; no detail-page card.
- Required custom fields never block publish or approval.
- Mapping a select/multiselect to a custom select copies the custom field's options into the question; approval matches by label or value, case-insensitive.
- Stale/invalid values skipped; approve response lists skips (warning snackbar) + event log. No schema change.
- Server rejects publish/active-save for missing or incompatible custom-field mappings; drafts unchecked; standard mappings unchanged.
- Review preview shows mapped custom values and marks skips.
- One question per custom field.
- Exact type pairs only: text→text, number→number, date→date, checkbox→boolean, select→select|scored_select, multiselect→multiselect.
- Issue description edited in place (not a comment).

## Traps and hard-won facts

- `setCustomFieldValueQuery` → `assertEntityBelongsToOrg` queries WITHOUT the transaction and there is no CLS: inside approval it cannot see the uncommitted entity → "Target entity not found". Must thread the transaction.
- Intake option answers are option *values* (`option1`), not labels; custom selects store labels; scored_select stores option ids.
- Number answers can be strings; custom number fields require a finite JS number.
- Calculated fields cannot be mapped at all (shared `validate.ts`).
- Mapping type checks exist only on the client publish handler (`IntakeFormBuilder/index.tsx:733`).
- Reviewer-edited `confirmedEntityData` replaces mapped standard data on approve (`intakeForm.ctrl.ts:2270`).
- Shared logic server/client copies are byte-identical today; parity is only tested via the shared fixtures JSON.
- `gh run rerun --failed` refuses a run still `in_progress` ("workflow file may be broken" — misleading message).
- My first issue draft had several wrong claims (calculated→number, checkbox→multiselect, user→user, `useCustomFields` hook name). Every claim in the current spec was checked in code; keep doing that — the user explicitly asked "don't assert, check from code".

## Open items

- **Blocking:** develop backend build broken (item 1).
- Not blocking: spec Q1/Q2 unanswered.
- Not blocking: Helm chart migration behaviour unverified.
- Carry-overs from the previous handover (#5260 gaps, #5262 now in progress, website guide mirror files uncommitted, dev DB template rows) — see `docs/session-handover-2026-11-11-night.md` "Open items".
