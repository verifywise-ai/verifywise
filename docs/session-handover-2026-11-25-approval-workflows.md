# Handover 2026-11-25 — use case approval workflows (#5539, #5542)

## Status
Safe to stop: both PRs are merged, nothing is unpushed and no worktree is left. Next action: pull `develop` into the main checkout, then browser-test reject → resubmit (see What is next).

## Verified state (checked at handover time)
| Item | State |
|---|---|
| #5539 `feat/use-case-attach-approval-workflow` | MERGED 2026-11-25T14:25:02Z, merge 766ecab7c4, head d401462c31 (in origin/develop) |
| #5542 `feat/use-case-resubmit-approval` | MERGED 2026-11-25T14:34:46Z, merge 86cb375b94, head b502653255 (in origin/develop) |
| origin/develop tip | 86cb375b94 |
| Main checkout `~/verifywise` | on develop at fd912ffeb2 (BEHIND origin/develop, not pulled); tracked changes only `.claude/scheduled_tasks.lock`, `.claude/settings.json` (not from this work) |
| Worktrees `~/verifywise-attach-workflow`, `~/verifywise-resubmit` | removed |
| Gates on final #5542 branch (run by me before push) | Semgrep 1.178.0 baseline origin/develop: 0 findings (127 rules, 44 files). Clients typecheck OK, format-check clean, i18n:audit:strict de/fr/es 6850/6850, 0 gaps. Servers build OK, format-check clean, check:api-drift 1029/1029. Jest: 4 suites, 106 tests pass. Vitest: 5 files, 65 tests pass. |
| CI on the PRs | not inspected after merge |
| Local services (started by this session via /run-verifywise, old develop fd912ffeb2) | 3000 → 404 (up), 5173 → 200, 8000 → 200, 8100 → 404 on `/` (`/health` was 200 earlier). They run as this session's background tasks and are expected to stop when the session ends: restart with /run-verifywise. |
| Dev DB (Acme Dev, org 1) | test use case removed (0 "ZZ test" projects). Workflows in org 1: 1 "UCM audit workflow" (inactive), 3 "Use case" (active, created by the user or another session, not by me), 4 "ZZ test workflow" (inactive: my archived test leftover, soft-deleted and hidden in the UI) |
| Website repo `~/website/verifywise` | uncommitted: `content/user-guide/content/ai-governance/use-cases.ts`, `approval-workflows.ts` (from this work), plus `incident-management.ts`, `intake-forms.ts`, `task-management.ts` (earlier sessions) |

## What is done
- #5539: attach, change or clear a use case's approval workflow from the Overview lifecycle panel; new `GET /api/v1/projects/:id/approval-workflow`; "Create workflow" in place from the use case form and dialog; review fixes (nested-form Enter, stale lists, refused-save errors shown inline once).
- #5542: `POST /api/v1/projects/:id/resubmit-approval` for rejected use cases (useCase.edit plus write access, row lock, never auto-approves); "Resubmit for approval" in the Overview; rejection notice links to the use case; non-use-case rejection notices no longer carry `entity_type: use_case` with the request id.
- Guides (`shared/user-guide-content/.../ai-governance/use-cases.ts`, `approval-workflows.ts`) updated in the PRs and copied to the website repo (website copy keeps its own first import line).

## What is next
1. `cd ~/verifywise && git pull` on develop, then the post-pull steps: `npm install` in Servers, `alembic upgrade head` in EvalServer/src and AIGateway/src. Restart with /run-verifywise. Don't do this while the user is demoing.
2. Browser test in Acme Dev with a second user as approver:
   - attach a workflow from the Overview; check the label shows the workflow title (never verified against a real backend);
   - reject the request, then confirm the rejection email/notification opens the use case;
   - click **Resubmit for approval**; the use case should be In review and the request Pending, even if the workflow has an auto-approve level.
3. Commit the website guide copies when the user wants to (never commit the website repo unasked).

## Decisions already made — do not relitigate
- The workflow picker lives on the Overview lifecycle panel, not in use case Settings; the sidebar entry is not moved.
- The attached workflow is read through a new v1 endpoint. `ProjectModel.toJSON` stays unchanged because legacy `/api/*` is frozen (ADR 0001).
- Resubmit never auto-approves (security review): a person rejected it, so people review it again. Create and attach keep auto-approval.
- Resubmit is allowed for useCase.edit plus write access; changing the workflow while pending or rejected stays approvalWorkflow.admin only.
- The user approved opening both PRs ("yes", "yes").

## Traps and hard-won facts
- No project API response includes `approval_workflow_id` (`toJSON` lists fields explicitly). Mocked unit tests passed while the real UI always showed "None". Only the browser test caught it.
- Port 5174 belongs to another worktree's Vite (`verifywise-control-heights`). `lsof -ti:5174` showed nothing, Vite fell back to 5175, and my first browser runs silently tested someone else's build. Check Vite's "Local:" line.
- A branch frontend newer than the running backend gets blocked by CORS (`X-Client-Date` header not allowed). Fix: run Vite with `VITE_APP_API_BASE_URL=http://localhost:<vite port>` so requests go through Vite's `/api` proxy.
- Don't run a second backend from a branch against the shared dev DB: `npm start` runs migrations, and the API process calls `addAllJobs` on the shared Redis.
- The Playwright MCP browser can be locked by another session. Use a scratch node script with `Clients/node_modules/playwright` instead. MUI selects: click the sibling `[role=combobox]`, not the hidden `#id` input.
- Subagents ran only Clients format-check unless told otherwise. Servers format-check failed once (fixed in 2d5590034e). Always run both.
- `gh pr edit` fails on this repo; use `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/N -F body=@file`.

## Open items
- Not blocking: no browser test of the merged code (label from the new endpoint, resubmit flow, rejection link). See What is next, step 2.
- Not blocking: the Resubmit button's UI gate uses role names (Admin/SuperAdmin), copying the server's sees-all rule; there is no permission key for it. Group-only writers don't see the button although the server allows them.
- Not blocking, pre-existing: the ProjectForm edit path (organization-wide use case) always sends `approval_workflow_id: null`, so it would clear a workflow attached through the API. Not reachable from the UI.
- Not blocking: if logging throws after commit, the resubmit endpoint answers 500 although the request was opened.
- Not blocking, pre-existing (from the review): the workflow modal resets on re-render was fixed in #5539; no other known regressions.
- Not blocking: my archived test workflow 4 ("ZZ test workflow") is still in the DB as inactive.
