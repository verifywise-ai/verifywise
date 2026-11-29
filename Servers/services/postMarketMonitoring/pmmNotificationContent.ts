/**
 * Pure helpers for the post-market monitoring event emails: which responses
 * are newly flagged, and how flagged answers read in the email. Kept apart
 * from pmmNotifications.ts, which queues jobs, so they have no queue or
 * database dependency.
 */

import {
  IPMMResponse,
  IPMMResponseSave,
} from "../../domain.layer/interfaces/i.postMarketMonitoring";
import { escapeHtml } from "../../utils/sanitization.utils";

/**
 * The responses in `incoming` that are flagged now and were not flagged
 * before, so a concern is emailed once, not on every later save.
 */
export function findNewlyFlagged(
  previous: Pick<IPMMResponse, "question_id" | "is_flagged">[],
  incoming: IPMMResponseSave[],
): IPMMResponseSave[] {
  const alreadyFlagged = new Set(previous.filter((r) => r.is_flagged).map((r) => r.question_id));
  const seen = new Set<number>();
  return incoming.filter((r) => {
    if (!r.is_flagged || alreadyFlagged.has(r.question_id) || seen.has(r.question_id)) {
      return false;
    }
    seen.add(r.question_id);
    return true;
  });
}

/** A response value as a reader sees it in the email. */
export function formatResponseValue(value: unknown): string {
  if (value === undefined || value === null || value === "") return "No answer";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.map(String).join(", ") : "No answer";
  return String(value);
}

/**
 * Escaped HTML list of flagged questions; question text, answers and the
 * optional concern text are user-entered.
 */
export function buildFlaggedQuestionsHtml(
  items: Array<{ question_text: string; response: string }>,
  concernText?: string,
): string {
  const list = items
    .map(
      (item) =>
        `<p style="margin: 0 0 12px 0;"><strong>${escapeHtml(item.question_text)}</strong><br />` +
        `Answer: ${escapeHtml(item.response)}</p>`,
    )
    .join("");
  return concernText?.trim()
    ? `${list}<p style="margin: 0;"><strong>Concern:</strong> ${escapeHtml(concernText.trim())}</p>`
    : list;
}
