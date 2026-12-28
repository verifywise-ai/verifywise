# Agent approval decisions and sent notifications in the audit trail: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record every approve/deny of an agent action in the sealed Agent Control log, and every notification the app sends in the organization's audit ledger.

**Architecture:** PR 1 (AI Gateway): `decide_approval` inserts an Agent Control log row in the same transaction as the decision, so the existing seals cover it. PR 2 (Servers): one helper appends a `notification` entry to the hash-chained audit ledger, called at the single send point of each channel (in-app insert, email, Slack, Teams), with the organization passed explicitly.

**Tech Stack:** FastAPI + SQLAlchemy `text()` (gateway), Express + Sequelize (Servers), React 19 + MUI (Clients), pytest, Jest, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-agent-approval-and-notification-audit-design.md`

## Global Constraints

- Two PRs. PR 1 = Tasks 1–2 on branch `feat/agent-approval-decision-audit` (rename the current `feat/b4-audit-decisions-notifications`; it already holds the spec and this plan). PR 2 = Tasks 3–6 on `feat/notification-ledger-entries`, branched from `origin/develop` with the spec+plan commit cherry-picked.
- Work only in the worktree `~/verifywise-b4n`. Never touch `~/verifywise` (the demo checkout) or the dev DB. Real-DB checks use a scratch DB (`createdb verifywise_it_b4_audit` etc.).
- Gateway tests: `cd ~/verifywise-b4n/AIGateway && ~/verifywise/AIGateway/venv/bin/python -m pytest tests/<file> -q`. New test files are added to the explicit list in `.github/workflows/aigateway-checks.yml` (next to `tests/test_mcp_audit_export.py`).
- Servers tests: `cd Servers && ./node_modules/.bin/jest --runTestsByPath <file> --maxWorkers=2`. Never `npx jest`. Worktree has no node_modules: `npm ci` in Servers and Clients first (never symlink them).
- Clients tests: `cd Clients && npx vitest run <file>`.
- No notification body, webhook URL, token or Slack access token is ever written to the ledger.
- A ledger write never fails or blocks a send: errors are caught and logged with `logger.error`.
- An approval decision and its log row commit together or not at all.
- UI copy sentence case; new strings get de/fr/es in the module the page loads (`i18n:audit:strict` clean).
- No customer, prospect or competitor names in code, commits, PR text or docs.
- Gates before each PR: Servers `npm run build` + `npm run format-check`; Clients `npm run typecheck`, `npm run build`, `npm run format-check`, `npm run i18n:audit:strict`; gateway CI pytest list; Semgrep 1.178.0 on changed files. Never prettier `shared/` guide files.

## Review Focus

1. Approve/deny of a request that already expired or was decided (UPDATE matches no row) must write no log row and still return 404 as today. → Task 1 test `test_no_row_written_when_request_not_pending`.
2. A notification insert inside a caller's transaction that rolls back must not leave a "sent" ledger entry. → Task 4 test `records only after commit when a transaction is passed`.
3. Ledger turned off for the organization: sends work, nothing recorded, no error. → Task 3 test `does nothing when the ledger is off`.
4. Email send fails (provider error): entry recorded with action `failed`, the original error still propagates to the caller unchanged. → Task 5 test `records failed and rethrows`.
5. Slack/Teams secrets: the recorded description contains the channel name / webhook host only, never `access_token`, the webhook URL or its query string. → Task 4 Slack test and Task 5 Teams test assert the URL/token are absent.

---

## PR 1 — Agent approval decisions (AI Gateway)

### Task 1: `decide_approval` writes a sealed Agent Control log row

**Files:**
- Modify: `AIGateway/src/crud/mcp_approvals.py` (`decide_approval`, ~line 313)
- Modify: `AIGateway/src/crud/mcp_audit.py` (`get_audit_stats` ~165, `get_audit_stats_by_tool` ~199, `get_audit_stats_by_agent` ~228, `get_agent_activity` ~260: decision rows are not tool calls, so these counts exclude them; `crud/mcp_runs.py` already skips them because it requires `agent_run_id`)
- Test: `AIGateway/tests/test_mcp_approval_decision_audit.py` (new; style of `tests/test_mcp_server_approval.py`: fake `get_db` that captures statements and params)
- Modify: `.github/workflows/aigateway-checks.yml` (add the new test file)
- Modify: `docs/technical/domains/agent-control.md` (approvals section: decisions are logged), `AIGateway/CLAUDE.md` (Agent Control log statuses)

**Interfaces:**
- Produces: Agent Control log rows with `result_status` `"approval_approved"` | `"approval_denied"`; `metadata` = `{"approval_id": int, "decided_by": int, "decision_reason": str | None}`. Task 2 labels these two statuses.
- Produces: `DECISION_STATUSES = ("approval_approved", "approval_denied")` in `crud/mcp_audit.py`, used by `decide_approval` and the stats exclusions.

- [ ] **Step 1: Write the failing tests** in the new file:
  - `test_approve_inserts_audit_row_in_same_transaction`: fake session; UPDATE returns a row `{id: 41, organization_id: 1, agent_key_id: 5, tool_id: 9, tool_name: "Bash", arguments: {"command": "ls"}, status: "approved", decided_by: 7, decision_reason: "ok", ...}`. Assert: second statement is `INSERT INTO ai_gateway_mcp_audit_logs`; params `result_status == "approval_approved"`, `agent_key_id == 5`, `tool_name == "Bash"`, `is_error is False`, `json.loads(metadata) == {"approval_id": 41, "decided_by": 7, "decision_reason": "ok"}`; `commit` called exactly once and after both statements.
  - `test_deny_writes_approval_denied`: same with status `"denied"`, reason `None`; `result_status == "approval_denied"`, metadata `decision_reason is None`.
  - `test_no_row_written_when_request_not_pending`: UPDATE returns no row → no INSERT executed, function returns `None`.
  - `test_summary_names_the_decider`: `result_summary` param starts with `"Approved by "` (deny: `"Denied by "`) and contains `": ok"` when a reason is given.
  - `test_stats_exclude_decision_rows`: the SQL captured from each of `get_audit_stats`, `get_audit_stats_by_tool`, `get_audit_stats_by_agent`, `get_agent_activity` filters out `DECISION_STATUSES` (param or literal present in every statement that counts calls).
- [ ] **Step 2: Run** `~/verifywise/AIGateway/venv/bin/python -m pytest tests/test_mcp_approval_decision_audit.py -q` → FAIL (no INSERT).
- [ ] **Step 3: Implement** in `decide_approval(org_id: int, request_id: int, data: dict) -> Optional[dict]`: after the UPDATE, if a row came back, execute the INSERT on the same session before the existing `await db.commit()`. Columns: `organization_id`, `agent_key_id`, `server_id` = `(SELECT server_id FROM ai_gateway_mcp_tools WHERE id = :tool_id AND organization_id = :org_id)` (NULL when no tool), `tool_name`, `arguments` (the row's stored masked copy, `CAST(:arguments AS jsonb)`), `result_status`, `result_summary` = `"Approved by <name>"` / `"Denied by <name>"` + `": <reason>"` when a reason is given, where `<name>` comes from `users` (`trim(coalesce(name,'') || ' ' || coalesce(surname,''))`, fallback `"user <id>"` when empty or no user; the existing join at `crud/mcp_approvals.py:120` reads only `u.name`), `is_error` false, `metadata` as above. Return value unchanged. Then add `AND result_status NOT IN (DECISION_STATUSES)` (bound parameters, not string-built) to the four stats queries.
- [ ] **Step 4: Run** the new test file → PASS; then the full CI pytest list from `aigateway-checks.yml` → all pass (adjust any test that counted audit rows only if it now legitimately sees the extra row; note it in the commit).
- [ ] **Step 5: Real-DB check** on a scratch DB cloned from the existing scratch DB (never the dev DB `verifywise`, never the sequelize CLI): `createdb -T verifywise_it_b4_seals verifywise_it_b4_audit`, then `alembic upgrade head` in `AIGateway/src` with the gateway's DB env pointing at `verifywise_it_b4_audit`. Seed one pending approval request for an existing org, user and agent key. Call `decide_approval` (approve); confirm the audit row exists with the expected columns; seal `agent_control` with settle 0 (as the seal tests do) and run verification (`crud/log_seals.py`): no failure. Then `dropdb verifywise_it_b4_audit`.
- [ ] **Step 6: Docs**: one paragraph in `agent-control.md` approvals section and the status list in `AIGateway/CLAUDE.md`.
- [ ] **Step 7: Commit** `feat(ai-gateway): log approve and deny decisions on agent actions in Agent Control activity`.

### Task 2: Activity page shows the decision statuses

**Files:**
- Modify: `Clients/src/presentation/pages/AIGateway/shared.ts` (`MCP_STATUS_COLORS`/labels near line 37 and 51)
- Modify: `Clients/src/presentation/pages/AIGateway/MCPAuditLog/index.tsx` (status filter options near line 93)
- Modify: `Clients/src/i18n/modules/aiGateway.ts` (de/fr/es)
- Modify: `shared/user-guide-content/content/ai-gateway/mcp-audit.ts` and `mcp-approvals.ts` (statuses; "each decision also appears in Activity")
- Test: existing `MCPAuditLog` page tests (add cases)

**Interfaces:**
- Consumes: statuses `approval_approved`, `approval_denied` from Task 1.

- [ ] **Step 1: Write failing tests**: `formatMcpStatus("approval_approved") === "Approved by reviewer"`, `formatMcpStatus("approval_denied") === "Denied by reviewer"`; the Activity status filter lists both options; a row with `approval_denied` renders "Denied by reviewer".
- [ ] **Step 2: Run** `npx vitest run src/presentation/pages/AIGateway` → FAIL.
- [ ] **Step 3: Implement**: labels in `MCP_STATUS_LABELS`; colours: approved = success tones (`vwPalette.status.success`), denied = error tones (as `denied` uses); filter options; translations.
- [ ] **Step 4: Run** tests → PASS; Clients typecheck, build, format-check, `i18n:audit:strict`.
- [ ] **Step 5: Guide**: edit the two guide files by hand (no prettier).
- [ ] **Step 6: Commit** `feat(ai-gateway): show approve and deny decisions on Agent Control activity`.

---

## PR 2 — Sent notifications in the audit ledger (Servers)

### Task 3: `recordNotificationSent` and the `notification` ledger entry type

**Files:**
- Create: `Servers/utils/notificationAudit.utils.ts`
- Test: `Servers/utils/__tests__/notificationAudit.utils.test.ts`
- Modify: `Servers/utils/auditLedger.utils.ts` (`AuditLedgerEntry.entryType` union adds `"notification"`)
- Modify: `Servers/utils/auditLedgerExport.utils.ts:25` (`LEDGER_ENTRY_TYPES` adds `"notification"`)
- Modify: `Clients/src/application/repository/auditLedger.repository.ts:12`, `Clients/src/presentation/pages/SettingsPage/AuditLedger/index.tsx:68-69,387-388` (filter option "Notification", chip label by type map), Clients i18n module for that page (de/fr/es)
- Test: existing AuditLedger page and ledger controller tests (add cases)
- No change needed: ledger readers (list, export, `advisor/functions/auditLedgerFunctions.ts`, `verifyChain`) select `entry_type` without branching on it; checked 2026-12-17.

**Interfaces:**
- Produces:
  ```ts
  export type NotificationChannel = "in_app" | "email" | "slack" | "teams";
  export interface NotificationAuditContext { organizationId: number; entityType?: string | null; entityId?: number | null; }
  export async function recordNotificationSent(input: NotificationAuditContext & {
    channel: NotificationChannel; recipient: string; subject: string; ok: boolean; error?: string;
  }): Promise<void>;
  ```
  Never throws. Calls `appendToAuditLedger({ organizationId, entryType: "notification", userId: null, eventType: channel, action: ok ? "sent" : "failed", entityType, entityId, description })`.
  Description: `"<Channel label> to <recipient>: <subject>"` with channel labels `In-app notification`, `Email`, `Slack message`, `Teams message`; subject trimmed to 200 chars; when `!ok`, append `" (failed: <error trimmed to 200>)"`.
  Skips (returns) when `organizationId` is not a positive integer.

- [ ] **Step 1: Write failing tests** (mock `appendToAuditLedger`):
  - `appends a notification entry`: input `{organizationId: 3, channel: "email", recipient: "a@b.co", subject: "Task assigned", ok: true, entityType: "task", entityId: 12}` → called with `entryType "notification"`, `eventType "email"`, `action "sent"`, `entityType "task"`, `entityId 12`, `description "Email to a@b.co: Task assigned"`.
  - `records failures with the error`: `ok: false, error: "SMTP 550"` → `action "failed"`, description ends `"(failed: SMTP 550)"`.
  - `does nothing when the ledger is off`: `appendToAuditLedger` resolves `false` → resolves, no throw.
  - `never throws when the ledger write fails`: mock rejects → resolves; `logger.error` called.
  - `skips without an organization`: `organizationId: 0` → not called.
  - `trims long subjects to 200 characters`.
  - Ledger controller: `entry_type=notification` accepted by the list filter.
  - AuditLedger page: filter has "Notification"; a `notification` entry shows the "Notification" chip.
- [ ] **Step 2: Run** the Jest file and the page test → FAIL.
- [ ] **Step 3: Implement** the helper and the type additions.
- [ ] **Step 4: Run** → PASS; Servers build; Clients typecheck + `i18n:audit:strict`.
- [ ] **Step 5: Commit** `feat(audit-ledger): add notification entries`.

### Task 4: Record in-app notifications and Slack messages

**Files:**
- Modify: `Servers/utils/notification.utils.ts` (`createNotificationQuery` line 38, `createBulkNotificationsQuery` line 218)
- Modify: `Servers/services/slack/slackNotificationService.ts` (`sendImmediateMessage`, line 138: success and catch paths)
- Test: `Servers/utils/__tests__/notification.utils.test.ts` (or the existing test beside it), `Servers/services/slack/__tests__/` existing test file

**Interfaces:**
- Consumes: `recordNotificationSent` (Task 3).

- [ ] **Step 1: Write failing tests:**
  - `createNotificationQuery records one in_app entry`: recipient `"user <user_id>"`, subject = `title`, entity from `entity_type`/`entity_id`, `ok: true`.
  - `createBulkNotificationsQuery records one entry per recipient` (3 rows → 3 calls).
  - `records only after commit when a transaction is passed`: with a fake transaction, nothing recorded until its `afterCommit` callback runs; never recorded when it doesn't.
  - Slack success: `recordNotificationSent` called with `channel "slack"`, `organizationId = integration.organization_id`, `recipient = "#" + integration.channel` (channel name), `ok: true`; the call's arguments, stringified, do not contain `access_token` value.
  - Slack failure (postMessage rejects): `ok: false`, error message passed; existing return value unchanged.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**: after the insert, `void recordNotificationSent(...)` per row; when `transaction` is given, register it in `transaction.afterCommit(...)`. Slack subject: the message title if present, else its text, trimmed by the helper.
- [ ] **Step 4: Run** → PASS; Servers build.
- [ ] **Step 5: Commit** `feat(notifications): record in-app notifications and Slack messages in the audit ledger`.

### Task 5: Record emails and Teams messages

**Files:**
- Modify: `Servers/services/emailService.ts` (`sendEmail` line 39, `sendAutomationEmail` line 80): new last parameter `audit?: NotificationAuditContext`
- Modify: `Servers/services/notificationService.ts` (`sendEmailWithTemplate` and its queue item carry `audit?` to `sendEmail`)
- Modify callers to pass `{ organizationId, entityType?, entityId? }` wherever the organization is in scope:
  - `extensions/copilot-usage/findingNotifications.service.ts:100`
  - `services/externalOwnerNotification.service.ts:144,181`
  - `services/inAppNotification.service.ts:158,218,2016,2071,2116`
  - `services/intakeFormEmail.service.ts:118,230,275,314,364`
  - `services/userNotification/projectNotifications.ts:161`
  - `services/workflows/incidentResponseActions.ts:527`
  - `utils/inviteEmail.utils.ts:138`
  - `services/automations/actions/syncAiTrustIndex.ts:250`, `services/reporting/reportDeliveryService.ts:110`
  - `services/automations/actions/sendEmail.ts` (from `data.organizationId`); the post-market monitoring branch in `services/automations/automationWorker.ts` (~line 772) adds `organizationId: job.data.organizationId` to the object it passes the handler
  - Not passed (no organization): `utils/passwordReset.utils.ts`, `scripts/quickEmailTest.ts`
- Modify: `Servers/services/automations/actions/sendTeamsMessage.ts`: record after `postTeamsMessage` with `channel "teams"`, `organizationId = data.organizationId`, `recipient = "Teams workflow (" + teamsWebhookHint(url) + ")"`, subject = `data.subject`, `ok = result.success`, `error = result.error`
- Test: `Servers/services/__tests__/emailService` existing test (or new `emailService.audit.test.ts`), `Servers/services/automations/actions/__tests__/sendTeamsMessage.test.ts` (existing or new)

**Interfaces:**
- Consumes: `recordNotificationSent`, `NotificationAuditContext` (Task 3).
- Produces: `sendEmail(to, subject, template, data, audit?)`, `sendAutomationEmail(to, subject, html, attachments, audit?)`, `notificationService.sendEmailWithTemplate(recipientEmail, subject, templateFileName, templateData, audit?)`.

- [ ] **Step 1: Write failing tests:**
  - `sendEmail records a sent entry when audit is given`: provider resolves → one call, `channel "email"`, `recipient` = the address, `ok: true`.
  - `sendEmail records failed and rethrows`: provider rejects → `ok: false` recorded, the same error rejects to the caller.
  - `sendEmail records failed when the provider returns an error`: provider resolves `{ error: { name: "X", message: "rejected" } }` (providers report some failures this way; `notificationService.ts` checks `result.error`) → `ok: false`, error `"rejected"`, and the result is returned unchanged.
  - `sendEmail without audit records nothing`.
  - `sendAutomationEmail records one entry per recipient` (2 addresses → 2 calls).
  - `sendEmailWithTemplate passes audit through the queue` (mock `sendEmail`, assert 5th argument).
  - Teams action: success → `channel "teams"`, `ok: true`; failure → `ok: false` with the error; stringified call arguments contain neither the webhook URL nor its query string.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the parameters, recording after the provider call: `ok` is true only when the call did not throw and the result has no `error`; then update every caller in the list. Grep afterwards: `git grep -n "sendEmailWithTemplate(\|sendAutomationEmail(" Servers` — every call except password reset and the test script passes an audit context.
- [ ] **Step 4: Run** the new tests, then the full Servers unit suite (`NODE_OPTIONS=--max-old-space-size=6144 npm run test -- --maxWorkers=2`) → pass; Servers build + format-check.
- [ ] **Step 5: Commit** `feat(notifications): record emails and Teams messages in the audit ledger`.

### Task 6: Docs and guide

**Files:**
- Modify: `docs/technical/domains/notifications.md` (new section "Audit ledger entries": channels, fields, never bodies or secrets, not recorded: password reset, ledger off)
- Modify: `docs/technical/domains/data-retention.md` (ledger entry types now include notifications)
- Modify: `shared/user-guide-content/content/settings/organization-settings.ts` (Audit ledger: "Notification" entries, what they record) by hand, no prettier

- [ ] **Step 1:** Write the doc sections (humanizer pass on the guide text).
- [ ] **Step 2:** All PR 2 gates from Global Constraints; Semgrep on changed files.
- [ ] **Step 3: Commit** `docs: notification entries in the audit ledger`.
