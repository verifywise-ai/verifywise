/**
 * Error tracking (Sentry protocol; self-hosted GlitchTip — see
 * observability/glitchtip/README.md).
 *
 * Enabled by the presence of SENTRY_DSN, the same "set the endpoint to turn
 * it on" pattern as OTel and Langfuse: local dev without a DSN is a strict
 * no-op. Errors only — performance tracing stays with OpenTelemetry
 * (observability/otel.ts).
 *
 * PII rules (CodeRules/06-security): every message, stack and context value
 * passes through redactSensitiveInfo before it leaves the process, and
 * dataCollection is fully off so the SDK never attaches request bodies,
 * cookies, headers (Authorization!) or user identity on its own.
 */
import * as Sentry from "@sentry/node";
import { redactSensitiveInfo } from "../utils/logger/redact";

let enabled = false;
let initFailed = false;
let reportedCaptureFailure = false;

/** Initialize the SDK when SENTRY_DSN is set. Never throws. */
export function initErrorTracking(): void {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn || enabled || initFailed) return;
  try {
    Sentry.init({
      dsn,
      environment: process.env.NODE_ENV || "development",
      // Errors only; tracing/metrics are OpenTelemetry's job.
      tracesSampleRate: 0,
      // Never auto-attach user identity, cookies, headers or bodies.
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
      },
    });
    enabled = true;
  } catch (error) {
    // A bad DSN or SDK fault must not stop the server from booting.
    initFailed = true;
    console.error("[errorTracking] Sentry init failed; error tracking disabled:", error);
  }
}

export function isErrorTrackingEnabled(): boolean {
  return enabled;
}

function sanitizeContextValue(value: unknown): string | number | boolean {
  if (typeof value === "number" || typeof value === "boolean") return value;
  return redactSensitiveInfo(value);
}

/**
 * Report an error to the tracker with its message, stack and context
 * redacted. No-op when disabled; never throws (telemetry must not break the
 * request it describes — same rule as guardTelemetry in otel.ts).
 */
export function captureError(error: unknown, context?: Record<string, unknown>): void {
  if (!enabled) return;
  try {
    const original = error instanceof Error ? error : new Error(String(error));
    // Rebuild the error from redacted parts instead of mutating the original:
    // the caller's error (and what it logs locally) stays untouched.
    const sanitized = new Error(redactSensitiveInfo(original.message));
    sanitized.name = original.name;
    if (original.stack) {
      sanitized.stack = redactSensitiveInfo(original.stack);
    }
    const extra: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(context ?? {})) {
      extra[key] = sanitizeContextValue(value);
    }
    Sentry.captureException(sanitized, Object.keys(extra).length > 0 ? { extra } : undefined);
  } catch (err) {
    if (!reportedCaptureFailure) {
      reportedCaptureFailure = true;
      console.error(
        "[errorTracking] capture failed; this and later errors are dropped, the request is unaffected",
        err,
      );
    }
  }
}

/** Flush pending events on shutdown. Never throws. */
export async function shutdownErrorTracking(): Promise<void> {
  if (!enabled) return;
  try {
    await Sentry.close(2000);
  } catch {
    // Best effort only.
  }
}
