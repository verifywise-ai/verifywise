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

type NotificationRecord = NotificationAuditContext & {
  channel: NotificationChannel;
  recipient: string;
  subject: string;
  ok: boolean;
  error?: string;
};

/**
 * The last queued append per organization. Each organization's appends run
 * one after another, so a bulk send or a burst of sends cannot hold every
 * pooled connection waiting on the ledger's per-organization lock.
 * Organizations do not wait on each other. An entry is removed once its
 * queue drains.
 */
const ledgerQueues = new Map<number, Promise<void>>();

/** Organizations with appends still queued or running (for tests). */
export const pendingLedgerQueueCount = (): number => ledgerQueues.size;

const appendNotification = async (input: NotificationRecord): Promise<void> => {
  const { organizationId, channel, recipient, subject, ok, error } = input;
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
};

/**
 * Record a sent (or failed) notification in the organization's audit ledger.
 * Metadata only: the channel, recipient and subject, never the body, webhook
 * URL or token. Appends for one organization are queued and run in call
 * order. Resolves once this call's append has finished and never rejects, so
 * a ledger problem cannot block a send.
 */
export function recordNotificationSent(input: NotificationRecord): Promise<void> {
  const { organizationId } = input;
  if (!Number.isInteger(organizationId) || organizationId <= 0) return Promise.resolve();

  const previous = ledgerQueues.get(organizationId) ?? Promise.resolve();
  const current = previous.then(() => appendNotification(input));
  ledgerQueues.set(organizationId, current);
  void current.then(() => {
    if (ledgerQueues.get(organizationId) === current) {
      ledgerQueues.delete(organizationId);
    }
  });
  return current;
}
