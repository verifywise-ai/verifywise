import "dotenv/config";
// Fails fast in production when ENCRYPTION_KEY is unset (see resolveEncryptionKey).
import "./utils/encryption.utils";
import "./utils/localStoragePolyfill";
import { createApp } from "./app";
import { addAllJobs } from "./jobs/producer";
import {
  setupNotificationSubscriber,
  closeNotificationSubscriber,
} from "./services/notificationSubscriber.service";
import { sequelize } from "./database/db";
import redisClient, { closeRateLimitRedis } from "./database/redis";
import { startTimeoutHandler } from "./advisor/approval/timeoutHandler";
import { bootstrapAgentNetwork } from "./advisor/network/agentNetwork";
import { registerAllWorkflows } from "./services/workflows";
import { initObservability, shutdownObservability } from "./observability/otel";
import {
  startAiDetectionProgressCleanup,
  stopAiDetectionProgressCleanup,
} from "./services/aiDetection.service";
import { warnIfGatewayKeyMissing } from "./utils/aiGatewayKeyCheck";
import { syncFrameworkText } from "./services/frameworkTextSync/sync";
import { warnIfLocalOverrideIgnored } from "./extensions/jira-incidents/siteUrl";
import logger, { getTenantAwareLogger, logStructuredError } from "./utils/logger/fileLogger";
import {
  flushErrorTracking,
  initErrorTrackingProcessHandlers,
} from "./utils/logger/errorTrackingTransport";
import { startSyslogListener, SyslogListenerHandle } from "./services/shadowAiSyslog/listener";

const DEFAULT_PORT = "3000";
const DEFAULT_HOST = "localhost";

const portString = process.env.PORT || DEFAULT_PORT;
const host = process.env.HOST || DEFAULT_HOST;
const port = parseInt(portString, 10);

try {
  initErrorTrackingProcessHandlers();
  const app = createApp();

  // Initialize OpenTelemetry exporters (reads monitoring_config at startup).
  (async () => {
    try {
      await initObservability();
    } catch (error) {
      logStructuredError("Failed to initialize observability", error, "startup", "index.ts");
    }
  })();

  // Adding background jobs in the Queue
  (async () => {
    try {
      await addAllJobs();
    } catch (error) {
      logStructuredError("Failed to add background jobs", error, "startup", "index.ts");
    }
  })();

  // Setup notification subscriber for real-time notifications
  (async () => {
    try {
      await setupNotificationSubscriber();
    } catch (error) {
      logStructuredError("Failed to setup notification subscriber", error, "startup", "index.ts");
    }
  })();

  // Check and run tenant-to-shared-schema data migration
  (async () => {
    try {
      const {
        checkAndRunMigration,
        printValidationReport,
      } = require("./scripts/migrateToSharedSchema");
      getTenantAwareLogger().info("Checking for pending data migrations...");
      const result = await checkAndRunMigration();

      if (result.status === "completed" || result.status === "already_completed") {
        getTenantAwareLogger().info("Data migration already completed");
      } else if (result.status === "just_completed") {
        getTenantAwareLogger().info("Data migration completed successfully");
        getTenantAwareLogger().info(`Organizations migrated: ${result.organizationsMigrated}`);
        getTenantAwareLogger().info(`Total rows migrated: ${result.rowsMigrated}`);
        if (result.validationReport) {
          printValidationReport(result.validationReport);
        }
      } else if (result.status === "failed") {
        logStructuredError("Data migration failed", result.error, "startup", "index.ts");
        getTenantAwareLogger().warn("Server will start but old tenant data may not be accessible");
      } else if (result.status === "no_tenants") {
        getTenantAwareLogger().info("No tenant schemas found, skipping migration");
      }
    } catch (error) {
      logStructuredError("Data migration check failed", error, "startup", "index.ts");
      // Server continues to start even if migration check fails
    }

    // Dev-only auto-bootstrap — runs AFTER migration check completes
    try {
      const { devAutoBootstrap } = require("./utils/devAutoBootstrap");
      await devAutoBootstrap();
    } catch (error) {
      logStructuredError("Dev auto-bootstrap failed", error, "startup", "index.ts");
      // When DEV_AUTO_BOOTSTRAP is explicitly on, fail fast so devs notice
      if (process.env.NODE_ENV !== "production" && process.env.DEV_AUTO_BOOTSTRAP === "true") {
        process.exit(1);
      }
    }
  })();

  // Start approval timeout handler (expires pending approvals past TTL)
  startTimeoutHandler();

  // Bootstrap the multi-agent network (registers all domain agents) and
  // register the autopilot workflow definitions at startup.
  bootstrapAgentNetwork();
  registerAllWorkflows();
  startAiDetectionProgressCleanup();

  // Warn when the AI Gateway is in use but the shared key is missing (rule in
  // aiGatewayKeyCheck). Runs in the background; it never blocks startup.
  void warnIfGatewayKeyMissing(logger);
  // Bring every framework's item text (the 25 bundled and the 4 built-ins) and
  // description in step with Servers/structures,
  // so a wording fix needs no migration (services/frameworkTextSync). Runs in
  // the background; it logs and never blocks or stops startup.
  void syncFrameworkText(logger).catch((error: unknown) =>
    logger.warn(`[framework-text-sync] failed: ${(error as Error)?.message ?? error}`),
  );
  // The Jira incidents local site URL override only counts in development and test.
  warnIfLocalOverrideIgnored(process.env, (message) => logger.warn(message));

  const server = app.listen(port, () => {
    getTenantAwareLogger().info(`Server running on port http://${host}:${port}/`);
  });

  // Shadow AI syslog listener (off unless SHADOW_AI_SYSLOG_ENABLED=true). A
  // listener that cannot start is logged; the HTTP backend keeps running.
  let syslogListener: SyslogListenerHandle | null = null;
  startSyslogListener()
    .then((handle) => {
      syslogListener = handle;
    })
    .catch((error: unknown) => {
      logger.error((error as Error)?.message ?? "Shadow AI syslog listener failed to start");
    });

  async function shutdown(signal: string): Promise<void> {
    getTenantAwareLogger().info(`${signal} received — shutting down gracefully`);

    server.close(async () => {
      getTenantAwareLogger().info("HTTP server closed");

      try {
        await syslogListener?.close();
      } catch (err: unknown) {
        logStructuredError("Error closing Shadow AI syslog listener", err, "shutdown", "index.ts");
      }

      stopAiDetectionProgressCleanup();

      try {
        await closeNotificationSubscriber();
        getTenantAwareLogger().info("Notification subscriber closed");
      } catch (err: unknown) {
        logStructuredError("Error closing notification subscriber", err, "shutdown", "index.ts");
      }

      try {
        await redisClient.quit();
        getTenantAwareLogger().info("Redis connection closed");
      } catch (err: unknown) {
        logStructuredError("Error closing Redis connection", err, "shutdown", "index.ts");
      }

      try {
        await closeRateLimitRedis();
      } catch (err: unknown) {
        logStructuredError(
          "Error closing rate limit Redis connection",
          err,
          "shutdown",
          "index.ts",
        );
      }

      try {
        await sequelize.close();
        getTenantAwareLogger().info("Database connection closed");
      } catch (err: unknown) {
        logStructuredError("Error closing database connection", err, "shutdown", "index.ts");
      }

      await flushErrorTracking(3000);

      try {
        await shutdownObservability();
        getTenantAwareLogger().info("Observability exporters flushed");
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        getTenantAwareLogger().error(`Error shutting down observability: ${message}`);
      }

      process.exit(0);
    });

    setTimeout(() => {
      logStructuredError(
        "Graceful shutdown timed out — forcing exit",
        new Error("shutdown exceeded 10s"),
        "shutdown",
        "index.ts",
      );
      process.exit(1);
    }, 10000).unref();
  }

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
} catch (error) {
  logStructuredError("Error setting up the server", error, "main", "index.ts");
}
