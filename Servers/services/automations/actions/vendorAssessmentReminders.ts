import { isExtensionEnabledForOrganization } from "../../../middleware/requireExtensionEnabled.middleware";
import logger from "../../../utils/logger/fileLogger";
import { inOrganizationQueryScope } from "../../../utils/rlsScope.utils";
import {
  ReminderCandidate,
  ReminderKind,
  claimReminderQuery,
  listExtensionOrganizationsQuery,
  listReminderCandidatesQuery,
  releaseReminderQuery,
} from "../../../utils/vendorAssessments/schedule.utils";
import { VENDOR_ASSESSMENTS_EXTENSION_KEY } from "../../../domain.layer/interfaces/i.vendorAssessment";
import { VendorEmailCapError, sendReminderEmail } from "../../vendorAssessments/email.service";
import { recordVendorEvent } from "../../vendorAssessments/portalAudit.service";

/** A reminder goes out this many days before the due date, and this many after. */
export const DUE_SOON_DAYS = 3;
export const OVERDUE_DAYS = 7;
/** An overdue reminder that was missed is still sent up to this many days later. */
const OVERDUE_CATCH_UP_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;
const day = (date: Date): string => date.toISOString().slice(0, 10);
const shift = (date: Date, days: number): string => day(new Date(date.getTime() + days * DAY_MS));

/**
 * Which reminder an assessment is due for today, if any. Days are UTC calendar days, as
 * due dates are stored without a time zone.
 *
 * - `due_soon`: from 3 days before the due date until the day before it;
 * - `due_today`: on the due date;
 * - `overdue`: from 7 days after it, for a week, so a day the job did not run is caught up.
 */
export function reminderKindFor(dueDate: string, now: Date): ReminderKind | null {
  const today = day(now);
  if (dueDate === today) return "due_today";
  if (dueDate > today) return dueDate <= shift(now, DUE_SOON_DAYS) ? "due_soon" : null;
  const overdueFrom = shift(new Date(`${dueDate}T00:00:00.000Z`), OVERDUE_DAYS);
  const overdueUntil = shift(
    new Date(`${dueDate}T00:00:00.000Z`),
    OVERDUE_DAYS + OVERDUE_CATCH_UP_DAYS,
  );
  return today >= overdueFrom && today <= overdueUntil ? "overdue" : null;
}

const WORDS: Record<ReminderKind, string> = {
  due_soon: "due in 3 days or less",
  due_today: "due today",
  overdue: "7 days overdue",
};

/** Sends one reminder. False when it was sent before, or could not be sent now. */
async function remind(
  organizationId: number,
  candidate: ReminderCandidate,
  kind: ReminderKind,
): Promise<boolean> {
  if (!(await claimReminderQuery(organizationId, candidate.id, kind))) return false;
  try {
    await sendReminderEmail({
      organizationId,
      to: candidate.contact_email,
      contactName: candidate.contact_name,
      organizationName: candidate.organization_name,
      vendorName: candidate.vendor_name,
      templateName: candidate.template_name,
      dueDate: candidate.due_date,
      kind,
    });
  } catch (error) {
    await releaseReminderQuery(organizationId, candidate.id, kind);
    throw error;
  }
  await recordVendorEvent(
    organizationId,
    candidate.id,
    `a reminder was emailed to the contact (${WORDS[kind]})`,
  );
  return true;
}

/**
 * The reminders of one organization. An email that cannot be sent is logged and the next
 * one is tried; once the organization's daily email cap is reached the rest waits for the
 * next run. Answers how many were sent.
 */
export async function runVendorAssessmentReminders(
  organizationId: number,
  now: Date = new Date(),
): Promise<number> {
  return inOrganizationQueryScope(organizationId, async () => {
    const candidates = await listReminderCandidatesQuery(
      organizationId,
      shift(now, -(OVERDUE_DAYS + OVERDUE_CATCH_UP_DAYS)),
      shift(now, DUE_SOON_DAYS),
      now,
    );
    let sent = 0;
    for (const candidate of candidates) {
      const kind = reminderKindFor(candidate.due_date, now);
      if (!kind || candidate.reminders_sent.includes(kind)) continue;
      try {
        if (await remind(organizationId, candidate, kind)) sent += 1;
      } catch (error) {
        if (error instanceof VendorEmailCapError) {
          logger.warn(
            `Vendor assessment reminders: organization ${organizationId} reached its daily email cap`,
          );
          break;
        }
        // The address is not logged: the log names the assessment.
        logger.error(
          `Vendor assessment reminders: the ${kind} reminder of assessment ${candidate.id} was not sent`,
        );
      }
    }
    return sent;
  });
}

/**
 * Daily: reminds vendor contacts of due dates, in every organization that has the
 * extension enabled. One organization's failure does not stop the others.
 */
export async function runVendorAssessmentRemindersAllOrgs(now: Date = new Date()): Promise<void> {
  const organizations = await listExtensionOrganizationsQuery(VENDOR_ASSESSMENTS_EXTENSION_KEY);
  let sent = 0;
  for (const { organization_id: organizationId } of organizations) {
    try {
      // The gate's own check: enabled, and still part of this deployment.
      if (
        !(await isExtensionEnabledForOrganization(VENDOR_ASSESSMENTS_EXTENSION_KEY, organizationId))
      ) {
        continue;
      }
      sent += await runVendorAssessmentReminders(organizationId, now);
    } catch (error) {
      logger.error(`Vendor assessment reminders failed for organization ${organizationId}:`, error);
    }
  }
  logger.info(`Vendor assessment reminders: sent ${sent}`);
}
