/**
 * Emails of the vendor assessments extension, and the cap on how many an organization
 * sends in a day.
 *
 * These emails go to addresses an editor typed, from the platform's own sender, so the
 * count is capped per organization and day: the feature cannot be used to mail arbitrary
 * addresses at volume. The cap fails closed: when the counter cannot be read, nothing is
 * sent.
 *
 * sendEmail is called without an audit context on purpose. That context writes the
 * recipient's address to the audit ledger, and ledger entries of this extension never
 * hold the contact's name or email. The callers write their own entries, by assessment id.
 */
import fs from "node:fs/promises";
import path from "node:path";
import redisClient from "../../database/redis";
import { EMAIL_TEMPLATES, TEMPLATES_DIR } from "../../constants/emailTemplates";
import { CustomException } from "../../domain.layer/exceptions/custom.exception";
import { buildOrgCacheKey } from "../../utils/cache.utils";
import { logStructuredError } from "../../utils/logger/fileLogger";
import { sendEmail } from "../emailService";

const FILE_NAME = "vendorAssessments/email.service.ts";
export const DEFAULT_DAILY_EMAIL_CAP = 200;
const DAY_SECONDS = 24 * 60 * 60;

/** The organization reached its daily cap of invitation and code emails. */
export class VendorEmailCapError extends CustomException {
  constructor() {
    super("The daily limit of vendor assessment emails was reached. Try again tomorrow.", {
      i18nKey: "The daily limit of vendor assessment emails was reached. Try again tomorrow.",
      code: "VENDOR_EMAIL_CAP",
      statusCode: 429,
    });
    Object.setPrototypeOf(this, VendorEmailCapError.prototype);
  }
}

/** The email could not be handed to the provider, or the cap could not be checked. */
export class VendorEmailNotSentError extends CustomException {
  constructor(cause?: Error) {
    super("The email could not be sent. Try again later.", {
      i18nKey: "The email could not be sent. Try again later.",
      code: "VENDOR_EMAIL_NOT_SENT",
      statusCode: 502,
      cause,
    });
    Object.setPrototypeOf(this, VendorEmailNotSentError.prototype);
  }
}

export function dailyEmailCap(): number {
  const configured = Number(process.env.VENDOR_ASSESSMENT_DAILY_EMAIL_CAP);
  return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_DAILY_EMAIL_CAP;
}

/**
 * Counts one email against the organization's day (UTC) and refuses it past the cap. An
 * email that then fails to send still counts: the cap bounds attempts.
 */
export async function claimEmailQuota(organizationId: number, now: Date = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const key = buildOrgCacheKey(`vendor-assessments:emails:${day}`, organizationId);
  let count: number;
  try {
    count = await redisClient.incr(key);
    if (count === 1) await redisClient.expire(key, 2 * DAY_SECONDS);
  } catch (error) {
    logStructuredError(
      "vendor assessment email cap could not be checked",
      error,
      "claimEmailQuota",
      FILE_NAME,
    );
    throw new VendorEmailNotSentError(error as Error);
  }
  if (count > dailyEmailCap()) throw new VendorEmailCapError();
}

async function send(
  organizationId: number,
  to: string,
  subject: string,
  templateFile: string,
  data: Record<string, string>,
): Promise<void> {
  await claimEmailQuota(organizationId);
  try {
    const template = await fs.readFile(path.join(TEMPLATES_DIR, templateFile), "utf8");
    const result = (await sendEmail(to, subject, template, data)) as
      { error?: { message?: string } } | undefined;
    // A provider can report a failure without throwing.
    if (result?.error) throw new Error("the email provider refused the message");
  } catch (error) {
    // The provider's text can quote the address; the log gets the cause, the caller a fixed message.
    logStructuredError("vendor assessment email was not sent", error, "send", FILE_NAME);
    throw new VendorEmailNotSentError(error as Error);
  }
}

export interface InvitationEmail {
  organizationId: number;
  to: string;
  contactName: string;
  organizationName: string;
  vendorName: string;
  templateName: string;
  /** `YYYY-MM-DD`. */
  dueDate: string;
  expiresAt: Date;
  portalUrl: string;
}

/** Every value is escaped by the MJML compiler: none of the keys is a raw HTML key. */
export async function sendInvitationEmail(email: InvitationEmail): Promise<void> {
  await send(
    email.organizationId,
    email.to,
    `${email.organizationName} asks you to complete a questionnaire`,
    EMAIL_TEMPLATES.VENDOR_ASSESSMENT_INVITATION,
    {
      contact_name: email.contactName,
      organization_name: email.organizationName,
      vendor_name: email.vendorName,
      template_name: email.templateName,
      due_date: email.dueDate,
      expires_on: email.expiresAt.toISOString().slice(0, 10),
      portal_url: email.portalUrl,
    },
  );
}

export interface CodeEmail {
  organizationId: number;
  to: string;
  code: string;
  minutes: number;
}

/**
 * The sign-in code. The email names neither the organization nor the vendor: the code is
 * asked for before anything is verified, and the subject of an email shows in a preview.
 */
export async function sendCodeEmail(email: CodeEmail): Promise<void> {
  await send(
    email.organizationId,
    email.to,
    "Your sign-in code for the vendor questionnaire",
    EMAIL_TEMPLATES.VENDOR_ASSESSMENT_CODE,
    { code: email.code, minutes: String(email.minutes) },
  );
}
