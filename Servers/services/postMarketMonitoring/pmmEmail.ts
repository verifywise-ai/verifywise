import { readFileSync } from "fs";
import { join } from "path";
import {
  IPMMCompletedData,
  IPMMEscalationData,
  IPMMFlaggedConcernData,
  IPMMNotificationData,
} from "../../domain.layer/interfaces/i.postMarketMonitoring";
import { compileMjmlToHtml } from "../../tools/mjmlCompiler";
import { sendAutomationEmail } from "../emailService";

/** The `send_pmm_notification` job, as pmmScheduler.ts and pmmNotifications.ts queue it. */
export type PmmNotificationJob = { organizationId: number } & (
  | { type: "initial" | "reminder"; data: IPMMNotificationData }
  | { type: "escalation"; data: IPMMEscalationData }
  | { type: "completed"; data: IPMMCompletedData }
  | { type: "flagged"; data: IPMMFlaggedConcernData }
);

const emailFor = (
  job: PmmNotificationJob,
): { to: string; subject: string; templateFile: string } | undefined => {
  const title = job.data.use_case_title;
  switch (job.type) {
    case "initial":
      return {
        to: job.data.stakeholder_email,
        subject: `Post-market monitoring due: ${title}`,
        templateFile: "pmm-initial-notification.mjml",
      };
    case "reminder":
      return {
        to: job.data.stakeholder_email,
        subject: `Reminder: Post-market monitoring due soon - ${title}`,
        templateFile: "pmm-reminder.mjml",
      };
    case "escalation":
      return {
        to: job.data.escalation_contact_email,
        subject: `Escalation: Post-market monitoring overdue - ${title}`,
        templateFile: "pmm-escalation.mjml",
      };
    case "completed":
      return {
        to: job.data.stakeholder_email,
        subject: `Post-market monitoring completed: ${title}`,
        templateFile: "pmm-completed.mjml",
      };
    case "flagged":
      return {
        to: job.data.escalation_contact_email,
        subject: `Concern flagged: ${title}`,
        templateFile: "pmm-flagged-concern.mjml",
      };
    default:
      return undefined;
  }
};

/**
 * Render and send one post-market monitoring email. An error thrown on the way
 * fails the job. A failure the provider reports without throwing is only
 * recorded in the audit ledger by sendAutomationEmail.
 */
export async function sendPmmNotificationEmail(job: PmmNotificationJob): Promise<void> {
  const email = emailFor(job);
  if (!email?.to) return;

  const template = readFileSync(join(__dirname, "../../templates", email.templateFile), "utf-8");
  const templateData = Object.fromEntries(
    Object.entries(job.data).map(([key, value]) => [key, String(value ?? "")]),
  );
  const html = await compileMjmlToHtml(template, templateData);

  // Not the send_email action: that one takes a plain-text body and escapes it,
  // which would show the reader this HTML as source.
  await sendAutomationEmail([email.to], email.subject, html, undefined, {
    organizationId: job.organizationId,
  });
}
