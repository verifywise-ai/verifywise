# Handover: risks + policies audit, PR C follow-ups (2026-11-14, late)

Follows `docs/session-handover-2026-11-14-rp-prs.md`. Audit page: https://claude.ai/artifact/DzZtdjgx9dzrGwiuG9Ynqb

## Status

Safe to stop. Next action: wait for #5366 CI (6 checks pending, 0 failed), then the user merges #5366. Separately, the test server (test.verifywise.ai) returns 500 on login and needs someone with SSH to read its backend logs.

## Verified state (2026-11-14 ~13:00 UTC)

| Item | Value |
|---|---|
| Worktree | `~/verifywise-rp-tenant`, branch `merge/policy-save-develop` (local only, no upstream), HEAD `ffe20a8a4` |
| Tree / unpushed | clean; `ffe20a8a4` is pushed as the head of `origin/fix/policy-save-correctness` |
| #5366 (PR B, carries PR C + #5370) | OPEN, MERGEABLE, BLOCKED on CI: 25 SUCCESS, 2 SKIPPED, 6 pending, 0 FAILURE |
| #5365, #5369, #5370, #5371, #5372 | MERGED |
| Gates on the merge commit `ffe20a8a4` | Servers build 0 TS errors; format-check clean; api-drift 982/982; jest `risk|advisor|policy|routes/__tests__` 1688/1688; Clients typecheck 0 errors; integration `riskSave|advisorRiskProjectLink|virtualFolderPermissions|risks-policies-references|riskLinks.sharedProjects` 45/45 |
| Semgrep 1.178.0 | exit 0 on each of #5370, #5371, #5372 (baseline origin/develop or PR B branch) |
| Scratch DB | `verifywise_it_rp_tenant` (integration tests only; runner `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/afec7b0c-5aea-4957-8bd8-cd05c7a0f48b/scratchpad/run-it.sh <regex>`, scratchpad dir may be gone in a new session) |
| Test server | last deploy Semaphore task 104 (08:36 UTC, `581e3d082`, success). None of today's merges are deployed. Login and reset-password return 500 (user report); cause NOT verified, our nginx access is 403 |
| Running processes / agents | none of ours |

## What is done

- PR C third review fixes: #5370 MERGED into `fix/policy-save-correctness` (`bf774d3a2`, `5aa56e622`): approval-error clearing + first MitigationSection component test (5 cases), import date fixes (weekday "T", number cells refused, "2026"/"2026-05" read in UTC).
- Advisor: #5371 MERGED (`14ef4f62b`, `7ea2c56b3`): `agent_link_risk_to_project` → `linkRiskToProjectQuery` → `projects_risks`; `get_project_stats` + `get_compliance_details` fixed and refuse unknown use cases; `createProjectRiskLink` now `ON CONFLICT DO NOTHING`.
- Folders: #5372 MERGED (`f50997869`, `ed28c640b`): create/rename = `file.edit` or `policy.edit`; delete also needs the key for what the folder tree holds; filing = `authorize("file.edit")`; File manager UI matches; guide page mirrored to website.
- #5366 conflict with develop resolved: merge commit `ffe20a8a4` (only conflict: import block in `Servers/utils/risk.utils.ts`, kept both sides).

## What is next

1. When #5366 CI finishes: if green, tell the user it is ready to merge (user merges). If a check fails, compare with develop before blaming PR B (5 riskLinks integration tests fail on base too, see traps).
2. Test server 500: someone with SSH runs in the deploy dir `docker compose ps`, `docker compose logs backend --tail 200`, `df -h`. Optional, user approval needed: Semaphore project 1, template 5 "Update VerifyWise (Test) — Scheduled hourly" recreates containers (only redeploys image tag `test`; today's merges need a new "Build Testing Images" run first).
3. After #5366 merges and deploys, migration `20261114120000-risk-dates-utc-noon` runs on every DB. Release notes must say overdue checks fire up to 12 h later.
4. What's new entry for the risk/policy fixes at the next release.
5. Audit PRs D–I not started (see audit page).

## Decisions already made (do not relitigate)

- Risk dates are stored at 12:00 UTC; the migration skips values already at exactly 12:00 UTC (idempotent), so New Zealand winter (UTC+12) picks stay a day early. Documented in #5369; a test pins it. Two reviews flagged it; it stays.
- Re-picking a server-rejected approver does not bring the old server error back (normal field-edit behaviour).
- Number cells in risk import date columns are refused by validation (an Excel serial or typed year would become a 1970 date).
- Advisor link checks the use case is in the organization only, matching the console risk save (`risk.utils.ts` create/update); no per-user use-case visibility check.
- Folder keys: `file.edit` + `policy.edit` (both Editor tier), not `fileManager.contribute` (would add Reviewer). Pure super admin stays refused on `/api/virtual-folders` (old role list excluded it) although `policyFolder.ctrl.ts` admits one.
- File manager "Edit metadata" keeps its role-name gate because its server route checks role names.
- Advisor `get_project_compliance_progress` and `get_dashboard_overview` left broken on purpose (separate PR; needs per-framework progress rework).

## Traps and hard-won facts

- `/code-review` can hard-reset the worktree it reviews: never run it while tests run there.
- `git reset --hard` is blocked by the auto-mode classifier. Use a fresh local branch from `origin/...` instead.
- #5369 was merged into `fix/policy-save-correctness`, NOT develop. Stacked PRs merge into their base branch; only #5366 lands B + C + #5370 in develop.
- Integration tests that insert custom roles by SQL must call `invalidateRoleMapCache()` and `invalidateRolePermissionsCache()`: `cleanupDatabase` restarts id sequences, so a later test's role reuses an earlier role's cache key, and the role-name map is cached too.
- Advisor `get_project_stats` referenced `vendors.is_deleted`, `model_inventories.is_deleted` and `tasks.project_id`, none of which exist. Tasks reach a use case only through `task_entity_links` on framework requirements (`taskLinkReachesProjectSql`, which binds `:organizationId`).
- Pre-existing integration failures on base, not ours: riskLinks.debugSweep (2 role-matrix), riskLinks.vendorRelated, riskLinks.recomputeEngine, riskLinks.dismissals (SuperAdmin 403). "Vendors API" fails only in combined runs; alone 5/5.
- "Build Testing Images" is an hourly cron that GitHub runs hours late (recent runs: 04:38, 12:46, 20:13, 01:10, 08:27 UTC), so merges are not on test quickly.
- test.verifywise.ai nginx returns 403 to our requests; there is no Semaphore log template.

## Open items

- Test server login/reset-password 500: cause unverified. Not blocking code work; blocks testing on test.verifywise.ai.
- #5366 CI pending (6 checks). Blocking its merge.
- Advisor `get_project_compliance_progress` (missing `controls` table, `assessments` count without org filter) and `get_dashboard_overview` (no user/role passed): fail on every call. Not blocking.
- Handover items from the earlier doc: review-date repair cannot fix UTC+13/+14 picks. Not blocking.
- Worktree `~/verifywise-rp-tenant` is on throwaway local branch `merge/policy-save-develop`; delete it once #5366 merges.
