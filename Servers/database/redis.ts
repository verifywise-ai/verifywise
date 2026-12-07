import IORedis from "ioredis";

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

let rateLimitRedisClient: IORedis | undefined;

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
 * The offline queue stays on, so commands sent before the first connect (the
 * store loads its script at startup) wait for it, still bounded by the timeout.
 * Created lazily so importing the rate limit middleware opens no connection
 * when the in-memory store is in use (dev and test).
 */
export function getRateLimitRedis(): IORedis {
  if (!rateLimitRedisClient) {
    rateLimitRedisClient = new IORedis(REDIS_URL, {
      maxRetriesPerRequest: 1,
      commandTimeout: RATE_LIMIT_REDIS_COMMAND_TIMEOUT_MS,
      connectionName: "verifywise:rate-limit",
    });
  }
  return rateLimitRedisClient;
}

/** Closes the rate-limit connection if one was opened. Safe to call more than once. */
export async function closeRateLimitRedis(): Promise<void> {
  const client = rateLimitRedisClient;
  rateLimitRedisClient = undefined;
  if (client) await client.quit();
}
