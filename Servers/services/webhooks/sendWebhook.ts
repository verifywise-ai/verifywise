/** Sends one webhook request and says how it went. Storing and retrying is the caller's job. */

import { safeFetch, UnsafeOutboundUrlError } from "../../utils/safeOutboundUrl";
import { signStandardWebhook } from "./signWebhook";

export type WebhookErrorReason =
  | "timeout"
  | "connection"
  | "dns"
  | "tls"
  | "redirect"
  | "blocked_address"
  | "http_status"
  | "secret_unreadable";

export interface WebhookRequest {
  url: string;
  eventId: string;
  body: string;
  /** Plain secrets, current first. */
  secrets: string[];
  header?: { name: string; value: string };
}

export interface SendResult {
  ok: boolean;
  statusCode: number | null;
  errorReason: WebhookErrorReason | null;
  /** The receiver's Retry-After, uncapped. Null when absent or unreadable. */
  retryAfterMs: number | null;
  startedAt: Date;
  durationMs: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;

const TIMEOUT_CODE = /^(ETIMEDOUT|UND_ERR_\w+_TIMEOUT)$/;
const DNS_CODE = /^(ENOTFOUND|EAI_AGAIN)$/;
// Node passes on OpenSSL's certificate verification codes by name.
const TLS_CODE =
  /^(ERR_TLS_|ERR_SSL_|CERT_|CRL_|DEPTH_ZERO_|SELF_SIGNED_|UNABLE_TO_|ERROR_IN_|EPROTO$|HOSTNAME_MISMATCH$|INVALID_CA$|INVALID_PURPOSE$|PATH_LENGTH_EXCEEDED$)/;

type ErrorLike = { name?: unknown; code?: unknown; cause?: unknown; errors?: unknown };

/** What a single error says about the failure, or null when it says nothing. */
const ownReason = (err: ErrorLike): WebhookErrorReason | null => {
  if (err instanceof UnsafeOutboundUrlError) {
    return err.code === "redirect" ? "redirect" : "blocked_address";
  }
  if (err.name === "TimeoutError" || err.name === "AbortError") return "timeout";
  const code = String(err.code);
  if (TIMEOUT_CODE.test(code)) return "timeout";
  if (DNS_CODE.test(code)) return "dns";
  if (TLS_CODE.test(code)) return "tls";
  return null;
};

/**
 * The reason inside an error. fetch hides it in `cause`, and a host with
 * several addresses gives one error per address in `AggregateError.errors`.
 */
const findReason = (err: unknown): WebhookErrorReason | null => {
  if (typeof err !== "object" || err === null) return null;
  const own = ownReason(err);
  if (own) return own;
  const { cause, errors } = err as ErrorLike;
  const nested = Array.isArray(errors) ? [cause, ...errors] : [cause];
  for (const inner of nested) {
    const reason = findReason(inner);
    if (reason) return reason;
  }
  return null;
};

/** Seconds or an HTTP date. The pattern is needed: Date.parse also accepts "-5". */
const parseRetryAfter = (value: string | null): number | null => {
  if (value === null) return null;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  if (!/^[A-Za-z]+, .+ GMT$/.test(value)) return null;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
};

/**
 * POST the body, signed, and return the outcome. Never rejects, and never
 * reads the response body: an Admin could otherwise use a webhook to read
 * pages inside our network.
 */
export async function sendWebhook(
  request: WebhookRequest,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<SendResult> {
  const startedAt = new Date();
  const start = performance.now();
  const result = (outcome: Pick<SendResult, "errorReason"> & Partial<SendResult>): SendResult => ({
    ok: outcome.errorReason === null,
    statusCode: null,
    retryAfterMs: null,
    startedAt,
    durationMs: Math.round(performance.now() - start),
    ...outcome,
  });

  let signature: Record<string, string>;
  try {
    const timestamp = Math.floor(startedAt.getTime() / 1000);
    signature = signStandardWebhook(
      { id: request.eventId, timestamp, body: request.body },
      request.secrets,
    );
  } catch {
    return result({ errorReason: "secret_unreadable" });
  }

  try {
    const headers = new Headers();
    // First, so that ours replace it whatever its name and case.
    if (request.header) headers.set(request.header.name, request.header.value);
    headers.set("Content-Type", "application/json");
    headers.set("User-Agent", "VerifyWise-Webhooks/1");
    for (const [name, value] of Object.entries(signature)) headers.set(name, value);

    const response = await safeFetch(
      request.url,
      { method: "POST", headers, body: request.body, signal: AbortSignal.timeout(timeoutMs) },
      { keepTrailingSlash: true, httpsOnly: true },
    );
    // Closes the connection, so an endless body can't hold it open.
    await response.body?.cancel().catch(() => undefined);
    return result({
      statusCode: response.status,
      errorReason: response.ok ? null : "http_status",
      retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
    });
  } catch (err) {
    return result({ errorReason: findReason(err) ?? "connection" });
  }
}
