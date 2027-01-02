/**
 * Stores webhook events in the transaction of the change they describe.
 *
 * Nothing here may cost the caller their own write: the work runs in its own
 * savepoint, and an error is logged and swallowed.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { EntityType, runInSavepoint } from "../../config/changeHistory.config";
import { INSERT_ROWS_CHUNK } from "../../utils/insertRows.utils";
import logger from "../../utils/logger/fileLogger";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { outermostTransaction } from "../../utils/transaction.utils";
import { WEBHOOKS_ON } from "../../utils/webhookSwitch.utils";
import { nudgeWebhookDelivery } from "./queue";
import {
  newWebhookEventId,
  WEBHOOK_RECORD_TYPES,
  WebhookAction,
  webhookFieldKey,
  webhookSubjectType,
} from "./webhookEvents";

interface EventActor {
  userId: number | null;
  system: boolean;
}

export interface RecordEventInput {
  entityType: EntityType;
  action: WebhookAction;
  /** A record may be listed several times, one entry per field for example. */
  changes: Array<{ recordId: number; fieldNames?: Array<string | null | undefined> }>;
  actor: EventActor;
  organizationId: number;
}

export interface ApprovalEventInput {
  outcome: "requested" | "approved" | "rejected" | "withdrawn";
  requestId: number;
  approvalEntityType: string | null;
  approvalEntityId: number | null;
  actor: EventActor;
  organizationId: number;
}

/**
 * The event prefixes ("vendor", "approval") each organization's enabled
 * endpoints want, per outermost transaction; none while webhooks are off. Holds
 * this read only: events already stored are looked up in the table, since a
 * savepoint may have rolled them back.
 */
const wantedPrefixes = new WeakMap<Transaction, Map<number, Set<string>>>();

const cachedPrefixes = (organizationId: number, transaction: Transaction) =>
  wantedPrefixes.get(outermostTransaction(transaction))?.get(organizationId);

const loadPrefixes = async (
  organizationId: number,
  transaction: Transaction,
): Promise<Set<string>> => {
  const endpoints = await sequelize.query<{ event_types: string[] }>(
    `SELECT event_types FROM webhook_endpoints
      WHERE organization_id = :organizationId AND status = 'enabled' AND ${WEBHOOKS_ON}`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  );
  const prefixes = new Set(
    endpoints.flatMap((endpoint) => endpoint.event_types.map((type) => type.split(".")[0])),
  );
  const outermost = outermostTransaction(transaction);
  const byOrganization = wantedPrefixes.get(outermost) ?? new Map<number, Set<string>>();
  byOrganization.set(organizationId, prefixes);
  wantedPrefixes.set(outermost, byOrganization);
  return prefixes;
};

/** The organizations whose delivery starts when the outermost transaction commits. */
const nudged = new WeakMap<Transaction, Set<number>>();

/**
 * Starts the delivery once the change is committed. Call it after the event is
 * stored: the hook stays when only a savepoint is rolled back, and then finds
 * nothing to send.
 */
const nudgeAfterCommit = (organizationId: number, transaction: Transaction): void => {
  const outermost = outermostTransaction(transaction);
  const organizations = nudged.get(outermost) ?? new Set<number>();
  if (organizations.has(organizationId)) return;
  // Returns nothing: commit() waits for what a hook returns.
  outermost.afterCommit(() => {
    nudgeWebhookDelivery(organizationId);
  });
  nudged.set(outermost, organizations.add(organizationId));
};

/** The last capture queued on each outermost transaction. Never rejects. */
const captureQueue = new WeakMap<Transaction, Promise<void>>();

/**
 * Runs `work` after the captures already queued on this transaction. Two that
 * overlap would interleave their savepoints: releasing the first destroys the
 * second, and the failed release aborts the caller's transaction.
 */
const inTurn = (transaction: Transaction, work: () => Promise<void>): Promise<void> => {
  const outermost = outermostTransaction(transaction);
  const turn = (captureQueue.get(outermost) ?? Promise.resolve()).then(work);
  captureQueue.set(
    outermost,
    turn.catch(() => undefined),
  );
  return turn;
};

/**
 * Runs `store` if an enabled endpoint wants any event with this prefix. Any
 * and not only this one: a stored "created" is what suppresses a later
 * "updated", also for an endpoint that picked only "updated".
 */
const storeIfWanted = async (
  event: {
    prefix: string;
    action: string;
    organizationId: number;
    /** For the log line, so only counted on a failure. */
    countRecords: () => number;
  },
  store: (transaction: Transaction) => Promise<void>,
  transaction?: Transaction,
): Promise<void> => {
  const { prefix, action, organizationId, countRecords } = event;
  const work = async (tx: Transaction) => {
    const wanted = cachedPrefixes(organizationId, tx) ?? (await loadPrefixes(organizationId, tx));
    if (!wanted.has(prefix)) return;
    await store(tx);
    nudgeAfterCommit(organizationId, tx);
  };
  try {
    if (!transaction) {
      // The scope binds the new transaction to the organization for RLS.
      await inOrganizationQueryScope(organizationId, () => sequelize.transaction(work));
      return;
    }
    // Known to be unwanted: not even a savepoint.
    const unwanted = () => cachedPrefixes(organizationId, transaction)?.has(prefix) === false;
    if (unwanted()) return;
    await inTurn(transaction, async () => {
      // A capture ahead in the queue may have done the lookup.
      if (unwanted()) return;
      await runInSavepoint(() => work(transaction), transaction, "webhook_capture");
    });
  } catch (error) {
    logger.error(
      `Webhook event not stored (${prefix}.${action}, organization ${organizationId}, ${countRecords()} record(s)): ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
};

// The time is part of it because transaction ids can repeat after a database
// is restored into a new cluster. In a savepoint this is still the outer id.
export const WEBHOOK_SOURCE_TX = `pg_current_xact_id()::text || '-' || extract(epoch from now())::text`;

const EVENT_COLUMNS = `id, event_type, record_type, record_id, source_tx,
  changed_fields, actor_type, actor_id, occurred_at`;

const EVENT_VALUES = `r.id, :eventType, :recordType, r.record_id, tx.source_tx,
  r.changed_fields, :actorType, :actorId, NOW()`;

const RECORDS = `jsonb_to_recordset(CAST(:records AS jsonb))
    AS r(id text, record_id integer, changed_fields text[])
  CROSS JOIN (SELECT ${WEBHOOK_SOURCE_TX} AS source_tx) AS tx`;

/** Each statement takes one batch in which every record appears once. */
const STATEMENTS: Record<WebhookAction, string> = {
  // The history of a change can be written before that of the creation.
  created: `
    WITH removed AS (
      DELETE FROM webhook_events e USING ${RECORDS}
       WHERE e.organization_id = :organizationId AND e.source_tx = tx.source_tx
         AND e.event_type = :updatedType
         AND e.record_type = :recordType AND e.record_id = r.record_id)
    INSERT INTO webhook_events (organization_id, ${EVENT_COLUMNS})
    SELECT :organizationId, ${EVENT_VALUES} FROM ${RECORDS}
    ON CONFLICT DO NOTHING`,
  updated: `
    INSERT INTO webhook_events AS stored (organization_id, ${EVENT_COLUMNS})
    SELECT :organizationId, ${EVENT_VALUES} FROM ${RECORDS}
     WHERE NOT EXISTS (
       SELECT 1 FROM webhook_events e
        WHERE e.organization_id = :organizationId AND e.source_tx = tx.source_tx
          AND e.event_type IN (:createdType, :deletedType)
          AND e.record_type = :recordType AND e.record_id = r.record_id)
    ON CONFLICT ON CONSTRAINT webhook_events_source_key DO UPDATE
      SET changed_fields = stored.changed_fields || ARRAY(
        SELECT f.key FROM unnest(EXCLUDED.changed_fields) WITH ORDINALITY AS f(key, position)
         WHERE f.key <> ALL (stored.changed_fields) ORDER BY f.position)`,
  deleted: `
    WITH removed AS (
      DELETE FROM webhook_events e USING ${RECORDS}
       WHERE e.organization_id = :organizationId AND e.source_tx = tx.source_tx
         AND e.event_type IN (:createdType, :updatedType)
         AND e.record_type = :recordType AND e.record_id = r.record_id
      RETURNING e.event_type, e.record_id)
    INSERT INTO webhook_events (organization_id, ${EVENT_COLUMNS})
    SELECT :organizationId, ${EVENT_VALUES} FROM ${RECORDS}
     WHERE NOT EXISTS (
       SELECT 1 FROM removed
        WHERE removed.event_type = :createdType AND removed.record_id = r.record_id)
    ON CONFLICT DO NOTHING`,
};

const actorReplacements = ({ userId, system }: EventActor) => ({
  actorType: system ? "system" : "user",
  actorId: system ? null : userId,
});

/** One entry per record, with its field keys in the order they were given. */
const fieldKeysByRecord = ({ entityType, action, changes }: RecordEventInput) => {
  const byRecord = new Map<number, Set<string>>();
  for (const { recordId, fieldNames } of changes) {
    const keys = byRecord.get(Number(recordId)) ?? new Set<string>();
    byRecord.set(Number(recordId), keys);
    if (action !== "updated") continue;
    for (const name of fieldNames ?? []) {
      const key = webhookFieldKey(entityType, name);
      if (key) keys.add(key);
    }
  }
  return byRecord;
};

/**
 * Stores one event per changed record, merged with what this transaction
 * already stored for it. Without a transaction it uses one of its own.
 *
 * Await it before issuing other statements on the transaction: if the capture
 * fails, its rollback also undoes, without an error, whatever ran in parallel.
 * A savepoint that another function opens in parallel can also abort the
 * transaction, even when the capture succeeds.
 *
 * A record created and deleted in one transaction leaves no row, so a later
 * capture for it in that transaction stores an event again.
 */
export const captureWebhookEvents = async (
  input: RecordEventInput,
  transaction?: Transaction,
): Promise<void> => {
  const { entityType, action, changes, actor, organizationId } = input;
  const prefix = WEBHOOK_RECORD_TYPES[entityType];
  if (!prefix || changes.length === 0) return;

  await storeIfWanted(
    {
      prefix,
      action,
      organizationId,
      countRecords: () => new Set(changes.map(({ recordId }) => Number(recordId))).size,
    },
    async (tx) => {
      const records = [...fieldKeysByRecord(input)].map(([recordId, keys]) => ({
        id: newWebhookEventId(),
        record_id: recordId,
        changed_fields: [...keys],
      }));
      for (let offset = 0; offset < records.length; offset += INSERT_ROWS_CHUNK) {
        await sequelize.query(STATEMENTS[action], {
          replacements: {
            records: JSON.stringify(records.slice(offset, offset + INSERT_ROWS_CHUNK)),
            organizationId,
            recordType: prefix,
            eventType: `${prefix}.${action}`,
            createdType: `${prefix}.created`,
            updatedType: `${prefix}.updated`,
            deletedType: `${prefix}.deleted`,
            ...actorReplacements(actor),
          },
          transaction: tx,
        });
      }
    },
    transaction,
  );
};

/**
 * Stores the event of an approval request, once per outcome and transaction.
 * Await it before issuing other statements, as with captureWebhookEvents.
 */
export const captureApprovalEvent = async (
  input: ApprovalEventInput,
  transaction: Transaction,
): Promise<void> => {
  const { outcome, requestId, approvalEntityType, approvalEntityId, actor, organizationId } = input;
  if (approvalEntityType === "ai_action") return;

  await storeIfWanted(
    { prefix: "approval", action: outcome, organizationId, countRecords: () => 1 },
    async (tx) => {
      await sequelize.query(
        `INSERT INTO webhook_events
           (id, organization_id, event_type, record_type, record_id, source_tx,
            actor_type, actor_id, subject_type, subject_id, occurred_at)
         VALUES (:id, :organizationId, :eventType, 'approval_request', :requestId, ${WEBHOOK_SOURCE_TX},
                 :actorType, :actorId, :subjectType, :subjectId, NOW())
         ON CONFLICT DO NOTHING`,
        {
          replacements: {
            id: newWebhookEventId(),
            organizationId,
            eventType: `approval.${outcome}`,
            requestId,
            subjectType: webhookSubjectType(approvalEntityType || null),
            // The REST API accepts an entity id without its type.
            subjectId: approvalEntityType ? approvalEntityId : null,
            ...actorReplacements(actor),
          },
          transaction: tx,
        },
      );
    },
    transaction,
  );
};
