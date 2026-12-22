# Session handover: 2026-11-09 night, guard follow-up PR #5296

Supersedes `docs/session-handover-2026-11-09-evening-raci-guard.md`, except its Traps. For pre-release steps, `docs/session-handover-2026-11-09-guard-pr-ll144-merge.md` still applies. Grid Dynamics roadmap text is in `docs/session-handover-2026-11-09-pm-policy-5259-5255.md`.

**Status:** Safe to stop. Next action: the user said "merged", but **#5296 is still OPEN on GitHub**. Confirm with the user and merge it (their call).

## Verified state

Checked at the end of this session.

| Item | Value |
|---|---|
| `origin/develop` | `6bc8a0772` (#5297 merged 2026-11-09 20:00 UTC) |
| PR #5296, `fix/project-access-guard-followup` | **OPEN**, `mergedAt` null, MERGEABLE, CLEAN, no reviews. Head `6dca2d1f8`. `6dca2d1f8` is NOT an ancestor of `origin/develop` |
| #5296 CI at `6dca2d1f8` | 22 success, 1 skipped, 0 failed |
| Dry-run merge of `6dca2d1f8` into current develop | No conflicts (`git merge-tree` wrote a tree). Develop moved after CI ran (#5295, #5297 are not in this CI run if the branch predates them) |
| Worktree `~/verifywise-project-access` | HEAD `6dca2d1f8`, tree clean, 0 unpushed |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`, stale for LL144. Only `.claude/scheduled_tasks.lock` and `.claude/settings.json` modified, plus untracked docs |
| Ports 3000, 5173, 8000, 8100 | 0 listeners |
| Dev database `verifywise` | Never connected to by this session's tests. Integration ran on `verifywise_it_projaccess` only |
| Subagents and background tasks from this session | None running. `/code-review` agent finished |
| Peer session `verifywise-18` | Busy, 2h old, work unknown. Another terminal owns #5260 |
| Disk | 8.1 GB free (99% used) |

Gates on the fix, run locally before the push (exit 0 unless stated):

| Gate | Result |
|---|---|
| Servers build | Pass |
| Servers format-check | Pass |
| `generate:swagger`, `generate:endpoints`, `check:api-drift` | 918/918, no diff |
| Servers unit (`NODE_OPTIONS=--max-old-space-size=8192`) | 577 suites, 9069 passed, 5 skipped, 0 failed |
| `projectAccessGuard` integration | 1 suite, 167 passed. This is the final re-run |
| `projectAccessGuard\|raci\|tenant-isolation` integration | 46 suites, 425 passed, 6 failed. All 6 were the fixture bug (Traps); the other 45 suites passed and only the test fixture changed after |
| Semgrep 1.178.0, CI rulesets, baseline `origin/develop` | 0 findings, 16 files |
| `/code-review low fix/project-access-guard-followup` | `(none)` |

**Not verified:** no browser check of this change. Row-level-security variant not run locally; CI's matrix covers it. Clients gates not run locally (no Clients diff).

## What is done

- `84e5f6b1a` develop merged into the guard branch; conflict in `taskEntityLink.utils.ts` resolved.
- `6dca2d1f8` link-time access check on all three task link writers, approvers in the read rule, `GET /api/projects/:id` guarded, one shared `taskLinkReachesProjectSql` for RACI and the read rule, 12 new integration cases plus the route in `GUARDED_ROUTES`, `docs/technical/domains/use-cases.md` updated.
- #5296 opened (user approved).

## What is next

1. Tell the user #5296 is still open: `gh pr view 5296 --repo verifywise-ai/verifywise --json state,mergedAt`. They may have merged #5297 and meant this one. Merging is theirs.
2. After it merges, clean up, checking for running processes before removing any worktree: `~/verifywise-project-access`, `~/verifywise-policy-pdf`, `~/verifywise-usecase-aiapp`, `~/verifywise-raci`, and databases `verifywise_it_projaccess`, `verifywise_it_aiapplink`, `verifywise_it_raci`. Disk is at 8.1 GB, so this matters. `~/verifywise-external-owner` node_modules resolve into `~/verifywise-syslog`; check before removing either.
3. Before release: steps 6 and 7 of `docs/session-handover-2026-11-09-guard-pr-ll144-merge.md`, plus the "Before release" row below.

## Decisions already made (do not relitigate)

- Self-grant fix: require use case access at link time, not "count only tasks whose creator has access" (user took the recommendation).
- `GET /api/projects/:id`: guarded, approvers added to the read rule (user took the recommendation).
- Task assignees stay read-only, so an assignee with `useCase.edit` cannot delete the use case (user confirmed).
- Approvers come from `projects.approval_workflow_id` on an active workflow, the same definition RACI uses, not from `approval_requests`. Only someone with write access to the use case can set that field. Not checked whether `approval_requests` can be created for another use case; this rule does not depend on it.
- Task create and update silently skip a refused link, matching that helper's existing "never rejects" contract. Only the endpoint answers 403.
- #5260 and #5258 belong to other terminals. Do not start them here (user).
- RACI task link meaning stays as built: only framework-control tasks give R (user).
- CSV guard exempts a lone `-`; `+1 555 0100` keeps the quote (user).
- LL144 findings and product or legal calls: deferred by the user. Do not raise unprompted.

## Traps and hard-won facts

- **`createTestTask` with no `creator_id` makes any route using `getTaskByIdQuery` answer 500** (`Cannot read properties of undefined (reading 'full_name')`, `Servers/utils/task.utils.ts:456`). It cost one 12-minute integration run. Pass `creator_id`.
- **The background exit code of `cmd | tail` is `tail`'s.** Read the totals. The scratch integration script uses `PIPESTATUS`.
- The evening handover listed `POST /tasks/:id/entities` as the only link writer. `persistTaskEntityLinks` (task create and update) is a second one.
- Tasks are visible only to their creator, assignees and Admins, and anyone who can see one can replace its assignees (`updateTaskByIdQuery`).
- `git merge-file -p --ours` plus `update-index --cacheinfo` lets a merge commit hold only the resolution while the working tree keeps later edits.
- Integration recipe: memory `local-integration-tests-scratch-db.md`. CI's env is at `.github/workflows/backend-checks.yml:174-182`.
- The user's word can be ahead of GitHub or refer to another PR: always check before calling something merged.

## Open items

| Item | Blocking? |
|---|---|
| #5296 not merged, so the guard and the self-grant fix are not in develop | Blocks release of this work |
| An existing assignee can add others to a linked task, giving them read access | Not blocking; listed in the PR |
| A creator of a linked task who left the use case can still assign themselves | Not blocking; listed in the PR |
| Links created before this change still count | Not blocking; listed in the PR |
| `verifywise_app` role password may hold the CI value (migrations with `DB_APP_PASSWORD`). User told at the end of this session | Not blocking |
| Existing 500s for everyone, seen in this session's test log: `calculateVendorRisks` (`column "project_id"`), `compliance/progress` and `complainces` (`controlcategories`), `assessment/progress` (`topics`), `start-cycle` (`pm.id`) | Not blocking; existing bugs |
| `GET /api/ce-marking/:projectId` creates a record and has no use case guard | Not blocking |
| ExportMenu labels "Print" and "Export to PDF/CSV/XLSX" stay English in de | Not blocking |
| RACI not checked in fr or es, or on a rejected use case; editable on a pending use case | Not blocking; product call if wanted |
| `agent_create_policy`, `agent_update_policy` store unsanitized HTML | Not blocking; separate fix |
| RLS: explicit `sequelize.transaction()` calls bypass scoping, including #5293, RACI and `taskEntityLink.ctrl.ts` | Blocks turning enforcement on only |
| Grid Dynamics questions: #5240 prerequisite, moving urgent alerts, PR #5208 closed unmerged | Awaiting user |
| LL144 decisions and eight findings | Deferred by user; blocks shipping LL144 |
| Before release: inline policy PDF fix on a live deployment; stance PDF, Edit layout modal, external owner form and email checks; one real #5258 owner email | Before release |
