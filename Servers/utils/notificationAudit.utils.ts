import { appendToAuditLedger } from "./auditLedger.utils";
import logger from "./logger/fileLogger";
import { inOrganizationQueryScope } from "./rlsScope.utils";

export type NotificationChannel = "in_app" | "email" | "slack" | "teams";

export interface NotificationAuditContext {
  organizationId: number;
  entityType?: string | null;
  entityId?: number | null;
}

const CHANNEL_LABELS: Record<NotificationChannel, string> = {
  in_app: "In-app notification",
  email: "Email",
  slack: "Slack message",
  teams: "Teams message",
};

const MAX_TEXT_LENGTH = 200;

/**
 * Error text that is safe to put in the ledger: the error's message only,
 * with any URL removed, since a webhook or API URL can carry a token.
 */
export function notificationErrorText(error: unknown, fallback = "Send failed"): string {
  const message =
    typeof (error as any)?.message === "string" && (error as any).message
      ? (error as any).message
      : fallback;
  return message.replace(/https?:\/\/[^\s)\]]+/gi, "[url]");
}

/**
 * Record a sent (or failed) notification in the organization's audit ledger.
 * Metadata only: the channel, recipient and subject, never the body, webhook
 * URL or token. Never throws, so a ledger problem cannot block a send.
 */
export async function recordNotificationSent(
  input: NotificationAuditContext & {
    channel: NotificationChannel;
    recipient: string;
    subject: string;
    ok: boolean;
    error?: string;
  },
): Promise<void> {
  const { organizationId, channel, recipient, subject, ok, error } = input;
  if (!Number.isInteger(organizationId) || organizationId <= 0) return;

  try {
    let description = `${CHANNEL_LABELS[channel]} to ${recipient}: ${subject.slice(0, MAX_TEXT_LENGTH)}`;
    if (!ok) {
      description += ` (failed: ${(error ?? "").slice(0, MAX_TEXT_LENGTH)})`;
    }
    // Recordings run detached from the send, so they may start inside another
    // organization's RLS context (a queue loop, a request): bind this one.
    await inOrganizationQueryScope(organizationId, () =>
      appendToAuditLedger({
        organizationId,
        entryType: "notification",
        userId: null,
        eventType: channel,
        action: ok ? "sent" : "failed",
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        description,
      }),
    );
  } catch (err) {
    logger.error(
      `Failed to record ${channel} notification in the audit ledger: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}
