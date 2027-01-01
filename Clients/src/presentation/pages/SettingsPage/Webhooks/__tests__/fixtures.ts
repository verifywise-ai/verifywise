import CustomException from "../../../../../infrastructure/exceptions/customException";
import type {
  WebhookAttempt,
  WebhookDelivery,
  WebhookDeliveryDetail,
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
export const refusal = (code: string, message: string, reason?: string, status = 400) =>
  new CustomException(message, status, {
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

/** Failed after one attempt that was answered with a 500. */
export const delivery = (overrides: Partial<WebhookDelivery> = {}): WebhookDelivery => ({
  id: 31,
  event_id: "evt_01",
  event_type: "risk.updated",
  status: "failed",
  attempt_count: 10,
  max_attempts: 10,
  next_attempt_at: null,
  created_at: minutesAgo(5),
  finished_at: minutesAgo(1),
  last_status_code: 500,
  last_error_reason: "http_status",
  ...overrides,
});

export const attempt = (overrides: Partial<WebhookAttempt> = {}): WebhookAttempt => ({
  started_at: minutesAgo(4),
  duration_ms: 120,
  status_code: 500,
  error_reason: "http_status",
  manual: false,
  ...overrides,
});

export const deliveryDetail = (
  overrides: Partial<WebhookDeliveryDetail> = {},
): WebhookDeliveryDetail => ({
  ...delivery(),
  body: '{"id":"evt_01","type":"risk.updated","data":{"record":{"type":"risk","id":42}}}',
  attempts: [attempt()],
  ...overrides,
});
