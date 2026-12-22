# Session handover — 2026-10-30 PM

**Status:** safe to stop. Next action: confirm with the user whether PR #5186 is really merged (GitHub says OPEN), and merge it if they want that.

## Verified state (checked 2026-10-30)

| Item | State |
|---|---|
| Main checkout `~/verifywise` | branch `feat/ll144-self-service-module` @ 78ed2e1ec. Only the pre-existing `.claude/scheduled_tasks.lock` and `.claude/settings.json` modifications, untouched this session |
| PR #5186 `fix/change-history-4915-4977` | **OPEN**, head 1afb06fe1, CI 31 SUCCESS / 2 SKIPPED, mergeState BLOCKED (needs review). The user said "I merged it"; GitHub disagrees |
| PRs #5178, #5181, #5182, #5183, #5184, #5185, #5174 | MERGED |
| Worktrees | All intake ones were removed after checking each was clean and had no processes: field-editor-review, intake-followups, intake-guide, logic-renames, submissions-refresh, usecase-ux, formula-labels, change-history. Remaining (not this session's work): custom-roles, evidence-ai, ll144-int, mcp-gov |
| Running agents / background tasks | none |
| Dev servers | not checked, none started this session |
| Dev DB | not touched (all server tests ran with `--testPathIgnorePatterns=/tests/integration/` or `npm run test`) |

Gates at #5186 head 1afb06fe1, before push:
- Server build: exit 0. Format: clean.
- Server suite before the test fix: 529/530 suites, 8206 passed, 5 skipped. The one failure was `routes/v1/__tests__/shadowAiIngestion.route.test.ts`, fixed afterwards, with `routes/v1` re-run at 9/9. The full suite was not re-run after that fix; CI is green.
- `check:api-drift`: 873 Express endpoints = 873 swagger operations.
- Client: typecheck 0 errors, format clean, i18n strict 0 gaps, 2007 tests passed / 4 skipped.

## What is done

- #5171 renames: #5180 merged, then #5182 margin wording (0ac9e40ce), merged.
- #5172 submissions auto-refresh: #5181 (0748d85bf), merged.
- #5170 intake user guide: #5183 (20ca96e19), merged and mirrored to `~/website/verifywise/content/user-guide/`.
- Intake guide follow-ups (URL validation, empty answers, placeholder types, caption): #5184 (8f0c97e84), merged.
- Use-case UX polish: #5185 (3f356a3a0), merged.
- PR #5186 (Muhammad's change history #4915/#4977) — reviewed, all 10 findings fixed, then a second review's fixes, then the develop merge:
  - 8c9400b7c fix: review findings
  - a2f7f4724 fix: second-review follow-ups
  - 1afb06fe1 merge of develop; the five new history endpoints were moved to `/api/v1`

## What is next

1. Ask the user whether #5186 is merged. `gh pr view 5186 --json state` returned OPEN after they said it was merged. If they meant to merge it, it still needs an approving review (BLOCKED).
2. Tell Muhammad (the author of #5186) that his evidence-hub and model-lifecycle history endpoints moved to `/api/v1/...`.

## Decisions already made — do not relitigate

- **New history endpoints go under `/api/v1`, not the legacy mounts.** ADR 0001 (develop, 2026-10-29) freezes unversioned `/api/*`. The client repository `Clients/src/application/repository/changeHistory.repository.ts` prefixes `/v1` only for `evidence_hub`, `model_lifecycle`, `control_eu`, `subcontrol_eu` and `annex_category`.
- **`swagger.yaml` and `docs/api-docs/src/config/endpoints.ts` are generated, never hand-edited.** Run `cd Servers && npm run generate:swagger && npm run generate:endpoints && npm run check:api-drift`.
- **Lifecycle history rows are all shown as `action: "updated"` in the sidebar.** "created" would render "X created this Lifecycle item" for an attached file. The real `change_type` stays in the DB.
- **Evidence modal history is a header toggle, not a wizard step.** A sixth step stole the Update button.
- **Unimplemented use-case ideas** (403 delete shown as success, missing projectId opening use case 1, risk classes GPAI/General missing in Settings/create forms, hardcoded colours) were reported to the user and await their call.

## Traps and hard-won facts

- **Adding a JWT route to `routes/v1/index.ts` breaks `routes/v1/__tests__/shadowAiIngestion.route.test.ts`.** `auth.middleware` throws at import without `API_TOKEN_HASH_SECRET`. The test now mocks the auth middleware.
- **Annex drawer form values arrive as strings** (`is_applicable: "false"`, `due_date` from `dayjs.toString()`). History must diff the `RETURNING` row (`writtenValues` in `Servers/utils/changeHistory.base.utils.ts`), and the client now sends `YYYY-MM-DD`.
- **A savepoint rollback does not cancel `transaction.afterCommit` hooks.** `recordUpdateChanges` collects ledger appends through the `deferLedger` param and registers them only after the savepoint succeeds.
- **`SELECT ... FOR UPDATE` locks nothing when no row exists.** `upsertValue` inserts the row (`ON CONFLICT DO NOTHING`) before locking it.
- **`gh pr edit` fails on this repo.** Use `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/N -F body=@file`.
- **Jest printed "Cannot log after tests are done" once and never again in 3 reruns.** Treated as timing noise from a slow suite, not a bug.

## Open items

- #5186 merge status unconfirmed (see Next) — not blocking anything else.
- Use-case follow-up ideas listed above — not blocking, need user decision.
- #5140 (LL 144) on hold — unchanged.
