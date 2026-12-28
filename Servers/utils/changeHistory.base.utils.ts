/**
 * Generic Change History Utilities
 *
 * Base utilities for tracking entity changes across all entity types.
 * These functions are entity-agnostic and work with any entity that has
 * a configuration defined in changeHistory.config.ts.
 *
 * Features:
 * - Entity-agnostic change recording
 * - Field value formatting with custom formatters
 * - Automatic change detection between old and new states
 * - Evidence attachment tracking
 * - Paginated history retrieval
 *
 * @module utils/changeHistory.base
 * @see {@link ../config/changeHistory.config.ts} for entity configurations
 */

import { sequelize } from "../database/db";
import { Transaction, QueryTypes } from "sequelize";
import {
  EntityType,
  FormatterContext,
  getEntityConfig,
  GENERIC_FORMATTERS,
  runInSavepoint,
} from "../config/changeHistory.config";
import { ValidationException } from "../domain.layer/exceptions/custom.exception";
import logger from "./logger/fileLogger";
import { appendToAuditLedger } from "./auditLedger.utils";
import { insertRows } from "./insertRows.utils";
import {
  captureWebhookEvents,
  type RecordEventInput,
} from "../services/webhooks/captureWebhookEvents";

/**
 * Escapes a PostgreSQL identifier safely (for table/column names)
 *
 * @param ident - The identifier to escape (alphanumeric + underscores)
 * @returns Safely escaped identifier wrapped in double quotes
 */
function escapePgName(ident: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(ident)) {
    throw new ValidationException("Invalid SQL identifier");
  }
  return '"' + ident.replace(/"/g, '""') + '"';
}

/**
 * Records that were deleted (archived, for a task) before this change. Their
 * history rows and ledger entries are written as usual, but no webhook event:
 * the receiver was already told they are gone.
 */
type AlreadyDeleted = ReadonlySet<number>;

const withoutDeleted = (
  changes: RecordEventInput["changes"],
  alreadyDeleted?: AlreadyDeleted,
): RecordEventInput["changes"] =>
  alreadyDeleted ? changes.filter(({ recordId }) => !alreadyDeleted.has(recordId)) : changes;

/** Who a webhook event names for changes recorded with these arguments. */
const eventActor = (changedByUserId: number | null, changedBySystem: boolean) => ({
  userId: changedBySystem ? null : changedByUserId,
  system: changedBySystem,
});

/** Writes one history row and its ledger entry: recordEntityChange without the webhook event. */
const insertChangeRow = async (
  entityType: EntityType,
  entityId: number,
  action: "created" | "updated" | "deleted",
  changedByUserId: number | null,
  organizationId: number,
  fieldName?: string,
  oldValue?: string,
  newValue?: string,
  transaction?: Transaction,
  changedBySystem = false,
  deferLedger?: (append: () => void) => void,
): Promise<void> => {
  try {
    const config = getEntityConfig(entityType);

    const tableName = escapePgName(config.tableName);
    const foreignKey = escapePgName(config.foreignKeyField);
    const actorId = changedBySystem ? null : changedByUserId;
    // Only name the column when it is set, so tables without it still work.
    const systemColumn = changedBySystem ? ", changed_by_system" : "";
    const systemValue = changedBySystem ? ", true" : "";

    await sequelize.query(
      `INSERT INTO ${tableName}
       (organization_id, ${foreignKey}, action, field_name, old_value, new_value, changed_by_user_id${systemColumn}, changed_at)
       VALUES (:organization_id, :entity_id, :action, :field_name, :old_value, :new_value, :changed_by_user_id${systemValue}, NOW())`,
      {
        replacements: {
          organization_id: organizationId,
          entity_id: entityId,
          action,
          field_name: fieldName || null,
          old_value: oldValue || null,
          new_value: newValue || null,
          changed_by_user_id: actorId,
        },
        transaction,
      },
    );

    // Append to tamper-proof audit ledger (fire-and-forget). The ledger writes
    // on its own connection, so inside a transaction it must wait for the
    // commit: an append-only entry for a change that later rolls back can
    // never be removed.
    const appendLedger = () =>
      appendToAuditLedger({
        organizationId,
        entryType: "change_history",
        userId: actorId,
        entityType,
        entityId,
        action,
        fieldName: fieldName || null,
        oldValue: oldValue || null,
        newValue: newValue || null,
      }).catch((err) => logger.error(`[audit_ledger] write failed: ${err}`));
    if (deferLedger) {
      deferLedger(appendLedger);
    } else if (transaction) {
      transaction.afterCommit(() => {
        appendLedger();
      });
    } else {
      appendLedger();
    }
  } catch (error) {
    logger.error(`Error recording ${entityType} change: ${error}`);
    throw error;
  }
};

/**
 * Record a single change for any entity type
 *
 * @param entityType - The type of entity being changed
 * @param entityId - The ID of the entity being changed
 * @param action - The action being performed ('created', 'updated', 'deleted')
 * @param changedByUserId - ID of the user making the change, or null for an
 *   unattended system job (the column is nullable; no user acted)
 * @param organizationId - Organization ID for tenant isolation
 * @param fieldName - Optional name of the field being changed
 * @param oldValue - Optional previous value of the field
 * @param newValue - Optional new value of the field
 * @param transaction - Optional database transaction
 * @param changedBySystem - True for a change made by an integration or job
 *   rather than a person: the row is stored with a null actor and
 *   changed_by_system = true (migration
 *   20261005130617-change-history-changed-by-system; not the ai_gateway_*
 *   tables). changedByUserId is ignored.
 * @param deferLedger - Takes the ledger append for a caller that runs it itself
 * @param alreadyDeleted - See AlreadyDeleted
 */
export const recordEntityChange = async (
  entityType: EntityType,
  entityId: number,
  action: "created" | "updated" | "deleted",
  changedByUserId: number | null,
  organizationId: number,
  fieldName?: string,
  oldValue?: string,
  newValue?: string,
  transaction?: Transaction,
  changedBySystem = false,
  deferLedger?: (append: () => void) => void,
  alreadyDeleted?: AlreadyDeleted,
): Promise<void> => {
  await insertChangeRow(
    entityType,
    entityId,
    action,
    changedByUserId,
    organizationId,
    fieldName,
    oldValue,
    newValue,
    transaction,
    changedBySystem,
    deferLedger,
  );
  await captureWebhookEvents(
    {
      entityType,
      action,
      changes: withoutDeleted([{ recordId: entityId, fieldNames: [fieldName] }], alreadyDeleted),
      actor: eventActor(changedByUserId, changedBySystem),
      organizationId,
    },
    transaction,
  );
};

/** Starts the ledger appends of rows already written: after the commit when on a transaction. */
const registerLedgerAppends = (appends: Array<() => void>, transaction?: Transaction): void => {
  for (const append of appends) {
    if (transaction) transaction.afterCommit(() => append());
    else append();
  }
};

/**
 * Runs `write`, which records several rows, and registers their ledger appends
 * once every row is written. A rollback to a savepoint does not remove a hook
 * that is already registered, so a row that fails after others would leave
 * append-only ledger entries for rows that no longer exist. Without a
 * transaction each row stands on its own and is appended as it is written.
 */
const withLedgerAfterAllRows = async (
  transaction: Transaction | undefined,
  write: (deferLedger?: (append: () => void) => void) => Promise<void>,
): Promise<void> => {
  if (!transaction) return write();
  const appends: Array<() => void> = [];
  await write((append) => appends.push(append));
  registerLedgerAppends(appends, transaction);
};

/**
 * Record multiple field changes for an entity
 *
 * @param entityType - The type of entity being changed
 * @param entityId - The ID of the entity being changed
 * @param changedByUserId - ID of the user making the change
 * @param organizationId - Organization ID for tenant isolation
 * @param changes - Array of field changes to record
 * @param transaction - Optional database transaction
 * @param changedBySystem - Record the changes as made by the system (see recordEntityChange)
 * @param deferLedger - Takes the ledger appends for a caller that registers them itself
 * @param alreadyDeleted - See AlreadyDeleted
 */
export const recordMultipleFieldChanges = async (
  entityType: EntityType,
  entityId: number,
  changedByUserId: number | null,
  organizationId: number,
  changes: Array<{ fieldName: string; oldValue: string; newValue: string }>,
  transaction?: Transaction,
  changedBySystem = false,
  deferLedger?: (append: () => void) => void,
  alreadyDeleted?: AlreadyDeleted,
): Promise<void> => {
  const write = async (defer?: (append: () => void) => void) => {
    for (const change of changes) {
      await insertChangeRow(
        entityType,
        entityId,
        "updated",
        changedByUserId,
        organizationId,
        change.fieldName,
        change.oldValue,
        change.newValue,
        transaction,
        changedBySystem,
        defer,
      );
    }
  };
  if (deferLedger) await write(deferLedger);
  else await withLedgerAfterAllRows(transaction, write);
  if (changes.length === 0) return;
  await captureWebhookEvents(
    {
      entityType,
      action: "updated",
      changes: withoutDeleted(
        [{ recordId: entityId, fieldNames: changes.map(({ fieldName }) => fieldName) }],
        alreadyDeleted,
      ),
      actor: eventActor(changedByUserId, changedBySystem),
      organizationId,
    },
    transaction,
  );
};

/**
 * Record the same change on many entities of one type in a single INSERT.
 * `changedBySystem` stores the rows with a null actor and
 * changed_by_system = true (see recordEntityChange); the entity's table must
 * then have that column (migration 20261005130617-change-history-changed-by-system;
 * not the ai_gateway_* tables). For `alreadyDeleted` see AlreadyDeleted.
 *
 * Audit ledger entries are appended one at a time after the transaction
 * commits: one per row would otherwise open that many concurrent ledger
 * transactions, all queued on the same per-org advisory lock and each holding
 * a pool connection.
 */
export const recordEntityChangeBulk = async (
  entityType: EntityType,
  entityIds: number[],
  action: "created" | "updated" | "deleted",
  changedByUserId: number | null,
  organizationId: number,
  fieldName: string,
  oldValue: string,
  newValue: string,
  transaction: Transaction,
  changedBySystem = false,
  alreadyDeleted?: AlreadyDeleted,
): Promise<void> => {
  if (entityIds.length === 0) return;
  const config = getEntityConfig(entityType);
  const tableName = escapePgName(config.tableName);
  const foreignKey = escapePgName(config.foreignKeyField);
  const actorId = changedBySystem ? null : changedByUserId;
  // Only name the column when it is set, so tables without it still work.
  const systemColumn = changedBySystem ? ", changed_by_system" : "";
  const actorValue = changedBySystem ? "NULL, true" : ":changed_by_user_id";

  await sequelize.query(
    `INSERT INTO ${tableName}
     (organization_id, ${foreignKey}, action, field_name, old_value, new_value, changed_by_user_id${systemColumn}, changed_at)
     SELECT :organization_id, entity_id, :action, :field_name, :old_value, :new_value, ${actorValue}, NOW()
       FROM unnest(ARRAY[:entity_ids]::int[]) AS entity_id`,
    {
      replacements: {
        organization_id: organizationId,
        entity_ids: entityIds,
        action,
        field_name: fieldName,
        old_value: oldValue,
        new_value: newValue,
        changed_by_user_id: actorId,
      },
      transaction,
    },
  );

  transaction.afterCommit(() => {
    void (async () => {
      for (const entityId of entityIds) {
        await appendToAuditLedger({
          organizationId,
          entryType: "change_history",
          userId: actorId,
          entityType,
          entityId,
          action,
          fieldName,
          oldValue,
          newValue,
        }).catch((err) => logger.error(`[audit_ledger] write failed: ${err}`));
      }
    })();
  });

  await captureWebhookEvents(
    {
      entityType,
      action,
      changes: withoutDeleted(
        entityIds.map((recordId) => ({ recordId, fieldNames: [fieldName] })),
        alreadyDeleted,
      ),
      actor: eventActor(changedByUserId, changedBySystem),
      organizationId,
    },
    transaction,
  );
};

/**
 * Record field changes made by one user, or by the system, to many entities of
 * one type, each with its own old and new values, in one INSERT per 1000 rows:
 * the rows recordMultipleFieldChanges would write one at a time for each entity.
 * `changedBySystem` and `alreadyDeleted` work as in recordEntityChangeBulk.
 * Audit ledger entries are appended one at a time after the commit, as in
 * recordEntityChangeBulk.
 */
export const recordFieldChangesBulk = async (
  entityType: EntityType,
  changes: Array<{ entityId: number; fieldName: string; oldValue: string; newValue: string }>,
  changedByUserId: number | null,
  organizationId: number,
  transaction: Transaction,
  changedBySystem = false,
  alreadyDeleted?: AlreadyDeleted,
): Promise<void> => {
  if (changes.length === 0) return;
  const config = getEntityConfig(entityType);
  const actorId = changedBySystem ? null : changedByUserId;
  await insertRows(
    config.tableName,
    changes.map((change) => ({
      organization_id: organizationId,
      [config.foreignKeyField]: change.entityId,
      action: "updated",
      field_name: change.fieldName || null,
      old_value: change.oldValue || null,
      new_value: change.newValue || null,
      changed_by_user_id: actorId,
      // Only name the column when it is set, so tables without it still work.
      ...(changedBySystem ? { changed_by_system: true } : {}),
    })),
    { transaction, sqlValues: { changed_at: "NOW()" } },
  );

  transaction.afterCommit(() => {
    void (async () => {
      for (const change of changes) {
        await appendToAuditLedger({
          organizationId,
          entryType: "change_history",
          userId: actorId,
          entityType,
          entityId: change.entityId,
          action: "updated",
          fieldName: change.fieldName || null,
          oldValue: change.oldValue || null,
          newValue: change.newValue || null,
        }).catch((err) => logger.error(`[audit_ledger] write failed: ${err}`));
      }
    })();
  });

  await captureWebhookEvents(
    {
      entityType,
      action: "updated",
      changes: withoutDeleted(
        changes.map(({ entityId, fieldName }) => ({ recordId: entityId, fieldNames: [fieldName] })),
        alreadyDeleted,
      ),
      actor: eventActor(changedByUserId, changedBySystem),
      organizationId,
    },
    transaction,
  );
};

/**
 * Record the same field change on many entities of one type in a single
 * INSERT, for unattended jobs that touch many rows at once. Rows carry a null
 * actor and changed_by_system = true, so the history panel shows "System"
 * rather than mistaking them for a deleted user's change.
 */
export const recordEntityFieldChangeBulk = async (
  entityType: EntityType,
  entityIds: number[],
  organizationId: number,
  fieldName: string,
  oldValue: string,
  newValue: string,
  transaction: Transaction,
): Promise<void> =>
  recordEntityChangeBulk(
    entityType,
    entityIds,
    "updated",
    null,
    organizationId,
    fieldName,
    oldValue,
    newValue,
    transaction,
    true,
  );

/**
 * Get change history for a specific entity with pagination support
 *
 * @param entityType - The type of entity to get history for
 * @param entityId - The ID of the entity
 * @param organizationId - Organization ID for tenant isolation
 * @param limit - Maximum number of records to return (default: 100)
 * @param offset - Number of records to skip (default: 0)
 * @returns Object containing data array, hasMore flag, and total count
 */
export const getEntityChangeHistory = async (
  entityType: EntityType,
  entityId: number,
  organizationId: number,
  limit: number = 100,
  offset: number = 0,
): Promise<{ data: any[]; hasMore: boolean; total: number }> => {
  try {
    const config = getEntityConfig(entityType);

    const tableName = escapePgName(config.tableName);
    const foreignKey = escapePgName(config.foreignKeyField);

    // Get total count
    const countResult: any[] = await sequelize.query(
      `SELECT COUNT(*) as count
       FROM ${tableName}
       WHERE organization_id = :organization_id AND ${foreignKey} = :entity_id`,
      {
        replacements: { organization_id: organizationId, entity_id: entityId },
        type: QueryTypes.SELECT,
      },
    );
    const total = parseInt(countResult[0]?.count || "0", 10);

    // Get paginated history
    const history = await sequelize.query(
      `SELECT
        ch.*,
        u.name as user_name,
        u.surname as user_surname,
        u.email as user_email
       FROM ${tableName} ch
       LEFT JOIN users u ON ch.changed_by_user_id = u.id
       WHERE ch.organization_id = :organization_id AND ch.${foreignKey} = :entity_id
       ORDER BY ch.changed_at DESC, ch.id DESC
       LIMIT :limit OFFSET :offset`,
      {
        replacements: { organization_id: organizationId, entity_id: entityId, limit, offset },
        type: QueryTypes.SELECT,
      },
    );

    return {
      data: history,
      hasMore: offset + history.length < total,
      total,
    };
  } catch (error) {
    logger.error(`Error fetching ${entityType} change history: ${error}`);
    throw error;
  }
};

/**
 * Format field value for display using entity-specific formatters
 *
 * Includes error handling - if formatter fails, falls back to raw value.
 *
 * @param entityType - The type of entity
 * @param fieldName - The name of the field being formatted
 * @param value - The value to format
 * @param context - Organization (tenant-scopes lookups) and transaction for
 *   formatters that resolve ids to names
 * @returns Formatted string representation of the value
 */
export const formatFieldValue = async (
  entityType: EntityType,
  fieldName: string,
  value: any,
  context?: FormatterContext,
): Promise<string> => {
  if (value === null || value === undefined || value === "") {
    return "-";
  }

  try {
    const config = getEntityConfig(entityType);

    // Check if entity has a custom formatter for this field
    if (config.fieldFormatters && config.fieldFormatters[fieldName]) {
      return await config.fieldFormatters[fieldName](value, context);
    }

    // Default to text formatter
    return await GENERIC_FORMATTERS.text(value);
  } catch (error) {
    // If formatter fails, log error and return raw value as fallback
    logger.error(
      `Error formatting field "${fieldName}" for ${entityType}: ${error} Value: ${JSON.stringify(value)}`,
    );
    // Return stringified raw value as safe fallback
    return String(value);
  }
};

/**
 * Get formatted field name (from config or auto-format)
 *
 * @param entityType - The type of entity
 * @param fieldName - The database field name
 * @returns Human-readable field label from config or the original name
 */
export const getFieldLabel = (entityType: EntityType, fieldName: string): string => {
  const config = getEntityConfig(entityType);
  return config.fieldLabels[fieldName] || fieldName;
};

/**
 * Track changes between old and new entity data
 *
 * Compares old and new data objects and returns an array of detected changes.
 *
 * @param entityType - The type of entity being tracked
 * @param oldData - The original entity data
 * @param newData - The updated entity data
 * @returns Array of field changes with formatted old and new values
 */
export const trackEntityChanges = async (
  entityType: EntityType,
  oldData: any,
  newData: any,
  context?: FormatterContext,
  formatCache?: Map<string, Promise<string>>,
): Promise<Array<{ fieldName: string; oldValue: string; newValue: string }>> => {
  // A bulk edit diffs many rows with the same values: with a cache each
  // distinct value is formatted (and looked up) once for the whole batch.
  const format = (field: string, value: unknown): Promise<string> => {
    if (!formatCache) return formatFieldValue(entityType, field, value, context);
    const key = `${field}\u0000${typeof value}\u0000${JSON.stringify(value)}`;
    let formatted = formatCache.get(key);
    if (!formatted) {
      formatted = formatFieldValue(entityType, field, value, context);
      formatCache.set(key, formatted);
    }
    return formatted;
  };
  const changes: Array<{
    fieldName: string;
    oldValue: string;
    newValue: string;
  }> = [];
  const config = getEntityConfig(entityType);

  for (const field of config.fieldsToTrack) {
    const oldValue = oldData[field];
    const newValue = newData[field];

    // Skip if field is not being updated
    if (newValue === undefined) continue;

    // A field with a comparison key is compared on it before anything is
    // formatted, so an unchanged value runs no formatter lookups.
    const compare = config.fieldComparators?.[field];
    if (compare && compare(oldValue) === compare(newValue)) continue;

    // Format values for comparison
    const oldValueStr = await format(field, oldValue);
    const newValueStr = await format(field, newValue);

    // Record change if values differ (by the field's comparison key when it has one)
    if (compare || oldValueStr !== newValueStr) {
      changes.push({
        fieldName: getFieldLabel(entityType, field),
        oldValue: oldValueStr,
        newValue: newValueStr,
      });
    }
  }

  return changes;
};

/**
 * The written values of the keys an UPDATE set, read back from its RETURNING
 * row. Diffing these instead of the request values compares what the
 * database stored on both sides: Postgres has already cast form strings such
 * as "false" or a long date string to the column types, so an unchanged
 * value never shows as a change. Accepts a plain row or a sequelize instance.
 */
export const writtenValues = (
  returned: unknown,
  updateValues: Record<string, unknown>,
): Record<string, unknown> => {
  if (!returned || typeof returned !== "object") return updateValues;
  const row =
    typeof (returned as { get?: unknown }).get === "function"
      ? (returned as { get: (o: { plain: true }) => Record<string, unknown> }).get({ plain: true })
      : (returned as Record<string, unknown>);
  return Object.fromEntries(
    Object.keys(updateValues)
      .filter((key) => key in row)
      .map((key) => [key, row[key]]),
  );
};

/**
 * Best-effort field-level history for an UPDATE already expressed as a
 * set-values object (the values going into the SET clause). Callers snapshot
 * the tracked columns before updating, pass the values they actually write,
 * and this diffs, formats and records the changes on the same transaction.
 *
 * A caller that cannot name the acting user (e.g. an advisor write tool,
 * which only receives an organization id) should omit `changedBy` entirely:
 * the change is then recorded as made by the system rather than mislabeled as
 * an anonymous user.
 *
 * History must never fail the underlying edit: on a transaction the work runs
 * in a savepoint, and any error is logged and swallowed, matching the
 * model-lifecycle extension's guarantee.
 */
export const recordUpdateChanges = async (
  entityType: EntityType,
  entityId: number,
  before: Record<string, unknown> | null | undefined,
  updateValues: Record<string, unknown>,
  changedBy: number | null | undefined,
  organizationId: number,
  transaction?: Transaction,
  alreadyDeleted?: AlreadyDeleted,
): Promise<void> => {
  if (!before) return;
  try {
    // Name lookups already run in their own savepoints.
    const changes = await trackEntityChanges(entityType, before, updateValues, {
      organizationId,
      transaction,
    });
    if (changes.length === 0) return;
    const changedBySystem = changedBy === undefined;
    // A savepoint keeps a failed history write from aborting the caller's
    // transaction, which would fail the edit at its next statement. Ledger
    // appends wait until every row is written: a rolled-back row must not
    // leave an append-only ledger entry behind.
    const ledgerAppends: Array<() => void> = [];
    await runInSavepoint(
      () =>
        recordMultipleFieldChanges(
          entityType,
          entityId,
          changedBy ?? null,
          organizationId,
          changes,
          transaction,
          changedBySystem,
          (append) => ledgerAppends.push(append),
          alreadyDeleted,
        ),
      transaction,
    );
    registerLedgerAppends(ledgerAppends, transaction);
  } catch (error) {
    logger.error(`Error recording ${entityType} change history: ${error}`);
  }
};

/**
 * Build history entries for fields the caller has already decided changed
 * (for example from the same diff that drives its UPDATE), so the history
 * matches the write exactly. Unlike trackEntityChanges this does not compare
 * values again; it only keeps tracked fields and formats old/new values.
 * `context` tenant-scopes any id-to-name lookups and runs them on the given
 * transaction.
 */
export const formatEntityFieldChanges = async (
  entityType: EntityType,
  oldData: Record<string, unknown>,
  newData: Record<string, unknown>,
  changedFields: string[],
  context?: FormatterContext,
): Promise<Array<{ fieldName: string; oldValue: string; newValue: string }>> => {
  const config = getEntityConfig(entityType);
  const changes: Array<{ fieldName: string; oldValue: string; newValue: string }> = [];
  for (const field of config.fieldsToTrack) {
    if (!changedFields.includes(field)) continue;
    changes.push({
      fieldName: getFieldLabel(entityType, field),
      oldValue: await formatFieldValue(entityType, field, oldData[field], context),
      newValue: await formatFieldValue(entityType, field, newData[field], context),
    });
  }
  return changes;
};

/**
 * Record entity creation with initial field values
 *
 * Records each non-empty initial field as a 'created' change entry.
 *
 * @param entityType - The type of entity being created
 * @param entityId - The ID of the newly created entity
 * @param changedByUserId - ID of the user creating the entity; null with changedBySystem
 * @param organizationId - Organization ID for tenant isolation
 * @param entityData - The initial entity data
 * @param transaction - Optional database transaction
 * @param changedBySystem - True when an integration, not a user, creates the entity
 */
export const recordEntityCreation = async (
  entityType: EntityType,
  entityId: number,
  changedByUserId: number | null,
  organizationId: number,
  entityData: any,
  transaction?: Transaction,
  changedBySystem = false,
): Promise<void> => {
  // Tenant-scoped name lookups, on the creating transaction.
  const changes = await creationChanges(entityType, entityData, { organizationId, transaction });
  await withLedgerAfterAllRows(transaction, async (deferLedger) => {
    for (const change of changes) {
      await insertChangeRow(
        entityType,
        entityId,
        "created",
        changedByUserId,
        organizationId,
        change.fieldName,
        "-",
        change.newValue,
        transaction,
        changedBySystem,
        deferLedger,
      );
    }
  });
  if (changes.length === 0) return;
  await captureWebhookEvents(
    {
      entityType,
      action: "created",
      changes: [{ recordId: entityId }],
      actor: eventActor(changedByUserId, changedBySystem),
      organizationId,
    },
    transaction,
  );
};

/**
 * The 'created' entries recordEntityCreation writes for one entity: each
 * non-empty tracked field, labelled and formatted. `lookupCache` shares the
 * results of formatters that look rows up (user names and the like) across
 * calls, so a bulk caller resolves each distinct value once.
 */
const creationChanges = async (
  entityType: EntityType,
  entityData: Record<string, unknown>,
  context: FormatterContext,
  lookupCache?: Map<string, string>,
): Promise<Array<{ fieldName: string; newValue: string }>> => {
  const config = getEntityConfig(entityType);
  const changes: Array<{ fieldName: string; newValue: string }> = [];
  for (const field of config.fieldsToTrack) {
    const value = entityData[field];
    if (value === undefined || value === null || value === "") continue;
    const cacheKey =
      lookupCache && config.fieldFormatters?.[field]
        ? `${field}\u0000${JSON.stringify(value)}`
        : undefined;
    let newValue = cacheKey !== undefined ? lookupCache!.get(cacheKey) : undefined;
    if (newValue === undefined) {
      newValue = await formatFieldValue(entityType, field, value, context);
      if (cacheKey !== undefined) lookupCache!.set(cacheKey, newValue);
    }
    changes.push({ fieldName: getFieldLabel(entityType, field), newValue });
  }
  return changes;
};

/** History rows per INSERT in recordEntityCreationBulk. */
const CREATION_BULK_CHUNK = 1000;

/**
 * recordEntityCreation for many entities created by one user in one
 * transaction (a spreadsheet import): the same rows, written with a few
 * multi-row INSERTs instead of one statement per field. Each distinct
 * looked-up value (an owner, an approver) is resolved once. Audit ledger
 * entries are appended one at a time after the transaction commits, as in
 * recordEntityFieldChangeBulk, so a rolled-back import leaves none and the
 * ledger's per-org lock is not flooded.
 *
 * Errors propagate: the caller decides whether a failed history write fails
 * its own work.
 */
export const recordEntityCreationBulk = async (
  entityType: EntityType,
  entities: Array<{ id: number; data: Record<string, unknown> }>,
  changedByUserId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  const config = getEntityConfig(entityType);
  const tableName = escapePgName(config.tableName);
  const foreignKey = escapePgName(config.foreignKeyField);
  const context: FormatterContext = { organizationId, transaction };
  const lookupCache = new Map<string, string>();

  const rows: Array<{ entityId: number; fieldName: string; newValue: string | null }> = [];
  for (const entity of entities) {
    for (const change of await creationChanges(entityType, entity.data, context, lookupCache)) {
      // recordEntityChange stores an empty value as NULL.
      rows.push({
        entityId: entity.id,
        fieldName: change.fieldName,
        newValue: change.newValue || null,
      });
    }
  }
  if (rows.length === 0) return;

  for (let start = 0; start < rows.length; start += CREATION_BULK_CHUNK) {
    const chunk = rows.slice(start, start + CREATION_BULK_CHUNK);
    await sequelize.query(
      `INSERT INTO ${tableName}
       (organization_id, ${foreignKey}, action, field_name, old_value, new_value, changed_by_user_id, changed_at)
       SELECT :organization_id, t.entity_id, 'created', t.field_name, '-', t.new_value, :changed_by_user_id, NOW()
         FROM unnest(ARRAY[:entity_ids]::int[], ARRAY[:field_names]::text[], ARRAY[:new_values]::text[])
           AS t(entity_id, field_name, new_value)`,
      {
        replacements: {
          organization_id: organizationId,
          changed_by_user_id: changedByUserId,
          entity_ids: chunk.map((r) => r.entityId),
          field_names: chunk.map((r) => r.fieldName),
          new_values: chunk.map((r) => r.newValue),
        },
        transaction,
      },
    );
  }

  transaction.afterCommit(() => {
    void (async () => {
      for (const row of rows) {
        await appendToAuditLedger({
          organizationId,
          entryType: "change_history",
          userId: changedByUserId,
          entityType,
          entityId: row.entityId,
          action: "created",
          fieldName: row.fieldName,
          oldValue: "-",
          newValue: row.newValue,
        }).catch((err) => logger.error(`[audit_ledger] write failed: ${err}`));
      }
    })();
  });

  // Only entities with a tracked value have history, and so an event.
  const recordIds = [...new Set(rows.map((row) => row.entityId))];
  await captureWebhookEvents(
    {
      entityType,
      action: "created",
      changes: recordIds.map((recordId) => ({ recordId })),
      actor: eventActor(changedByUserId, false),
      organizationId,
    },
    transaction,
  );
};

/** The field name a deletion is recorded under, e.g. "Model Risk". */
const deletionFieldName = (entityType: EntityType): string =>
  entityType
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

/**
 * Record entity deletion
 *
 * Records a 'deleted' change entry for the entity.
 *
 * @param entityType - The type of entity being deleted
 * @param entityId - The ID of the entity being deleted
 * @param changedByUserId - ID of the user deleting the entity; null with changedBySystem
 * @param organizationId - Organization ID for tenant isolation
 * @param transaction - Optional database transaction
 * @param changedBySystem - Record the deletion as the system's (see recordEntityChange)
 */
export const recordEntityDeletion = async (
  entityType: EntityType,
  entityId: number,
  changedByUserId: number | null,
  organizationId: number,
  transaction?: Transaction,
  changedBySystem = false,
): Promise<void> => {
  await recordEntityChange(
    entityType,
    entityId,
    "deleted",
    changedByUserId,
    organizationId,
    deletionFieldName(entityType),
    "Active",
    "Deleted",
    transaction,
    changedBySystem,
  );
};

/**
 * Record that a soft-deleted entity was restored: the mirror of
 * recordEntityDeletion, an 'updated' entry from "Deleted" back to "Active".
 */
export const recordEntityRestoration = async (
  entityType: EntityType,
  entityId: number,
  changedByUserId: number | null,
  organizationId: number,
  transaction?: Transaction,
  changedBySystem = false,
): Promise<void> => {
  await recordEntityChange(
    entityType,
    entityId,
    "updated",
    changedByUserId,
    organizationId,
    deletionFieldName(entityType),
    "Deleted",
    "Active",
    transaction,
    changedBySystem,
  );
};

/** recordEntityDeletion for many entities of one type, in one INSERT. */
export const recordEntityDeletionBulk = async (
  entityType: EntityType,
  entityIds: number[],
  changedByUserId: number | null,
  organizationId: number,
  transaction: Transaction,
  changedBySystem = false,
): Promise<void> =>
  recordEntityChangeBulk(
    entityType,
    entityIds,
    "deleted",
    changedByUserId,
    organizationId,
    deletionFieldName(entityType),
    "Active",
    "Deleted",
    transaction,
    changedBySystem,
  );

/**
 * Record evidence being added to an entity
 *
 * Note: This is specific to entities that can have evidence mapped.
 *
 * @param entityType - The type of entity receiving evidence
 * @param entityId - The ID of the entity
 * @param changedByUserId - ID of the user adding the evidence
 * @param organizationId - Organization ID for tenant isolation
 * @param evidenceName - Name of the evidence being added
 * @param evidenceType - Type of the evidence being added
 * @param transaction - Optional database transaction
 */
export const recordEvidenceAddedToEntity = async (
  entityType: EntityType,
  entityId: number,
  changedByUserId: number,
  organizationId: number,
  evidenceName: string,
  evidenceType: string,
  transaction?: Transaction,
): Promise<void> => {
  await recordEntityChange(
    entityType,
    entityId,
    "updated",
    changedByUserId,
    organizationId,
    "Evidence added",
    "-",
    `${evidenceName} (${evidenceType})`,
    transaction,
  );
};

/**
 * Record evidence being removed from an entity
 *
 * Note: This is specific to entities that can have evidence mapped.
 *
 * @param entityType - The type of entity losing evidence
 * @param entityId - The ID of the entity
 * @param changedByUserId - ID of the user removing the evidence
 * @param organizationId - Organization ID for tenant isolation
 * @param evidenceName - Name of the evidence being removed
 * @param evidenceType - Type of the evidence being removed
 * @param transaction - Optional database transaction
 */
export const recordEvidenceRemovedFromEntity = async (
  entityType: EntityType,
  entityId: number,
  changedByUserId: number,
  organizationId: number,
  evidenceName: string,
  evidenceType: string,
  transaction?: Transaction,
): Promise<void> => {
  await recordEntityChange(
    entityType,
    entityId,
    "updated",
    changedByUserId,
    organizationId,
    "Evidence removed",
    `${evidenceName} (${evidenceType})`,
    "-",
    transaction,
  );
};

/**
 * Record evidence field changes for a specific entity
 *
 * Note: This is specific to entities that can have evidence mapped.
 *
 * @param entityType - The type of entity
 * @param entityId - The ID of the entity
 * @param changedByUserId - ID of the user making the change
 * @param organizationId - Organization ID for tenant isolation
 * @param evidenceName - Name of the evidence being modified
 * @param fieldName - Name of the evidence field being changed
 * @param oldValue - Previous value of the field
 * @param newValue - New value of the field
 * @param transaction - Optional database transaction
 */
export const recordEvidenceFieldChangeForEntity = async (
  entityType: EntityType,
  entityId: number,
  changedByUserId: number,
  organizationId: number,
  evidenceName: string,
  fieldName: string,
  oldValue: string,
  newValue: string,
  transaction?: Transaction,
): Promise<void> => {
  await recordEntityChange(
    entityType,
    entityId,
    "updated",
    changedByUserId,
    organizationId,
    `Evidence: ${evidenceName} - ${fieldName}`,
    oldValue,
    newValue,
    transaction,
  );
};
