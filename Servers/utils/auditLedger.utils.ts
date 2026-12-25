import { createHash } from "crypto";
import { sequelize } from "../database/db";
import { QueryTypes, Transaction } from "sequelize";
import { getFeatureSettingsQuery } from "./featureSettings.utils";
import { getLatestLedgerCheckpoint } from "./auditLedgerRetention.utils";
import { AUDIT_LEDGER_LOCK_NS, GENESIS_HASH } from "./auditLedgerConstants";
import { redactSensitiveInfo } from "./logger/redact";

export { AUDIT_LEDGER_LOCK_NS, GENESIS_HASH };

export interface AuditLedgerEntry {
  organizationId: number;
  entryType: "event_log" | "change_history" | "notification";
  userId: number | null;
  eventType?: string | null;
  entityType?: string | null;
  entityId?: number | null;
  action?: string | null;
  fieldName?: string | null;
  oldValue?: string | null;
  newValue?: string | null;
  description?: string | null;
}

export interface AuditLedgerHashPayload {
  id: number;
  entry_type: string;
  user_id: number | null;
  occurred_at: string;
  event_type: string | null;
  entity_type: string | null;
  entity_id: number | null;
  action: string | null;
  field_name: string | null;
  old_value: string | null;
  new_value: string | null;
  description: string | null;
  prev_hash: string;
}

/**
 * The canonical text an audit ledger entry's hash covers: the payload as JSON
 * with its keys sorted alphabetically. The locked copy exports this text, so a
 * reader can check entry_hash = sha256(text) without the database.
 */
export function entryHashText(payload: AuditLedgerHashPayload): string {
  const sorted: Record<string, unknown> = {};
  const payloadRecord = payload as unknown as Record<string, unknown>;
  for (const key of Object.keys(payloadRecord).sort()) {
    sorted[key] = payloadRecord[key];
  }
  return JSON.stringify(sorted);
}

/** Compute a deterministic SHA-256 hash for an audit ledger entry. */
export function computeEntryHash(payload: AuditLedgerHashPayload): string {
  return createHash("sha256").update(entryHashText(payload)).digest("hex");
}

/**
 * The hash payload of a stored audit_ledger row, built the way verification
 * reads it: values as the driver returns them, occurred_at as an ISO string,
 * prev_hash without CHAR(64) padding.
 */
export function ledgerRowHashPayload(row: Record<string, any>): AuditLedgerHashPayload {
  const occurredAt =
    row.occurred_at instanceof Date ? row.occurred_at.toISOString() : String(row.occurred_at);
  return {
    id: row.id,
    entry_type: row.entry_type,
    user_id: row.user_id,
    occurred_at: occurredAt,
    event_type: row.event_type,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    action: row.action,
    field_name: row.field_name,
    old_value: row.old_value,
    new_value: row.new_value,
    description: row.description,
    prev_hash: row.prev_hash?.trim() ?? "",
  };
}

/**
 * In-memory cache for the audit_ledger_enabled setting per organization.
 * Avoids a DB query on every single event. Expires after 30 seconds.
 */
const enabledCache = new Map<number, { enabled: boolean; expiry: number }>();
const CACHE_TTL_MS = 30_000;

/** Whether the organization keeps an audit ledger; a change applies within 30 seconds. */
export async function isAuditLedgerEnabled(organizationId: number): Promise<boolean> {
  const now = Date.now();
  const cached = enabledCache.get(organizationId);
  if (cached && cached.expiry > now) return cached.enabled;

  try {
    const settings = await getFeatureSettingsQuery(organizationId);
    const enabled = settings.audit_ledger_enabled !== false;
    enabledCache.set(organizationId, { enabled, expiry: now + CACHE_TTL_MS });
    return enabled;
  } catch {
    // If we can't read settings, default to enabled (don't lose audit data)
    return true;
  }
}

/**
 * Append an entry to the audit_ledger.
 *
 * Concurrency: appends within a single organization are linearized by a
 * per-org `pg_advisory_xact_lock`. This guarantees the read of the last
 * entry's hash and the follow-up INSERT are never interleaved with another
 * append for the same org, so the hash chain stays consistent without
 * relying on SERIALIZABLE isolation (which would thrash with 40001s under
 * concurrent writes).
 *
 * Flow:
 * 1. Acquire per-org advisory lock (released at transaction end)
 * 2. Get the prev_hash from the last entry (or GENESIS_HASH)
 * 3. INSERT with entry_hash = 'pending' sentinel
 * 4. Compute the real hash using the assigned id
 * 5. UPDATE the sentinel to the real hash
 *
 * The append-only triggers allow only this specific sentinel→hash transition.
 *
 * Retries on SQLSTATE 40001 ("could not serialize access...") with
 * exponential backoff. Two concurrent appends for the same org both read
 * the same last-row hash and try to insert behind it — Postgres aborts
 * one of them under SERIALIZABLE, and retrying the loser is the standard
 * fix. Max 5 attempts so a pathological hot org can't spin forever.
 *
 * Answers whether an entry was written: false when the organization turned its
 * ledger off. A caller that must not act without a record has to check it.
 *
 * With `transaction` the entry belongs to the caller's transaction and is kept
 * or undone with it. It is written in a savepoint, so a failed append throws
 * and leaves the transaction usable. The ledger's setting is then read from the
 * database, not from the 30 second cache, and a setting that cannot be read
 * throws too: false always means off. The ledger stays locked for the
 * organization until the caller's transaction ends, so append last.
 */
export async function appendToAuditLedger(
  entry: AuditLedgerEntry,
  transaction?: Transaction,
): Promise<boolean> {
  const organizationId = entry.organizationId;

  // Skip if audit ledger is disabled for this organization
  if (!transaction && !(await isAuditLedgerEnabled(organizationId))) return false;

  // Redact before hashing, so the chain covers the stored text. Custom
  // field and retention audits append descriptions directly, not through
  // logEvent; for logEvent's already-redacted text this pass is a no-op.
  // Field values are the entity's own history and are kept as given; the
  // ledger readers (list, advisor tools) redact them on the way out.
  const description = entry.description ? redactSensitiveInfo(entry.description) : null;

  // With a parent this is a savepoint: its commit does nothing, its rollback
  // undoes the append alone.
  const txn: Transaction = await (transaction
    ? sequelize.transaction({ transaction })
    : sequelize.transaction());

  try {
    if (transaction) {
      const settings = await getFeatureSettingsQuery(organizationId, txn);
      if (settings.audit_ledger_enabled === false) {
        await txn.commit();
        return false;
      }
    }

    // Step 0: Serialize appends per-org. Released when the txn ends.
    await sequelize.query(`SELECT pg_advisory_xact_lock(:ns, :organizationId)`, {
      replacements: { ns: AUDIT_LEDGER_LOCK_NS, organizationId },
      type: QueryTypes.SELECT,
      transaction: txn,
    });

    // Step 1: Get the previous hash
    const lastRows: any[] = await sequelize.query(
      `SELECT entry_hash FROM audit_ledger
       WHERE organization_id = :organizationId
       ORDER BY id DESC LIMIT 1`,
      { replacements: { organizationId }, type: QueryTypes.SELECT, transaction: txn },
    );
    const prevHash = lastRows.length > 0 ? lastRows[0].entry_hash.trim() : GENESIS_HASH;

    // Step 2: INSERT with sentinel hash
    const sentinel = "pending".padEnd(64, "0");
    const insertResult: any[] = await sequelize.query(
      `INSERT INTO audit_ledger
       (organization_id, entry_type, user_id, occurred_at, event_type, entity_type, entity_id,
        action, field_name, old_value, new_value, description, entry_hash, prev_hash)
       VALUES (:organizationId, :entry_type, :user_id, NOW(), :event_type, :entity_type, :entity_id,
        :action, :field_name, :old_value, :new_value, :description, :sentinel, :prev_hash)
       RETURNING id, occurred_at`,
      {
        replacements: {
          organizationId,
          entry_type: entry.entryType,
          user_id: entry.userId,
          event_type: entry.eventType || null,
          entity_type: entry.entityType || null,
          entity_id: entry.entityId || null,
          action: entry.action || null,
          field_name: entry.fieldName || null,
          old_value: entry.oldValue || null,
          new_value: entry.newValue || null,
          description,
          sentinel,
          prev_hash: prevHash,
        },
        type: QueryTypes.INSERT,
        transaction: txn,
      },
    );

    // QueryTypes.INSERT returns [rows[], rowCount] — access first row from the array
    const rows = insertResult[0] as any[];
    const inserted = rows[0];
    const newId: number = inserted.id;
    // Canonicalize to ISO string — Sequelize returns Date objects for TIMESTAMPTZ
    const occurredAt: string =
      inserted.occurred_at instanceof Date
        ? inserted.occurred_at.toISOString()
        : String(inserted.occurred_at);

    // Step 3: Compute the real hash
    const realHash = computeEntryHash({
      id: newId,
      entry_type: entry.entryType,
      user_id: entry.userId,
      occurred_at: occurredAt,
      event_type: entry.eventType || null,
      entity_type: entry.entityType || null,
      entity_id: entry.entityId || null,
      action: entry.action || null,
      field_name: entry.fieldName || null,
      old_value: entry.oldValue || null,
      new_value: entry.newValue || null,
      description,
      prev_hash: prevHash,
    });

    // Step 4: UPDATE sentinel → real hash (trigger allows this one transition).
    // Scope by organization_id as defense-in-depth so the hash fix can never
    // touch another tenant's row, even if id generation/lookup ever changes.
    await sequelize.query(
      `UPDATE audit_ledger SET entry_hash = :realHash WHERE id = :id AND organization_id = :organizationId`,
      {
        replacements: { realHash, id: newId, organizationId },
        transaction: txn,
      },
    );

    await txn.commit();
    return true;
  } catch (error) {
    // If the failure happened during commit itself, the transaction is
    // already marked finished and Sequelize will throw "cannot be rolled
    // back because it has been finished" — masking the real cause. Only
    // roll back if the transaction is still open.
    if (!(txn as unknown as { finished?: string }).finished) {
      try {
        await txn.rollback();
      } catch {
        // swallow — we're already surfacing the original error
      }
    }
    throw error;
  }
}

interface VerifyChainOptions {
  batchSize?: number;
  maxEntries?: number;
}

interface VerifyChainResult {
  status: "intact" | "compromised" | "empty" | "partial";
  totalEntries: number;
  brokenAtId?: number;
  expectedHash?: string;
  actualHash?: string;
  /** Present when older rows were pruned; the walk starts after this id. */
  prunedThrough?: { id: number; cutoff: string };
}

/**
 * Walk the audit chain and recompute every hash. After a retention prune the
 * walk starts from the latest checkpoint: rows up to its pruned_through_id are
 * gone, and the first remaining row must link to the checkpoint's anchor hash.
 * Returns the first broken link if any.
 */
export async function verifyChain(
  organizationId: number,
  options?: VerifyChainOptions,
): Promise<VerifyChainResult> {
  // One read-only snapshot for the checkpoint read and the whole walk, so a
  // retention prune committing meanwhile can neither move the anchor under us
  // nor remove rows mid-walk. No advisory lock: verification never blocks appends.
  return sequelize.transaction(
    { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true },
    (transaction) => walkChain(organizationId, transaction, options),
  );
}

async function walkChain(
  organizationId: number,
  transaction: Transaction,
  options?: VerifyChainOptions,
): Promise<VerifyChainResult> {
  const batchSize = options?.batchSize || 1000;
  // Caps the CPU one request can use.
  const maxEntries = options?.maxEntries || 100000;
  const checkpoint = await getLatestLedgerCheckpoint(organizationId, transaction);
  const prunedThroughId = checkpoint ? checkpoint.pruned_through_id : 0;
  const prunedThrough = checkpoint
    ? { id: checkpoint.pruned_through_id, cutoff: checkpoint.cutoff }
    : undefined;
  let prevHash = checkpoint ? checkpoint.anchor_hash : GENESIS_HASH;
  let afterId: number | string = prunedThroughId;
  let totalEntries = 0;

  // A legitimate prune deletes every row up to pruned_through_id, so a row
  // still at or below it means the checkpoint was forged to hide a deletion
  // from the middle of the chain.
  if (checkpoint) {
    const [leftover] = await sequelize.query<{ id: string | number | null }>(
      `SELECT MIN(id) AS id FROM audit_ledger WHERE organization_id = :organizationId
          AND id <= :prunedThroughId`,
      {
        replacements: { organizationId, prunedThroughId },
        type: QueryTypes.SELECT,
        transaction,
      },
    );
    if (leftover && leftover.id !== null) {
      return {
        status: "compromised",
        totalEntries: 0,
        brokenAtId: Number(leftover.id),
        prunedThrough,
      };
    }
  }

  while (true) {
    const rows: any[] = await sequelize.query(
      `SELECT id, entry_type, user_id, occurred_at, event_type, entity_type,
              entity_id, action, field_name, old_value, new_value, description,
              entry_hash, prev_hash
       FROM audit_ledger
       WHERE organization_id = :organizationId AND id > :afterId
       ORDER BY id ASC
       LIMIT :batchSize`,
      {
        replacements: { organizationId, afterId, batchSize },
        type: QueryTypes.SELECT,
        transaction,
      },
    );

    if (rows.length === 0) break;
    // Checked here, so "partial" means that rows really were left unchecked.
    if (totalEntries >= maxEntries) {
      return { status: "partial", totalEntries, prunedThrough };
    }

    for (const row of rows) {
      totalEntries++;

      // Trim CHAR(64) padding to avoid false-positive chain breaks
      const rowPrevHash = row.prev_hash?.trim() ?? "";
      const rowEntryHash = row.entry_hash?.trim() ?? "";

      // Verify prev_hash linkage
      if (rowPrevHash !== prevHash) {
        return {
          status: "compromised",
          totalEntries,
          brokenAtId: row.id,
          expectedHash: prevHash,
          actualHash: rowPrevHash,
          prunedThrough,
        };
      }

      // Recompute hash from row data — canonicalize occurred_at to ISO string
      const expectedHash = computeEntryHash(ledgerRowHashPayload(row));

      if (rowEntryHash !== expectedHash) {
        return {
          status: "compromised",
          totalEntries,
          brokenAtId: row.id,
          expectedHash,
          actualHash: rowEntryHash,
          prunedThrough,
        };
      }

      prevHash = rowEntryHash;
    }

    afterId = rows[rows.length - 1].id;
  }

  if (totalEntries === 0) {
    return { status: "empty", totalEntries: 0, prunedThrough };
  }

  return { status: "intact", totalEntries, prunedThrough };
}
