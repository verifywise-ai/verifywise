/** Why a list or a read of original prompts was refused, by the backend's codes. */

const MESSAGES: Record<string, string> = {
  not_stored: "The original of this prompt was not stored.",
  removed_by_retention: "This call is older than the originals that are still kept.",
  store_off: "The store of original prompts is off. Originals can be opened only while it is on.",
  unreadable: "The original does not open with the keys of the AI Gateway.",
  audit_ledger_off:
    "The audit ledger is off. Every read of an original prompt is recorded in it, so an Admin has to turn it on first.",
  audit_ledger_unavailable:
    "The read could not be recorded in the audit ledger, so the original is not shown. Try again.",
  permission_check_failed: "Your permission could not be checked. Try again.",
  ai_gateway_unavailable: "The AI Gateway cannot be reached. Try again.",
  ai_gateway_timeout:
    "The AI Gateway took too long to answer. It opens one prompt at a time. Try again.",
  ai_gateway_error: "The AI Gateway gave an unexpected answer.",
  invalid_reference: "This is not the reference of an original prompt.",
  invalid_log_id: "The id of this log row is not valid.",
  invalid_filter: "One of the filters is not valid.",
};

/** The server's refusal for a missing permission, as it translates it (en, de, fr). */
const PERMISSION_REFUSALS = ["Access denied", "Zugriff verweigert", "Accès refusé"];

/**
 * The English message, to be passed through t(). `otherwise` covers answers
 * without a code. A prompt that `wasListed` was stored, so when it is missing it
 * has been removed since.
 */
export function originalPromptError(error: unknown, otherwise: string, wasListed = false): string {
  const { status, response } = error as {
    status?: number;
    response?: { data?: string | { code?: string }; error?: string | { code?: string } };
  };
  // A 4xx carries its code in `data`, a 5xx in `error`. A refusal has only its
  // text there, and other checks, such as the one for the CSRF token, answer 403 too.
  const detail = response?.data ?? response?.error;
  if (typeof detail !== "object" || detail === null) {
    return status === 403 && PERMISSION_REFUSALS.includes(detail ?? "")
      ? "You do not have permission to read original prompts."
      : otherwise;
  }
  if (wasListed && detail.code === "not_stored") return "This original is no longer stored.";
  return MESSAGES[detail.code ?? ""] ?? otherwise;
}
