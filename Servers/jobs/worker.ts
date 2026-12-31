// Load .env before anything reads the environment, as the API entry does.
import "dotenv/config";
// Fails fast in production when ENCRYPTION_KEY is unset (see resolveEncryptionKey).
import "../utils/encryption.utils";
import { Worker } from "bullmq";
import { createNotificationWorker } from "../services/slack/slackWorker";
import { createAutomationWorker } from "../services/automations/automationWorker";
import { createVrdbWorker } from "../services/vendorResearch/vrdb/worker";
import { createVendorResearchWorker } from "../services/vendorResearch/worker";
import { createWebhookWorker } from "../services/webhooks/worker";
import logger from "../utils/logger/fileLogger";
import { warnIfGatewayKeyMissing } from "../utils/aiGatewayKeyCheck";

// The worker runs the daily retention job, which calls the AI Gateway. Same
// rule as the API server; runs in the background.
void warnIfGatewayKeyMissing(logger);

const notificationWorker = createNotificationWorker();
const automationWorker = createAutomationWorker();
const vendorResearchWorker = createVendorResearchWorker();
// The load of the bundled lists of the vendor risk database, one job at a time; it loads nothing while VENDOR_RESEARCH_RECORDS is false.
const vrdbWorker = createVrdbWorker(1);
const webhookWorker = createWebhookWorker();

// Add workers here as you add on new workers within the application
const workers: Worker[] = [
  notificationWorker,
  automationWorker,
  vendorResearchWorker,
  vrdbWorker,
  webhookWorker,
];

// Global error handler for all workers
workers.forEach((worker) => {
  worker.on("error", (err) => {
    logger.debug(`Worker error on queue ${worker.name}:`, err);
  });
});

logger.debug("All workers started and waiting for jobs...");

// Graceful shutdown. Closing a worker waits for its running jobs. Docker and
// Kubernetes send SIGTERM, Ctrl+C sends SIGINT, and a second signal waits too.
let shutdown: Promise<void> | undefined;

const closeAll = async (): Promise<void> => {
  logger.debug("Shutting down all workers...");
  const results = await Promise.allSettled(workers.map((worker) => worker.close()));
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      logger.error(`Worker ${workers[index].name} not closed:`, result.reason);
    }
  });
  logger.debug("All workers shut down");
  process.exit(0);
};

const stop = (): Promise<void> => (shutdown ??= closeAll());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
