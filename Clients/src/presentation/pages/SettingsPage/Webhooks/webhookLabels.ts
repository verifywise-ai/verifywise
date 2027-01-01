import type {
  WebhookDelivery,
  WebhookDeliveryStatus,
  WebhookEndpoint,
  WebhookStatus,
} from "../../../../application/repository/webhookEndpoints.repository";
import { formatRelativeDate } from "../../../../application/utils/dateFormatter";
import type { Lang } from "../../../../i18n/types";
import { fill } from "../../../../i18n/fill";
import type { FormatDateOptions } from "../../../../application/hooks/useFormattedDate";

/**
 * What the webhook screens call event types, statuses and failure reasons. English is the
 * dictionary key (i18n/modules/webhooks.ts). A server can be newer than this code, so a value
 * without a label is shown as the server sent it.
 */

type Translate = (text: string) => string;
type FormatDate = (date: string, options: FormatDateOptions) => string;

/** Shown while an Admin has not turned webhooks on. */
export const OFF_TEXT = "Webhooks are off for your organization.";
/** Next to what can't be used because of that, as the server says it. */
export const TURN_ON_FIRST_TEXT = "Turn on webhooks for your organization first.";

export const TEST_EVENT = "webhook.test";

export const EVENT_TYPE_LABELS: Record<string, string> = {
  "use_case.created": "Use case created",
  "use_case.updated": "Use case updated",
  "use_case.deleted": "Use case deleted",
  "risk.created": "Risk created",
  "risk.updated": "Risk updated",
  "risk.deleted": "Risk deleted",
  "vendor.created": "Vendor created",
  "vendor.updated": "Vendor updated",
  "vendor.deleted": "Vendor deleted",
  "vendor_risk.created": "Vendor risk created",
  "vendor_risk.updated": "Vendor risk updated",
  "vendor_risk.deleted": "Vendor risk deleted",
  "model.created": "Model created",
  "model.updated": "Model updated",
  "model.deleted": "Model deleted",
  "model_risk.created": "Model risk created",
  "model_risk.updated": "Model risk updated",
  "model_risk.deleted": "Model risk deleted",
  "policy.created": "Policy created",
  "policy.updated": "Policy updated",
  "policy.deleted": "Policy deleted",
  "incident.created": "Incident created",
  "incident.updated": "Incident updated",
  "incident.deleted": "Incident deleted",
  "task.created": "Task created",
  "task.updated": "Task updated",
  "task.deleted": "Task deleted",
  "training.created": "Training created",
  "training.updated": "Training updated",
  "training.deleted": "Training deleted",
  "dataset.created": "Dataset created",
  "dataset.updated": "Dataset updated",
  "dataset.deleted": "Dataset deleted",
  "approval.requested": "Approval requested",
  "approval.approved": "Approval approved",
  "approval.rejected": "Approval rejected",
  "approval.withdrawn": "Approval withdrawn",
  // Only in the delivery log; nobody can choose it.
  [TEST_EVENT]: "Test message",
};

export const RECORD_TYPE_LABELS: Record<string, string> = {
  use_case: "Use cases",
  risk: "Risks",
  vendor: "Vendors",
  vendor_risk: "Vendor risks",
  model: "Models",
  model_risk: "Model risks",
  policy: "Policies",
  incident: "Incidents",
  task: "Tasks",
  training: "Trainings",
  dataset: "Datasets",
  approval: "Approvals",
};

export const ACTION_LABELS: Record<string, string> = {
  created: "Created",
  updated: "Updated",
  deleted: "Deleted",
  requested: "Requested",
  approved: "Approved",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

export const WEBHOOK_STATUS_LABELS: Record<WebhookStatus, string> = {
  enabled: "On",
  paused: "Paused",
  disabled: "Turned off",
};

export const DELIVERY_STATUS_LABELS: Record<WebhookDeliveryStatus, string> = {
  pending: "Waiting",
  succeeded: "Delivered",
  failed: "Failed",
  cancelled: "Cancelled",
};

/** Why an attempt failed. They follow a colon, so they start in lower case. */
export const ERROR_REASON_LABELS: Record<string, string> = {
  timeout: "no answer within 15 seconds",
  connection: "the connection failed",
  dns: "the host name could not be found",
  tls: "the certificate or the encrypted connection was not accepted",
  redirect: "the receiver redirected the request, and redirects are not followed",
  blocked_address: "the address is not allowed",
  http_status: "the receiver answered with an error",
  secret_unreadable: "the signing secret or the header value could not be read",
};

const HTTP_STATUS_LABEL = "the receiver answered with status {code}";

export const DISABLED_REASON_LABELS: Record<string, string> = {
  failing: "failing for at least 5 days",
  gone: "the receiver answered 410 Gone",
};

const label = (labels: Record<string, string>, value: string, t: Translate): string =>
  Object.prototype.hasOwnProperty.call(labels, value) ? t(labels[value]) : value;

export const eventTypeLabel = (type: string, t: Translate) => label(EVENT_TYPE_LABELS, type, t);

export const recordTypeLabel = (recordType: string, t: Translate) =>
  label(RECORD_TYPE_LABELS, recordType, t);

/** The short name of an event under its record type: "Created". */
export const eventActionLabel = (type: string, action: string, t: Translate): string =>
  Object.prototype.hasOwnProperty.call(EVENT_TYPE_LABELS, type)
    ? label(ACTION_LABELS, action, t)
    : type;

export const webhookStatusLabel = (status: string, t: Translate) =>
  label(WEBHOOK_STATUS_LABELS, status, t);

export const deliveryStatusLabel = (status: string, t: Translate) =>
  label(DELIVERY_STATUS_LABELS, status, t);

/** With the status code, if the delivery log has it, `http_status` names it. */
export const errorReasonLabel = (
  reason: string,
  t: Translate,
  statusCode?: number | null,
): string =>
  reason === "http_status" && statusCode
    ? fill(t(HTTP_STATUS_LABEL), { code: statusCode })
    : label(ERROR_REASON_LABELS, reason, t);

export interface LastResult {
  text: string;
  /** Somebody has to look at it. */
  isProblem: boolean;
}

/**
 * How the latest attempt ended, whatever the status of the webhook is. Null does not mean that
 * nothing was sent: tests do not count, and turning a turned-off webhook on forgets the attempt.
 */
export function lastAttempt(webhook: WebhookEndpoint, t: Translate, lang: Lang): LastResult | null {
  if (!webhook.last_attempt_at) return null;

  const time = formatRelativeDate(webhook.last_attempt_at, lang);
  if (!webhook.last_error_reason) {
    return { text: fill(t("Delivered {time}"), { time }), isProblem: false };
  }
  return {
    text: fill(t("Failed {time}: {reason}"), {
      time,
      reason: errorReasonLabel(webhook.last_error_reason, t),
    }),
    isProblem: true,
  };
}

/** How a webhook is doing, in one line. */
export function lastResult(webhook: WebhookEndpoint, t: Translate, lang: Lang): LastResult {
  if (webhook.status === "disabled") {
    const reason = webhook.disabled_reason;
    return {
      text: reason
        ? fill(t("Turned off: {reason}"), { reason: label(DISABLED_REASON_LABELS, reason, t) })
        : t("Turned off"),
      isProblem: true,
    };
  }
  if (webhook.status === "paused") return { text: t("Paused"), isProblem: false };
  return lastAttempt(webhook, t, lang) ?? { text: t("No result yet"), isProblem: false };
}

/** What one attempt was answered with, as a text of its own: "Status 200". */
export const answerLabel = (
  statusCode: number | null,
  reason: string | null,
  t: Translate,
  lang: Lang,
): string => {
  if (!reason) return fill(t("Status {code}"), { code: statusCode ?? "" }).trim();
  const text = errorReasonLabel(reason, t, statusCode);
  return text.charAt(0).toLocaleUpperCase(lang) + text.slice(1);
};

/** For a delivery whose latest attempt left no result. */
export const noAnswerLabel = (
  { status, attempt_count }: Pick<WebhookDelivery, "status" | "attempt_count">,
  t: Translate,
): string => {
  if (status === "pending") return t("No answer yet");
  if (status === "cancelled" && attempt_count === 0) return t("Not sent");
  // The server stopped during the attempt.
  return t("No answer on record");
};

/**
 * Whether the latest attempt on record belongs to how the delivery ended. One that failed after
 * an attempt that succeeded was sent again, and the server stopped during that.
 */
export const hasAnswer = (delivery: WebhookDelivery): boolean =>
  delivery.last_error_reason !== null ||
  (delivery.last_status_code !== null && delivery.status !== "failed");

/** The last answer of a delivery. While a resent one waits, it is the answer from before. */
export const lastAnswerLabel = (delivery: WebhookDelivery, t: Translate, lang: Lang): string =>
  hasAnswer(delivery)
    ? answerLabel(delivery.last_status_code, delivery.last_error_reason, t, lang)
    : noAnswerLabel(delivery, t);

/** A pause stops every delivery but a test. */
export const waitsForWebhook = (
  { status, event_type }: Pick<WebhookDelivery, "status" | "event_type">,
  webhook: WebhookEndpoint,
): boolean => status === "pending" && webhook.status === "paused" && event_type !== TEST_EVENT;

const isPlannedForLater = ({ next_attempt_at: next }: Pick<WebhookDelivery, "next_attempt_at">) =>
  next !== null && new Date(next).getTime() > Date.now();

/**
 * Can change at any time, so it is worth asking again. With `justPaused` that includes one that
 * was due at the pause: its request may have been under way, and its result still comes.
 */
export const isUnderWay = (
  delivery: Pick<WebhookDelivery, "status" | "event_type" | "next_attempt_at">,
  webhook: WebhookEndpoint,
  justPaused: boolean,
): boolean =>
  delivery.status === "pending" &&
  (!waitsForWebhook(delivery, webhook) || (justPaused && !isPlannedForLater(delivery)));

/** What a waiting delivery waits for. Null when it is over, or due now. */
export const waitingLabel = (
  delivery: WebhookDelivery,
  webhook: WebhookEndpoint,
  t: Translate,
  formatDate: FormatDate,
): string | null => {
  if (waitsForWebhook(delivery, webhook)) return t("Waits until the webhook is turned on");
  const next = delivery.next_attempt_at;
  if (delivery.status !== "pending" || !next || !isPlannedForLater(delivery)) return null;
  return fill(t("Next attempt: {time}"), { time: formatDate(next, { includeTime: true }) });
};

/** "120 ms" or "1.5 s", the same units in every language. */
export const durationLabel = (milliseconds: number, lang: Lang): string =>
  milliseconds < 1000
    ? `${milliseconds} ms`
    : `${(milliseconds / 1000).toLocaleString(lang, { maximumFractionDigits: 1 })} s`;
