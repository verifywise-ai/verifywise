import { apiServices } from "../../infrastructure/api/networkServices";
import { getApiErrorCode, getApiErrorReason } from "../utils/apiErrorReason";

/**
 * The webhook routes (Servers/routes/v1/webhookEndpoints.route.ts and webhookSettings.route.ts).
 * Every one needs
 * webhooks.admin. The screens show failures themselves, so none raises the global error toast.
 */

const BASE = "/v1/webhook-endpoints";
const SETTINGS = "/v1/webhook-settings";
const QUIET = { suppressGlobalErrorToast: true };
/** The header value is a secret, and an address can hold a token. */
const QUIET_AND_UNLOGGED = { ...QUIET, omitBodyFromLog: true };

/** How many webhooks an organization can have. */
export const MAX_WEBHOOKS = 10;

/** Off for an organization until an Admin turns them on. */
export interface WebhookSettings {
  enabled: boolean;
}

/** `disabled`: turned off by VerifyWise, not by a person. */
export type WebhookStatus = "enabled" | "paused" | "disabled";
export type WebhookDisabledReason = "failing" | "gone";

export type WebhookErrorReason =
  | "timeout"
  | "connection"
  | "dns"
  | "tls"
  | "redirect"
  | "blocked_address"
  | "http_status"
  | "secret_unreadable";

/** Times are ISO strings. */
export interface WebhookEndpoint {
  id: number;
  name: string;
  url: string;
  event_types: string[];
  status: WebhookStatus;
  disabled_reason: WebhookDisabledReason | null;
  header_name: string | null;
  has_header_value: boolean;
  /** Until then requests are signed with the old secret too. */
  previous_secret_expires_at: string | null;
  /** Null does not mean healthy: a turned-off or never used webhook has none either. */
  failing_since: string | null;
  /** Of the latest attempt, tests left out. Without last_error_reason it succeeded. */
  last_attempt_at: string | null;
  last_error_reason: WebhookErrorReason | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/** The only answer that holds the secret. Never cache it. */
export interface WebhookEndpointWithSecret {
  endpoint: WebhookEndpoint;
  secret: string;
}

export interface WebhookEventType {
  /** Such as `risk.updated`. */
  type: string;
  record_type: string;
  action: string;
}

export interface WebhookEndpointInput {
  name: string;
  url: string;
  event_types: string[];
  header?: { name: string; value: string } | null;
}

/** Only the fields sent are changed. A header without a value keeps the stored value. */
export interface WebhookEndpointUpdate {
  name?: string;
  url?: string;
  event_types?: string[];
  header?: { name: string; value?: string } | null;
  status?: "enabled" | "paused";
}

export type WebhookDeliveryStatus = "pending" | "succeeded" | "failed" | "cancelled";

export interface WebhookDelivery {
  id: number;
  /** Sent as `webhook-id`. */
  event_id: string;
  event_type: string;
  status: WebhookDeliveryStatus;
  attempt_count: number;
  max_attempts: number;
  next_attempt_at: string | null;
  created_at: string;
  finished_at: string | null;
  /** This and the reason are of the latest attempt, also while a resent delivery waits. */
  last_status_code: number | null;
  last_error_reason: WebhookErrorReason | null;
}

export interface WebhookAttempt {
  started_at: string;
  duration_ms: number;
  status_code: number | null;
  error_reason: WebhookErrorReason | null;
  /** A test, or the first attempt after a resend. */
  manual: boolean;
}

export interface WebhookDeliveryDetail extends WebhookDelivery {
  /** The text that is sent. */
  body: string | null;
  /** Oldest first. */
  attempts: WebhookAttempt[];
}

export interface WebhookDeliveryFilters {
  status?: WebhookDeliveryStatus;
  event_type?: string;
  limit?: number;
  offset?: number;
}

export interface WebhookDeliveryPage {
  deliveries: WebhookDelivery[];
  total: number;
}

const get = async <T>(path: string, params: object = {}, signal?: AbortSignal): Promise<T> => {
  const response = await apiServices.get<{ data: T }>(`${BASE}${path}`, {
    ...params,
    ...QUIET,
    signal,
  });
  return response.data.data;
};

const post = async <T>(path: string, body: unknown = {}, config = QUIET): Promise<T> => {
  const response = await apiServices.post<{ data: T }>(`${BASE}${path}`, body, config);
  return response.data.data;
};

/** `apiServices.delete` already takes the data out of the envelope. */
const remove = async (path: string): Promise<WebhookEndpoint> => {
  const response = await apiServices.delete<WebhookEndpoint>(`${BASE}${path}`, QUIET);
  return response.data;
};

export const getWebhookSettings = async (signal?: AbortSignal): Promise<WebhookSettings> => {
  const response = await apiServices.get<{ data: WebhookSettings }>(SETTINGS, {
    ...QUIET,
    signal,
  });
  return response.data.data;
};

export const updateWebhookSettings = async (enabled: boolean): Promise<WebhookSettings> => {
  const response = await apiServices.patch<{ data: WebhookSettings }>(SETTINGS, { enabled }, QUIET);
  return response.data.data;
};

export const listWebhookEndpoints = (signal?: AbortSignal) =>
  get<WebhookEndpoint[]>("", {}, signal);

export const listWebhookEventTypes = (signal?: AbortSignal) =>
  get<WebhookEventType[]>("/event-types", {}, signal);

export const getWebhookEndpoint = (id: number, signal?: AbortSignal) =>
  get<WebhookEndpoint>(`/${id}`, {}, signal);

export const createWebhookEndpoint = (input: WebhookEndpointInput) =>
  post<WebhookEndpointWithSecret>("", input, QUIET_AND_UNLOGGED);

export const updateWebhookEndpoint = async (
  id: number,
  update: WebhookEndpointUpdate,
): Promise<WebhookEndpoint> => {
  const response = await apiServices.patch<{ data: WebhookEndpoint }>(
    `${BASE}/${id}`,
    update,
    QUIET_AND_UNLOGGED,
  );
  return response.data.data;
};

export const deleteWebhookEndpoint = (id: number) => remove(`/${id}`);

export const replaceWebhookSecret = (id: number) =>
  post<WebhookEndpointWithSecret>(`/${id}/secret`);

export const stopPreviousWebhookSecret = (id: number) => remove(`/${id}/previous-secret`);

export const sendWebhookTest = (id: number) => post<{ delivery_id: number }>(`/${id}/test`);

export const listWebhookDeliveries = (
  id: number,
  filters: WebhookDeliveryFilters = {},
  signal?: AbortSignal,
) => get<WebhookDeliveryPage>(`/${id}/deliveries`, filters, signal);

export const getWebhookDelivery = (id: number, deliveryId: number, signal?: AbortSignal) =>
  get<WebhookDeliveryDetail>(`/${id}/deliveries/${deliveryId}`, {}, signal);

export const resendWebhookDelivery = (id: number, deliveryId: number) =>
  post<WebhookDelivery>(`/${id}/deliveries/${deliveryId}/resend`);

export const resendFailedWebhookDeliveries = (id: number, days: number) =>
  post<{ resent: number }>(`/${id}/deliveries/resend-failed`, { days });

export interface WebhookRequestError {
  /** A code of WEBHOOK_API_ERRORS (Servers/services/webhooks/webhookApiError.ts), if it has one. */
  code: string | null;
  /** Why an address was refused: invalid-url, credentials or blocked-address. */
  reason: string | null;
  /** The server's text for the user. Null without one, such as when the server can't be reached. */
  message: string | null;
}

/** What a failed webhook request says. */
export function readWebhookError(error: unknown): WebhookRequestError {
  const { status, response } = (error ?? {}) as {
    status?: unknown;
    response?: { data?: { reason?: unknown; message?: unknown } };
  };
  const data = response?.data;
  // The sign-in check answers with a message that has no code.
  const text =
    getApiErrorReason(error) ?? (typeof data?.message === "string" ? data.message : null);
  return {
    code: getApiErrorCode(error),
    reason: typeof data?.reason === "string" ? data.reason : null,
    // A 500 only says "Internal server error": the screen names what failed instead.
    message: status === 500 ? null : text,
  };
}
