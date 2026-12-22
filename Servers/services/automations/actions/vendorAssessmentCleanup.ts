import { clearExpiredInvitationSecretsQuery } from "../../../utils/vendorAssessments/portal.utils";
import logger from "../../../utils/logger/fileLogger";

/** How long after a link expired or was revoked its hash is kept. */
export const INVITATION_HASH_GRACE_DAYS = 7;

/**
 * Daily cleanup of the vendor portal's sign-in secrets: expired codes are forgotten, and so
 * is the hash of an invitation link a week after it expired or was revoked. Assessments,
 * answers and evidence are never touched. Deployment-wide: the rows are found by their
 * dates alone. Idempotent; a failure is logged and rethrown so the job is marked failed.
 */
export async function runVendorAssessmentCleanup(): Promise<{ codes: number; tokens: number }> {
  try {
    const counts = await clearExpiredInvitationSecretsQuery(INVITATION_HASH_GRACE_DAYS);
    logger.info(
      `Vendor assessment cleanup: forgot ${counts.codes} expired codes and ${counts.tokens} expired link hashes`,
    );
    return counts;
  } catch (error) {
    logger.error("Vendor assessment cleanup failed:", error);
    throw error;
  }
}
