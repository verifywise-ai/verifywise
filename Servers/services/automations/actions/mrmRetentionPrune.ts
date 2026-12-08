import { getAllOrganizationsQuery } from "../../../utils/organization.utils";
import { getMrmOrgSettings } from "../../../utils/mrmSettings.utils";
import { getRetentionCutoffQuery, pruneMetricsBatchQuery } from "../../../utils/mrmRetention.utils";
import { safeRecordRetentionRun } from "../../../utils/dataRetention.utils";
import logger from "../../../utils/logger/fileLogger";
import { inOrganizationScope } from "../../../utils/rlsScope.utils";

/**
 * MRM (Model Risk Management) — daily metric-retention prune.
 *
 * Removes benign (never warn/breach) mrm_metrics points older than the org's
 * retention window (mrm_org_settings.retention_months, default 25). Points
 * with any warn/breach evaluation are NEVER deleted — the examiner audit
 * trail is untouchable (see utils/mrmRetention.utils.ts for the guard).
 *
 * Batched (10k/batch) and capped (500 batches/run) so a pathological first
 * purge is bounded; the daily job picks up any remainder next day. Idempotent
 * — re-running only deletes what is now past cutoff.
 */

export const PRUNE_BATCH_SIZE = 10_000;
export const PRUNE_MAX_BATCHES = 500;

export interface RetentionPruneSummary {
  organization_id: number;
  cutoff: string;
  deleted: number;
  batches: number;
  capped: boolean;
}

/**
 * Prune one org. A failure records a failed mrm_metrics run (with what was
 * deleted before it) and is rethrown, so the all-orgs loop logs it.
 */
export async function runRetentionPrune(organizationId: number): Promise<RetentionPruneSummary> {
  let cutoff: string | null = null;
  let deleted = 0;
  let batches = 0;
  let capped = false;

  try {
    const settings = await getMrmOrgSettings(organizationId);
    const runCutoff = await getRetentionCutoffQuery(settings.retention_months);
    cutoff = runCutoff;

    for (;;) {
      if (batches >= PRUNE_MAX_BATCHES) {
        capped = true;
        break;
      }
      const n = await pruneMetricsBatchQuery(
        organizationId,
        settings.retention_months,
        PRUNE_BATCH_SIZE,
      );
      batches += 1;
      deleted += n;
      if (n < PRUNE_BATCH_SIZE) {
        break;
      }
    }

    await safeRecordRetentionRun({
      organizationId,
      recordType: "mrm_metrics",
      cutoff,
      deletedCount: deleted,
      status: capped ? "capped" : "success",
    });
    return { organization_id: organizationId, cutoff: runCutoff, deleted, batches, capped };
  } catch (error) {
    await safeRecordRetentionRun({
      organizationId,
      recordType: "mrm_metrics",
      cutoff,
      deletedCount: deleted,
      status: "failed",
      error,
    });
    throw error;
  }
}

/**
 * Prune every org — the BullMQ daily job entry point. Isolated per org so one
 * org's failure cannot block the others (mirrors runRevalidationSweepAllOrgs).
 */
export async function runRetentionPruneAllOrgs(): Promise<void> {
  const organizations = await getAllOrganizationsQuery();
  for (const org of organizations) {
    const organizationId = org.id;
    if (organizationId === undefined || organizationId === null) continue;
    try {
      // RLS: run the org's queries inside a scoped transaction; the catch
      // stays outside the scope so a failure rolls back and skips only this org.
      const summary = await inOrganizationScope(organizationId, () =>
        runRetentionPrune(organizationId),
      );
      if (summary.deleted > 0 || summary.capped) {
        logger.info(
          `MRM retention prune org ${organizationId}: deleted=${summary.deleted} batches=${summary.batches} capped=${summary.capped} cutoff=${summary.cutoff}`,
        );
      }
    } catch (error) {
      logger.error(`❌ MRM retention prune failed for org ${organizationId}:`, error);
    }
  }
}
