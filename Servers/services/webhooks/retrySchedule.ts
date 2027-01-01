/** When a failed webhook delivery is tried again. */

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;

/** The wait after attempt 1, 2, ... The tenth attempt is the last. */
const WAITS_MS = [
  5 * SECOND_MS,
  5 * MINUTE_MS,
  30 * MINUTE_MS,
  2 * HOUR_MS,
  5 * HOUR_MS,
  10 * HOUR_MS,
  14 * HOUR_MS,
  20 * HOUR_MS,
  24 * HOUR_MS,
];

/** Keeps deliveries that failed together from coming back together. */
const MAX_JITTER = 0.1;

const MAX_RETRY_AFTER_MS = 24 * HOUR_MS;

/**
 * The wait before the next attempt, after `attemptCount` attempts. A
 * Retry-After counts when it is longer than the planned wait. Which answers
 * may ask for one is the caller's decision.
 */
export const nextAttemptDelayMs = (
  attemptCount: number,
  retryAfterMs: number | null,
  random: () => number = Math.random,
): number => {
  const wait = WAITS_MS[Math.min(attemptCount, WAITS_MS.length) - 1];
  const planned = Math.round(wait * (1 + MAX_JITTER * random()));
  return Math.max(planned, Math.min(retryAfterMs ?? 0, MAX_RETRY_AFTER_MS));
};
