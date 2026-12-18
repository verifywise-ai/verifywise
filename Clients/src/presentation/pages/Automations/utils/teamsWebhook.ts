/**
 * Client-side check of a Teams Workflows webhook URL, for quick feedback.
 * The server checks it again (Servers/services/teams/teamsNotification.service.ts)
 * and is the one that decides.
 */
const TEAMS_WEBHOOK_HOST_SUFFIXES = [
  ".logic.azure.com",
  ".api.powerplatform.com",
  ".logic.azure.us",
];

export const TEAMS_ACTION_TYPE = "send_teams_message";

/** Why the URL cannot be used, or null when it looks right. Empty is allowed when one is saved. */
export function teamsWebhookUrlProblem(value: unknown, isSaved: boolean): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return isSaved ? null : "Enter the Teams webhook URL";
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return "The Teams webhook URL is not a valid URL";
  }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    !TEAMS_WEBHOOK_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    return "Use the URL from the Teams Workflows app";
  }
  return null;
}
