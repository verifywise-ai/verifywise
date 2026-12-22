/**
 * Audit ledger entries for what a vendor contact does in the portal, and for a staff member
 * reading a vendor's evidence file.
 *
 * An entry names the assessment (and the round or question where it matters) and never the
 * contact: no name, no email address, no file name. Those live on the assessment, where
 * retention or a data protection request can remove them; a ledger entry cannot be changed.
 *
 * The action is already done when its entry is written, so a failed entry is logged and
 * never fails the request. An organization that turned its ledger off gets no entries.
 */
import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import { logStructuredError } from "../../utils/logger/fileLogger";

export const VENDOR_ASSESSMENT_ENTITY = "vendor_assessment";

async function append(
  organizationId: number,
  assessmentId: number,
  userId: number | null,
  eventType: "Create" | "Read" | "Update" | "Delete",
  description: string,
): Promise<void> {
  try {
    await appendToAuditLedger({
      organizationId,
      entryType: "event_log",
      userId,
      eventType,
      entityType: VENDOR_ASSESSMENT_ENTITY,
      entityId: assessmentId,
      description: `Vendor assessment ${assessmentId}: ${description}`,
    });
  } catch (error) {
    logStructuredError(
      "vendor assessment audit entry could not be written",
      error,
      "append",
      "vendorAssessments/portalAudit.service.ts",
    );
  }
}

/** An action of the vendor contact: no user id, since the contact is not a user. */
export const recordVendorEvent = (
  organizationId: number,
  assessmentId: number,
  description: string,
  eventType: "Create" | "Update" | "Delete" = "Update",
): Promise<void> => append(organizationId, assessmentId, null, eventType, description);

/** A staff member downloaded an evidence file a vendor uploaded. */
export const recordEvidenceRead = (
  organizationId: number,
  assessmentId: number,
  userId: number,
  evidenceId: number,
): Promise<void> =>
  append(
    organizationId,
    assessmentId,
    userId,
    "Read",
    `evidence file ${evidenceId} was downloaded`,
  );
