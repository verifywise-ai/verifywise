// Load .env before anything reads the environment, as the API entry does.
import "dotenv/config";
// Fails fast in production when ENCRYPTION_KEY is unset (see resolveEncryptionKey).
import "../utils/encryption.utils";
import { Worker } from "bullmq";
import { createNotificationWorker } from "../services/slack/slackWorker";
import { createAutomationWorker } from "../services/automations/automationWorker";
import { createVrdbWorker } from "../services/vendorResearch/vrdb/worker";
import { createVendorResearchWorker } from "../services/vendorResearch/worker";
import logger from "../utils/logger/fileLogger";
import { warnIfGatewayKeyMissing } from "../utils/aiGatewayKeyCheck";
import {
  flushErrorTracking,
  initErrorTrackingProcessHandlers,
} from "../utils/logger/errorTrackingTransport";

initErrorTrackingProcessHandlers();

// The worker runs the daily retention job, which calls the AI Gateway. Same
// rule as the API server; runs in the background.
void warnIfGatewayKeyMissing(logger);

const notificationWorker = createNotificationWorker();
const automationWorker = createAutomationWorker();
const vendorResearchWorker = createVendorResearchWorker();
// The load of the bundled lists of the vendor risk database, one job at a time; it loads nothing while VENDOR_RESEARCH_RECORDS is false.
const vrdbWorker = createVrdbWorker(1);

// Add workers here as you add on new workers within the application
const workers: Worker[] = [notificationWorker, automationWorker, vendorResearchWorker, vrdbWorker];

// Global error handler for all workers
workers.forEach((worker) => {
  worker.on("error", (err) => {
    logger.error(`Worker error on queue ${worker.name}:`, {
      error: err,
      worker: worker.name,
      source: "bullmq",
    });
  });
});

logger.debug("All workers started and waiting for jobs...");

// Graceful shutdown
process.on("SIGINT", async () => {
  logger.debug("Shutting down all workers...");
  await Promise.all(workers.map((worker) => worker.close()));
  logger.debug("All workers shut down successfully");
  notificationWorker.close();
  automationWorker.close();
  await flushErrorTracking(3000);
  process.exit(0);
});
