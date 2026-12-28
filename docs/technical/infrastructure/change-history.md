# Change history

## Overview

The Activity tab of a record reads its change history table. `Servers/config/changeHistory.config.ts` names the table, the tracked fields, their labels and their formatters for each entity type. Only fields listed in `fieldsToTrack` are compared on create and update. Datasets are the exception: `trackDatasetChanges` has its own list.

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

## Webhook events

For the record types listed in [Webhooks](webhooks.md), these helpers and the dataset helpers also store a webhook event once their rows are written. No separate call is needed.

- Pass the transaction of the change. Without one, the event is stored in a transaction of its own, so one can be saved without the other.
- Await the helper before issuing other statements on that transaction, and do not run two of them at once.
- An event that cannot be stored is logged. The history and the change are kept.
- For records that may already be deleted, pass the ids of the deleted ones as `alreadyDeleted`, the last argument of `recordEntityChange`, `recordEntityChangeBulk`, `recordMultipleFieldChanges`, `recordFieldChangesBulk` and `recordUpdateChanges`. Their history is written, and no event is stored.

## Who is recorded

| Source of the change | Actor |
|----------------------|-------|
| A signed-in user | That user |
| An Advisor tool that creates, edits, deletes or restores a record | The person who asked, not the approver: `actingRequesterId(params)` from `advisor/functions/actingRequester.ts` |
| An approved Advisor action | `ctx.requesterId` |
| No user (a job or an integration) | The system: `changed_by_user_id` is NULL and `changed_by_system` is true |

Never record user id 0.

For a system change, pass `undefined` as the actor of `recordUpdateChanges`. The create, delete and restore helpers and `recordFieldChangesBulk` take the actor and a separate flag: `(..., actor ?? null, organizationId, ..., transaction, actor === undefined)`. `recordEntityCreationBulk` takes a user only.

## Updates

- Write history on the same transaction as the change, so they commit or roll back together.
- Read the old row inside that transaction with `FOR UPDATE`, scoped by `organization_id`.
- Compare what the database stored: `writtenValues(returnedRow, sentValues)`. It keeps only the columns present in the returned row, so the `UPDATE` must return every column it sets. A statement that ends in `RETURNING id` records nothing.
- A save that changes nothing writes no row.

## When history cannot be saved

`recordUpdateChanges` is best effort: it writes in a savepoint, logs the error and lets the change go through.

The other helpers throw. When they run on the change's transaction and the caller does not catch the error, the change rolls back. A caller can make a write best effort by catching the error, inside `runInSavepoint` if it is on a transaction, as policy deletion does. Put only the history write in that savepoint: hooks the change itself registered, such as automations, still run after the commit if the change is rolled back with it.

## Removing a user

Removing a user from an organization, or deleting their account, runs `clearOrganizationReferencesToUser` in `Servers/utils/user.utils.ts`. Of the fields it clears, it records these as system changes: use cases (owner, team members), vendors (assignee, reviewer), risks (owner, approver), vendor risks (action owner), agent skills (owner) and incidents (owner). These are not all the fields that can name the user: see [What is not recorded](#what-is-not-recorded) for the others in tracked records. It writes before the membership is deleted, so the history names the user. The write is best effort: a failure is logged and the user is still removed. Nothing is written when the whole organization is deleted.

To record another cleared column, set `entityType` on its table in `usersFK`; the field must be in that type's `fieldsToTrack`.

## Frameworks of a use case

Adding or removing a framework of an existing use case writes one "Frameworks" entry with the list before and after, through `recordUseCaseFrameworksChanged` in `Servers/utils/useCaseFrameworkHistory.utils.ts`. Approving a use case that has several pending frameworks writes one entry for all of them. On intake approval, each default framework of the organization that is added gets its own entry; EU AI Act brought by the submission's risk classification is added with the new use case and gets none.

It is called by `addFrameworkToProjectQuery`, `deleteFrameworkFromProjectQuery`, `createPendingFrameworksForApprovedUseCase` (approval) and `ensureEuAiActOrganizationFrameworkQuery` (EU AI Act (organization) added to an existing organizational project). It throws on failure, so the change rolls back with its history.

Record after the change, and only when this transaction's own write inserted or deleted the `projects_frameworks` row: a removal that finds the row already gone returns false and records nothing. Nothing is locked for the history, because a lock deadlocks with the other paths that write the use case and its framework rows. Two changes to one use case's frameworks at the same moment may therefore each be recorded without the other's change in its lists. The frameworks themselves are right. A use case template push writes its own entry per framework and passes `recordHistory: false`.

## Audit ledger

The helpers in `changeHistory.base.utils.ts` also append each entry to the audit ledger. The ledger is append-only, so the append waits for the commit (`transaction.afterCommit`).

- A nested Sequelize transaction runs its `afterCommit` hooks when it is committed, before the outer transaction commits. Inside one, pass `outermostTransaction(transaction)` from `Servers/utils/transaction.utils.ts`, as `euAiActOrganization.utils.ts` does, and record as the last step.
- A rollback to a savepoint does not remove a hook that is already registered. On a transaction, the helpers register their appends only after every row of the call is written, so a call that fails partway leaves no ledger entry.

## What is not recorded

- Demo data (`recordHistory: false`, and the seeders).
- Task assignees and task links.
- Changes to agent owners and RACI entries made by removing a user.
- Tracked fields that only the database clears when an account is deleted (`ON DELETE SET NULL`, or `CASCADE` for policy reviewers): owner, reviewer and approver of EU AI Act controls and ISO 42001 annex categories, model approver, model risk owner, policy owner and assigned reviewers, and an incident's reporter and approver ids.
- Linking an imported framework to a use case, or unlinking it (Framework import extension, which has its own link tables).
- Internal stamps, such as `last_updated`, evidence freshness flags and reminder dates.
