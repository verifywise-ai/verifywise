import IORedis from "ioredis";
import logger from "../utils/logger/fileLogger";

export const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379/0";

const redisClient = new IORedis(REDIS_URL, {
  maxRetriesPerRequest: null,
});

export default redisClient;

/**
 * Longest a rate-limit command may take, queued time included. ioredis starts
 * the timer before a command enters the offline queue, so a command sent while
 * Redis is down is rejected after this long instead of waiting for a reconnect.
 */
export const RATE_LIMIT_REDIS_COMMAND_TIMEOUT_MS = 500;

interface RateLimitRedis {
  client: IORedis;
  // Set on the first "ready". From then on a command sent while the connection
  // is down fails at once instead of waiting in the offline queue.
  hasConnected: boolean;
  // One error log per outage; cleared when the connection is ready again.
  errorLogged: boolean;
}

let rateLimitRedis: RateLimitRedis | undefined;

/**
 * The connection the rate limiters' Redis store uses, created on first call.
 *
 * It is separate from the shared client because that one sets
 * `maxRetriesPerRequest: null` and no command timeout: a command sent while
 * Redis is down waits forever. The global limiter runs on every request, so on
 * that client a Redis outage would hang the whole API. Here every command
 * fails within RATE_LIMIT_REDIS_COMMAND_TIMEOUT_MS, and the limiter decides
 * whether that error lets the request through or rejects it.
 *
 * Created lazily so importing the rate limit middleware opens no connection
 * when the in-memory store is in use (dev and test). Send commands through
 * sendRateLimitCommand, which adds the fail-fast rule below.
 */
export function getRateLimitRedis(): IORedis {
  if (!rateLimitRedis) {
    const state: RateLimitRedis = {
      client: new IORedis(REDIS_URL, {
        maxRetriesPerRequest: 1,
        commandTimeout: RATE_LIMIT_REDIS_COMMAND_TIMEOUT_MS,
        connectionName: "verifywise:rate-limit",
      }),
      hasConnected: false,
      errorLogged: false,
    };
    state.client.on("ready", () => {
      state.hasConnected = true;
      if (state.errorLogged) logger.info("Rate limit Redis connection restored");
      state.errorLogged = false;
    });
    // Without a listener ioredis prints every reconnect failure to the console.
    state.client.on("error", (error: NodeJS.ErrnoException) => {
      if (state.errorLogged) return;
      state.errorLogged = true;
      // A refused connect is an AggregateError with an empty message.
      const reason = error.message || error.code || error.name;
      logger.error(`Rate limit Redis connection error: ${reason}`);
    });
    rateLimitRedis = state;
  }
  return rateLimitRedis.client;
}

/**
 * Sends one command on the rate-limit connection.
 *
 * Before the first connect a command waits in the offline queue (the store
 * loads its scripts at startup, before Redis has answered), bounded by
 * RATE_LIMIT_REDIS_COMMAND_TIMEOUT_MS. After that, while the connection is down
 * it fails at once: queueing would add the full timeout to every request that
 * passes a limiter for as long as the outage lasts.
 */
export function sendRateLimitCommand(command: string, args: string[]): Promise<unknown> {
  const client = getRateLimitRedis();
  if (rateLimitRedis?.hasConnected && client.status !== "ready") {
    return Promise.reject(new Error(`Rate limit Redis connection is ${client.status}`));
  }
  return client.call(command, args);
}

/** Closes the rate-limit connection if one was opened. Safe to call more than once. */
export async function closeRateLimitRedis(): Promise<void> {
  const state = rateLimitRedis;
  rateLimitRedis = undefined;
  if (state) await state.client.quit();
}
