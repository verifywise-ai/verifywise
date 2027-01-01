import { CustomException } from "../../domain.layer/exceptions/custom.exception";
import type { UnsafeOutboundUrlCode } from "../../utils/safeOutboundUrl";

/** What the webhook routes can answer instead of a result: code -> [status, message]. */
export const WEBHOOK_API_ERRORS = {
  invalid_request: [400, "The request is not valid."],
  invalid_name: [400, "Enter a name of up to 255 characters."],
  not_https: [400, "Enter an address that starts with https://"],
  address_refused: [400, "This address can't be used."],
  no_events: [400, "Choose at least one event."],
  header_name_refused: [400, "This header name can't be used."],
  header_value_refused: [400, "This header value can't be used."],
  header_value_needed: [400, "Enter the header value again, because the address changed."],
  too_many_webhooks: [400, "You can add up to 10 webhooks."],
  not_found: [404, "Webhook not found."],
} as const satisfies Record<string, readonly [number, string]>;

export type WebhookApiErrorCode = keyof typeof WEBHOOK_API_ERRORS;

/** A refusal the caller can act on. It never quotes what was sent. */
export class WebhookApiError extends CustomException {
  declare readonly code: WebhookApiErrorCode;

  constructor(
    code: WebhookApiErrorCode,
    /** Why an address was refused. */
    readonly reason?: UnsafeOutboundUrlCode,
  ) {
    const [statusCode, message] = WEBHOOK_API_ERRORS[code];
    super(message, { statusCode, code });
    Object.setPrototypeOf(this, WebhookApiError.prototype);
  }
}
