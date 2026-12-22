# Session handover 2026-11-14: Risks + Policies PRs A and B open, PR C in progress

Supersedes `docs/session-handover-2026-11-14-risks-policies-audit.md` (its PR A/B work is done).

## Status

Safe to stop. No subagents or background commands from this session are running. Next action: finish PR C on branch `fix/risk-form-history` in `~/verifywise-rp-tenant` (remaining findings R-H5, R-H6, R-L4, then tests, review and PR).

## Verified state (checked at handover)

| Item | State |
|---|---|
| Worktree | `~/verifywise-rp-tenant`, branch `fix/risk-form-history`, HEAD `439539a23` "wip(risks): PR C in progress", tree clean. Branch not pushed (no remote branch). |
| PR A #5365 | OPEN, base `develop`, head `0ef52b77f`, CI 31 SUCCESS / 2 SKIPPED. 0 unpushed. |
| PR B #5366 | OPEN, base `fix/risks-policies-tenant-checks` (stacked), head `8acefa03b`, 0 unpushed. CI showed only 5 checks (2 SUCCESS, 3 pending): see Traps. |
| PR C gates on WIP `439539a23` | Servers `npm run build` 0 TS errors; `npm run test -- "risk\|Risk"` 56 suites / 840 tests pass; Clients `npm run typecheck` exit 0; `vitest run src/presentation/components/AddNewRiskForm` 5 files / 98 tests pass. No new tests written for PR C yet. Not run: format-check, i18n, Semgrep, integration. |
| Servers / ports | None started by this session. Not checked whether the user's :3000/:5173 are up. |
| Dev DB | Untouched (one read-only `SELECT '2030-01-01'::timestamp` probe). |
| Scratch DB | `verifywise_it_rp_tenant` (integration tests create/migrate/clean it). Safe to keep or drop. |

## What is done

- PR A #5365 (tenant checks): `a078fc564`, `0ef52b77f`. R-H4, R-M5, P-M3, P-M4, P-M12, P-L15, R-L5, P-L14, P-L5.
- PR B #5366 (policy save): `c8393f491`, `a71ba5035`, `121d8dbd5`, `370796242`, `8acefa03b`. P-H1, P-H2, P-L6, P-M1, P-M7, P-L7, plus the server-time-zone fix for review dates (user asked "Fix this.").
- PR C WIP `439539a23` (untested, uncommitted-quality): R-H1, R-H2, R-M1, R-M12, R-M6, R-M7 implemented. See next section.

## What is next (PR C)

Audit page (source of truth for findings): https://claude.ai/artifact/DzZtdjgx9dzrGwiuG9Ynqb (read with the Artifact tool, `action: "read"`).

Already in WIP `439539a23` (verify, then test):
- R-H1 `Clients/.../AddNewRiskForm/hooks/useMitigationSection.ts`: stored residual "Critical" maps back to "Catastrophic".
- R-M12 same file + `MitigationSection/index.tsx`: missing values map to 0 (empty), unset selects/dates/approver sent as `null`, date pickers show empty instead of today, dates can be cleared, approver/approval status/assessment date required only once approver or status is set (`isApprovalStarted`).
- R-H2 `Servers/services/risk.service.ts`: `risk_owner` normalised only when the key is present.
- R-M1 `Servers/utils/risk.utils.ts` `updateRiskByIdQuery`: a present key is written; `""` kept on text columns (`RISK_TEXT_COLUMNS`), `""`/user 0 become NULL on enum/date/user columns; `risk_name` still skips empty.
- R-M7 same file `deleteRiskByIdQuery`: soft delete first, `return false` before automations, custom field values kept (import of `deleteAllCustomFieldValuesForEntityQuery` removed).
- R-M6 `Servers/middleware/validators/risks.validator.ts`: `isLength({max:255})` on risk_name (create + update), impact, mitigation_evidence_document, final_risk_level, approval_status; form impact limit 256 -> 255 (`RisksSection/index.tsx:138`).

Not started:
1. R-H5: null `toLowerCase` in sort helpers, `Clients/src/presentation/components/Table/VWProjectRisksTable/index.tsx:287, 308, 345, 366` (sort saved at :238, :256). Treat null as "".
2. R-H6: vendor risk likelihood "Almost Certain" vs enum "Almost certain": `Clients/.../Modals/NewRisk/index.tsx:39, 85, 223-224, 293`; `Servers/domain.layer/models/vendorRisk/vendorRisk.model.ts:46`; migration `20260226234300` line 288.
3. R-L4: date-only risk deadlines show a day early in the Americas: `extensions/risk-import/riskImport.service.ts:356`, `advisor/aiActions/createRisk/execute.ts:154` (and updateRisk execute), `Clients/src/presentation/tools/isoDateToString.ts:47-58`. NOTE risks.deadline is `TIMESTAMP WITH TIME ZONE` (unlike policy's), so the PR B approach does not transfer as is; a date-only input there becomes UTC midnight.
4. Tests: an integration suite like `Servers/tests/integration/policySave.test.ts` for risk save/clear/owner-history/delete-with-custom-fields/255 limits; unit tests for the mitigation mapping; run integration via the scratch runner (see Traps).
5. Docs: `docs/technical/domains/risk-management.md` (Validation Rules table lists limits the DB does not have).
6. Squash/reword the WIP commit, gates (below), Semgrep, `/code-review`, fix, push, open PR with `--base fix/policy-save-correctness`, no test plan in body, no assignee, humanizer pass on the body.

Gates (from package dirs): `cd Servers && npm run build && npm run format-check && npm run i18n:check-en && npm run i18n:audit:strict && npm run check:api-drift`; `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check`; Semgrep 1.178.0 (see Traps).

## Decisions already made — do not relitigate

- The five audit decisions on the page (risk level rule, policy approval via workflows, risk visibility, one reminder sweep, approval status values) were accepted by the user 2026-11-14.
- Stack PRs (B on A, C on B); a review of A/B is not required before continuing. User, 2026-11-14.
- Legacy `/api/*` contracts are frozen (`Servers/CLAUDE.md`): new validation may only reject input that already failed with a 500. Short policy titles and duplicate tags keep saving; policy status is DB-constrained (`policy_manager_status_check`) so it may be rejected. Link endpoint keeps 201.
- Policy review date: fixed in SQL (`POLICY_REVIEW_DATE_SQL` in `Servers/utils/policyReviewDate.utils.ts`), not with a global pg type parser (would change every timestamp read app-wide).
- AI editor endpoint was removed (never mounted), not guarded.
- Advisor `agent_link_object_to_policy` limited to risk/evidence.

## Traps and hard-won facts

- Stacked PRs get partial CI: most workflows run only for PRs into `develop`, so #5366 showed 5 checks. Full CI runs once GitHub retargets it to `develop` after #5365 merges. Run gates locally before trusting a stacked PR.
- node-pg reads `TIMESTAMP` (no time zone) as server-local time: midnight came back as `05:00Z` on this Mac (America/Toronto). Integration runs with `TZ=Europe/Istanbul zsh run-it.sh ...` cover east-of-UTC.
- Integration runner: `npm run test:integration` already passes `--runInBand`; adding `--maxWorkers` makes jest exit with an error. Scratch runner script pattern: export DB_* from `~/verifywise/Servers/.env` (password read inside the script), `DB_NAME=verifywise_it_rp_tenant`, CI env from `.github/workflows/backend-checks.yml`. The session scratchpad copy is gone after `/clear`; recreate from [[local-integration-tests-scratch-db]].
- Semgrep 1.178.0 venv: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/4ca708b2-bb74-4e82-8e46-142397a63d12/scratchpad/semgrep-venv/bin` (put first on PATH, check `semgrep --version`). May be cleaned; else `pip install semgrep==1.178.0` in a fresh venv.
- Backend `req.t` messages need en/de/fr keys: `npm run i18n:extract` writes en.json; de/fr must be added by hand (French uses "relecteur" for reviewer in membership messages). Template-literal messages cannot be translated: use fixed strings.
- Unit test file `policy.ctrl.test.ts` mocks `ValidationException`; the mock now carries `metadata.field`.
- `/code-review` was right every time this session (PR A: advisor raw-SQL bypasses, link race; PR B: legacy freeze, padded title, review-date readers). Its one rejected suggestion: a global TIMESTAMP parser.
- The full backend unit run had 1 flaky failure under load: `routes/__tests__/virtualKeyProxyForwarding.test.ts` (10 MB body); passes alone (12/12).

## Open items

- PR C remaining work (above). Blocking for PR C.
- `agent_link_risk_to_project` writes to `risks_projects_frameworks`, which no migration creates; always fails. PR H. Not blocking.
- Virtual folder API checks role names (Admin/Editor), not `policy.edit`; custom role with `policy.edit` sees "New folder" and gets 403. Existing role-to-permission follow-up. Not blocking.
- Review-date repair cannot fix UTC+13/+14 picks or dates already re-saved at midnight on the wrong day (documented in the migration and #5366). Not blocking.
- PRs D-I not started.
