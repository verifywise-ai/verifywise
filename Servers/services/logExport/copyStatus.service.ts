/**
 * Status of the locked log copy (RFI gap B4b) for the app's own pages: the
 * audit ledger's progress row in ai_gateway_log_exports, and whether the
 * deployment switched the copy on (Helm logExport sets LOG_EXPORT_ENABLED on
 * the backend). The gateway reports its own log types itself.
 */
import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";

export interface LedgerCopyStatus {
  enabled: boolean;
  /** The last audit_ledger id the copy holds; 0 when nothing was copied. */
  exportedThrough: number;
  /**
   * occurred_at of that entry while it is still in the database. Once
   * retention has deleted it, the cutoff of the newest retention checkpoint
   * the copy covers, else the last successful copy's time.
   */
  copiedThroughTime: string | null;
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  /** A fixed text per failed step (never raw error output). */
  lastError: string | null;
  /** Set when the status itself could not be read; the other fields are empty. */
  statusUnavailable?: true;
}

export function isLogExportEnabled(): boolean {
  return process.env.LOG_EXPORT_ENABLED === "true";
}

const iso = (value: Date | string | null | undefined): string | null =>
  value == null ? null : new Date(value).toISOString();

export async function getLedgerCopyStatus(organizationId: number): Promise<LedgerCopyStatus> {
  const off: LedgerCopyStatus = {
    enabled: false,
    exportedThrough: 0,
    copiedThroughTime: null,
    lastSuccessAt: null,
    lastAttemptAt: null,
    lastError: null,
  };
  if (!isLogExportEnabled()) return off;

  const [row] = (await sequelize.query(
    `SELECT e.exported_through, e.last_success_at, e.last_attempt_at, e.last_error,
            al.occurred_at AS copied_through_time,
            (SELECT c.cutoff
               FROM audit_ledger_retention_checkpoints c
              WHERE c.organization_id = e.organization_id
                AND c.pruned_through_id <= e.exported_through
              ORDER BY c.pruned_through_id DESC, c.id DESC
              LIMIT 1) AS checkpoint_time
       FROM ai_gateway_log_exports e
       LEFT JOIN audit_ledger al
         ON al.organization_id = e.organization_id
        AND al.id = e.exported_through
      WHERE e.organization_id = :organizationId
        AND e.log_type = 'audit_ledger'`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  )) as Array<{
    exported_through: string | number;
    last_success_at: Date | null;
    last_attempt_at: Date | null;
    last_error: string | null;
    copied_through_time: Date | null;
    checkpoint_time: Date | null;
  }>;

  if (!row) return { ...off, enabled: true };
  const exportedThrough = Number(row.exported_through);
  // The entry at exportedThrough can be gone (retention deleted it after the
  // copy, or the copy started past a checkpoint): the copy still reaches it.
  const copiedThroughTime =
    row.copied_through_time ??
    (exportedThrough > 0 ? (row.checkpoint_time ?? row.last_success_at) : null);
  return {
    enabled: true,
    exportedThrough,
    copiedThroughTime: iso(copiedThroughTime),
    lastSuccessAt: iso(row.last_success_at),
    lastAttemptAt: iso(row.last_attempt_at),
    lastError: row.last_error,
  };
}
