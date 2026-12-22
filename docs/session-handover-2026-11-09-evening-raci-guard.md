# Session handover: 2026-11-09 evening, RACI merged, guard follow-up

Supersedes `docs/session-handover-2026-11-09-pm-policy-5259-5255.md`, except its Grid Dynamics roadmap text and its Traps. For the guard scope and pre-release steps, `docs/session-handover-2026-11-09-guard-pr-ll144-merge.md` still applies.

**Status:** Safe to stop. Next action: answer the user's open question, "what's next, how about #5260?". #5260 has not been read (the user stopped that `gh issue view`).

## Verified state

Checked at the end of this session unless the row says otherwise.

| Item | Value |
|---|---|
| `origin/develop` | `a0cf66f31` (#5294 merged 21:26 +03:00) |
| #5292 policy PDF, #5293 AI app links, #5294 RACI | All merged, seen in `origin/develop` first-parent log (`89c8878d6`, `de79c0c23`, `a0cf66f31`) |
| `fix/project-access-guard-followup`, worktree `~/verifywise-project-access` | HEAD `cbfe872df`, tree clean, **never pushed, no PR**, 7 behind / 1 ahead of develop |
| Merge dry run of that branch into develop | **Conflict** in `Servers/utils/taskEntityLink.utils.ts` only |
| Guard: `npm run build` | Exit 0 (re-run here) |
| Guard: `npm run test` with `NODE_OPTIONS=--max-old-space-size=8192` | 576 suites, 9035 passed, 5 skipped, 0 failed (re-run here, before any merge of develop) |
| Guard: format-check, `i18n:audit:strict`, generate swagger and endpoints, `check:api-drift` 916/916 | Exit 0, subagent report, not re-run |
| Guard: integration on `verifywise_it_projaccess` (tenant-isolation + `projectAccessGuard`) | 44 suites, 366 passed, 0 failed, subagent report, not re-run |
| Guard: not run | `/code-review`, Semgrep, RLS-on tenant suite, Clients gates (no Clients diff), any browser check |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`, stale for LL144. Only `.claude/scheduled_tasks.lock` and `.claude/settings.json` modified, plus untracked docs |
| Ports 3000, 5173, 8000, 8100 | 0 listeners |
| Dev database `verifywise` | Not written to. Browser checks used a copy, `verifywise_raci_browser`, now dropped |
| Subagents from this session | None running; guard agent completed |
| Peer session `verifywise-project-access-a5` | Started just before this handover, busy, apparently on the guard worktree. Not started by this session. Tree still clean when last checked. **Check before editing there** |
| Peer session `verifywise-18` | Busy. Probably the #5258 build: `~/verifywise-ai-apps-bulk`, `feature/ai-apps-bulk-5258`, large uncommitted diff, 7 behind develop |
| Disk | 13 GB free (last checked before the guard agent finished) |

RACI at `93785d415` before merge: PR CI 30 passed, 2 skipped, 0 failed. Final `/code-review low` printed `(none)`. Locally after merging develop: Servers build, format, i18n, drift 918/918, 577 suites 9059 passed, Clients typecheck, format, i18n 0 gaps, ProjectView Vitest 36 files 316 tests. Frontend `build` was not run locally (CI covered it). RACI integration was not re-run locally after the merge.

## What is done

- `f3bcda8d0` RACI shows an error when a role change fails, on the page or inside the modal.
- `689b67ff0` RACI keeps the matrix and open modal when a background refetch fails.
- `be867bcde` develop merged into RACI (locales and route kept both sides; swagger and endpoints regenerated).
- `93785d415` CSV guard leaves a lone `-` unquoted.
- PR #5294 opened (user approved) and merged by the user (`a0cf66f31`).
- Browser checks of RACI and #5293, all passed: toggles, clearing a last role, Add person, real failed save then retry, external owner read-only, CSV export content, German session, 900px, pending use case hides "Create AI app", long-title modal, 14 linked chips.
- `cbfe872df` guard follow-up: 11 of 12 routes guarded, GET read rule widened to task assignees. **See the blocking security item below.**

## What is next

1. Answer the user on #5260: `gh issue view 5260 --repo verifywise-ai/verifywise`. The user stopped this call once, then asked for this handover, so ask before picking it up.
2. Guard follow-up, in `~/verifywise-project-access`, after confirming peer `verifywise-project-access-a5` is not working there:
   - Fix the self-granted read access (Open items, first row). The user must choose the approach.
   - Get the user's decision on `GET /api/projects/:id` (approvers) and on the reads-only call.
   - `git merge origin/develop`. Resolve `taskEntityLink.utils.ts`: both sides define `TASK_ENTITY_TABLES`; keep one. Point `TASK_LINK_CONDITIONS` in `Servers/utils/raciData.utils.ts` at the shared SQL helper so there is one definition.
   - Re-run gates, Semgrep, `/code-review low fix/project-access-guard-followup` (not while tests run there), push in the background, then ask "Should I open a PR?".
3. Before release and cleanup: steps 6 and 7 of `docs/session-handover-2026-11-09-guard-pr-ll144-merge.md`. Add `~/verifywise-policy-pdf`, `~/verifywise-usecase-aiapp`, `~/verifywise-raci` (all merged) and databases `verifywise_it_aiapplink`, `verifywise_it_raci` to the cleanup list. Check for running processes before removing any worktree.

## Decisions already made (do not relitigate)

- RACI task link meaning stays as built: only framework-control tasks give R; vendor, model and policy links do not (user).
- CSV guard exempts a lone `-`; `+1 555 0100` keeps the quote because `+` can start a formula (user).
- #5258 belongs to the other terminal. Do not start it here (user).
- LL144 findings and product or legal calls: deferred by the user. Do not raise unprompted.
- Guard direction approved by the user; the PR is **not** approved.
- Guarded framework routes read the id from the query only, where the handlers read it; a body value is ignored and a repeated `projectId` gets 400.
- Assignee access changes `GET` only, so an assignee with `useCase.edit` cannot delete the use case. Made by the subagent, **user has not confirmed**.

## Traps and hard-won facts

- `/run-verifywise` hardcodes the main checkout. To test a worktree, copy env files in, set `DB_NAME` inside the copied `Servers/.env`, and copy the dev DB with `CREATE DATABASE x TEMPLATE verifywise` (191 MB, needs 0 connections to it). `npm run start` skips the BullMQ worker, so copied data cannot send emails. It still enqueues repeatable jobs in the shared Redis.
- `ApprovalRequestStatus` values are capitalised (`Pending`). I seeded `pending` and briefly suspected a #5293 bug. It was my seed.
- At 480px the app shell leaves about 110px for content on every screen. Use about 900px for layout checks.
- Playwright MCP screenshots save to the main checkout root; delete them. They can catch a spinner even when the DOM has loaded; wait and scroll first.
- `generate:swagger` merges into the existing file, so conflict markers break it. In a merge, take develop's copy with `git checkout --theirs`, then regenerate.
- `gh issue`/PR text search for a number matches dependency-bump hashes. Check titles.
- zsh fails on `grep --include=*.ts` as an unmatched glob. Use `git grep`.
- Local Semgrep is 1.156.0, CI pins 1.178.0. CI is the authoritative run.
- The first `/code-review` passes each found one real bug, but the second described a "refocus" refetch while `refetchOnWindowFocus` is false. The bug was real through reconnect and remount; check the mechanism.
- The commit security review found a real design flaw in the subagent's work after all its gates passed.
- `npm run test` needed an 8 GB heap on this branch (`NODE_OPTIONS=--max-old-space-size=8192`).

## Open items

| Item | Blocking? |
|---|---|
| **Self-granted read access.** `taskAssigneeOfProjectSql` (`Servers/utils/taskEntityLink.utils.ts:82`) trusts any task link, and `POST /tasks/:id/entities` (`Servers/routes/task.route.ts:31`) has only `authenticateJWT`; its controller checks only that the entity exists. `POST /tasks` needs `task.edit`. So someone with task edit rights could assign themselves a task, link it to a use case's control and pass the read guard. Read in code, not exercised. Options from the review: require project access when linking to project-scoped entities, or count only tasks whose creator has access to the project | **Blocks the guard PR** |
| `GET /api/projects/:id` left unguarded: approvers are emailed `/project-view?projectId=X` (`Servers/services/inAppNotification.service.ts:730-769`) and need not be members. Options: add approvers to the read rule; point the link at `/approval-workflows`; accept the break | User decision; blocks that one route |
| Guard branch conflicts with develop in `taskEntityLink.utils.ts` | Blocks the guard PR |
| Existing 500s for everyone: `calculateVendorRisks`, `compliance/progress`, `assessment/progress`, `complainces`, `start-cycle` (`pm.id` in `getAssignedStakeholderQuery`). Subagent report, not independently checked. Tests record 500 past the guard, so "member allowed" there only means the guard passed | Not blocking; existing bugs |
| `GET /api/ce-marking/:projectId` creates a record and has no use case guard | Not blocking; out of scope |
| ExportMenu labels "Print" and "Export to PDF/CSV/XLSX" stay English in de sessions; audit does not catch them | Not blocking; existing |
| RACI not checked in fr or es, or on a rejected use case | Not blocking |
| RACI is editable on a pending use case. Nothing in the decisions restricts it | Not blocking; product call if wanted |
| `agent_create_policy`, `agent_update_policy` store unsanitized HTML | Not blocking; separate fix |
| RLS: explicit `sequelize.transaction()` calls bypass scoping, now including #5293 and RACI | Blocks turning enforcement on only |
| `verifywise_app` password may hold the CI value; user not told | Not blocking |
| Grid Dynamics questions: #5240 prerequisite, moving urgent alerts, PR #5208 closed unmerged | Awaiting user |
| LL144 decisions and eight findings | Deferred by user; blocks shipping LL144 |
| Inline policy PDF fix not tested on a live deployment; stance PDF, Edit layout modal, external owner form and email checks | Before release |
