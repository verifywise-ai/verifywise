/**
 * Status of the locked log copy for the app's own pages: the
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
  /** occurred_at of that entry while it is still in the database; null once it is gone. */
  copiedThroughTime: string | null;
  /** True when something was copied but retention has since deleted the entry at exportedThrough. */
  copiedEntryPruned: boolean;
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
    copiedEntryPruned: false,
    lastSuccessAt: null,
    lastAttemptAt: null,
    lastError: null,
  };
  if (!isLogExportEnabled()) return off;

  const [row] = (await sequelize.query(
    `SELECT e.exported_through, e.last_success_at, e.last_attempt_at, e.last_error,
            al.occurred_at AS copied_through_time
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
  }>;

  if (!row) return { ...off, enabled: true };
  const exportedThrough = Number(row.exported_through);
  // The entry at exportedThrough can be gone (retention deleted it after the
  // copy). No time is guessed for it: the page says retention removed it.
  const copiedEntryPruned = exportedThrough > 0 && row.copied_through_time == null;
  return {
    enabled: true,
    exportedThrough,
    copiedThroughTime: iso(row.copied_through_time),
    copiedEntryPruned,
    lastSuccessAt: iso(row.last_success_at),
    lastAttemptAt: iso(row.last_attempt_at),
    lastError: row.last_error,
  };
}
