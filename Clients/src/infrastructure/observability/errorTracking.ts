/**
 * Opt-in client error tracking over the Sentry protocol (self-hosted GlitchTip
 * or Sentry). The SDK is dynamically imported only when VITE_SENTRY_DSN is set,
 * keeping an unconfigured app free of tracker network traffic and keeping the
 * eager entry chunk within its bundle budget.
 *
 * PII rules (CodeRules/06-security): default PII and automatic data collection
 * are disabled, stack-frame locals and breadcrumbs are removed, and messages,
 * stacks and context strings are redacted before leaving the browser. Errors
 * only; performance tracing stays in browserTelemetry (OTel).
 */
import { ENV_VARs } from "../../../env.vars";

type SentryClient = typeof import("@sentry/react");
type CaptureTask = (sentry: SentryClient) => void;

const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const QUERY_SECRET_PATTERN = /([?&](?:token|code|state|key|api_key|password)=)[^&#\s]+/gi;
const FILENAME_PATTERN = /\b[\w-]+\.(pdf|docx?|xlsx?|pptx?|txt|csv)\b/gi;
const MAX_CONTEXT_CHARS = 2000;

function sanitizeText(value: string): string {
  return value
    .slice(0, MAX_CONTEXT_CHARS)
    .replace(EMAIL_PATTERN, "[EMAIL]")
    .replace(BEARER_PATTERN, "Bearer [TOKEN]")
    .replace(JWT_PATTERN, "[TOKEN]")
    .replace(QUERY_SECRET_PATTERN, "$1[REDACTED]")
    .replace(FILENAME_PATTERN, "[FILE]");
}

function sanitizeContext(context?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!context) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    if (value === undefined || value === null) continue;
    clean[key] =
      typeof value === "string"
        ? sanitizeText(value)
        : typeof value === "number" || typeof value === "boolean"
          ? value
          : sanitizeText(String(value));
  }
  return clean;
}

let initPromise: Promise<SentryClient | null> | null = null;
let activeSdk: SentryClient | null = null;
let cspListener: ((event: SecurityPolicyViolationEvent) => void) | null = null;

function installCspListener(): void {
  if (cspListener || typeof window === "undefined") return;
  cspListener = (event: SecurityPolicyViolationEvent) => {
    // Report-only violations belong to the evidence collector, not alerting.
    if (event.disposition === "report") return;
    withSdk((client) => {
      client.captureMessage(
        `Content Security Policy blocked ${event.violatedDirective || "resource"}`,
        {
          level: "error",
          extra: sanitizeContext({
            violatedDirective: event.violatedDirective,
            blockedUri: event.blockedURI,
            sourceFile: event.sourceFile,
          }),
        },
      );
    });
  };
  window.addEventListener("securitypolicyviolation", cspListener);
}

/** Initialize once. Resolves to true when the tracker SDK initialized. */
export function initErrorTracking(dsn: string | undefined = ENV_VARs.SENTRY_DSN): Promise<boolean> {
  if (initPromise) return initPromise.then((sdk) => sdk !== null);
  if (!dsn || typeof window === "undefined") return Promise.resolve(false);

  initPromise = import("@sentry/react")
    .then((sentry) => {
      sentry.init({
        dsn,
        environment: import.meta.env.MODE,
        release: import.meta.env.VITE_APP_VERSION || __APP_VERSION__,
        tracesSampleRate: 0,
        maxBreadcrumbs: 0,
        attachStacktrace: true,
        dataCollection: {
          userInfo: false,
          cookies: false,
          httpHeaders: false,
          httpBodies: [],
          urlQueryParams: false,
        },
        beforeSend: (event) => {
          delete event.user;
          delete event.breadcrumbs;
          if (event.request) {
            event.request = { url: event.request.url?.split(/[?#]/)[0] };
          }
          for (const value of event.exception?.values ?? []) {
            if (value.value) value.value = sanitizeText(value.value);
            for (const frame of value.stacktrace?.frames ?? []) {
              delete frame.vars;
              if (frame.filename) frame.filename = frame.filename.split(/[?#]/)[0];
              if (frame.abs_path) frame.abs_path = frame.abs_path.split(/[?#]/)[0];
            }
          }
          if (event.message) event.message = sanitizeText(event.message);
          if (event.extra) event.extra = sanitizeContext(event.extra);
          return event;
        },
      });
      activeSdk = sentry;
      installCspListener();
      return sentry;
    })
    .catch(() => {
      // Latch the rejected promise to null result so later captures never retry-spam.
      initPromise = Promise.resolve(null);
      activeSdk = null;
      return null;
    });

  return initPromise.then((sdk) => sdk !== null);
}

function withSdk(task: CaptureTask): void {
  try {
    if (activeSdk) {
      task(activeSdk);
      return;
    }
    if (!initPromise) return;
    void initPromise.then((sdk) => {
      if (!sdk) return;
      try {
        task(sdk);
      } catch {
        // Tracker failures must never break application code.
      }
    });
  } catch {
    // Tracker failures must never break application code.
  }
}

export function captureError(error: unknown, context?: Record<string, unknown>): void {
  const cleanContext = sanitizeContext(context);
  withSdk((sentry) => {
    let payload: unknown;
    if (error instanceof Error) {
      const redacted = new Error(sanitizeText(error.message));
      redacted.name = sanitizeText(error.name) || "Error";
      if (error.stack) redacted.stack = sanitizeText(error.stack);
      payload = redacted;
    } else if (typeof error !== "string") {
      payload = sanitizeText(String(error));
    } else {
      payload = sanitizeText(error);
    }
    sentry.captureException(payload, cleanContext ? { extra: cleanContext } : undefined);
  });
}

export function captureMessage(message: string, context?: Record<string, unknown>): void {
  if (typeof message !== "string" || !message) return;
  const clean = sanitizeText(message);
  const cleanContext = sanitizeContext(context);
  withSdk((sentry) => {
    sentry.captureMessage(clean, cleanContext ? { level: "error", extra: cleanContext } : "error");
  });
}

export function isErrorTrackingEnabled(): boolean {
  return activeSdk !== null;
}

export function flushErrorTracking(timeoutMs = 2000): Promise<boolean> {
  if (!activeSdk) return Promise.resolve(true);
  return activeSdk.flush(timeoutMs);
}

/** Test-only cleanup so module resets do not leave duplicate window listeners. */
export function resetErrorTrackingForTests(): void {
  if (cspListener && typeof window !== "undefined") {
    window.removeEventListener("securitypolicyviolation", cspListener);
  }
  cspListener = null;
  activeSdk = null;
  initPromise = null;
}
