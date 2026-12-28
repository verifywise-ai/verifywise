# Webhooks

## Overview

Outbound webhooks will tell a customer's system that a record changed. Only the first part exists: events are captured in the `webhook_events` table.

Sending is not built yet, and there is no API or screen to create an endpoint. An organization without an endpoint stores no events, so the table stays empty until endpoints can be created.

| File | Contents |
|------|----------|
| `Servers/services/webhooks/webhookEvents.ts` | The event types, the names of record types and fields, event ids |
| `Servers/services/webhooks/captureWebhookEvents.ts` | `captureWebhookEvents` (records) and `captureApprovalEvent` (approval requests) |

The tables are described in [Database schema](../architecture/database-schema.md#webhook-tables).

## Event types

`WEBHOOK_EVENT_TYPES` lists every type an endpoint can pick.

Eleven record types each have `created`, `updated` and `deleted`:

| Event prefix | Change history type |
|--------------|---------------------|
| `use_case` | `use_case` |
| `risk` | `risk` |
| `vendor` | `vendor` |
| `vendor_risk` | `vendor_risk` |
| `model` | `model_inventory` |
| `model_risk` | `model_risk` |
| `policy` | `policy` |
| `incident` | `incident` |
| `task` | `task` |
| `training` | `training` |
| `dataset` | `dataset` |

Approval requests have `approval.requested`, `approval.approved`, `approval.rejected` and `approval.withdrawn`. Approvals of Advisor actions (`ai_action`) store none of these. The change that an approved action makes stores its own event.

## Where events are captured

- **Records:** the change history helpers in `utils/changeHistory.base.utils.ts` and `utils/datasetChangeHistory.utils.ts` store the event after their rows. A save that writes no history stores no event. See [Change history](change-history.md).
- **Approval requests:** `utils/approvalRequest.utils.ts` stores the event when a request is opened, decided or withdrawn. A vote that does not end the request stores nothing.

One save can store events for several records. For example, adding EU AI Act to a use case also creates the organization's own project if it has none, which stores a `use_case.created`.

## What an event holds

An event holds ids and field keys. It never holds a name, an email address, a field label or a value, and neither does the log line of a failed capture.

| Column | Contents |
|--------|----------|
| `record_type`, `record_id` | The event prefix and the record's id. For approvals, `approval_request` and the request's id |
| `changed_fields` | For `updated`, the keys of the changed fields, such as `risk_owner` |
| `actor_type`, `actor_id` | `user` and the user's id, or `system` and no id |
| `subject_type`, `subject_id` | For approvals, what the request is about. Both are empty when the request has no entity type |
| `source_tx` | The database transaction the event was stored in |

`changed_fields` follows the history. A history entry whose name is not in the type's `fieldLabels`, such as a training assignment, a linked risk or a custom field, adds no key. An `updated` event can therefore have an empty list. The dataset history also lists a field that was empty and is saved as an empty text.

The actor is the one the history names. A request rejected because its record was deleted names the system. A request withdrawn because its use case or vendor was deleted names the person who deleted the record. An automatic approval names the system.

## Merge rules

A transaction stores at most one event per record and event type. Several changes to a record in one transaction are merged:

| Already stored | Then | Result |
|----------------|------|--------|
| `created` | updated | `created` only |
| `created` | deleted | Nothing |
| `updated` | updated | One `updated` with the fields of both, in the order they were first seen. The first actor stays |
| `updated` | created | `created` only, with the actor who created it |
| `updated` | deleted | `deleted` only, with the actor who deleted it |
| `deleted` | updated | `deleted` only |
| `deleted` | created | Both |

Restoring a record stores `updated` with no fields.

Setting a task's status to Deleted (`PUT /api/tasks/:id`) archives it, so it stores `task.deleted` and no `task.updated`, also when other fields change with it. The history still shows the update.

A deleted record sends nothing more until it is restored. History written for it afterwards, such as a model risk losing its deleted model, a cleared owner or the permanent deletion of an archived task, stores no event. A caller that writes history for records that may already be deleted names those in the `alreadyDeleted` argument of the history helpers. Archiving an incident is not a deletion: it stores `incident.updated` with `archived`, and later changes are stored as usual.

After a record is created and deleted in one transaction no row is left, so a later change to it in that transaction stores an event again.

## Decisions

- An event is stored when an enabled endpoint of the organization wants any event of that record type, not only this one. A stored `created` is what stops a later `updated`, also for an endpoint that picked only `updated`. Which endpoint gets which event is left to sending.
- The endpoints are read once per transaction and organization. An organization with no endpoint for the type pays for that one lookup.
- A capture must not fail the user's save. It runs in a savepoint of its own, and an error is logged as `Webhook event not stored` and swallowed.
- Several fields recorded by one call are captured with one statement.

Await a capture, or the history helper that calls it, before issuing other statements on the transaction. If the capture fails, its rollback also undoes whatever ran in parallel. A savepoint opened in parallel by another function can also abort the transaction.

## When an event can be missing

- The capture failed. The change and its history are kept.
- The history write failed and the caller let the change go through, as `recordUpdateChanges`, deleting or archiving policies, removing a user, assigning a training and linking risks do. The change is kept, without history or event.
- With row-level security off, the history of a training assignment (`services/trainingAssignment.service.ts`) or a risk link (`controllers/riskLinks.ctrl.ts`) is written after the change, in a separate transaction. The event is missing if the process stopped in between. With row-level security on, all three are written in the request's transaction (`inRequestSavepoint` in `middleware/rls.middleware.ts`): a request that is rolled back leaves neither the change, its history nor its event.
- The change is not recorded in the history. See [What is not recorded](change-history.md#what-is-not-recorded).

## Notes for sending

- `occurred_at` is the start of the transaction. A request that is approved automatically stores `approval.requested` and `approval.approved` with the same time, so `occurred_at` cannot order them.

## Adding a record type

1. The type needs change history: an entry in `ENTITY_CONFIGS` and helper calls on every save path, with the transaction of the change.
2. Add it to `WEBHOOK_RECORD_TYPES` with its event prefix. The three event types follow from that.
3. Update `Servers/services/webhooks/__tests__/webhookEvents.test.ts`, which asserts the prefixes and the number of event types.
4. Add its routes to `ROUTES` in `Servers/tests/integration/tenant-isolation/webhookEvents.savePaths.test.ts`. That suite makes each change over REST, except the Jira sync, which it runs as the job, and compares everything it stored. It fails for an event type without a case.
