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

/** The English message, to be passed through t(). `otherwise` covers answers without a code. */
export function originalPromptError(error: unknown, otherwise: string): string {
  const { status, response } = error as {
    status?: number;
    response?: { data?: { code?: string }; error?: { code?: string } };
  };
  // A 4xx carries its code in `data`, a 5xx in `error`. A lost permission has none.
  if (status === 403) return "You do not have permission to read original prompts.";
  return MESSAGES[response?.data?.code ?? response?.error?.code ?? ""] ?? otherwise;
}
