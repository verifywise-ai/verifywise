import CustomException from "../../../../../infrastructure/exceptions/customException";
import type {
  WebhookEndpoint,
  WebhookEventType,
} from "../../../../../application/repository/webhookEndpoints.repository";

export const webhook = (overrides: Partial<WebhookEndpoint> = {}): WebhookEndpoint => ({
  id: 7,
  name: "Ticket system",
  url: "https://tickets.example.com/hooks",
  event_types: ["risk.created", "risk.updated"],
  status: "enabled",
  disabled_reason: null,
  header_name: null,
  has_header_value: false,
  previous_secret_expires_at: null,
  failing_since: null,
  last_attempt_at: null,
  last_error_reason: null,
  created_by: 1,
  created_at: "2026-12-01T10:00:00.000Z",
  updated_at: "2026-12-01T10:00:00.000Z",
  ...overrides,
});

export const eventTypes = (...types: string[]): WebhookEventType[] =>
  types.map((type) => {
    const [record_type, action] = type.split(".");
    return { type, record_type, action };
  });

export const EVENT_TYPES = eventTypes(
  "use_case.created",
  "use_case.updated",
  "use_case.deleted",
  "risk.created",
  "risk.updated",
  "risk.deleted",
  "approval.requested",
  "approval.approved",
);

/** A refusal as apiServices throws it. */
export const refusal = (code: string, message: string, reason?: string) =>
  new CustomException(message, 400, {
    message: "Bad Request",
    data: { message, code, ...(reason && { reason }) },
  });

/** Seconds past the minute, so that the text does not change while the test runs. */
export const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000 - 5_000).toISOString();

/** Everything React Query remembers, answers and inputs of mutations included. */
export const cacheText = (queryClient: {
  getQueryCache(): { getAll(): Array<{ state: unknown }> };
  getMutationCache(): { getAll(): Array<{ state: unknown }> };
}) =>
  JSON.stringify(
    [...queryClient.getQueryCache().getAll(), ...queryClient.getMutationCache().getAll()].map(
      ({ state }) => state,
    ),
  );
