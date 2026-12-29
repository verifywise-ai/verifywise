import { createLogger, format, transports } from "winston";
import DailyRotateFile from "winston-daily-rotate-file";
import path from "path";
import { getTenantIdForLogging, ensureTenantLogDirectory } from "../tenant/tenantContext";
import { emitOtlpLog } from "../../observability/otel";
import { getServerLogRetentionDays } from "./logRetention";
import { redactSensitiveInfo } from "./redact";
import { createErrorTrackingTransports } from "./errorTrackingTransport";

const { combine, timestamp, printf, colorize } = format;
const isDev = process.env.NODE_ENV !== "production";

const logFormat = printf(({ level, message, timestamp }) => {
  return `${timestamp} [${level}]: ${redactSensitiveInfo(message)}`;
});

/**
 * Create a tenant-specific rotating file transport
 * Uses UTC timezone to ensure consistent date-based file naming across different server timezones
 */
function createTenantRotatingFileTransport(tenant: string): DailyRotateFile {
  const tenantLogDir = ensureTenantLogDirectory(tenant);

  return new DailyRotateFile({
    filename: path.join(tenantLogDir, "app-%DATE%.log"),
    datePattern: "YYYY-MM-DD",
    maxSize: "10m",
    maxFiles: `${getServerLogRetentionDays()}d`,
    level: "info",
    utc: true, // Force UTC timezone to prevent date inconsistencies
  });
}

const consoleTransport = new transports.Console({
  level: "debug",
  format: combine(colorize(), timestamp(), logFormat),
});

// Create default logger with console transport
const logger = createLogger({
  level: isDev ? "debug" : "info",
  format: combine(timestamp(), logFormat),
  transports: isDev
    ? [consoleTransport, ...createErrorTrackingTransports()]
    : createErrorTrackingTransports(),
});

/**
 * Cache of tenant-specific loggers to avoid opening new file streams on every log call.
 * Without this cache, each call to getTenantLogger() creates a new DailyRotateFile
 * transport, leaking file descriptors until the OS EMFILE limit is hit.
 */
const tenantLoggerCache = new Map<string, ReturnType<typeof createLogger>>();

/**
 * Get or create a tenant-specific logger
 */
function getTenantLogger(tenant: string = "default") {
  const cached = tenantLoggerCache.get(tenant);
  if (cached) return cached;

  const fileTransport = createTenantRotatingFileTransport(tenant);

  const tenantLogger = createLogger({
    level: isDev ? "debug" : "info",
    format: combine(timestamp({ format: () => new Date().toISOString() }), logFormat),
    transports: isDev
      ? [consoleTransport, fileTransport, ...createErrorTrackingTransports()]
      : [fileTransport, ...createErrorTrackingTransports()],
  });

  tenantLoggerCache.set(tenant, tenantLogger);
  return tenantLogger;
}

export default logger;

let logId = 1;

export function logStructured(
  state: "processing" | "successful" | "warn" | "error",
  description: string,
  functionName: string,
  fileName: string,
) {
  // Use UTC timestamp to ensure consistency across timezones
  const timestamp = new Date().toISOString();
  const safeDescription = redactSensitiveInfo(description);
  const line = `${logId++}, ${timestamp}, ${state}, ${safeDescription}, ${functionName}, ${fileName}`;

  // Resolve the tenant scope from request context; falls back to 'default' when unset.
  const tenant = getTenantIdForLogging();
  const tenantLogger = getTenantLogger(tenant);

  tenantLogger.info(line);

  // Ship the same line to the central stack (deployment name is added by
  // emitOtlpLog). No-op when observability is disabled. File format unchanged.
  emitOtlpLog(state === "error" || state === "warn" ? state : "info", line, {
    "tenant.hash": tenant,
    "log.state": state,
    "log.function": functionName,
    "log.file": fileName,
    "service.name": "verifywise-backend",
  });
}

/**
 * An error for the real logs. The default `logger` has no transport in
 * production, so `logger.error(msg, err)` is lost there (and its format drops
 * the error argument anyway). This writes the structured line with the error's
 * message (tenant file and the central stack) and the stack to the tenant file.
 */
export function logStructuredError(
  description: string,
  error: unknown,
  functionName: string,
  fileName: string,
): void {
  const err = error instanceof Error ? error : new Error(String(error));
  logStructured("error", `${description}: ${err.message}`, functionName, fileName);
  getTenantAwareLogger().error(`${description}: ${err.stack ?? err.message}`, {
    error: err,
    functionName,
    fileName,
  });
}

/**
 * Get a tenant-aware logger instance for general logging
 * This can be used for non-structured logging throughout the application
 */
export function getTenantAwareLogger() {
  const tenant = getTenantIdForLogging();
  return getTenantLogger(tenant);
}
