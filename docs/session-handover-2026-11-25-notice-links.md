# Handover 2026-11-25 — approval notice links (#5547) and the bell a11y failure

## Status
Safe to stop. Nothing is running and nothing is unpushed. Next action: wait for the user's yes on the bell fix plan (What is next, step 1). The plan was proposed and not yet approved.

## Verified state (checked at handover time)
| Item | State |
|---|---|
| Main checkout `~/verifywise` | develop at 86cb375b94, 10 behind origin/develop (not pulled). Tracked changes: only `.claude/scheduled_tasks.lock` and `.claude/settings.json`, not from this work. |
| Branch `fix/approval-notice-links` | head 592272d981, 0 unpushed. Worktree removed. |
| PR #5547 | OPEN, MERGEABLE. Checks: 18 pass, 1 skipping, 1 fail (Playwright E2E shard 5/5, run 45646677657: Policies a11y `label-content-name-mismatch` on NotificationBell). Not caused by the PR; see below. |
| Gates on 592272d981 (run locally before push) | Servers build OK, format-check clean; Jest 25 related suites, 497 tests pass; Semgrep 1.178.0 `--baseline-commit origin/develop`: 0 findings, 125 rules on 14 files. Full Servers unit suite NOT run. Clients gates not run (no Clients change). |
| Website `~/website/verifywise` | main == github/main (0 0); guide sync 0fe3899b pushed by the user (remote is `github`, not `origin`). |
| Local services (old develop 86cb375b94) | 3000 → 404 (up), 5173 → 200, 8000 → 200, 8100 → 404 on `/`. Started by an earlier session's /run-verifywise. |
| Dev DB (org 1) | Baseline: test use case 58 deleted, 0 "ZZ%" projects, workflow 3 `auto_approve_max_risk` back to NULL. Approval requests 3 (Rejected) and 4 (Withdrawn) left as history for deleted use case 58. |
| Subagents / background tasks | None running (ListAgents shows only other sessions: mp-74, civicdesk-f9). |

## What is done
- Browser test of #5539/#5542 on develop 86cb375b94: attach label, rejection link and resubmit (Pending even with auto-approve on) all pass.
- Website user-guide sync: 0fe3899b (14 files), pushed.
- aae7c54579 fix(approvals): link approval notices to the right item (`Servers/utils/approvalLinks.utils.ts`, notifiers never store request id as entity_id).
- 592272d981 fix(approvals): address review (file/other types in notifyApprovalComplete, docs table, stale notifyRequesterApproved docs).
- PR #5547 opened against develop (user approved: "yes, open against develop").
- Memory: `feedback_ci_unrelated_failure_root_cause.md` added and indexed.

## What is next
1. On the user's yes, new branch `fix/notification-bell-a11y` off origin/develop, in its own worktree with its own `npm ci`:
   - `Clients/src/presentation/components/NotificationBell/index.tsx:336-361`: render no Badge when `unreadCount === 0`; compute `badgeText = unreadCount > 99 ? "99+" : String(unreadCount)` once and use it as badge content and in `aria-label` (`Notifications, ${badgeText} unread`).
   - Vitest: label contains the badge text at 0, 14, 120.
   - E2E a11y test that routes `**/api/notifications/summary` to unread 0, 14, 120 and scans the header (see `Clients/e2e/helpers/axe.ts`, `Clients/e2e/policies.spec.ts`).
   - Gates: Clients `npm run typecheck && npm run i18n:audit:strict && npm run format-check`, `npx vitest run`, Semgrep, /code-review. Ask before opening the PR.
2. After the bell fix merges: `gh run rerun 45646677657 --failed` (or update #5547's branch) so #5547 goes green.

## Decisions already made — do not relitigate
- #5547 scope covers every approval notifier with the request-id-as-entity bug, not only step progress; the user approved the fix and the PR.
- Notices link the item when it has a page (use case → `/project-view?projectId=`, policy → editor), otherwise `/approval-workflows?request=:id` (the Home queue link; the modal finds the request in either tab).
- Fully approved model/risk/vendor keep their list-page links (documented in approvals.md, not changed).
- `notifyRequesterApproved` deleted (no callers).
- The bell fix goes in a separate frontend PR, not in #5547.

## Traps and hard-won facts
- The E2E failure is an old bell bug exposed by timing: axe fails at unread 0 (hidden MUI Badge still renders "0", `transform: scale(0)`) and at >99 (badge "99+", label "120"). CI user has 14 unread, so the scan passes only if `/api/notifications/summary` returns first. Reproducer: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/333e6016-af35-4bd1-94eb-07f80c3f15e8/scratchpad/bell-axe.js` (`PATCH_FIX=1` shows the proposed fix passing; scratchpad may be cleared).
- `aria-hidden` on the badge does NOT clear `label-content-name-mismatch`; tested.
- PR CI tests `refs/pull/N/merge`; the checkout step prints which develop sha it merged with. #5547 merged with 86cb375b94, the same sha develop passed E2E on.
- `gh run view --log` is empty while the run is in progress; use `gh api repos/verifywise-ai/verifywise/actions/jobs/<id>/logs`.
- Test mocks of `inAppNotification.service` replace the whole module; pure helpers belong in `utils/` (hence `approvalLinks.utils.ts`).
- Removing the PR worktree needs `--force` (untracked node_modules from `npm ci`).
- Pushing the website repo deploys production; the auto-mode classifier blocked it, and the user pushes it.

## Open items
- Not blocking #5547 code, blocking its green CI: the bell a11y bug (What is next, step 1).
- Not blocking, older behaviour: `FRONTEND_URL` unset → emails from `notification.service.ts` use `https://app.ai`, the controller uses `http://localhost:3000` (the backend port). Noted in the PR body.
- Not blocking: #5547 not browser-tested (the new in-app action_urls on multi-step workflows, file approvals).
- Not blocking: main checkout 10 commits behind origin/develop.
