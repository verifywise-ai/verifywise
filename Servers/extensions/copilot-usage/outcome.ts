import type { ApprovalForCheck } from "./approvals.service";
import type { PurposeRule } from "./purposes.service";

/**
 * Turns the model's answer about a prompt, and the approvals, into an outcome by fixed
 * rules. Pure: no database, no I/O, no logging (type imports only, so nothing runs at load).
 */

export const REASON_CODES = [
  "states_purpose",
  "asks_for_decision",
  "compares_people",
  "context_shows_purpose",
  "fictional_or_test",
  "not_about_purpose",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

export type RecognitionResult =
  | { checked: false }
  | {
      checked: true;
      purposeId: number | null;
      clear: boolean;
      aboutRealPeople: "yes" | "no" | "unclear";
      reason: ReasonCode;
    };

export type Outcome =
  "not_checked" | "no_purpose" | "not_real_people" | "approved" | "likely" | "unclear";

const NOT_CHECKED = { outcome: "not_checked", approvalId: null } as const;

/** The UTC calendar day (YYYY-MM-DD) of a timestamp, or null when it is not a valid date. */
function utcDay(createdAt: string): string | null {
  const time = new Date(createdAt).getTime();
  return Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10);
}

/**
 * The lowest id among the approvals that cover the prompt, or null. Group ids are compared
 * as given: the approval's ids and the stored teams' ids are both normalized when saved, and
 * importing the normalizer would load the database at runtime.
 */
function coveringApproval(
  purposeId: number,
  groupId: string,
  day: string,
  approvals: ApprovalForCheck[],
): number | null {
  let lowest: number | null = null;
  for (const a of approvals) {
    const covers =
      a.usable &&
      a.purposeId === purposeId &&
      (a.groupIds === null || a.groupIds.includes(groupId)) &&
      a.startsOn <= day &&
      (a.endsOn === null || day <= a.endsOn);
    if (covers && (lowest === null || a.id < lowest)) lowest = a.id;
  }
  return lowest;
}

export function decideOutcome(p: {
  result: RecognitionResult;
  rule: PurposeRule | null;
  groupId: string;
  createdAt: string;
  approvals: ApprovalForCheck[];
}): { outcome: Outcome; approvalId: number | null } {
  const { result, rule } = p;
  if (!result.checked) return NOT_CHECKED;
  if (result.purposeId === null) return { outcome: "no_purpose", approvalId: null };
  if (rule === null) return NOT_CHECKED;
  if (result.aboutRealPeople === "no") return { outcome: "not_real_people", approvalId: null };

  // A prohibited purpose is never covered, so the date matters only for the other rule.
  // An invalid date is not_checked only here, where the date decides.
  if (rule === "needs_approval") {
    const day = utcDay(p.createdAt);
    if (day === null) return NOT_CHECKED;
    const approvalId = coveringApproval(result.purposeId, p.groupId, day, p.approvals);
    if (approvalId !== null) return { outcome: "approved", approvalId };
  }

  const likely = result.clear && result.aboutRealPeople === "yes";
  return { outcome: likely ? "likely" : "unclear", approvalId: null };
}
