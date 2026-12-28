# Policies Domain

## Overview

A Policy in VerifyWise is a rich-text governance document for establishing AI governance frameworks, compliance standards, and operational guidelines. Policies support a status lifecycle, approval through approval workflows, reviewer assignments, PDF/DOCX export, and linking to risks and evidence.

## Key Features

- Rich text editing with TipTap (ProseMirror-based)
- Status lifecycle (Draft → Under Review → Approved → Published, plus Archived and Deprecated)
- Approval through approval workflows, or by an Admin when the organization has none
- 19 predefined governance tags
- PDF and DOCX export
- Link to risks and evidence. The link route accepts only these two types. `control` remains in the type enum, and the linked-objects response groups rows by `control`, `risk` or `evidence`
- Change history tracking
- Review date scheduling
- Clauses: the rules a policy states, each linked to what carries it out in VerifyWise (see [Clauses](#clauses))

## Database Schema

### Policy Manager Table

```
policy_manager
├── id (PK)
├── title
├── content_html (TEXT)
├── status (ENUM)
├── tags (ARRAY)
├── next_review_date
├── author_id (FK → users)
├── policy_owner_id (FK → users)
├── review_status (pending_review / approved / changes_requested / NULL)
├── review_comment (TEXT)
├── reviewed_by (FK → users)
├── reviewed_at
├── last_updated_by (FK → users)
├── last_updated_at
└── created_at
```

### Policy Linked Objects Table

```
policy_linked_objects
├── id (PK)
├── policy_id (FK → policy_manager)
├── object_id
├── object_type (control/risk/evidence)
├── created_at
└── updated_at
```

### Policy Clauses Table

```
policy_clauses
├── id (PK)
├── organization_id (FK → organizations, ON DELETE CASCADE)
├── policy_id (FK → policy_manager, ON DELETE CASCADE)
├── text (TEXT, 1 to 1000 characters)
├── link_type (NULL, or ai_gateway_guardrail / agent_control_key / shadow_ai_rule / approval_workflow / training)
├── link_id (NULL, or the item's id; set together with link_type)
├── position
├── created_by (FK → users, ON DELETE SET NULL)
├── created_at
└── updated_at
```

Migration `20261208090500-create-policy-clauses`. `link_id` has no foreign key: the table it points at depends on `link_type`, and the two AI Gateway tables are created by the gateway's own migrations. The table has the `tenant_isolation` RLS policy and is in the tenant isolation registry (`policy-clauses.isolation.test.ts`).

### Reviewer Assignment Table

```
policy_manager__assigned_reviewer_ids
├── policy_id (FK)
└── user_id (FK)
```

## Enumerations

### Policy Status

```typescript
enum PolicyStatus {
  DRAFT = "Draft"
  UNDER_REVIEW = "Under Review"
  APPROVED = "Approved"
  PUBLISHED = "Published"
  ARCHIVED = "Archived"
  DEPRECATED = "Deprecated"
}
```

## Statuses and approval

### Who sets each status

| Status | Set by |
|--------|--------|
| Draft | Hand (default on create), a rejected or withdrawn approval request |
| Under Review | Submitting for approval only |
| Approved | The final approval of the workflow, or an Admin's direct approval |
| Published | Hand, only from Approved |
| Archived, Deprecated | Hand |

`utils/policyStatus.utils.ts` is the one place that decides whether a status may be set by hand. Create, update, bulk archive and the advisor's create and update tools all call it. The rules, first match wins:

1. Create: the status (Draft when missing) must be Draft, Archived or Deprecated.
2. Update: a status that is not sent, or equals the stored one, is not a change and is always accepted. The editor sends the status on every save.
3. A policy with a Pending approval request cannot change status: "Withdraw the approval request before changing the status".
4. Under Review and Approved cannot be set by hand.
5. Published only from Approved.
6. The transition table `POLICY_INVALID_STATUS_TRANSITIONS` (`utils/validations/policiesValidation.utils.ts`): Published → Draft, Published → Under Review, Archived → Draft, Archived → Under Review, Archived → Approved, Deprecated → Published. After rules 3 to 5, only Published → Draft and Archived → Draft reach it.

A refusal is a `400` with `field: "status"` in the usual `{ message, errors: [{ field, message }] }` body, translated. Bulk archive returns one `400` naming every policy with a pending request and changes nothing. The same file's content-similarity and future review date rules are not wired.

This gate applies to the legacy `POST /policies` and `PUT /policies/:id` as an authorization fix: before it, an Editor could set Approved or Published by hand. API clients that set those statuses directly now get a `400`.

The client mirrors the rules in `Clients/src/application/utils/policyStatusOptions.ts`, so the status dropdown offers only statuses the server accepts. It is disabled while a request is pending.

### Title and content while a request is pending

While a policy has a Pending approval request, its `title` and `content_html` cannot change, so the approvers decide on the text that was submitted. The other fields (tags, owner, team members, next review date, custom fields) stay editable. A value equal to the stored one is not a change, so a save that sends the stored title and content with other changes passes. An empty title or content is not written by `PUT /policies/:id`, so it is not a change either.

The same gate does this (`assertPolicyUpdateAllowed` in `utils/policyStatus.utils.ts`): in the save transaction it locks the policy row (`FOR UPDATE`, filtered by `organization_id`), then reads the pending request, then checks the status and then the text. It runs on every write path that can change an existing policy's title or content: the legacy `PUT /policies/:id` and the advisor's `agent_update_policy`. There is no v1 policy update route, bulk actions do not touch title or content, and DOCX import (`POST /policies/import/docx`) only converts a file to HTML for the editor and writes nothing.

`PUT /policies/:id` refusals from the gate:

| Status | Field | When | Message |
|--------|-------|------|---------|
| 400 | `status` | A status rule above refuses the change (a pending request, a workflow-only status, the transition table) | The rule's message |
| 400 | `title` | A pending request and a title different from the stored one | "This policy is waiting for approval. Withdraw the request to change its title or content." |
| 400 | `content_html` | A pending request and content different from the stored one (compared after sanitizing) | Same message |

The status is checked first, then the title, then the content; the first refusal is returned, in the usual `{ message, errors: [{ field, message }] }` body, translated (en/de/fr). The advisor tool throws the same `ValidationException`. Withdrawing the request (or a decision) lifts the lock.

The editor follows the approval state: while a request is pending the title and content are read-only (TipTap `setEditable(false)`, toolbar and title pencil hidden, DOCX import disabled), with the note "Waiting for approval. Withdraw the request to edit the title or content." A save leaves `title` and `content_html` out of the payload and saves the rest. The lock lifts as soon as the approval query refreshes after a withdrawal or decision, without a reload and without losing unsaved edits.

### Usable policy workflow

A workflow is usable for an organization when it belongs to the organization, has `entity_type = 'policy'`, is active, has at least one step, and every step has at least one approver (`getUsablePolicyWorkflows` in `services/policies/policyApproval.service.ts`). The "Policy Approval" workflow that migration `20260413175412` seeded for every organization has one step and no approvers, so it is not usable and is ignored. An Admin makes it usable by adding approvers to its step.

### Approval paths

- **The organization has a usable workflow.** A user with `policy.edit` submits the policy. In one transaction this opens an approval request (`entity_type 'policy'`, `request_name` = policy title, `entity_data` = snapshot of title, content (`content_html`), status, tags, next review date and owner, so the request records which text was submitted; the lock above keeps the live text equal to it while the request is pending), sets the policy to Under Review with `review_status = 'pending_review'`, clears the previous review fields and records the status change in history. Step 1 approvers, except the requester, are notified after the commit. The workflow's approvers then decide through `/approval-requests` (see [Approvals](./approvals.md#policy-requests)).
- **The organization has no usable workflow.** An Admin (a role with `organization.admin`) approves the policy directly, with an optional comment. Submitting returns 409.

A policy can be submitted or approved directly only from Draft or Under Review, and only with no pending request. An Under Review policy without a pending request is legacy data and may be submitted.

What each decision does to the policy:

| Decision | status | review_status | Also sets |
|----------|--------|---------------|-----------|
| Submit | Under Review | `pending_review` | clears `review_comment`, `reviewed_by`, `reviewed_at`; sets `last_updated_by/at` |
| Final approval of the request | Approved | `approved` | `reviewed_by`, `reviewed_at`, `review_comment` (approver's comment or NULL) |
| Rejection at any step | Draft | `changes_requested` | `reviewed_by`, `reviewed_at`, `review_comment` |
| Withdraw by the requester | Draft | NULL | |
| Admin direct approval | Approved | `approved` | `reviewed_by`, `reviewed_at`, `review_comment`, `last_updated_by/at` |

Every row is recorded in policy change history with the user who acted (none for a system withdrawal). The requester gets an in-app and email notification on approval or rejection that links to the policy editor (`/policies/:id/edit`).

A policy request can only come from submit for approval. The generic `POST /approval-requests` and the advisor's `agent_create_approval_request` refuse `entity_type 'policy'` with a `400` ("Submit the policy for approval from the policy").

In the advisor, `agent_submit_policy_for_review` submits and `agent_approve_policy_review` approves directly. The approval gate queues a direct approval for an Admin's sign-off (rule `policy-review-requires-reviewer`) and then runs it as the user who asked, so the tool refuses a non-Admin and an organization with a usable workflow before anything is queued (`assertPolicyDirectApprovalPossible`); the service checks both again when it runs. `agent_withdraw_approval_request` follows the REST withdraw rules (requester only, pending only; see [Approvals](./approvals.md)). `get_policy_review_status` reads the same approval state as `GET /api/v1/policies/:id/approval` (`getPolicyApprovalState`), with the acting user's role in the organization.

The advisor's `agent_create_policy` and `agent_update_policy` write through the same code as the REST create and update: the field checks (`getPolicyFieldErrors` in `utils/validations/policiesValidation.utils.ts`), `createPolicyQuery` / `updatePolicyByIdQuery` (tag check, jsonb-bound tags, owner and reviewers, the `policy_added` / `policy_updated` automations) and the policy history, under the person who asked. Which fields count as written (an empty title or content is skipped) is `policyFieldsWritten` in `utils/policyStatus.utils.ts`, shared by both paths for the pending lock and the history.

Policy share links (`resource_type 'policy'`) read the `policy_manager` table, scoped to the link's organization (they read a `policies` table before, which does not exist). With essential fields only, a shared policy shows its id, title (`name`), `created_at` and `updated_at` from `last_updated_at`. A list link (`resource_id` 0) shows the 100 most recently created policies whatever their status, `shareAllFields` shows every column including the full text, and export when it is on (the default for a link created without settings); the create, update and list responses say so in `warnings` (see `docs/technical/domains/share-links.md`). The advisor no longer lists tool names that did not exist.

If the requester is also an approver on the workflow, they can decide their own request. That is a workflow configuration choice; the notification skips them, but the decision is not blocked.

### Policy Tags (19 Available)

```typescript
const POLICY_TAGS = [
  "AI ethics",
  "Fairness",
  "Transparency",
  "Explainability",
  "Bias mitigation",
  "Privacy",
  "Data governance",
  "Model risk",
  "Accountability",
  "Security",
  "LLM",
  "Human oversight",
  "EU AI Act",
  "ISO 42001",
  "NIST RMF",
  "Red teaming",
  "Audit",
  "Monitoring",
  "Vendor management"
];
```

### Linked Object Types

```typescript
enum LinkedObjectType {
  CONTROL = "control"
  RISK = "risk"
  EVIDENCE = "evidence"
}
```

## API Endpoints

### Policy CRUD

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/policies/` | List all policies |
| GET | `/policies/:id` | Get policy by ID. 404 when the policy does not exist or belongs to another organization (`getPolicyById` in `controllers/policy.ctrl.ts`) |
| POST | `/policies/` | Create policy |
| PUT | `/policies/:id` | Update policy |
| DELETE | `/policies/:id` | Delete policy |

The change history (`GET /policy-change-history/:id`) and linked-objects (`GET /policy-linked/:policyId/linked-objects`) reads do not check that the policy exists. For a policy outside the organization they answer 200 with empty data. That legacy contract is frozen.

Deleting a policy rejects its pending approval request in the same transaction ("The policy was deleted."), and the requester is notified after the commit. The advisor's `agent_delete_policy` does the same. Both go through `rejectPendingPolicyRequestOnDelete`, which locks the policy row (`FOR UPDATE`, by organization) before it reads the pending request, as submit does, so a submit racing the delete cannot leave a pending request on a deleted policy.

The policy's clauses go with it (`policy_clauses.policy_id` is `ON DELETE CASCADE`). `deletePolicyByIdQuery(organizationId, id, userId, transaction)` also removes, in the same transaction and filtered by `organization_id`, the rows that point at the policy without a foreign key: `policy_folder_mappings`, `ce_marking_policies`, `task_entity_links` (`entity_type 'policy'`) and `share_links` (`resource_type 'policy'`). `policy_change_history` is kept on purpose. It then records a deletion entry for the acting user (`recordEntityDeletion`). That write is best-effort and savepointed, so a failure never fails the delete; without an acting user it is recorded as the system's. The advisor's `agent_delete_policy` uses the same query.

### Policy approval (v1)

All three are under `/api/v1/policies` (`routes/v1/policies.route.ts`, `controllers/policyApproval.ctrl.ts`). Responses use the `STATUS_CODE` envelope `{ message, data }`. The organization always comes from the token. The generated swagger lists only 200 and 500 for these operations; the table below is the real contract.

| Method | Endpoint | Auth | Body |
|--------|----------|------|------|
| GET | `/v1/policies/:id/approval` | Any member | |
| POST | `/v1/policies/:id/submit-for-approval` | `policy.edit` | `{ workflow_id?: number }` |
| POST | `/v1/policies/:id/approve` | `policy.edit`, then `organization.admin` in the service | `{ comment?: string }` (at most 2000 characters) |

`GET /approval` returns `200` with:

```typescript
{
  usable_workflows: [{ id, workflow_title, step_count }],
  pending_request: {
    id, workflow_id, workflow_title, current_step, total_steps,
    requested_by, requested_by_name, created_at
  } | null,
  review_status, review_comment, reviewed_by, reviewed_by_name, reviewed_at, // the last decision; see below
  can_submit,           // policy.edit && a usable workflow && Draft/Under Review && nothing pending
  can_approve_directly, // organization.admin && no usable workflow && Draft/Under Review && nothing pending
  can_withdraw          // a pending request made by the caller
}
```

The last decision is the policy's review columns, with one exception: an approval (`review_status = 'approved'`) is returned only while the policy is Approved or Published. A policy moved by hand from Approved to another status (for example back to Draft) keeps its review columns, but the five fields come back `null`, so the editor does not show "Approved by" next to "Submit for approval". A rejection (`changes_requested`) is always returned, so a Draft shows "Changes requested by". The deprecated review endpoints below do not apply this rule.

`POST /submit-for-approval` returns `201` with `{ request_id, policy }`. When `workflow_id` is sent it must be a JSON number naming a usable workflow; a numeric string is a `400`. When it is omitted the server uses the only usable workflow.

`POST /approve` returns `200` with the re-read policy.

| Status | Route | When |
|--------|-------|------|
| 400 | all | `:id` is not a positive integer ("Invalid policy ID") |
| 400 | submit | `workflow_id` malformed or not usable: field `workflow_id`, "Choose an approval workflow with an approver on every step" |
| 400 | submit | More than one usable workflow and none sent: field `workflow_id`, "Choose an approval workflow" |
| 400 | approve | Comment over 2000 characters ("Comment must be 2000 characters or fewer") or not a string ("Comment must be text"): field `comment` |
| 401 | all | No valid token |
| 403 | submit, approve | Role lacks `policy.edit` ("Access denied") |
| 403 | approve | Role lacks `organization.admin` ("Only an Admin can approve a policy directly"). The first check in the service, after the route's `policy.edit` check and the id check. |
| 404 | all | The policy does not exist or belongs to another organization ("Policy not found") |
| 409 | submit, approve | "This policy already has a pending approval request" |
| 409 | submit, approve | "Only a draft or under review policy can be submitted or approved" |
| 409 | submit | "This organization has no policy approval workflow. An Admin can approve the policy directly." |
| 409 | approve | "Use the approval workflow" (the organization has a usable workflow) |

400 field errors use `{ message, errors: [{ field, message }] }` in `data`; other errors put the translated message string in `data`. Every route first checks the token (401), then `authorize("policy.edit")` on submit and approve (403), then the id (400). After that, submit checks 404, then pending, then status, then workflow; approve checks `organization.admin` (403), then the comment (400), then 404, then usable workflow, then pending, then status. Submit and approve lock the policy row (`FOR UPDATE`), so concurrent submits cannot open two requests.

### Deprecated review endpoints

| Method | Endpoint | Sunset |
|--------|----------|--------|
| POST | `/policies/:id/review/request` | not before v2.7.0 |
| PUT | `/policies/:id/review/approve` | not before v2.7.0 |
| PUT | `/policies/:id/review/reject` | not before v2.7.0 |

These keep their old behaviour, frozen: they write only `review_status`, `review_comment`, `reviewed_by` and `reviewed_at`, never the policy status, and open no approval request. They are listed in `Servers/scripts/apiDeprecations.ts`, so the generated swagger marks them `deprecated: true` with a Sunset notice (ADR 0001 §7). Use submit for approval and the approval request endpoints instead, or the direct approve when the organization has no usable workflow. Removal is a later PR.

### Bulk actions

`PATCH /policies/bulk` takes `{ ids, action: "archive" | "set_reviewer" | "set_tags" }`. `set_reviewer` replaces each policy's team members (`policy_manager__assigned_reviewer_ids`) with the one user, skipping a policy that user owns, and no longer sets `review_status`. `archive` goes through the status gate. Archived policies remain in the list with the Archived status. Filtering by that status shows only them (the confirm dialog in `PolicyTable.tsx` says the same). Bulk actions record one history entry per policy that actually changed, as the acting user: a Status change for archive (read under the row lock, so a policy that was already archived gets none), a Tags change for `set_tags` and a Reviewers change for `set_reviewer`. They start no automations.

### Policy folder counts (v1)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/policies/folder-counts` | Policies per folder |

Returns `{ data: { [folderId]: count } }`. Any member of the organization may read it. Counts are direct assignments (no roll-up into parent folders), filtered by `organization_id`, and a mapping whose policy no longer exists is not counted. A folder with no policies is absent from the map. The policies folder sidebar reads it to show policy counts (`getPolicyFolderCountsQuery` in `utils/policyFolder.utils.ts`).

### Policy Tags

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/policies/tags` | Get available tags |

### Policy Export

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/policies/:id/export/pdf` | Download as PDF |
| GET | `/policies/:id/export/docx` | Download as DOCX |

Both exports keep non-Latin letters in the file name. `exportPolicyPDF` and `exportPolicyDOCX` in `controllers/policy.ctrl.ts` name the download with Express `res.attachment(filename)`, which builds `Content-Disposition` through the `content-disposition` package: a quoted ASCII `filename` for old clients (characters outside Latin-1 become `?`) plus `filename*=UTF-8''...` with the real name, and it never throws for names `generateFilename` produces (it drops lone surrogates). `attachment()` also sets `Content-Type` from the extension, so the controller sets the explicit PDF or DOCX type after it.

### Linked Objects

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/policy-linked/` | All linked objects |
| GET | `/policy-linked/:policyId/linked-objects` | Links for policy |
| POST | `/policy-linked/:policyId/linked-objects` | Create links |
| DELETE | `/policy-linked/:policyId/linked-objects` | Remove link |
| DELETE | `/policy-linked/risk/:riskId/unlink-all` | Unlink risk |
| DELETE | `/policy-linked/evidence/:evidenceId/unlink-all` | Unlink evidence |

### Change History

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/policy-change-history/:id` | Get history |

Query params: `limit` (max 500), `offset`

## Create Policy Request

```typescript
POST /policies/
{
  title: "AI Ethics Policy",
  content_html: "<h1>Introduction</h1><p>...</p>",
  status: "Draft",
  tags: ["AI ethics", "Transparency"],
  next_review_date: "2025-06-01",
  assigned_reviewer_ids: [5, 12]
}
```

`next_review_date` is a calendar day stored at midnight in a `TIMESTAMP` (no time zone) column. Clients send `"YYYY-MM-DD"`. Policy reads format it in SQL as `"YYYY-MM-DDT00:00:00.000Z"` (`to_char`), so the value does not depend on the backend's time zone; node-pg alone would read it as server-local midnight, a day early east of UTC. The client reads the first 10 characters (`toDateOnlyString`), and automation emails format it in UTC. Migration `20261114090000-policy-review-date-calendar-day` rounds dates the old picker stored with a time of day to the nearest midnight.

The checks reject only input the database used to fail on with a 500, since the legacy endpoint is frozen, plus the status gate (see [Statuses and approval](#statuses-and-approval)). Create requires a non-empty `title` of at most 255 characters (untrimmed, it is `VARCHAR(255)`). `status` must be one of `POLICY_STATUS_ENUM` (the `policy_manager_status_check` constraint), defaults to Draft, and on create may only be Draft, Archived or Deprecated. `tags` must be known tags; a missing or empty list stores `{}`. `next_review_date` must start with a valid `YYYY-MM-DD`; `null` or `""` stores or sets NULL. Update checks only the fields sent. Invalid input returns `400` with `STATUS_CODE[400]({ message, errors: [{ field, message }] })`, translated. The editor shows each message under its field, and a message with no field in a snackbar. History compares the review date by calendar day (`GENERIC_FORMATTERS.calendarDate`), so an unchanged date records no change on any server time zone.

Create and update accept only `title`, `content_html`, `status`, `tags`, `next_review_date`, `policy_owner_id` and `assigned_reviewer_ids`; other body fields (`is_demo`, `review_status`, `author_id`, ...) are dropped.

`policy_owner_id`, `assigned_reviewer_ids`, bulk `reviewerId` and `reviewer_ids` in a review request must be members of the caller's organization, or the request returns 400 (`assertPolicyUsersInOrganization` in `utils/policyManager.utils.ts`). On update only newly named users are checked.

Folder assignment (`PATCH /policies/:id/folders`) returns 404 for another organization's policy and 403 for another organization's folder. Reading a policy's folders joins folders on the organization.

## Clauses

A policy has a short list of clauses, kept apart from its HTML document (`content_html` and its sanitizer are not involved). Each clause is one rule the policy states, typed or pasted by an editor, and may be linked to one item in VerifyWise that carries it out. The policy editor shows them in a Clauses card under the policy details; the policy list shows a Clauses column.

### Link targets

| `link_type` | Table (name column) | Managed at | Notes |
|-------------|---------------------|------------|-------|
| `ai_gateway_guardrail` | `ai_gateway_guardrails` (`name`; `is_active`, `action`) | `/ai-gateway/guardrails` | Created by the AI Gateway's alembic migrations (a0001). The gateway accepts `action` `block` or `mask` only. |
| `agent_control_key` | `ai_gateway_mcp_agent_keys` (`name`; `enforcement_mode`, `is_active`, `revoked_at`, `expires_at`) | `/ai-gateway/mcp/agent-keys` | Created by the AI Gateway (a0004; `enforcement_mode` 'enforce' or 'monitor' from a0014). On only while active, not revoked and not expired. |
| `shadow_ai_rule` | `shadow_ai_rules` (`name`; `is_active`) | `/shadow-ai/rules` | Rules record an alert and notify the chosen users; they never block or create tasks. |
| `approval_workflow` | `approval_workflows` (`workflow_title`) | `/approval-workflows` | |
| `training` | `trainingregistar` (`training_name`) | `/training` | |

Every read and the write-time check filter by `organization_id`. The two AI Gateway tables live in the same database but this service does not create them, so a deployment or test database may not have them, or may have an older version. Their reads check the table with `to_regclass` first (the pattern of `utils/dataRetention.utils.ts`) and run in a savepoint when a request transaction is open; when a table is missing or the read fails, its items read as not found. The page keeps working: such a link shows "Written only" and the picker leaves the kind out (`available: false`).

### Status

The server resolves each clause's state from the linked item as it is now (`resolvePolicyClauseStatus` in `utils/policyClauseStatus.utils.ts`); the client words it (`application/utils/policyClauseText.ts`):

| State | When | "Carried out by" |
|-------|------|------------------|
| `guardrail_blocks` | Guardrail on, action `block` | Enforced by guardrail: {name} (on, blocks) |
| `guardrail_masks` | Guardrail on, action `mask` | Enforced by guardrail: {name} (on, masks) |
| `guardrail_on` | Guardrail on, any other action | Linked to guardrail: {name} (on) |
| `guardrail_off` | Guardrail off | Linked to guardrail: {name} (off) |
| `agent_key_enforce` | Key on, `enforcement_mode` enforce | Enforced by Agent Control key: {name} (enforce mode) |
| `agent_key_monitor` | Key on, `enforcement_mode` monitor | Linked to Agent Control key: {name} (monitor mode, does not block) |
| `agent_key_off` | Key inactive, revoked or expired | Linked to Agent Control key: {name} (off) |
| `shadow_rule_on` / `shadow_rule_off` | Shadow AI rule `is_active` | Monitored by Shadow AI rule: {name} (on) / (off) |
| `approval_workflow` | Any approval workflow | Supported by approval workflow: {name} |
| `training` | Any training | Supported by training: {name} |
| `written_only` | No link, or the item was not found (deleted, or its table cannot be read) | "Written only" chip |

A clause counts as linked when its state is not `written_only`. A written-only clause has a `reason`: `not_linked` (no link stored), `missing` (the item is gone) or `unavailable` (its table could not be read, so the stored link may still be valid). The edit dialog keeps the stored link unless the user changes the picker; it starts as "Not linked" only for `missing`. When the stored link is not among the picker's options (unavailable type, options failed to load, beyond the 500 cap) the dialog adds it as its own entry. A guardrail's name links to its tab, `/ai-gateway/guardrails/pii` or `/ai-gateway/guardrails/content-filter` by `guardrail_type`, else the guardrails page. "Last 30 days" is for guardrails only: the rows of `ai_gateway_guardrail_logs` for the guardrail (`organization_id`, `guardrail_id`) with `created_at` in the last 30 days, counted by `action_taken` `masked` and `blocked` (the values the gateway's own guardrail stats count; a0018 rewrote the old `mask` rows). The cell shows "{n} masked" and/or "{n} blocked" for the non-zero counts, or "0 masked" / "0 blocked" by the guardrail's action when both are zero; every other row, and a guardrail whose logs cannot be read, shows a dash.

### Rules

- Reads (`GET /:id/clauses`, `GET /clause-counts`) are open to any member, like reading a policy. Writes and the picker's options need `policy.edit`, like `PUT /policies/:id`.
- Text is trimmed and must be 1 to 1000 characters. `link_type` must be one of the five types and `link_id` a positive JSON integer naming an item of that type in the caller's organization, or both are null or missing. At most 200 clauses per policy. A refusal is a `400` with `{ message, errors: [{ field, message }] }` (field `text`, `link_type` or `link_id`), translated.
- A write locks the policy row (`FOR UPDATE`, by organization, `lockPolicyForClauseChange` in `utils/policyStatus.utils.ts`), then reads the pending approval request. While the policy has a Pending request every clause write is a `409`: "This policy is waiting for approval. Withdraw the request to change its clauses." The editor shows "Waiting for approval. Withdraw the request to edit the clauses." and disables the add, edit and delete actions.
- With RLS enforced, writes join the request's org-scoped transaction in a savepoint; otherwise they open their own transaction.
- Each write is recorded in `policy_change_history` as an `updated` entry for the acting user: field "Clause added" (`-` → the text, with the link in brackets), "Clause changed" (old → new text), "Clause link" (old → new link, as "Training: AI literacy" or `-`) and "Clause removed" (the text → `-`).
- An update checks the link only when it changes, on the write's transaction (it holds the policy lock, so every read inside the write uses that connection, optional gateway reads in a savepoint). A kept link is not re-checked, so fixing a clause's text works while its table cannot be read.
- New clauses go to the end (`position` = highest + 1). There is no reordering endpoint yet.

### Endpoints (v1)

All under `/api/v1/policies` (`routes/v1/policies.route.ts`, `controllers/policyClauses.ctrl.ts`, `services/policies/policyClauses.service.ts`). Responses use the `{ message, data }` envelope.

| Method | Endpoint | Auth | Returns |
|--------|----------|------|---------|
| GET | `/v1/policies/:id/clauses` | Any member | `{ clauses: [{ id, policy_id, text, link_type, link_id, position, created_by, created_at, updated_at, status }], total, linked }`; `status` is `{ state, linked, reason, target: { type, id, name, action?, guardrail_type? } \| null, last_30_days: { masked, blocked } \| null }`; `link_type` and `link_id` are always the stored link |
| POST | `/v1/policies/:id/clauses` | `policy.edit` | `201`, the clause with its status. Body `{ text, link_type?, link_id? }` |
| PUT | `/v1/policies/:id/clauses/:clauseId` | `policy.edit` | The clause. Same body; null link clears it |
| DELETE | `/v1/policies/:id/clauses/:clauseId` | `policy.edit` | `{ id }` |
| GET | `/v1/policies/clause-link-options` | `policy.edit` | `[{ type, available, options: [{ id, name }] }]` in the picker's order, at most 500 per type, by name |
| GET | `/v1/policies/clause-counts` | Any member | `{ [policyId]: { total, linked } }`; a policy with no clauses is absent |

`400` for an id that is not a positive integer ("Invalid policy ID", "Invalid clause ID"), `404` for a policy or clause outside the organization ("Policy not found", "Clause not found"), `409` for the pending lock.

## Rich Text Editor

### TipTap Integration

The policy editor uses TipTap (ProseMirror-based) with these extensions:

**Text Formatting:**
- Bold, Italic, Underline, Strikethrough
- Highlight

**Headings:**
- H1, H2, H3

**Structure:**
- Bullet lists, Numbered lists
- Blockquotes
- Tables (with headers)
- Images
- Links

**Alignment:**
- Left, Center, Right

### HTML Sanitization

Content is sanitized with DOMPurify:

**Allowed Tags:**
```
p, br, strong, b, em, i, u, h1-h6, blockquote, code, pre,
ul, ol, li, a, img, span, div, mark, s,
table, thead, tbody, tr, th, td
```

**Forbidden:**
```
script, object, embed, iframe, form, input, button
onerror, onload, onclick, onmouseover
```

## PDF/DOCX Export

### PDF Export

- Uses Playwright (Chromium) for conversion
- A4 format, 20mm margins
- VerifyWise branding
- Smart image handling (base64 conversion)
- Singleton browser instance

### DOCX Export

- Uses `docx` library
- JSDOM for HTML parsing
- Supports: headings, paragraphs, lists, tables, images
- Image dimension detection
- 1-inch margins

### DOCX import

`POST /policies/import/docx` converts the file to sanitized HTML (mammoth) and writes nothing. Images are not imported: mammoth inlines them as `data:` URIs and the sanitizer drops those. The response adds `skippedImages`, the number of such images (additive, the existing fields are unchanged), and the editor shows "{count} image(s) from the document weren't imported. Add them with the image button in the toolbar." (en/de/fr/es, plural forms).

### Filename Format

```
[sanitized_title]_[YYYY-MM-DD].[pdf|docx]
```

The title keeps letters of any script (`\p{L}`), digits, spaces (turned into `_`) and hyphens, cut to 50 code points (`generateFilename` in `services/policies/policyExporter.ts`).

## Linked Objects

### Linking Response

```json
{
  "controls": [
    { "id": 1, "title": "Control name", ... }
  ],
  "risks": [
    { "id": 2, "risk_name": "Risk name", ... }
  ],
  "evidence": [
    { "id": 3, "name": "Evidence name", ... }
  ]
}
```

### Bulk Linking

```typescript
POST /policy-linked/:policyId/linked-objects
{
  object_type: "risk",
  object_ids: [1, 2, 3, 4]
}
```

`object_type` must be `risk` (ids from `risks`) or `evidence` (ids from `files`), otherwise 400. The policy must belong to the caller's organization (404) and so must every object (403); a risk the caller cannot see, or a file they cannot open, counts as missing. Ids already linked are skipped, and the policy row is locked while linking so concurrent requests cannot create duplicates. The response stays 201 (legacy contract) and adds `linked: <count>`, the number of links actually created. REST and the advisor's `agent_link_object_to_policy` both go through `linkObjectsToPolicyQuery` (`utils/policyLinkedObject.utils.ts`). When linking or unlinking fails, the editor shows one error and keeps the modal open.

## Change History

### Tracked Events

- Policy creation
- Field updates (old → new value)
- Policy deletion (as the acting user; see [Policy CRUD](#policy-crud))
- Content edits: field "Content", with a plain-text excerpt of at most 120 characters (tags stripped, entities decoded, cut with an ellipsis). A change is recorded only when the stored HTML actually changed, even if the excerpts match (`htmlExcerpt` and `fieldComparators` in `config/changeHistory.config.ts`)
- Bulk archive, set reviewer and set tags: one entry per changed policy
- Clauses added, changed, relinked or removed (see [Clauses](#clauses))

### History Entry

```typescript
{
  entity_type: "policy",
  entity_id: number,
  action: "created" | "updated" | "deleted",
  field_name: string,
  old_value: string,
  new_value: string,
  changed_by_user_id: number,
  created_at: Date
}
```

## Frontend Structure

### Main Page

**Location:** `pages/PolicyDashboard/PolicyManager.tsx`

### Key Components

| Component | Purpose |
|-----------|---------|
| `PolicyManager` | Main page with CRUD |
| `PolicyTable` | Sortable policy list |
| `PolicyDetailsModal` | Edit modal with TipTap editor |
| `PolicyForm` | Metadata form |
| `LinkedPolicyModal` | Link objects modal |
| `PolicyStatusCard` | Dashboard stats |

### Features

- Search by title
- Filter by status, tags, reviewers
- Sort by date, title
- Bulk export
- Policy templates
- Change history sidebar

### Policy Templates

Templates live in the `policy_templates` table (#5261), served by
`/api/v1/policy-templates` (`routes/v1/policyTemplates.route.ts`,
`utils/policyTemplate.utils.ts`).

- **System templates**: `organization_id IS NULL`, `is_system_template = true`,
  seeded by migration `20261111091002-seed-policy-templates.js` from
  `database/seeders/systemPolicyTemplates.js`. Read-only for every org.
- **Organization templates**: `organization_id` set. Created by duplicating a
  system template, by "Save as template" on a policy (`POST /from-policy`,
  content sanitized, category asked in the modal), or directly. Edited in
  two places: details (name, description, category) in a modal, content in
  the template editor page `/policies/templates/:templateId/edit`.
- Writes need `policyTemplate.edit` (Admin and Editor by default). Update and
  delete only match `organization_id = caller AND is_system_template = false`.
- All HTML content goes through `sanitizeUserHtml`; tags are written as
  `text[]` and validated (at most 50, 100 characters each).
- A policy created from a template keeps its own copy; deleting a template
  does not affect policies.

Categories: Core AI governance, Model lifecycle, Data and security, Legal
and compliance, People and organization, Industry packs.

## Automation Triggers

| Trigger | Event |
|---------|-------|
| `policy_added` | New policy created |
| `policy_updated` | Policy modified |
| `policy_deleted` | Policy deleted |

Each trigger runs every action of every active automation for it, ordered by automation id and then action order (`getEventAutomationActionsQuery`, `enqueueAutomationActions`). The jobs are enqueued after the save commits, so a rolled-back save sends nothing. One failing action is logged and does not stop the others. Risk automations and AI Detection scan automations use the same dispatcher.

Automations that existed before every-action dispatch keep their old behaviour until someone edits and saves them: only the event's first action runs (`automations.legacy_first_action_only`, set by migration `20261114200100-legacy-automation-first-action`; the dispatch keeps the single first legacy row by action order, then automation id). Saving the automation in the editor clears the flag; the active toggle does not. New automations run every action.

### Review Reminders

One daily sweep, `policy_review_reminder_sweep` at 08:00 server time (`services/automations/actions/policyReviewReminderSweep.ts`), reminds people of a policy's review twice: once when `next_review_date` comes within 7 days (`POLICY_DUE_SOON`) and once when it has passed (`POLICY_OVERDUE`). Days are compared by calendar day (`next_review_date::date` against `CURRENT_DATE`, UTC). Archived and Deprecated policies are skipped.

- **Recipients** (`findPolicyRemindersDueQuery`): the policy owner and the assigned reviewers, each once; when none of them is still a member of the organization, the author. Only current members are told, and a policy with nobody to tell is skipped.
- **Channels** (`notifyPolicyReviewReminder`): the in-app notice, then the email (`policy-review-reminder.mjml`, best-effort); title, message and subject are i18n keys, the email body stays English. For a recipient with a Slack webhook on the "Policy reminders and status" route, also a Slack message; Slack is best-effort.
- **Once per kind**: `policy_manager.due_soon_reminded_at` / `overdue_reminded_at` (migration `20261114200000-policy-review-reminder-stamps`) are stamped once at least one recipient's in-app notice was stored; the in-app notice is the channel of record. Every per-recipient failure is logged, and a recipient whose notice failed is not retried; only a policy that reached nobody is retried the next day. Email and Slack failures are logged and never block the stamp. The stamp applies only while the row still has the review day the sweep read, so a date changed mid-sweep is not marked reminded. The stamps are bookkeeping and are stripped from policy API and advisor responses (`omitReminderStamps`). The migration stamps policies already overdue or inside the 7-day window, so the first run after deploy sends nothing for them. Moving the review date to another day (policy update or advisor update) clears both stamps; saving the same day keeps them.
- **Replaced jobs**: the 08:00 `send_policy_due_soon_notification` email job and the 09:00 `slack-notification-policy` Slack job. Startup removes their Redis schedulers (`removeRetiredPolicyDueSoonScheduler`, `removeRetiredSlackPolicyScheduler`); a job of either name still queued completes without sending.

The policy renewal workflow (`services/workflows/definitions/policyRenewal.workflow.ts`) is an opt-in autopilot that sends an in-app "Policy renewal due" notice 30 days ahead. It notifies the policy owner if they are still a member of the organization, otherwise the author if they are; with neither, it skips. An organization with it enabled also gets that 30-day notice, separate from the 7-day reminder.

The compliance score counts a policy as overdue when `next_review_date::date` is before `CURRENT_DATE` and its status is not Archived or Deprecated (`getPolicyDocumentationData` in `utils/compliance.utils.ts`). Published policies count when their review day has passed.

## Key Files

### Backend

| File | Purpose |
|------|---------|
| `domain.layer/models/policy/policyManager.model.ts` | Model |
| `domain.layer/models/policy/policyLinkedObjects.model.ts` | Links |
| `utils/policyManager.utils.ts` | Queries |
| `utils/policyStatus.utils.ts` | Status gate for hand-set statuses |
| `utils/policyApprovalDecision.utils.ts` | What an approval decision does to the policy |
| `services/policies/policyApproval.service.ts` | Usable workflows, submit, direct approve, approval state, delete-time rejection |
| `controllers/policy.ctrl.ts` | Controller |
| `controllers/policyApproval.ctrl.ts` | v1 approval controller |
| `routes/policy.route.ts` | Routes |
| `routes/v1/policies.route.ts` | v1 approval and clause routes |
| `controllers/policyClauses.ctrl.ts` | v1 clause controller |
| `services/policies/policyClauses.service.ts` | Clause validation, lock, history, reads with status |
| `utils/policyClause.utils.ts` | Clause queries and the linked items' reads |
| `utils/policyClauseStatus.utils.ts` | Link types and the clause status |
| `scripts/apiDeprecations.ts` | Deprecated endpoints read by the swagger generator |
| `services/policies/policyExporter.ts` | Export service |

### Frontend

| File | Purpose |
|------|---------|
| `pages/PolicyDashboard/PolicyManager.tsx` | Main page |
| `components/Policies/PolicyTable.tsx` | Table |
| `components/Policies/PolicyDetailsModal.tsx` | Editor modal (TipTap) |
| `components/Policies/PolicyForm.tsx` | Form |
| `pages/PolicyDashboard/PolicyEditor/PolicyApprovalSection.tsx` | Approval section in the editor sidebar |
| `application/hooks/usePolicyApproval.ts` | Approval state query and actions |
| `pages/PolicyDashboard/PolicyEditor/PolicyClausesSection.tsx` | Clauses card in the editor |
| `application/hooks/usePolicyClauses.ts` | Clause queries and mutations, list counts |
| `application/utils/policyClauseText.ts` | Clause wording, target routes, last 30 days |
| `application/hooks/useColumnVisibility.ts` | Column visibility; a column added later (`addedAfterSavedState` for state saved before known columns were stored) appears once for returning users |
| `application/utils/policyStatusOptions.ts` | Statuses the dropdown offers |
| `repository/policy.repository.ts` | API calls |

## Related Documentation

- [Risk Management](./risk-management.md)
- [Evidence](./evidence.md)
- [PDF Generation](../infrastructure/pdf-generation.md)
