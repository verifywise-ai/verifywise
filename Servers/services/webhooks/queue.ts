/**
 * The queue that starts webhook deliveries. A job only says that an
 * organization may have something to send: what is due is in PostgreSQL, so a
 * job that is lost with Redis delays a delivery until the next sweep.
 */

import { type JobsOptions, Queue } from "bullmq";
import IORedis from "ioredis";
import { REDIS_URL } from "../../database/redisUrl";
import logger from "../../utils/logger/fileLogger";

export const WEBHOOK_QUEUE = "webhooks";
/** Sends what is due for one organization. */
export const WEBHOOK_DELIVER_JOB = "webhook_deliver";
/** Waits until the next attempt of one organization, and then queues the job above. */
export const WEBHOOK_WAKE_JOB = "webhook_wake";
/** Queues the first job for every organization that has work. */
export const WEBHOOK_SWEEP_JOB = "webhook_sweep";

const SWEEP_EVERY_MS = 30_000;
const COMMAND_TIMEOUT_MS = 5_000;

/** PostgreSQL keeps the state, so a job that is over is of no use. */
const NOT_KEPT: JobsOptions = { removeOnComplete: true, removeOnFail: true };

interface Producer {
  queue: Queue;
  client: IORedis;
  /** It has reached Redis at least once. From then on a command fails at once while Redis is down. */
  hasConnected: boolean;
  /** One log line per outage. */
  outageLogged: boolean;
  /** The nudges that wait for the first connection, each with its latest delay. */
  early: Map<string, number>;
}

let producer: Producer | undefined;

const noteOutage = (state: Producer, error: unknown): void => {
  if (state.outageLogged) return;
  state.outageLogged = true;
  // A refused connect is an AggregateError with an empty message.
  const { message, code, name } = error as NodeJS.ErrnoException;
  logger.error(
    `Webhook queue unavailable, deliveries wait for the next sweep: ${message || code || name}`,
  );
};

const noteRecovery = (state: Producer): void => {
  if (state.outageLogged) logger.info("Webhook queue available again");
  state.outageLogged = false;
};

/** Opened on first use: change history imports this file, and with it nearly everything. */
const getProducer = (): Producer => {
  if (producer) return producer;
  const client = new IORedis(REDIS_URL, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    commandTimeout: COMMAND_TIMEOUT_MS,
    connectionName: "verifywise:webhooks",
  });
  const queue = new Queue(WEBHOOK_QUEUE, { connection: client });
  const state: Producer = {
    queue,
    client,
    hasConnected: false,
    outageLogged: false,
    early: new Map(),
  };
  client.on("ready", () => {
    state.hasConnected = true;
    noteRecovery(state);
  });
  queue.on("error", (error) => noteOutage(state, error));
  // A queue whose first commands failed stays unusable, so the next use opens another.
  queue.waitUntilReady().catch(() => {
    if (producer === state) producer = undefined;
    client.disconnect();
  });
  producer = state;
  return state;
};

const add = async (state: Producer, organizationId: number, delayMs: number): Promise<void> => {
  const data = { organizationId };
  if (delayMs > 0) {
    // The latest one counts: it comes from the run that looked last.
    await state.queue.add(WEBHOOK_WAKE_JOB, data, {
      ...NOT_KEPT,
      delay: delayMs,
      deduplication: { id: `wake-${organizationId}`, replace: true },
    });
    return;
  }
  // One waiting job, and one more after a run that was already going on.
  await state.queue.add(WEBHOOK_DELIVER_JOB, data, {
    ...NOT_KEPT,
    deduplication: { id: `deliver-${organizationId}`, keepLastIfActive: true },
  });
};

const enqueue = async (state: Producer, organizationId: number, delayMs: number): Promise<void> => {
  if (!state.hasConnected) {
    // Until Redis is first reached nothing fails, so nudges would pile up.
    const key = `${organizationId}-${delayMs > 0}`;
    const isWaiting = state.early.has(key);
    state.early.set(key, delayMs);
    if (isWaiting) return;
    try {
      await state.queue.waitUntilReady();
      delayMs = state.early.get(key) ?? delayMs;
    } finally {
      state.early.delete(key);
    }
  }
  await add(state, organizationId, delayMs);
  // A command can also time out on a connection that stays open.
  noteRecovery(state);
};

/**
 * Starts the delivery of an organization's due webhooks, now or after
 * `delayMs`. A later nudge with a delay replaces the one that still waits.
 * Never throws and never waits: without Redis the sweep finds the work.
 */
export const nudgeWebhookDelivery = (organizationId: number, delayMs = 0): void => {
  try {
    const state = getProducer();
    enqueue(state, organizationId, delayMs).catch((error) => noteOutage(state, error));
  } catch (error) {
    logger.error(
      `Webhook queue not opened: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
};

/** Safe to run at every start: a scheduler with the same id is replaced. */
export const scheduleWebhookSweep = async (): Promise<void> => {
  const { queue } = getProducer();
  await queue.waitUntilReady();
  await queue.upsertJobScheduler(
    WEBHOOK_SWEEP_JOB,
    { every: SWEEP_EVERY_MS },
    { name: WEBHOOK_SWEEP_JOB, data: {}, opts: NOT_KEPT },
  );
};

/** Closes the connection if one was opened. */
export const closeWebhookQueue = async (): Promise<void> => {
  const state = producer;
  producer = undefined;
  if (!state) return;
  state.client.disconnect();
  await state.queue.close().catch(() => undefined);
};
