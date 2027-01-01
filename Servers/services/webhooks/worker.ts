import { type Job, Worker } from "bullmq";
import { REDIS_URL } from "../../database/redisUrl";
import logger from "../../utils/logger/fileLogger";
import { deliverWebhooks, sweepWebhooks } from "./deliverWebhooks";
import {
  nudgeWebhookDelivery,
  WEBHOOK_DELIVER_JOB,
  WEBHOOK_QUEUE,
  WEBHOOK_SWEEP_JOB,
  WEBHOOK_WAKE_JOB,
} from "./queue";

/**
 * Organizations served at once. High, as a run can last 5 minutes and must not
 * keep others from starting; requests have a limit of their own.
 */
const CONCURRENT_RUNS = 100;

/** The worker of the webhook queue. A test gives it a queue of its own. */
export const createWebhookWorker = (queueName: string = WEBHOOK_QUEUE): Worker => {
  const worker: Worker = new Worker(
    queueName,
    async (job: Job) => {
      switch (job.name) {
        case WEBHOOK_DELIVER_JOB:
          // Closing waits for the job, so the run ends after its open requests.
          return deliverWebhooks(job.data.organizationId, () => worker.closing !== undefined);
        case WEBHOOK_WAKE_JOB:
          // Through the queue, so that an organization has one run at a time.
          return nudgeWebhookDelivery(job.data.organizationId);
        case WEBHOOK_SWEEP_JOB:
          return sweepWebhooks();
        default:
          throw new Error(`Unknown job: ${job.name}`);
      }
    },
    { connection: { url: REDIS_URL }, concurrency: CONCURRENT_RUNS },
  );
  worker.on("failed", (job, error) => {
    logger.error(`Webhook job ${job?.name} failed: ${error.message}`);
  });
  return worker;
};
