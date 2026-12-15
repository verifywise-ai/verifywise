import axios from "axios";
import logger from "../../utils/logger/fileLogger";

/**
 * Posts messages to a Microsoft Teams channel through a Workflows webhook:
 * the URL the Teams Workflows app (Power Automate) gives for the "When a
 * Teams webhook request is received" trigger. The older Office 365 connector
 * webhooks stopped working when Microsoft retired them in May 2026.
 */

export interface ITeamsMessage {
  title: string;
  text: string;
}

/**
 * Hosts Workflows webhook URLs are served from: Power Automate's Logic Apps
 * endpoints (commercial and US government clouds) and the newer Power
 * Platform environment endpoints. Only these are accepted, so the server
 * never posts to an address someone typed in (an internal service, say).
 */
const TEAMS_WEBHOOK_HOST_SUFFIXES = [
  ".logic.azure.com",
  ".api.powerplatform.com",
  ".logic.azure.us",
];

const MAX_URL_LENGTH = 2048;
// A Teams message is capped at about 28 KB; keep well under it.
const MAX_TITLE_LENGTH = 500;
const MAX_TEXT_LENGTH = 20_000;
const SEND_TIMEOUT_MS = 10_000;

/** Why a webhook URL cannot be used, or null when it can. */
export function teamsWebhookUrlError(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return "Enter the Teams webhook URL";
  if (value.length > MAX_URL_LENGTH) return "The Teams webhook URL is too long";
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return "The Teams webhook URL is not a valid URL";
  }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443") ||
    !TEAMS_WEBHOOK_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    return "Use the URL from the Teams Workflows app: an https address on logic.azure.com, api.powerplatform.com or logic.azure.us";
  }
  return null;
}

/** What may be shown of a saved webhook URL: its host. The rest carries the signature. */
export function teamsWebhookHint(value: string): string {
  try {
    return `https://${new URL(value).hostname}/…`;
  } catch {
    return "";
  }
}

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/**
 * The message as an Adaptive Card. Each line of the text is its own block,
 * so line breaks show as typed; a blank line adds space before the next.
 */
export function buildTeamsCard(message: ITeamsMessage) {
  const body: Record<string, unknown>[] = [
    {
      type: "TextBlock",
      text: cut(message.title.trim(), MAX_TITLE_LENGTH) || "Notification",
      weight: "Bolder",
      size: "Medium",
      wrap: true,
    },
  ];
  let gap = false;
  for (const line of cut(message.text, MAX_TEXT_LENGTH).split(/\r?\n/)) {
    if (!line.trim()) {
      gap = true;
      continue;
    }
    body.push({ type: "TextBlock", text: line, wrap: true, ...(gap ? { spacing: "Medium" } : {}) });
    gap = false;
  }
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body,
        },
      },
    ],
  };
}

/**
 * Post a message to a Teams Workflows webhook. Never throws: the result says
 * whether Teams took it. The URL is checked again here, and redirects are not
 * followed, so only an allowed host is ever called.
 */
export async function sendTeamsMessage(
  webhookUrl: string,
  message: ITeamsMessage,
): Promise<{ success: boolean; error?: string }> {
  const invalid = teamsWebhookUrlError(webhookUrl);
  if (invalid) return { success: false, error: invalid };
  try {
    const response = await axios.post(webhookUrl.trim(), buildTeamsCard(message), {
      headers: { "Content-Type": "application/json" },
      timeout: SEND_TIMEOUT_MS,
      maxRedirects: 0,
      validateStatus: () => true,
    });
    if (response.status < 200 || response.status >= 300) {
      // The URL is not logged: its query string is the webhook's signature.
      logger.error(
        `Teams message failed: HTTP ${response.status} from ${teamsWebhookHint(webhookUrl)}`,
      );
      return { success: false, error: `Teams answered with HTTP ${response.status}` };
    }
    return { success: true };
  } catch (error) {
    const reason = axios.isAxiosError(error) ? error.code || error.message : String(error);
    logger.error(`Teams message failed: ${reason} (${teamsWebhookHint(webhookUrl)})`);
    return { success: false, error: "Teams could not be reached" };
  }
}
