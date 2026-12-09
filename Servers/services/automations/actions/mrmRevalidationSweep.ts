import { getAllOrganizationsQuery } from "../../../utils/organization.utils";
import {
  getDueRevalidationsQuery,
  getLapsedScheduledReviewsQuery,
  triggerRevalidation,
} from "../../../utils/mrmRevalidation.utils";
import { notifyRevalidationDue } from "../../../utils/mrmAlerts.utils";
import { MrmRevalidationTriggerSource } from "../../../domain.layer/enums/mrmMonitoring.enum";
import logger from "../../../utils/logger/fileLogger";
import { inOrganizationScope } from "../../../utils/rlsScope.utils";

/**
 * MRM (Model Risk Management) — Branch 3 scheduled revalidation sweep.
 *
 * Finds open validations whose next_due has passed and fires the SCHEDULED
 * revalidation trigger for each. Because a model already carrying an open
 * validation is deduped by triggerRevalidation (annotate, no second task), the
 * sweep is safe to re-run: an overdue open task is simply annotated with a
 * "periodic revalidation due" note, and a distinct audit event is recorded each
 * run. This is the connective tissue that turns a passed due-date into an action.
 */

export interface RevalidationSweepSummary {
  organization_id: number;
  due: number;
  opened: number;
  annotated: number;
}

/** Sweep one org. Each firing is isolated so one failure cannot poison the rest. */
export async function runRevalidationSweep(
  organizationId: number,
  now: Date = new Date(),
): Promise<RevalidationSweepSummary> {
  const due = await getDueRevalidationsQuery(organizationId, now);
  let opened = 0;
  let annotated = 0;

  for (const row of due) {
    try {
      const result = await triggerRevalidation(
        organizationId,
        row.model_inventory_id,
        MrmRevalidationTriggerSource.SCHEDULED,
        "periodic revalidation due",
        { next_due: row.next_due, swept_at: now.toISOString() },
      );
      if (result.created_validation) {
        opened += 1;
      } else {
        annotated += 1;
      }

      // Once-per-lifecycle overdue nudge (claimed via overdue_notified_at) —
      // its failure must never fail the sweep for the remaining models.
      if (result.validation_id != null) {
        try {
          await notifyRevalidationDue(
            organizationId,
            row.model_inventory_id,
            result.validation_id,
            row.next_due,
          );
        } catch (error) {
          logger.error(
            `❌ Overdue-validation alert failed for org ${organizationId} model ${row.model_inventory_id}:`,
            error,
          );
        }
      }
    } catch (error) {
      logger.error(
        `❌ Revalidation sweep failed for org ${organizationId} model ${row.model_inventory_id}:`,
        error,
      );
    }
  }

  // Periodic reviews that came due since the last sign-off: open the next
  // validation, dated to the missed due date so it counts as overdue at once,
  // and send the overdue alert. When a validation with no due date is already
  // open (breach, tier increase, change or a manual start), annotate it and
  // give it the missed due date instead. This runs after the loop above so a
  // review opened here is not annotated twice on the same run.
  const lapsed = await getLapsedScheduledReviewsQuery(organizationId, now);
  for (const row of lapsed) {
    try {
      const result = await triggerRevalidation(
        organizationId,
        row.model_inventory_id,
        MrmRevalidationTriggerSource.SCHEDULED,
        "scheduled revalidation due",
        { next_due: row.next_due, swept_at: now.toISOString() },
        undefined,
        { next_due: row.next_due },
      );
      if (result.created_validation) {
        opened += 1;
      } else {
        annotated += 1;
      }
      // Alert only for a validation this run opened. An annotated open
      // validation now carries the missed due date, so the first loop sends its
      // one overdue alert on a later run if it is still not started.
      if (result.created_validation && result.validation_id != null) {
        try {
          await notifyRevalidationDue(
            organizationId,
            row.model_inventory_id,
            result.validation_id,
            row.next_due,
          );
        } catch (error) {
          logger.error(
            `❌ Overdue-validation alert failed for org ${organizationId} model ${row.model_inventory_id}:`,
            error,
          );
        }
      }
    } catch (error) {
      logger.error(
        `❌ Scheduled revalidation failed for org ${organizationId} model ${row.model_inventory_id}:`,
        error,
      );
    }
  }

  return {
    organization_id: organizationId,
    due: due.length + lapsed.length,
    opened,
    annotated,
  };
}

/**
 * Sweep every org — the BullMQ daily job entry point. Isolated per org so one
 * org's failure cannot block the others.
 */
export async function runRevalidationSweepAllOrgs(): Promise<void> {
  const now = new Date();
  const organizations = await getAllOrganizationsQuery();
  for (const org of organizations) {
    const organizationId = org.id;
    if (organizationId === undefined || organizationId === null) continue;
    try {
      // RLS: run the org's queries inside a scoped transaction; the catch
      // stays outside the scope so a failure rolls back and skips only this org.
      const summary = await inOrganizationScope(organizationId, () =>
        runRevalidationSweep(organizationId, now),
      );
      if (summary.due > 0) {
        logger.info(
          `MRM revalidation sweep org ${organizationId}: due=${summary.due} opened=${summary.opened} annotated=${summary.annotated}`,
        );
      }
    } catch (error) {
      logger.error(`❌ MRM revalidation sweep failed for org ${organizationId}:`, error);
    }
  }
}
