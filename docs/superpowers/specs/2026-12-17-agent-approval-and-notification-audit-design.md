# Agent approval decisions and sent notifications in the audit trail

Date: 2026-12-17. Size: small change (two PRs).

## Why

Audit coverage should include every prompt, agent action, decision and system
notification, with records that cannot be changed unnoticed. Two kinds of record
are not covered today:

1. **People's decisions on agent actions.** When an Agent Control rule needs
   approval, the sealed Agent Control log records `approval_required`. The
   decision itself (approved or denied, by whom, why) lives only in
   `ai_gateway_mcp_approval_requests`: the row is updated in place
   (`AIGateway/src/crud/mcp_approvals.py` `decide_approval`), is not sealed and
   not in the ledger, and is deleted by the Agent Control cleanup after the
   retention period (`delete_expired_approval_requests`).
2. **Notifications the app sends.** In-app notifications (`notifications`) can
   be deleted by their user, are deleted with their item, and are pruned.
   Email leaves no record at all. Slack and Teams sends by automations leave an
   `automation_execution_logs` row, an ordinary table.

## Goals

- Every approve or deny of an agent action adds a row to the sealed Agent
  Control log, so the existing seals, verification, export and second-database
  copy cover it.
- Every notification the app sends to an organization's users (in-app, email,
  Slack, Teams) appends an entry to that organization's audit ledger, which is
  already hash-chained, verifiable and exportable.

## Non-goals

- Retention lock or legal hold (not needed for this; may come later).
- Locking the audit ledger's retention period.
- Turning prompt body logging on by default (stays an Admin setting).
- Storing notification bodies. Metadata only: it keeps the ledger small and
  keeps message content out of a record that cannot be edited.
- Expired approvals that nobody decided (no person made a decision; the
  request row still shows the expiry until cleanup).
- Emails sent outside an organization (password reset): no organization
  ledger to write to.

## Anti-goals

- A notification must never fail, or wait noticeably, because its ledger entry
  could not be written. The entry is written after the send is attempted; a
  ledger failure is logged and the send result stands.
- An approval decision must never be saved without its log row: both are
  written in one transaction.

## Approaches considered

- **Decisions:** (a) a row in the sealed Agent Control log, in the same
  transaction as the decision (picked: reuses seals, verification, export and
  the second database; one small gateway change); (b) seal the approval
  requests table as a fourth log type (more work: new hash function, settle
  rules, and the row is updated after insert); (c) write decisions to the app
  ledger (crosses from the gateway into the app's chain; no existing path).
- **Notifications:** (a) ledger entries written at the four low-level senders
  (picked: one place per channel, every caller covered); (b) a new sealed
  notifications table (a second tamper-evident store to build and verify);
  (c) entries at each of the ~60 `notify*` functions (easy to miss one).

## Design

### PR 1: approval decisions (AI Gateway)

- `decide_approval` runs the existing UPDATE, then, in the same transaction
  and only when the UPDATE matched a row, inserts into
  `ai_gateway_mcp_audit_logs`:
  - `result_status` `approval_approved` or `approval_denied`
  - `agent_key_id`, `tool_name`, `arguments` (the request's stored masked
    copy) from the request row
  - `result_summary`: "Approved by user N" / "Denied by user N", plus the
    reason when given
  - `metadata`: `{ "approval_id", "decided_by", "decision_reason" }`
  - `is_error` false
- All of these columns are in the Agent Control row hash (`a0022`), so the
  row is sealed with the rest. No migration (`result_status` is free text).
- Activity page: labels and status filter options for the two new statuses
  (de/fr/es). Stats counts unchanged (they count named statuses).

### PR 2: sent notifications (Servers)

- New ledger entry type `notification` (`audit_ledger.entry_type` is free
  text, no migration). Added to `LEDGER_ENTRY_TYPES` (API filter), the Audit
  ledger page's type filter and chip, and its export.
- One helper, `recordNotificationSent({ organizationId, channel, recipient,
  subject, entityType?, entityId?, ok, error? })`, calls `appendToAuditLedger`
  with `entryType: "notification"`, `event_type` = channel (`in_app`, `email`,
  `slack`, `teams`), `action` = `sent` or `failed`, `entity_type`/`entity_id`
  = the related item when known, and a description such as
  "Email to name@example.com: <subject>". Errors are caught and logged.
  When the organization turned its ledger off nothing is recorded (existing
  ledger behaviour).
- Called from:
  - in-app: the two inserts in `utils/notification.utils.ts`
    (`createNotificationQuery` and the bulk insert), one entry per recipient
  - email: `notificationService.sendEmailWithTemplate`, which gains an
    optional context `{ organizationId, entityType?, entityId? }`; its 16
    callers pass it; the invite and Copilot findings emails pass it too
  - Slack: `slackNotificationService` around `chat.postMessage`; recipient is
    the channel name, never a webhook URL or token
  - Teams: `sendTeamsMessage`; recipient is the connection's name, never the
    workflow URL
- Organization is passed explicitly, not read from the request context:
  most sends run in BullMQ workers and the email queue, outside a request.

## Left to the builder

- Exact wording of summaries and descriptions (sentence case, no body text).
- Whether the email context is a new parameter or an options object.
- Test layout, following the existing tests beside each file.
- Guide updates: Agent Control Activity statuses; Audit ledger entry types.
