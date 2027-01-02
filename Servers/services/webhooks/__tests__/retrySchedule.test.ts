import { describe, it, expect } from "@jest/globals";
import { nextAttemptDelayMs } from "../retrySchedule";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const PLANNED = [
  5 * SECOND,
  5 * MINUTE,
  30 * MINUTE,
  2 * HOUR,
  5 * HOUR,
  10 * HOUR,
  14 * HOUR,
  20 * HOUR,
  24 * HOUR,
];
const none = () => 0;
const full = () => 1;

describe("nextAttemptDelayMs", () => {
  it.each(PLANNED.map((wait, index) => [index + 1, wait]))(
    "after attempt %i waits %i ms, plus at most 10%%",
    (attemptCount, wait) => {
      expect(nextAttemptDelayMs(attemptCount, null, none)).toBe(wait);
      expect(nextAttemptDelayMs(attemptCount, null, full)).toBe(wait + wait / 10);
    },
  );

  it("adds a random part by default", () => {
    const delays = Array.from({ length: 50 }, () => nextAttemptDelayMs(9, null));
    expect(new Set(delays).size).toBeGreaterThan(1);
    for (const delay of delays) {
      expect(delay).toBeGreaterThanOrEqual(24 * HOUR);
      expect(delay).toBeLessThanOrEqual(26.4 * HOUR);
    }
  });

  it("uses Retry-After only when it is longer than the planned wait", () => {
    expect(nextAttemptDelayMs(2, MINUTE, full)).toBe(5.5 * MINUTE);
    expect(nextAttemptDelayMs(2, HOUR, full)).toBe(HOUR);
  });

  it("caps Retry-After at 24 hours, but not the planned wait", () => {
    expect(nextAttemptDelayMs(1, 24 * HOUR + 1, none)).toBe(24 * HOUR);
    expect(nextAttemptDelayMs(9, 48 * HOUR, full)).toBe(26.4 * HOUR);
  });
});
