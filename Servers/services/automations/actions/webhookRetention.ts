import {
  RETENTION_BATCH_SIZE,
  RETENTION_MAX_BATCHES,
  RetentionRunStatus,
  safeRecordRetentionRun,
} from "../../../utils/dataRetention.utils";
import logger from "../../../utils/logger/fileLogger";
import { getAllOrganizationsQuery } from "../../../utils/organization.utils";
import { inOrganizationQueryScope } from "../../../utils/rlsScope.utils";
import { pruneWebhookEvents } from "../../../utils/webhookDelivery.utils";

const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 30;
/** So many in a row are no longer a lock conflict with a delivery. */
const MAX_FAILED_IN_A_ROW = 3;
/** Stored with a failed run. A database error could quote its statement, so it is not. */
const FAILED = "The cleanup of webhook events did not finish.";

const causeOf = (error: unknown): string => {
  const { name, original } = (error ?? {}) as { name?: string; original?: { code?: string } };
  return [name ?? "unknown error", original?.code].filter(Boolean).join(" ");
};

/**
 * Deletes the webhook events of one organization that are older than 30 days,
 * with their deliveries and attempts, and records the run. Returns the number
 * of events deleted. A run that reaches the limit of batches is "capped", and
 * the next day goes on.
 */
export const runWebhookRetention = (
  organizationId: number,
  now: Date = new Date(),
): Promise<number> =>
  inOrganizationQueryScope(organizationId, async () => {
    const cutoff = new Date(now.getTime() - KEEP_DAYS * DAY_MS);
    let deletedCount = 0;
    let failedInARow = 0;
    let status: RetentionRunStatus = "capped";

    for (let batch = 0; batch < RETENTION_MAX_BATCHES; batch++) {
      try {
        const deleted = await pruneWebhookEvents(organizationId, cutoff, RETENTION_BATCH_SIZE);
        failedInARow = 0;
        deletedCount += deleted;
        if (deleted < RETENTION_BATCH_SIZE) {
          status = "success";
          break;
        }
      } catch (error) {
        logger.error(
          `Webhook retention: a batch failed (organization ${organizationId}): ${causeOf(error)}`,
        );
        failedInARow += 1;
        if (failedInARow === MAX_FAILED_IN_A_ROW) {
          status = "failed";
          break;
        }
      }
    }

    await safeRecordRetentionRun({
      organizationId,
      recordType: "webhook_events",
      cutoff: cutoff.toISOString(),
      deletedCount,
      status,
      ...(status === "failed" && { error: FAILED }),
    });
    return deletedCount;
  });

/** The daily job. One organization's failure does not stop the others. */
export const runWebhookRetentionAllOrgs = async (): Promise<void> => {
  for (const { id } of await getAllOrganizationsQuery()) {
    if (id === undefined || id === null) continue;
    try {
      const deleted = await runWebhookRetention(id);
      if (deleted > 0) logger.info(`Webhook retention (organization ${id}): ${deleted} events`);
    } catch (error) {
      logger.error(`Webhook retention failed (organization ${id}): ${causeOf(error)}`);
    }
  }
};
