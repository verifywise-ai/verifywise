# Handover: risks + policies audit, PR D and test-server fix (2026-11-14, evening)

Follows `docs/session-handover-2026-11-14-rp-prs-2.md`. Audit page: https://claude.ai/artifact/DzZtdjgx9dzrGwiuG9Ynqb

## Status

Safe to stop. Nothing of this session is open or uncommitted. Next action: audit PR E (archived risks out of reports, bulk actions with side effects), branched from current `origin/develop`.

## Verified state (2026-11-14 ~18:30 UTC)

| Item | Value |
|---|---|
| Main checkout `~/verifywise` | branch `develop` at `5f2e6c36d`, BEHIND `origin/develop` (`9acaec6e2`); not pulled (shared with another session). Only `.claude/scheduled_tasks.lock` and `.claude/settings.json` modified (not ours) |
| This session's worktrees | `~/verifywise-rp-tenant` and the scratch `otel-check` worktree REMOVED; local branches `merge/policy-save-develop`, `fix/risk-effective-level` deleted |
| #5366 (PR B + C) | MERGED 18:09:48 UTC |
| #5376 (PR D) | MERGED 18:09:46 UTC; head `b63c55c89` (incl. merge of develop resolving the grouping conflict) |
| #5377 (OTel core fix, by another author) | MERGED 16:58:33 UTC; verified on a clean `npm ci` of develop: one `@opentelemetry/core` 3.1.1, `cleanSimpleAttributes` is a function, `npx jest observability` 3 suites / 30 tests pass, `tsc --noEmit` 0 |
| PR D gates (on `ad73e68f8`, before the develop merge) | Servers: build 0 TS errors, format clean, api-drift 982/982, `npm run test` 641 suites, 10102 pass, 5 skipped. Clients: typecheck 0, i18n:audit:strict 0 gaps, format clean, vitest 1008 files, 11020 pass. Integration on scratch DB `verifywise_it_rp_tenant`: 10 suites, 94 pass. Semgrep 1.178.0 vs origin/develop: exit 0 |
| After the develop merge `b63c55c89` | Clients typecheck 0, format clean, i18n 0 gaps, vitest (RiskManagement, Table, RiskVisualization, application) 332 files / 4134 pass, Servers build 0 errors. Full suites only in CI |
| Test server | Last test image build 15:27 UTC on `b2772b1e3` (before #5377). Last deploy Semaphore task 107, 15:38 UTC, success. So the 18:09 merges and #5377 are NOT on test yet. Login 500 fix not confirmed live (our requests get nginx 403). User is checking the test machine |
| Running agents / background tasks | none of ours (ListAgents shows only peer sessions; build watcher stopped) |

## What is done

- #5366 review fixes: `d8e124c60` strict review-date validation + advisor RETURNING POLICY_REVIEW_DATE_SQL + migration comment; `31756f8a9` toReviewDateValue throws ValidationException, offset range check.
- PR D #5376 (R-H7, R-M2, R-M3, R-M4, R-L10): `8af3ba057` shared `Servers/utils/riskLevel.utils.ts` + migration `20261114090307-current-risk-level-spelling.js`; `628b39cf7`; `eae73a76f` server computes levels on save; `ebb384e3c` server readers effective level; `551407f0e` client helper `Clients/src/application/utils/riskLevel.ts`; `eb00fe304` docs + guide (website mirrored); `04cbaf3cb`, `3df7fab55` final-review fixes; `f1106f84d`, `ad73e68f8` /code-review fixes; `b63c55c89` develop merge.
- #5377 reviewed and verified (see table).
- CivicOffice audit prompt written to `~/Desktop/testing.txt` (user has handled it).
- Memory updated: `risks-policies-audit-2026-11-14.md`, MEMORY.md index trimmed to ~17.1 KB.

## What is next

1. Audit PR E: findings R-H3, R-M8, R-M10, R-M11 (+ R-L7) on the audit page. Includes `is_deleted = false` in `Servers/utils/project.utils.ts` calculateProjectRisks and the report collectors (`Servers/services/reporting/dataCollector.ts`, `Servers/utils/reporting.utils.ts`), flagged by /code-review on PR D. New worktree off `origin/develop` with its own `npm ci`.
2. Then PRs F, G, H, I (H includes the advisor policy create that fails with no tags: Sequelize expands `[]` to `ARRAY[]`).
3. Separate PR: advisor `get_project_compliance_progress` and `get_dashboard_overview` fail on every call.
4. At next release: release notes (overdue risk checks up to 12 h later; risk trend chart steps once after deploy; compliance high/very-high counts can rise; levels not backfilled) and a "What's new" entry for the risk and policy fixes.

## Decisions already made (do not relitigate)

- Effective level = current level when set, else inherent; heat map stays inherent and says so; chip tooltip shows inherent (decision 1, accepted).
- One formula: 1×likelihood + 3×severity; 4 "No risk", ≤8 Low, ≤12 Medium, ≤16 High, else Very high. "Very low risk" remains a valid stored value, no formula produces it.
- Current-level enum renamed "Very Low risk" → "Very low risk"; inputs accept both; no "No risk" added to current level (minimal data-model change).
- Severity "Critical" scores 5 (alias of "Catastrophic").
- Server ignores client-sent levels; clearing likelihood/severity writes null; unrecognised labels write nothing.
- No backfill of stored levels; the trend-chart step is documented, not fixed.
- Risk dates at 12:00 UTC (from #5369) and the earlier #5366 decisions stand (see rp-prs-2 handover).
- Standing permission: open PRs without asking once /code-review is addressed, gates + Semgrep pass, branch pushed.

## Traps and hard-won facts

- Stacked PRs: #5376 merged two seconds before #5366; harmless because #5376 contained #5366's commits. Check `git merge-base --is-ancestor` before declaring a stacked PR landed.
- develop moves fast: #5376 went CONFLICTING within an hour (#5375 removed table grouping). Re-check `mergeable` before telling the user a PR is ready.
- `docker-image-test.yml` has only a `schedule` trigger (no `workflow_dispatch`) and GitHub runs it hours late; a merge is not on test until that build AND a Semaphore template 5 deploy run.
- `@opentelemetry/core/package.json` is not exported; read the version with grep on the file, not `require`.
- Auto mode denies `rm -rf` and `git worktree remove` unless the user has just asked for it.
- /code-review findings are unverified: in round 1 all 8 we fixed were real; in round 2 most were design-consistent or pre-existing. Triage, don't apply blindly.
- Subagents left background jobs running after reporting (Task 2 and Task 4 implementers); stop them so test runs don't overlap on the 16 GB Mac.
- Integration runner `run-it.sh` lived in an old session scratchpad (`afec7b0c-...`); it may be gone next session. It sets DB_NAME=verifywise_it_rp_tenant and env from `Servers/.env`, then `npm run test:integration -- --testPathPatterns=<regex>`.

## Open items

- Test server login 500: fix (#5377) verified in code, not yet deployed to test. User is checking. Not blocking code work.
- PR D follow-ups (not blocking, listed in #5376 body): advisor risk edits bypass updateRiskService (no change history); AI-created risks default likelihood/severity; import defaults mitigated likelihood to Rare; stale-link trigger fires only on inherent changes (product call); timeline labels an unassessed risk "very low"; bucket labels/colours defined twice; executive-summary test is tautological.
- Soft-deleted risks still counted in use-case totals and reports: PR E.
- #5140 (LL 144) still open, 8 unverified findings, triage deferred by user.
- Leftover worktree `~/verifywise-audit-rp` (detached at `8be0607fb`) from the audit run; not removed (check for processes before removing).
