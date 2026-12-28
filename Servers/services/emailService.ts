import { compileMjmlToHtml } from "../tools/mjmlCompiler";
import { EmailProviderFactory } from "./email/providers/EmailProviderFactory";
import { EmailProvider, validateEmailOptions, RefreshableCredentials } from "./email/types";
import { getTenantAwareLogger, logStructuredError } from "../utils/logger/fileLogger";
import {
  NotificationAuditContext,
  notificationErrorText,
  recordNotificationSent,
} from "../utils/notificationAudit.utils";

// Initialize email provider based on configuration
let emailProvider: EmailProvider;

const initializeEmailProvider = () => {
  if (!emailProvider) {
    const providerType = EmailProviderFactory.getProviderType();
    emailProvider = EmailProviderFactory.createProvider(providerType);
    getTenantAwareLogger().info(
      `Email service initialized with ${emailProvider.getProviderName()} provider`,
    );
  }
  return emailProvider;
};

/**
 * Check if the current provider supports credential rotation and refresh if needed
 */
const refreshCredentialsIfNeeded = async (provider: EmailProvider): Promise<void> => {
  if ("refreshCredentials" in provider && "needsCredentialRefresh" in provider) {
    const refreshableProvider = provider as EmailProvider & RefreshableCredentials;

    if (refreshableProvider.needsCredentialRefresh()) {
      getTenantAwareLogger().info(
        `Refreshing credentials for provider: ${provider.getProviderName()}`,
      );
      await refreshableProvider.refreshCredentials();
    }
  }
};

const TEMPLATE_FILE_NAME = /^[\w./-]+\.mjml$/i;

type SendOutcome = { ok: true } | { ok: false; error: string };

/** The outcome of one provider call: a provider can report a failure without throwing. */
const outcomeOf = (result: { error?: { message?: string } } | undefined): SendOutcome =>
  result?.error ? { ok: false, error: notificationErrorText(result.error) } : { ok: true };

/**
 * Record one email in the ledger when the caller gave an audit context: the
 * address and subject only. Fire and forget, so the ledger never blocks a send.
 */
const recordEmail = (
  audit: NotificationAuditContext | undefined,
  to: string,
  subject: string,
  outcome: SendOutcome,
): void => {
  if (!audit) return;
  void recordNotificationSent({ ...audit, channel: "email", recipient: to, subject, ...outcome });
};

const deliverEmail = async (
  to: string,
  subject: string,
  template: string,
  data: Record<string, string>,
) => {
  // A template file name compiles to "Parsing failed. Check your mjml.",
  // which hides the real mistake; name it instead.
  if (TEMPLATE_FILE_NAME.test(template.trim())) {
    throw new Error(
      `sendEmail takes MJML source, not a template file name (${template}). Use notificationService.sendEmailWithTemplate.`,
    );
  }

  // Initialize provider if not already done
  const provider = initializeEmailProvider();

  // Refresh credentials if needed before sending email
  await refreshCredentialsIfNeeded(provider);

  // Compile MJML template to HTML
  const html = await compileMjmlToHtml(template, data);

  if (!process.env.EMAIL_ID) {
    throw new Error("Email ID is not set in environment variables");
  }

  const emailOptions = {
    to,
    subject,
    html,
    from: process.env.EMAIL_ID,
  };

  // Validate email options to prevent security issues
  validateEmailOptions(emailOptions);

  // Send email using the configured provider
  return await provider.sendEmail(emailOptions);
};

/**
 * Send an email. With `audit`, the send is recorded in that organization's
 * audit ledger; the organization is passed in, never read from request
 * context, because the email queue sends other callers' items.
 */
export const sendEmail = async (
  to: string,
  subject: string,
  template: string,
  data: Record<string, string>,
  audit?: NotificationAuditContext,
) => {
  try {
    const result = await deliverEmail(to, subject, template, data);
    recordEmail(audit, to, subject, outcomeOf(result));
    return result;
  } catch (error) {
    recordEmail(audit, to, subject, { ok: false, error: notificationErrorText(error) });
    throw error;
  }
};

export const sendAutomationEmail = async (
  to: string[],
  subject: string,
  body: string,
  attachments?: {
    filename: string;
    content: Buffer | string;
    contentType?: string;
    path?: string;
  }[],
  audit?: NotificationAuditContext,
) => {
  // The recipient being sent when an error is thrown; none means the error
  // came before the first send, so every recipient failed.
  let current: string | undefined;
  try {
    // Initialize provider if not already done
    const provider = initializeEmailProvider();

    // Refresh credentials if needed before sending email
    await refreshCredentialsIfNeeded(provider);

    if (!process.env.EMAIL_ID) {
      throw new Error("Email ID is not set in environment variables");
    }

    for (const recipient of to) {
      current = recipient;
      const emailOptions = {
        to: recipient,
        subject,
        html: body,
        from: process.env.EMAIL_ID,
        attachments: attachments || [],
      };

      // Validate email options to prevent security issues
      validateEmailOptions(emailOptions);

      // Send email using the configured provider
      const result = await provider.sendEmail(emailOptions);
      recordEmail(audit, recipient, subject, outcomeOf(result));
    }
  } catch (error) {
    const outcome: SendOutcome = { ok: false, error: notificationErrorText(error) };
    for (const recipient of current === undefined ? to : [current]) {
      recordEmail(audit, recipient, subject, outcome);
    }
    throw error;
  }
};

/**
 * Force refresh credentials for the current email provider
 * Useful for manual credential rotation or when authentication errors occur
 */
export const refreshEmailProviderCredentials = async (): Promise<boolean> => {
  try {
    const provider = initializeEmailProvider();

    if ("refreshCredentials" in provider) {
      const refreshableProvider = provider as EmailProvider & RefreshableCredentials;
      await refreshableProvider.refreshCredentials();
      getTenantAwareLogger().info(
        `Credentials refreshed successfully for ${provider.getProviderName()}`,
      );
      return true;
    } else {
      getTenantAwareLogger().warn(
        `Provider ${provider.getProviderName()} does not support credential rotation`,
      );
      return false;
    }
  } catch (error) {
    logStructuredError(
      "Failed to refresh email provider credentials",
      error,
      "refreshEmailProviderCredentials",
      "emailService.ts",
    );
    throw error;
  }
};

/**
 * Get credential refresh status for the current provider
 */
export const getCredentialRefreshStatus = (): {
  supportsRefresh: boolean;
  needsRefresh: boolean;
  timeSinceLastRefresh?: number;
  providerName: string;
} => {
  const provider = initializeEmailProvider();

  if ("needsCredentialRefresh" in provider && "getTimeSinceLastRefresh" in provider) {
    const refreshableProvider = provider as EmailProvider & RefreshableCredentials;
    return {
      supportsRefresh: true,
      needsRefresh: refreshableProvider.needsCredentialRefresh(),
      timeSinceLastRefresh: refreshableProvider.getTimeSinceLastRefresh(),
      providerName: provider.getProviderName(),
    };
  }

  return {
    supportsRefresh: false,
    needsRefresh: false,
    providerName: provider.getProviderName(),
  };
};
