# Webhooks

## Overview

Outbound webhooks tell a customer's system that a record changed. A change stores an event, and the worker sends it as a signed request to every endpoint that wants it.

There is no API or screen to create an endpoint yet. An organization without an endpoint stores no events, so nothing is sent until endpoints can be created.

| File | Contents |
|------|----------|
| `Servers/services/webhooks/webhookEvents.ts` | The event types, the names of record types and fields, event ids |
| `Servers/services/webhooks/captureWebhookEvents.ts` | `captureWebhookEvents` (records) and `captureApprovalEvent` (approval requests) |
| `Servers/services/webhooks/webhookPayload.ts` | The request body |
| `Servers/services/webhooks/signWebhook.ts` | Secrets and signatures |
| `Servers/services/webhooks/sendWebhook.ts` | One request, and what its outcome means |
| `Servers/services/webhooks/retrySchedule.ts` | The waits between attempts |
| `Servers/utils/webhookDelivery.utils.ts` | The state of deliveries and endpoints in the database |
| `Servers/services/webhooks/deliverWebhooks.ts` | A run for one organization, and the sweep |
| `Servers/services/webhooks/queue.ts`, `worker.ts` | The `webhooks` queue and its worker |
| `Servers/services/webhooks/webhookTurnedOff.ts` | The notice and the audit ledger entry when an endpoint is turned off |
| `Servers/services/automations/actions/webhookRetention.ts` | The daily cleanup |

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

- An event is stored when an enabled endpoint of the organization wants any event of that record type, not only this one. A stored `created` is what stops a later `updated`, also for an endpoint that picked only `updated`. Which endpoint gets which event is decided at [fan-out](#from-event-to-delivery).
- The endpoints are read once per transaction and organization. An organization with no endpoint for the type pays for that one lookup.
- A capture must not fail the user's save. It runs in a savepoint of its own, and an error is logged as `Webhook event not stored` and swallowed.
- Several fields recorded by one call are captured with one statement.

Await a capture, or the history helper that calls it, before issuing other statements on the transaction. If the capture fails, its rollback also undoes whatever ran in parallel. A savepoint opened in parallel by another function can also abort the transaction.

## When an event can be missing

- The capture failed. The change and its history are kept.
- The history write failed and the caller let the change go through, as `recordUpdateChanges`, deleting or archiving policies, removing a user, assigning a training and linking risks do. The change is kept, without history or event.
- With row-level security off, the history of a training assignment (`services/trainingAssignment.service.ts`) or a risk link (`controllers/riskLinks.ctrl.ts`) is written after the change, in a separate transaction. The event is missing if the process stopped in between. With row-level security on, all three are written in the request's transaction (`inRequestSavepoint` in `middleware/rls.middleware.ts`): a request that is rolled back leaves neither the change, its history nor its event.
- The change is not recorded in the history. See [What is not recorded](change-history.md#what-is-not-recorded).

## From event to delivery

1. When the transaction that stored an event commits, the process queues a run for the organization (a nudge). A nudge never waits and never fails a save.
2. The run creates one delivery per event and endpoint (fan-out), and stores the request body on the event. An endpoint gets an event when it is enabled, picked the event type and existed when the change happened.
3. The run claims due deliveries one by one, sends each and saves the result. While a request or a [turn-off notice](#when-an-endpoint-is-turned-off) is open, it looks for new events and due deliveries again every 2 seconds. It ends when nothing is due or open, or takes no more after 5 minutes, and queues the next run for the time of the next attempt.

What is due is stored in PostgreSQL, not in Redis. A sweep queues a run every 30 seconds for each organization that has work, so a lost nudge or a Redis outage delays deliveries and loses none. See [Webhooks queue](automations.md#webhooks-queue).

Delivery is at least once. A claim holds a delivery for 60 seconds. If the process stops during a request, the delivery is sent again after that, with the same event id. The order of events is not guaranteed. `timestamp` is the start of the transaction, so events of one transaction have the same time, such as `approval.requested` and `approval.approved` of an automatic approval.

## The request

A `POST` with a JSON body. The body holds ids and field keys, like the event:

```json
{
  "id": "evt_01JG2V6T0M3X8N4Q5R7S9W1YZA",
  "type": "risk.updated",
  "timestamp": "2026-12-31T10:15:00.000Z",
  "version": 1,
  "data": {
    "organization_id": 1,
    "record": { "type": "risk", "id": 42 },
    "changed_fields": ["risk_owner"],
    "actor": { "type": "user", "id": 7 }
  }
}
```

`changed_fields` is there for `updated` events only. Approval events also have `subject`.

- **Signature:** the headers `webhook-id`, `webhook-timestamp` and `webhook-signature` follow [Standard Webhooks](https://www.standardwebhooks.com). While a replaced secret is still valid, the request carries a signature for each of the two.
- **Extra header:** an endpoint can have one of its own. It cannot replace the headers above, `Content-Type` or `User-Agent`.
- **Address:** `https` only, and redirects are not followed. The checks of `utils/safeOutboundUrl.ts` apply: loopback and cloud metadata addresses are refused, private networks only when `OUTBOUND_BLOCK_PRIVATE_NETWORKS` is `true`. Set it on the backend and the worker: the worker sends the requests and checks the address a name resolves to. A receiver with a private CA needs `NODE_EXTRA_CA_CERTS` on the worker, see the [configuration reference](../../deployment/CONFIGURATION_REFERENCE.md#extension-outbound-requests). With `OUTBOUND_ALLOW_LOOPBACK` set to `true`, a loopback address is accepted, also over `http`.
- **Answer:** any 2xx status within 15 seconds is a success. The response body is never read.

The secrets and the header value are stored encrypted. If the secret or the header value cannot be decrypted, nothing is sent and the attempt fails with `secret_unreadable`. If only the replaced secret cannot be decrypted, the request is signed with the current one and a warning is logged.

## Retries

A delivery has 10 attempts. The waits between them are 5 seconds, 5 and 30 minutes, and 2, 5, 10, 14, 20 and 24 hours, each with up to 10% added at random. A `Retry-After` on a 429 or 503 is followed when it is longer than the planned wait, up to 24 hours.

If the process stopped during the last attempt, the delivery fails without a row for that attempt, as its outcome is not known.

## Limits

| Limit | Requests at once |
|-------|------------------|
| Endpoint | 5, or 1 while its latest attempt ended with `timeout`, `connection` or `dns` |
| Organization, per worker process | 10 |
| Worker process | 20 |

The endpoint with the fewest open requests is served next. Among equals, endpoints that answer come before those whose latest attempt ended with one of the three reasons above, and then the one that has waited longest.

## When an endpoint is turned off

An endpoint is turned off in two cases:

- `failing`: a delivery failed for good and the endpoint has had no success for at least 5 days.
- `gone`: the receiver answered 410.

Its waiting deliveries are cancelled, except those of `webhook.test`. A request in flight is not cancelled either: its result is saved, and a failed one is not tried again, except a `webhook.test`, whose retries a turn-off does not change. After that is committed, `onWebhookTurnedOff` runs once:

- If the audit ledger of the organization is on, it gets an `event_log` entry by the system, with `entity_type` `webhook_endpoint`.
- Every Admin gets a notice in the app and an email. If the organization has no Admin, every user gets them. The notice and the subject of the email are in the reader's language, the text of the email is English. Both link to `/settings`.

The notice, the email and the entry give the name of the webhook and the host of its address, never the full address. A failure to send or record is only logged. If the process stops between the commit and these steps, they are not made up for: the endpoint stays off without a notice.

## Cleanup

`webhook_retention` runs daily at 04:45 and deletes events older than 30 days with their deliveries and attempts, whatever their status. An event with a delivery that is being sent is left for the next run. See [Data retention](../domains/data-retention.md#webhook-events).

## Adding a record type

1. The type needs change history: an entry in `ENTITY_CONFIGS` and helper calls on every save path, with the transaction of the change.
2. Add it to `WEBHOOK_RECORD_TYPES` with its event prefix. The three event types follow from that.
3. Update `Servers/services/webhooks/__tests__/webhookEvents.test.ts`, which asserts the prefixes and the number of event types.
4. Add its routes to `ROUTES` in `Servers/tests/integration/tenant-isolation/webhookEvents.savePaths.test.ts`. That suite makes each change over REST, except the Jira sync, which it runs as the job, and compares everything it stored. It fails for an event type without a case.
