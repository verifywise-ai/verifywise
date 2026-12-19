/**
 * Locked copy of sealed logs in the customer's bucket (Helm logExport): when
 * its status needs a warning. The nightly job records each run per log type;
 * a run that failed sets lastError (a fixed text per step), a run that worked
 * clears it.
 */

/** User guide article on setting up the locked copy. */
export const LOCKED_COPY_GUIDE = "ai-gateway/locked-log-copy";

/** The job runs nightly; no success for this long means it has stopped. */
export const LOCKED_COPY_STALE_MS = 36 * 60 * 60 * 1000;

export interface LockedCopyProgress {
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
}

export type LockedCopyWarning = { kind: "error"; error: string } | { kind: "stale" } | null;

/**
 * The warning for one or more log types' progress: the first failure, else
 * stale when any type's last success is over 36 hours old or it has never
 * succeeded although the job has run. A copy the job has not tried yet has
 * no warning.
 */
export function lockedCopyWarning(
  progress: LockedCopyProgress[],
  now: number = Date.now(),
): LockedCopyWarning {
  const failed = progress.find((p) => p.lastError);
  if (failed?.lastError) return { kind: "error", error: failed.lastError };
  const stale = progress.some((p) =>
    p.lastSuccessAt
      ? now - new Date(p.lastSuccessAt).getTime() > LOCKED_COPY_STALE_MS
      : p.lastAttemptAt !== null,
  );
  return stale ? { kind: "stale" } : null;
}
