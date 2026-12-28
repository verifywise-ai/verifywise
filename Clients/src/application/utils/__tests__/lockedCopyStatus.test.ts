import {
  LOCKED_COPY_STALE_MS,
  lockedCopyWarning,
  type LockedCopyProgress,
} from "../lockedCopyStatus";

const NOW = Date.parse("2026-12-19T12:00:00.000Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const MINUTE = 60 * 1000;

const progress = (overrides: Partial<LockedCopyProgress> = {}): LockedCopyProgress => ({
  lastSuccessAt: ago(MINUTE),
  lastAttemptAt: ago(MINUTE),
  lastError: null,
  ...overrides,
});

describe("lockedCopyWarning", () => {
  it("gives no warning just under 36 hours after the last success", () => {
    const p = progress({ lastSuccessAt: ago(LOCKED_COPY_STALE_MS - MINUTE) });
    expect(lockedCopyWarning([p], NOW)).toBeNull();
  });

  it("is stale just over 36 hours after the last success", () => {
    const p = progress({ lastSuccessAt: ago(LOCKED_COPY_STALE_MS + MINUTE) });
    expect(lockedCopyWarning([p], NOW)).toEqual({ kind: "stale" });
  });

  it("is stale when the job ran but never succeeded", () => {
    const p = progress({ lastSuccessAt: null, lastAttemptAt: ago(MINUTE) });
    expect(lockedCopyWarning([p], NOW)).toEqual({ kind: "stale" });
  });

  it("gives no warning before the job has run", () => {
    const p = progress({ lastSuccessAt: null, lastAttemptAt: null });
    expect(lockedCopyWarning([p], NOW)).toBeNull();
  });

  it("reports an error on a log type that is not the first", () => {
    const warning = lockedCopyWarning(
      [progress(), progress({ lastError: "upload to the bucket failed" })],
      NOW,
    );
    expect(warning).toEqual({ kind: "error", error: "upload to the bucket failed" });
  });

  it("lets an error win over a stale copy", () => {
    const warning = lockedCopyWarning(
      [
        progress({ lastSuccessAt: ago(LOCKED_COPY_STALE_MS + MINUTE) }),
        progress({ lastError: "verifying the upload failed" }),
      ],
      NOW,
    );
    expect(warning).toEqual({ kind: "error", error: "verifying the upload failed" });
  });
});
