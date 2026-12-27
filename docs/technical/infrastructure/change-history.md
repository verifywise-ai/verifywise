# Change history

## Overview

The Activity tab of a record reads its change history table. `Servers/config/changeHistory.config.ts` names the table, the tracked fields, their labels and their formatters for each entity type. Only fields listed in `fieldsToTrack` are compared on create and update.

The helpers are in `Servers/utils/changeHistory.base.utils.ts`.

## Which helper to use

| Change | Helper |
|--------|--------|
| Create | `recordEntityCreation` |
| Update | `recordUpdateChanges`, or `trackEntityChanges` then `recordMultipleFieldChanges` |
| Delete | `recordEntityDeletion` |
| Restore | `recordEntityRestoration` |
| Bulk create | `recordEntityCreationBulk` |
| Bulk delete | `recordEntityDeletionBulk` |
| Bulk update | `recordFieldChangesBulk` (values differ per record), `recordEntityChangeBulk` (same change on every record), `recordEntityFieldChangeBulk` (same change, made by the system) |

Datasets have their own helpers in `Servers/utils/datasetChangeHistory.utils.ts`.

## Who is recorded

| Source of the change | Actor |
|----------------------|-------|
| A signed-in user | That user |
| A new Advisor tool | The person who asked, not the approver: `actingRequesterId(params)` from `advisor/functions/actingRequester.ts` |
| An approved Advisor action | `ctx.requesterId` |
| No user (a job or an integration) | The system: `changed_by_user_id` is NULL and `changed_by_system` is true |

Never record user id 0.

For a system change, pass `undefined` as the actor of `recordUpdateChanges`. The create, delete and restore helpers take the actor and a separate flag: `(..., actor ?? null, organizationId, ..., transaction, actor === undefined)`.

## Updates

- Write history on the same transaction as the change, so they commit or roll back together.
- Read the old row inside that transaction with `FOR UPDATE`, scoped by `organization_id`.
- Compare what the database stored: `writtenValues(returnedRow, sentValues)`. It keeps only the columns present in the returned row, so the `UPDATE` must return every column it sets. A statement that ends in `RETURNING id` records nothing.
- A save that changes nothing writes no row.

## When history cannot be saved

`recordUpdateChanges` is best effort: it writes in a savepoint, logs the error and lets the change go through.

The other helpers throw, so the change rolls back with them. This covers creates, deletes, restores, bulk changes and the updates that call `recordMultipleFieldChanges`. A caller can make a write best effort by wrapping it in `runInSavepoint` and catching the error, as policy deletion does.

## Audit ledger

The helpers in `changeHistory.base.utils.ts` also append each entry to the audit ledger. The ledger is append-only, so the append waits for the commit (`transaction.afterCommit`).

- A nested Sequelize transaction runs its `afterCommit` hooks when its savepoint is released, before the outer transaction commits. Inside one, pass the outermost transaction (follow `transaction.parent`), as `euAiActOrganization.utils.ts` does.
- A rollback to a savepoint does not remove a hook that is already registered. `recordUpdateChanges` registers its appends only after every row is written.

## What is not recorded

- Demo data (`recordHistory: false`, and the seeders).
- Task assignees and links between records.
- Internal stamps, such as `last_updated`, evidence freshness flags and reminder dates.
