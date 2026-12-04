/**
 * Client-side error tracking via @sentry/react.
 *
 * Reports errors to the self-hosted GlitchTip instance (Sentry-compatible
 * protocol, see `observability/glitchtip/README.md`). Entirely opt-in: without
 * a DSN the module is a strict no-op at runtime (the SDK is still part of the
 * bundle — the no-op covers network/CPU, not payload size). Every entry point
 * never throws — capture failures are swallowed so the app never degrades
 * because of error reporting.
 *
 * PII-conscious: data collection (user info, cookies, headers, bodies, query
 * params) is disabled at init, and error payloads are redacted locally before
 * being sent. Errors only — tracing is handled by `browserTelemetry`.
 */
import * as Sentry from "@sentry/react";
import { ENV_VARs } from "../../../env.vars";

// Minimal local redaction. Intentionally self-contained (no imports from
// application/) so this module depends on nothing feature-side and cannot
// introduce import cycles.
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g;
const BEARER_TOKEN_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const FILENAME_PATTERN = /\b[\w-]+\.(pdf|docx?|xlsx?|pptx?|txt|csv)\b/gi;

function sanitize(value: string): string {
  return value
    .replace(EMAIL_PATTERN, "[EMAIL]")
    .replace(BEARER_TOKEN_PATTERN, "Bearer [TOKEN]")
    .replace(FILENAME_PATTERN, "[FILE]");
}

function sanitizeContext(context?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!context) return undefined;
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    sanitized[key] = typeof value === "string" ? sanitize(value) : value;
  }
  return sanitized;
}

let enabled = false;
let initFailed = false;

/** Whether error tracking is active (initialized with a DSN). For tests. */
export function isErrorTrackingEnabled(): boolean {
  return enabled;
}

/** Initialize error tracking once. No-op unless a DSN is configured. Never throws. */
export function initErrorTracking(): void {
  if (enabled) return;

  const dsn = ENV_VARs.SENTRY_DSN;
  if (!dsn || initFailed) return;

  try {
    Sentry.init({
      dsn,
      environment: import.meta.env.MODE,
      // Errors only — tracing stays with browserTelemetry/OTel.
      tracesSampleRate: 0,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
      },
    });
    enabled = true;
  } catch (err) {
    // Keep disabled; log once so a misconfiguration is visible.
    initFailed = true;
    console.error("[ErrorTracking] Failed to initialize:", err);
  }
}

/**
 * Capture an error. No-op unless initialized. Never throws. The error is
 * rebuilt with a redacted message/stack instead of mutating the original.
 */
export function captureError(error: unknown, context?: Record<string, unknown>): void {
  if (!enabled) return;

  try {
    let payload = error;
    if (error instanceof Error) {
      const redacted = new Error(sanitize(error.message));
      redacted.name = error.name;
      if (error.stack) redacted.stack = sanitize(error.stack);
      payload = redacted;
    } else {
      // Non-Error payloads (strings, objects) are stringified and sanitized
      // instead of passed through — the SDK must never serialize arbitrary
      // enumerable properties verbatim.
      payload = sanitize(String(error));
    }
    Sentry.captureException(payload, { extra: sanitizeContext(context) });
  } catch {
    /* error tracking is best-effort */
  }
}

/** Capture a message (e.g. from secureLogger). No-op unless initialized. Never throws. */
export function captureMessage(message: string): void {
  if (!enabled) return;

  try {
    Sentry.captureMessage(sanitize(message));
  } catch {
    /* error tracking is best-effort */
  }
}
