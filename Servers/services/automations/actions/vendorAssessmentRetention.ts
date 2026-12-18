import { appendToAuditLedger } from "../../../utils/auditLedger.utils";
import logger from "../../../utils/logger/fileLogger";
import { inOrganizationQueryScope } from "../../../utils/rlsScope.utils";
import {
  deleteExpiredAssessmentsQuery,
  listExtensionOrganizationsQuery,
} from "../../../utils/vendorAssessments/schedule.utils";
import { VENDOR_ASSESSMENTS_EXTENSION_KEY } from "../../../domain.layer/interfaces/i.vendorAssessment";
import { VENDOR_ASSESSMENT_ENTITY } from "../../vendorAssessments/portalAudit.service";

/** The periods an Admin can choose, in months. The setting's other value, 0, keeps everything. */
export const RETENTION_MONTHS = [12, 24, 36, 60, 84, 120] as const;
const BATCH_SIZE = 100;
const MAX_BATCHES = 100;

/**
 * The period an organization set, or null when it keeps assessments indefinitely: the
 * default, and also what any value that is not one of the offered periods means, so a
 * damaged setting never deletes anything.
 */
export function retentionMonths(configuration: Record<string, unknown> | null): number | null {
  const months = Number(configuration?.retention_months);
  return (RETENTION_MONTHS as readonly number[]).includes(months) ? months : null;
}

/**
 * Deletes the closed assessments of one organization that are older than its period, in
 * batches, each its own transaction. Every deletion is written to the audit ledger by id.
 * Answers how many were deleted.
 */
export async function runVendorAssessmentRetention(
  organizationId: number,
  months: number,
  now: Date = new Date(),
): Promise<number> {
  return inOrganizationQueryScope(organizationId, async () => {
    let deleted = 0;
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      const ids = await deleteExpiredAssessmentsQuery(organizationId, months, now, BATCH_SIZE);
      for (const id of ids) {
        try {
          await appendToAuditLedger({
            organizationId,
            entryType: "event_log",
            userId: null,
            eventType: "Delete",
            entityType: VENDOR_ASSESSMENT_ENTITY,
            entityId: id,
            description: `Vendor assessment ${id}: deleted with its answers and evidence files after the retention period of ${months} months`,
          });
        } catch (error) {
          logger.error(`Vendor assessment retention: ledger entry for ${id} failed:`, error);
        }
      }
      deleted += ids.length;
      if (ids.length < BATCH_SIZE) break;
    }
    return deleted;
  });
}

/**
 * Daily: applies the retention period of every organization that set one. It runs whether
 * the extension is on or off: a period that was chosen still applies to what was stored.
 * An organization that never chose a period is not touched.
 */
export async function runVendorAssessmentRetentionAllOrgs(now: Date = new Date()): Promise<void> {
  const organizations = await listExtensionOrganizationsQuery(VENDOR_ASSESSMENTS_EXTENSION_KEY);
  for (const { organization_id: organizationId, configuration } of organizations) {
    const months = retentionMonths(configuration);
    if (months === null) continue;
    try {
      const deleted = await runVendorAssessmentRetention(organizationId, months, now);
      if (deleted > 0) {
        logger.info(
          `Vendor assessment retention: deleted ${deleted} closed assessments of organization ${organizationId}`,
        );
      }
    } catch (error) {
      logger.error(`Vendor assessment retention failed for organization ${organizationId}:`, error);
    }
  }
}
