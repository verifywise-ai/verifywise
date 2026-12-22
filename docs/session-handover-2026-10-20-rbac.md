# Session handover — 2026-10-20 (customer feedback sheet, RBAC server enforcement)

**Status:** Safe to stop. PR #5055 is merged and nothing is uncommitted or unpushed. Next action: ask the user which follow-up to take (see "What is next"). First ask whether to remove the `../verifywise-role-matrix` worktree.

## Verified state (checked at stop)

| Item | Value |
|---|---|
| `origin/develop` | `97e29ab01` (Merge #5053). Contains #5055 (merge `88bf65c2d`, merged 2026-10-20T18:03:18Z) |
| PR #5055 CI | 28/28 pass |
| `../verifywise-role-matrix` | `fix/role-permissions-docs` @ `d7d34e2f1`, clean, 0 unpushed, merged |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` `78ed2e1ec`, 0 unpushed. Only `.claude/scheduled_tasks.lock` and `.claude/settings.json` are modified; these are not from this session, so I left them alone |
| Local gates on `d7d34e2f1` | Servers `tsc` clean. Related jest suites (policy.ctrl + coreWriteRoutes + rolePermissions.config) 101 passed. Client typecheck clean. i18n strict 0 gaps (DE/FR/ES 6472/6472). vitest on touched areas: 79 files, 497 passed, 4 skipped. format-check clean in both packages. Semgrep 1.178.0 against the develop baseline: 0 findings |
| Full backend suite | Run once, mid-change: 479/480 suites. The 4 failures were in `policy.ctrl.test.ts` before its mock was added, and that file passes now. **The full suite was not re-run on `d7d34e2f1`**; CI covered it |
| Processes | 3000 → 404 (alive), 5173 → 200, 8000 `/health` 200, 8100 `/health` 200. Per memory, services run from `../verifywise-evals-guide` |
| Dev DB | Not mutated. Only an `EXPLAIN` on the migration SQL was run, against the dev DB, which has 0 custom roles. **Migration `20261020200000` has not been run locally** |

## What is done

- `~/Desktop/verifywise-feedback-status.xlsx`: the customer's 13 questions with status, 2.6.1/2.6.2 version and outcome. It has an "Engineering notes" sheet and no PR or issue numbers (user asked). Builder: `<scratchpad>/build_feedback_xlsx.py`; the scratchpad is session-specific, so rebuild from this doc if it is gone.
- `~/Desktop/verifywise-permissions-matrix.xlsx` has three sheets: the customer matrix (24 features × 4 roles), the permission catalog (51 keys), and "Routes without permission" (232 write routes, 169 "To review").
- `c363cc1a0`: server `authorize()` on core writes. Adds the keys `useCase.edit`, `vendor.edit`, `model.edit`, `training.edit` and `training.admin`. Client view-only gating (`ReadOnlyFieldset`). User guide `shared/user-guide-content/content/settings/role-configuration.ts` and `docs/technical/architecture/authentication.md` updated.
- `90c69e98f`: a policy author can't decide their own review.
- `d7d34e2f1`: fixes from the review:
  - custom-role backfill migration `Servers/database/migrations/20261020200000-grant-core-write-permissions-to-custom-roles.js`
  - quantitative risk writes need `risks.edit`
  - policy review requires `pending_review` (new locale string in en/de/fr)
  - `ReadOnlyFieldset` passes children through when editable and uses `inert` when read-only
- The user guide article is mirrored to `~/website/verifywise/content/user-guide/content/settings/role-configuration.ts`. Nothing was committed in the website repo, per the rule.
- Removed the `../verifywise-evals-creds` worktree and branch `fix/evals-per-run-credentials`, which was already merged.

## What is next (user has not chosen)

1. Ask: remove `../verifywise-role-matrix` and its local branch? Run `git worktree remove ../verifywise-role-matrix && git branch -D fix/role-permissions-docs`, after confirming with `git merge-base --is-ancestor fix/role-permissions-docs origin/develop`.
2. **Approval "Approve does nothing" UX fix**, from the customer's video `~/Downloads/Screen Recording 2026-10-20 at 14.30.50.mov`. It was offered and not started. Do it on a new branch off develop, in a worktree.
   - `Clients/src/presentation/components/Modals/RequestorApprovalModal/index.tsx:269`: a successful approve only calls `logEngine`, so the user sees no feedback. Add a success message such as "Approved; waiting for N more approvers".
   - `Servers/utils/approvalRequest.utils.ts:433-436`: the "Pending my approval" query doesn't exclude requests the user already voted on. Add `AND arsa.approval_result = 'Pending'`, after checking what the enum value is called.
   - Show each approver's status on the step.
3. Remaining RBAC gaps. Each is a product call; ask before doing any of them.
   - 169 "To review" write routes in the matrix's third sheet, for example frameworks/EU/ISO/NIST controls, assessments, evidence hub, PMM, custom field values and incidents.
   - AI Advisor "info"-level tools run immediately for any role: `agent_assign_risk_owner`, `agent_assign_training_to_user`, `agent_add_member_to_use_case`, `agent_assign_task`, `agent_set_task_priority` and `agent_restore_task` (`Servers/advisor/approval/rules.ts:19`).
   - The Reports page "Generate" button probably shows for Editors, but `/reporting/v2/generate-report` is `reporting.admin` (Admin only). This is unverified in the UI.
   - Use case team members: the UI makes the field read-only for non-Admins, but `PATCH /projects/:id` with `useCase.edit` lets an Editor change members through the API.
4. Customer sheet: tell the customer the matrix applies from the release after 2.6.2. On 2.6.2, any role can still edit policies, models and training in the UI.

## Decisions already made — do not relitigate

- **Enforce on the server, with Reviewer and Auditor read-only everywhere**, including policies, model and model-risk edits, and training edits that the UI used to allow (user).
- **Governance OS should not have shipped** (user). Leave it alone in RBAC work. Its task-create path now gets a 403 for Reviewer and Auditor.
- **Policy review = `pending_review` + (Admin, or an assigned reviewer of any role who is not the author).** Reviewers can be any role.
- **Tasks keep their ownership rules**: creator, assignee or Admin for update, archive and restore. Only `POST /tasks` uses `task.edit`.
- **Custom roles are backfilled by heuristic**: any allowed `*.edit` key gives the 7 editor keys, and any `*.admin` key gives `training.admin`. These routes used to be open to every custom role.
- **Evidence `unlink-all` stays on `fileManager.contribute`.** It is the cleanup after a file delete and uses the same permission as the delete.
- **The feedback sheet shows no PR or issue numbers**, only "released in X" (user).
- The client keeps role-name checks (`allowedRoles`), the existing pattern. Permission-based UI for custom roles is out of scope.

## Traps and hard-won facts

- **The client `allowedRoles.<x>.view` lists were dead code** (0 uses), so "Reviewer can't view" was never true. Check that a constant is used before treating it as behaviour.
- **Most write routes have no `authorize()`.** The `ROLE_PERMISSIONS` catalog covers only some modules. My static scan is `<scratchpad>/route_audit.py`, a Python regex over `Servers/routes` and `Servers/extensions`; it can't see controller-level checks.
- **My first theory about the customer's video was wrong.** I guessed a non-approver had clicked Approve, but the user was an assigned approver. The real cause is a step that needs every approver, combined with no feedback.
- **`npm run format-check | tail -1 && git commit` committed despite a failure**, because the pipe hid the exit code. Run the gate on its own line.
- **`roleHasPermission` hits the DB** (`getRoleByName`), so controller tests must mock `../../utils/rolePermissions.utils`.
- **The full backend jest run takes about 9.5 min.** A jest pattern that matches `tests/integration` wipes the dev DB; always pass `--testPathIgnorePatterns=/tests/integration/`.
- `/code-review` at medium on #5055 was right on 6 of 10 findings. The other 4 were design choices, kept with the reasons above.
- The UI subagent's `ReadOnlyFieldset` first wrapped content for every role, which clipped the policy sidebar layout for Admins. It is fixed now: the wrapper only applies when read-only.

## Open items

- **Not blocking:** follow-ups 2–3 above.
- **Unverified:** the new read-only behaviour was not exercised in a browser or through live API calls as Auditor or Reviewer. The migration has not run against a DB that has custom roles. The full backend suite was not re-run locally on the final commit (CI passed).
- **Not blocking:** the humanizer pass was not run on the new user-guide text or the spreadsheet copy.
- Ask before cleanup: `../verifywise-role-matrix`, plus the many older worktrees listed by `git worktree list` (not inspected this session).
