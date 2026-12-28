import { sendAutomationEmail } from "../../emailService";
import { escapeHtml } from "../../../utils/sanitization.utils";
import { NotificationAuditContext } from "../../../utils/notificationAudit.utils";

/** Recorded in the job's organization's ledger; a job without one records nothing. */
const auditOf = (data: object): NotificationAuditContext | undefined => {
  const organizationId = Number((data as any).organizationId);
  return Number.isInteger(organizationId) && organizationId > 0 ? { organizationId } : undefined;
};

const sendEmail = async (data: object): Promise<{ success: boolean; error?: string }> => {
  try {
    // The body is plain text from the automation's textarea, with entity
    // values (vendor, risk, task names) filled in. Escape it so those values
    // cannot inject markup, then turn line breaks into <br> tags.
    const htmlBody = escapeHtml((data as any).body).replace(/\n/g, "<br>");

    await sendAutomationEmail(
      (data as any).to as string[],
      (data as any).subject,
      htmlBody,
      (data as any).attachments,
      // The job's organization, put there by whoever queued it: the worker
      // runs jobs of every organization, so there is no request context.
      auditOf(data),
    );

    return { success: true };
  } catch (error) {
    console.error("Failed to send email:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
};

export default sendEmail;
