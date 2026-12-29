/**
 * Env-gated Winston transport that ships error events over the Sentry envelope
 * protocol to self-hosted GlitchTip (directly or through the JWT-authenticated
 * observability ingress on :4318).
 *
 * Safety rules:
 * - Disabled by default (ERROR_TRACKING_ENABLED=true plus DSN or ingest URL).
 * - Only level "error" records leave the process; tracing stays in OTel.
 * - PII/secrets scrubbed with the shared linear-time secret redactor plus email
 *   and URL-query scrubbing; sensitive object keys are replaced recursively.
 * - Bounded in-memory queue, short request timeout, never throws into callers.
 */
import { randomUUID } from "crypto";
import os from "os";
import TransportStream from "winston-transport";
import type { Logger } from "winston";
import { redactSensitiveInfo } from "./redact";
import { asyncLocalStorage } from "../context/context";

const SENSITIVE_KEY =
  /pass(word|phrase)?|secret|token|authorization|cookie|email|phone|ssn|credit.?card|api.?key|private.?key|user(s)?\b/i;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const MAX_DEPTH = 4;
const MAX_KEYS = 20;
const MAX_ARRAY = 20;
const DEFAULT_QUEUE_MAX = 200;
const DEFAULT_BATCH_SIZE = 20;

export interface ErrorTrackingConfig {
  enabled: boolean;
  envelopeUrl: string;
  publicKey?: string;
  bearerToken?: string;
  environment: string;
  release?: string;
  queueMax: number;
  batchSize: number;
  timeoutMs: number;
}

export interface ErrorCaptureInput {
  error?: Error;
  message?: string;
  context?: Record<string, unknown>;
  tags?: Record<string, string | number | undefined>;
}

interface QueuedEnvelope {
  body: string;
  resolve: () => void;
}

export function scrubText(value: unknown, maxChars = 1000): string {
  const raw = typeof value === "string" ? value : String(value ?? "");
  return redactSensitiveInfo(raw).replace(EMAIL_RE, "[EMAIL]").slice(0, maxChars);
}

export function scrubRoute(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  const withoutQuery = raw.split(/[?#]/)[0];
  return scrubText(withoutQuery, 256) || "unknown";
}

export function scrubObject(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return scrubText(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Error) {
    return { name: scrubText(value.name, 120), message: scrubText(value.message) };
  }
  if (depth >= MAX_DEPTH) return "[TRUNCATED]";
  if (Array.isArray(value)) return value.slice(0, MAX_ARRAY).map((v) => scrubObject(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>).slice(0, MAX_KEYS)) {
      if (SENSITIVE_KEY.test(key)) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = scrubObject(val, depth + 1);
      }
    }
    return out;
  }
  return scrubText(String(value));
}

interface ParsedStackFrame {
  function?: string;
  filename: string;
  lineno: number;
  colno: number;
  in_app: boolean;
}

function parseStackFrames(stack?: string): ParsedStackFrame[] {
  if (!stack) return [];
  const frames: ParsedStackFrame[] = [];
  for (const line of stack.split("\n").slice(1)) {
    const match = line.match(/^\s*at\s+(?:(.*?)\s+\()?(.+):(\d+):(\d+)\)?\s*$/);
    if (!match) continue;
    const file = match[2];
    const lineno = Number(match[3]);
    const colno = Number(match[4]);
    const cleanFile = scrubRoute(file);
    if (!cleanFile || !Number.isFinite(lineno)) continue;
    frames.push({
      function: scrubText(match[1] || "anonymous", 120),
      filename: cleanFile,
      lineno,
      colno,
      in_app: true,
    });
    if (frames.length >= 30) break;
  }
  return frames.reverse();
}

export function parseDsn(dsn: string): { envelopeUrl: string; publicKey: string } | null {
  try {
    const url = new URL(dsn);
    const segments = url.pathname.split("/").filter(Boolean);
    const projectId = segments.pop();
    if (!projectId || !url.username || !/^\d+$/.test(projectId)) return null;
    const basePath = segments.length ? `/${segments.join("/")}` : "";
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    url.pathname = `${basePath}/api/${projectId}/envelope/`;
    return { envelopeUrl: url.toString(), publicKey: decodeURIComponent(new URL(dsn).username) };
  } catch {
    return null;
  }
}

export function resolveErrorTrackingConfig(
  env: NodeJS.ProcessEnv = process.env,
): ErrorTrackingConfig {
  const dsn = env.ERROR_TRACKING_DSN?.trim();
  const parsedDsn = dsn ? parseDsn(dsn) : null;
  const explicitUrl = env.ERROR_TRACKING_INGEST_URL?.trim();
  const envelopeUrl = explicitUrl || parsedDsn?.envelopeUrl || "";
  const enabled = env.ERROR_TRACKING_ENABLED === "true" && Boolean(envelopeUrl);
  const num = (raw: string | undefined, fallback: number, min: number, max: number) => {
    const n = Number(raw);
    return Number.isFinite(n) && n >= min && n <= max ? Math.floor(n) : fallback;
  };
  return {
    enabled,
    envelopeUrl,
    publicKey: env.ERROR_TRACKING_PUBLIC_KEY?.trim() || parsedDsn?.publicKey,
    bearerToken: env.ERROR_TRACKING_TOKEN?.trim() || undefined,
    environment: env.ERROR_TRACKING_ENVIRONMENT || env.NODE_ENV || "production",
    release: env.ERROR_TRACKING_RELEASE || env.APP_VERSION || undefined,
    queueMax: num(env.ERROR_TRACKING_QUEUE_MAX, DEFAULT_QUEUE_MAX, 1, 5000),
    batchSize: num(env.ERROR_TRACKING_BATCH_SIZE, DEFAULT_BATCH_SIZE, 1, 100),
    timeoutMs: num(env.ERROR_TRACKING_TIMEOUT_MS, 3000, 200, 15000),
  };
}

type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

export class ErrorEnvelopeSender {
  readonly droppedCount = { value: 0 };
  private queue: QueuedEnvelope[] = [];
  private timer: NodeJS.Timeout | null = null;
  private flushChain: Promise<void> = Promise.resolve();
  private seenErrors = new WeakMap<Error, number>();
  private seenMessages = new Map<string, number>();

  constructor(
    private readonly config: ErrorTrackingConfig,
    private readonly fetchImpl: FetchImpl = (url, init) => fetch(url, init),
  ) {}

  get enabled(): boolean {
    return this.config.enabled;
  }

  private isDuplicate(input: ErrorCaptureInput, message: string): boolean {
    const now = Date.now();
    if (input.error) {
      const last = this.seenErrors.get(input.error) ?? 0;
      this.seenErrors.set(input.error, now);
      if (now - last < 5000) return true;
    }
    const fingerprint = `${message.slice(0, 300)}|${scrubText(input.error?.message ?? "", 200)}`;
    const lastMsg = this.seenMessages.get(fingerprint) ?? 0;
    this.seenMessages.set(fingerprint, now);
    if (this.seenMessages.size > 500) {
      for (const [key, ts] of this.seenMessages) {
        if (now - ts > 10_000) this.seenMessages.delete(key);
      }
    }
    return !input.error && now - lastMsg < 1000;
  }

  /** Enqueue synchronously; returns immediately so logging never blocks on I/O. */
  capture(input: ErrorCaptureInput): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    const err = input.error;
    const message = scrubText(input.message || err?.message || "Error", 1500);
    if (this.isDuplicate(input, message)) return Promise.resolve();

    const store = asyncLocalStorage.getStore();
    const ctx = (input.context || {}) as Record<string, unknown>;
    const orgRaw =
      ctx.organizationId ??
      input.tags?.organization_id ??
      (input.context?.organization_id as number | undefined) ??
      store?.organizationId;
    const orgId =
      typeof orgRaw === "number"
        ? orgRaw
        : typeof orgRaw === "string" && /^\d+$/.test(orgRaw)
          ? Number(orgRaw)
          : undefined;
    const route = scrubRoute(
      (ctx.route as string | undefined) ||
        (input.tags?.route as string | undefined) ||
        store?.route ||
        "background",
    );
    const requestId = scrubText(
      (ctx.requestId as string | undefined) ||
        (input.tags?.request_id as string | undefined) ||
        store?.requestId ||
        "",
      80,
    );

    const id = randomUUID().replace(/-/g, "");
    const tags: Record<string, string> = {
      route,
      ...(orgId !== undefined ? { organization_id: String(orgId) } : {}),
      ...(requestId ? { request_id: requestId } : {}),
      transport: "winston",
    };
    for (const [key, val] of Object.entries(input.tags || {})) {
      if (val !== undefined && !SENSITIVE_KEY.test(key)) tags[key] = scrubText(val, 128);
    }

    const safeContext = (scrubObject(ctx) || {}) as Record<string, unknown>;
    delete safeContext.error;
    delete safeContext.stack;
    delete safeContext.level;
    delete (safeContext as Record<PropertyKey, unknown>)[Symbol.for("splat")];

    const payload: Record<string, unknown> = {
      event_id: id,
      timestamp: new Date().toISOString(),
      platform: "node",
      level: "error",
      environment: this.config.environment,
      ...(this.config.release ? { release: this.config.release } : {}),
      server_name: scrubText(os.hostname(), 128),
      message,
      tags,
      ...(err
        ? {
            exception: {
              values: [
                {
                  type: scrubText(err.name || "Error", 80),
                  value: scrubText(err.message || message, 1500),
                  stacktrace: { frames: parseStackFrames(err.stack) },
                },
              ],
            },
          }
        : {}),
      extra: safeContext,
      sdk: { name: "verifywise.winston-envelope", version: "1.0.0" },
    };

    const bodyJson = JSON.stringify(payload);
    const itemHeader = JSON.stringify({
      type: "event",
      content_type: "application/json",
      length: Buffer.byteLength(bodyJson, "utf8"),
    });
    const body = `${JSON.stringify({ event_id: id, sent_at: payload.timestamp })}\n${itemHeader}\n${bodyJson}`;

    if (this.queue.length >= this.config.queueMax) {
      this.queue.shift()?.resolve();
      this.droppedCount.value += 1;
    }
    return new Promise<void>((resolve) => {
      this.queue.push({ body, resolve });
      if (this.queue.length >= this.config.batchSize) {
        void this.flush();
      } else if (!this.timer) {
        this.timer = setTimeout(() => {
          this.timer = null;
          void this.flush();
        }, 100);
        this.timer.unref?.();
      }
    });
  }

  private targetUrl(): string {
    try {
      const url = new URL(this.config.envelopeUrl);
      if (this.config.publicKey && !url.searchParams.has("sentry_key")) {
        url.searchParams.set("sentry_key", this.config.publicKey);
      }
      if (!url.searchParams.has("sentry_version")) url.searchParams.set("sentry_version", "7");
      return url.toString();
    } catch {
      return this.config.envelopeUrl;
    }
  }

  private async sendOne(body: string): Promise<void> {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/x-sentry-envelope",
      };
      if (this.config.bearerToken) headers.Authorization = `Bearer ${this.config.bearerToken}`;
      if (this.config.publicKey) {
        headers["X-Sentry-Auth"] =
          `Sentry sentry_version=7, sentry_key=${this.config.publicKey}, sentry_client=verifywise.winston-envelope/1.0`;
      }
      const response = await this.fetchImpl(this.targetUrl(), {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
      if (!response.ok) this.droppedCount.value += 1;
    } catch {
      this.droppedCount.value += 1;
    }
  }

  async flush(timeoutMs = 3000): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const batch = this.queue.splice(0, this.queue.length);
    if (batch.length === 0) {
      await this.flushChain;
      return;
    }
    const work = (async () => {
      for (let i = 0; i < batch.length; i += this.config.batchSize) {
        await Promise.all(
          batch.slice(i, i + this.config.batchSize).map((item) => this.sendOne(item.body)),
        );
      }
      for (const item of batch) item.resolve();
    })();
    const previous = this.flushChain.catch(() => {});
    this.flushChain = previous.then(() => work);
    await Promise.race([
      previous.then(() => work),
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, timeoutMs);
        timer.unref?.();
      }),
    ]);
  }
}

function extractError(info: Record<string, unknown>): Error | undefined {
  if (info.error instanceof Error) return info.error;
  if (info.err instanceof Error) return info.err;
  const splat = (info as Record<symbol, unknown>)[Symbol.for("splat")];
  if (Array.isArray(splat)) {
    const found = splat.find((item) => item instanceof Error);
    if (found instanceof Error) return found;
  }
  return undefined;
}

export class ErrorTrackingWinstonTransport extends TransportStream {
  constructor(private readonly sender: ErrorEnvelopeSender) {
    super({ level: "error", handleExceptions: false, handleRejections: false });
  }

  log(info: Record<string, unknown>, next: () => void): void {
    try {
      if (info.level !== "error") return;
      const error = extractError(info);
      const message = typeof info.message === "string" ? info.message : String(info.message ?? "");
      const context: Record<string, unknown> = {};
      for (const key of [
        "route",
        "organizationId",
        "requestId",
        "worker",
        "jobName",
        "source",
        "functionName",
        "fileName",
      ]) {
        if (info[key] !== undefined) context[key] = info[key];
      }
      void this.sender.capture({ error, message, context });
    } catch {
      // Transport must never break logging.
    } finally {
      next();
    }
  }
}

let sharedSender: ErrorEnvelopeSender | null = null;

export function getSharedErrorSender(): ErrorEnvelopeSender {
  if (!sharedSender) sharedSender = new ErrorEnvelopeSender(resolveErrorTrackingConfig());
  return sharedSender;
}

/** Fresh transport instances so multiple Winston loggers share one network sender. */
export function createErrorTrackingTransports(): TransportStream[] {
  const sender = getSharedErrorSender();
  if (!sender.enabled) return [];
  return [new ErrorTrackingWinstonTransport(sender)];
}

export async function flushErrorTracking(timeoutMs = 3000): Promise<void> {
  const sender = getSharedErrorSender();
  if (sender.enabled) await sender.flush(timeoutMs);
}

export function hookWorkerErrorTracking(
  worker: {
    on(
      event: string,
      listener: (
        job: { name?: string; data?: Record<string, unknown> } | undefined,
        err: Error,
      ) => void,
    ): unknown;
  },
  workerName: string,
  logger: Pick<Logger, "error">,
): void {
  worker.on(
    "failed",
    (job: { name?: string; data?: Record<string, unknown> } | undefined, err: Error) => {
      void captureWorkerError(workerName, job, err, logger);
    },
  );
}

export async function captureWorkerError(
  workerName: string,
  job: { name?: string; data?: Record<string, unknown> } | undefined,
  err: unknown,
  logger?: Pick<Logger, "error">,
): Promise<void> {
  const error = err instanceof Error ? err : new Error(String(err));
  const data = job?.data || {};
  const organizationId =
    typeof data.organizationId === "number"
      ? data.organizationId
      : typeof data.organization_id === "number"
        ? data.organization_id
        : undefined;
  const context = {
    worker: workerName,
    jobName: job?.name || "unknown",
    organizationId,
    source: "bullmq",
  };
  if (logger)
    logger.error(`[bullmq:${workerName}] ${job?.name || "job"} failed: ${error.message}`, {
      ...context,
      error,
    });
  await getSharedErrorSender().capture({ error, message: error.message, context });
}

export interface ProcessErrorHandlers {
  onUnhandledRejection: (reason: unknown) => void;
  onUncaughtException: (err: Error) => void;
}

export function createProcessErrorHandlers(
  sender: Pick<ErrorEnvelopeSender, "capture" | "flush">,
  exit: (code: number) => void = (code) => process.exit(code),
): ProcessErrorHandlers {
  const terminate = (source: string, err: Error) => {
    void sender
      .capture({ error: err, message: `${source}: ${err.message}`, context: { source } })
      .then(() => sender.flush(2000))
      .finally(() => exit(1));
  };
  return {
    onUnhandledRejection: (reason) => {
      terminate("unhandledRejection", reason instanceof Error ? reason : new Error(String(reason)));
    },
    onUncaughtException: (err) => {
      terminate("uncaughtException", err instanceof Error ? err : new Error(String(err)));
    },
  };
}

let processHandlersInstalled = false;

export function initErrorTrackingProcessHandlers(): boolean {
  if (processHandlersInstalled) return true;
  const sender = getSharedErrorSender();
  if (!sender.enabled) return false;
  const handlers = createProcessErrorHandlers(sender);
  process.on("unhandledRejection", handlers.onUnhandledRejection);
  process.on("uncaughtException", handlers.onUncaughtException);
  processHandlersInstalled = true;
  return true;
}
