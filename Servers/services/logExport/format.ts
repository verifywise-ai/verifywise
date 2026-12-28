/**
 * Pure helpers of the locked log copy: object names, progress and error text.
 */
import type { GatewayLogType } from "./types";

const pad10 = (n: number): string => String(n).padStart(10, "0");

export function sealObjectName(logType: GatewayLogType, organizationId: number, seq: number) {
  return `gateway/${logType}/org-${organizationId}/seal-${pad10(seq)}.jsonl`;
}

export function ledgerEntriesObjectName(organizationId: number, firstId: number, lastId: number) {
  return `ledger/org-${organizationId}/entries-${pad10(firstId)}-${pad10(lastId)}.jsonl`;
}

export function ledgerCheckpointObjectName(organizationId: number, prunedThroughId: number) {
  return `ledger/org-${organizationId}/checkpoint-${pad10(prunedThroughId)}.json`;
}

/** runs/<YYYYMMDDTHHMMSSZ>/manifest.json */
export function manifestObjectName(now: Date): string {
  const stamp = now
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z")
    .replace(/[-:]/g, "");
  return `runs/${stamp}/manifest.json`;
}

/**
 * The highest `through` reachable from `stored + 1` without a gap; `stored`
 * when the ranges do not continue it. Order does not matter; ranges already
 * copied or empty are ignored.
 */
export function advanceProgress(
  stored: number,
  ranges: { from: number; through: number }[],
): number {
  const sorted = ranges.filter((r) => r.through >= r.from).sort((a, b) => a.from - b.from);
  let reached = stored;
  for (const r of sorted) {
    if (r.from > reached + 1) break;
    if (r.through > reached) reached = r.through;
  }
  return reached;
}

const MAX_ERROR_LENGTH = 500;

/**
 * A short failure message that names the error's class or code and never its
 * text, which can carry hosts, users or connection strings.
 */
export function shortError(prefix: string, err: unknown): string {
  const e = err as { name?: unknown; code?: unknown } | null;
  const name = e && typeof e.name === "string" && e.name ? e.name : "Error";
  const code = e && (typeof e.code === "string" || typeof e.code === "number") ? e.code : null;
  return `${prefix}: ${code !== null ? `${name} ${code}` : name}`.slice(0, MAX_ERROR_LENGTH);
}

/**
 * Steps of the nightly job a failure can be recorded for. Only these fixed
 * texts ever reach last_error, never text from the job or an error.
 */
export const FAILURE_STEPS = {
  export: "Export from the database failed",
  upload: "Upload to the bucket failed",
  verify_upload: "Checking the uploaded files failed",
  record: "Recording the copy failed",
} as const;
export type FailureStep = keyof typeof FAILURE_STEPS;
const UNKNOWN_FAILURE = "The copy failed";

/** The last_error text for a failed step; any other value gets a generic text. */
export function failureMessage(step: string): string {
  return Object.prototype.hasOwnProperty.call(FAILURE_STEPS, step)
    ? FAILURE_STEPS[step as FailureStep]
    : UNKNOWN_FAILURE;
}
