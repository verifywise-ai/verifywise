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
import redisClient from "./database/redis";
import { startTimeoutHandler } from "./advisor/approval/timeoutHandler";
import { bootstrapAgentNetwork } from "./advisor/network/agentNetwork";
import { registerAllWorkflows } from "./services/workflows";
import { initObservability, shutdownObservability } from "./observability/otel";
import { initErrorTracking, shutdownErrorTracking } from "./observability/errorTracking";
import {
  startAiDetectionProgressCleanup,
  stopAiDetectionProgressCleanup,
} from "./services/aiDetection.service";
import { warnIfGatewayKeyMissing } from "./utils/aiGatewayKeyCheck";
import { syncFrameworkText } from "./services/frameworkTextSync/sync";
import { warnIfLocalOverrideIgnored } from "./extensions/jira-incidents/siteUrl";
import logger from "./utils/logger/fileLogger";
import { startSyslogListener, SyslogListenerHandle } from "./services/shadowAiSyslog/listener";

const DEFAULT_PORT = "3000";
const DEFAULT_HOST = "localhost";

const portString = process.env.PORT || DEFAULT_PORT;
const host = process.env.HOST || DEFAULT_HOST;
const port = parseInt(portString, 10);

try {
  const app = createApp();

  // Initialize OpenTelemetry exporters (reads monitoring_config at startup).
  (async () => {
    try {
      await initObservability();
    } catch (error) {
      console.error("Failed to initialize observability:", error);
    }
  })();

  // Error tracking (Sentry protocol / GlitchTip). No-op without SENTRY_DSN.
  initErrorTracking();

  // Adding background jobs in the Queue
  (async () => {
    try {
      await addAllJobs();
    } catch (error) {
      console.error("Failed to add background jobs:", error);
    }
  })();

  // Setup notification subscriber for real-time notifications
  (async () => {
    try {
      await setupNotificationSubscriber();
    } catch (error) {
      console.error("Failed to setup notification subscriber:", error);
    }
  })();

  // Check and run tenant-to-shared-schema data migration
  (async () => {
    try {
      const {
        checkAndRunMigration,
        printValidationReport,
      } = require("./scripts/migrateToSharedSchema");
      console.log("🔄 Checking for pending data migrations...");
      const result = await checkAndRunMigration();

      if (result.status === "completed" || result.status === "already_completed") {
        console.log("✅ Data migration already completed");
      } else if (result.status === "just_completed") {
        console.log("✅ Data migration completed successfully!");
        console.log(`   Organizations migrated: ${result.organizationsMigrated}`);
        console.log(`   Total rows migrated: ${result.rowsMigrated}`);
        if (result.validationReport) {
          printValidationReport(result.validationReport);
        }
      } else if (result.status === "failed") {
        console.error("❌ Data migration failed:", result.error);
        console.log("⚠️  Server will start but old tenant data may not be accessible");
      } else if (result.status === "no_tenants") {
        console.log("ℹ️  No tenant schemas found, skipping migration");
      }
    } catch (error) {
      console.error("Data migration check failed:", error);
      // Server continues to start even if migration check fails
    }

    // Dev-only auto-bootstrap — runs AFTER migration check completes
    try {
      const { devAutoBootstrap } = require("./utils/devAutoBootstrap");
      await devAutoBootstrap();
    } catch (error) {
      console.error("❌ Dev auto-bootstrap failed:", error);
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
    console.log(`Server running on port http://${host}:${port}/`);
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
    console.log(`\n${signal} received — shutting down gracefully`);

    server.close(async () => {
      console.log("HTTP server closed");

      try {
        await syslogListener?.close();
      } catch (err: unknown) {
        console.error("Error closing Shadow AI syslog listener:", err);
      }

      stopAiDetectionProgressCleanup();

      try {
        await closeNotificationSubscriber();
        console.log("Notification subscriber closed");
      } catch (err: unknown) {
        console.error("Error closing notification subscriber:", err);
      }

      try {
        await redisClient.quit();
        console.log("Redis connection closed");
      } catch (err: unknown) {
        console.error("Error closing Redis connection:", err);
      }

      try {
        await sequelize.close();
        console.log("Database connection closed");
      } catch (err: unknown) {
        console.error("Error closing database connection:", err);
      }

      try {
        await shutdownObservability();
        console.log("Observability exporters flushed");
      } catch (err: unknown) {
        console.error("Error shutting down observability:", err);
      }

      try {
        await shutdownErrorTracking();
      } catch (err: unknown) {
        console.error("Error shutting down error tracking:", err);
      }

      process.exit(0);
    });

    setTimeout(() => {
      console.error("Graceful shutdown timed out — forcing exit");
      process.exit(1);
    }, 10000).unref();
  }

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
} catch (error) {
  console.error("Error setting up the server:", error);
}
