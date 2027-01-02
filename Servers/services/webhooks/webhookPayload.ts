/** The body of a webhook request. Holds ids and field keys, never names or values. */

/** A webhook_events row, as far as the body needs it. */
export interface StoredWebhookEvent {
  id: string;
  event_type: string;
  record_type: string;
  /** Null only for webhook.test. */
  record_id: number | null;
  changed_fields: string[];
  actor_type: "user" | "system";
  actor_id: number | null;
  subject_type: string | null;
  subject_id: number | null;
  occurred_at: Date;
}

/** Keys may be added. Removing or changing one means a new version. */
const PAYLOAD_VERSION = 1;

export const webhookBody = (event: StoredWebhookEvent, organizationId: number): string =>
  JSON.stringify({
    id: event.id,
    type: event.event_type,
    timestamp: event.occurred_at.toISOString(),
    version: PAYLOAD_VERSION,
    data: {
      organization_id: organizationId,
      record: { type: event.record_type, id: event.record_id },
      ...(event.record_type === "approval_request" && {
        subject: { type: event.subject_type, id: event.subject_id },
      }),
      ...(event.event_type.endsWith(".updated") && { changed_fields: event.changed_fields }),
      actor: { type: event.actor_type, id: event.actor_id },
    },
  });
