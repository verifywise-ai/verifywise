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
const MAX_TITLE_LENGTH = 500;
const MAX_TEXT_LENGTH = 20_000;
// Teams refuses a message over about 28 KB. The card's serialized size is
// what counts (JSON around each block, 2-4 bytes per non-ASCII character),
// so the blocks are measured in bytes and kept under this budget.
const MAX_CARD_BYTES = 24_000;
const SEND_TIMEOUT_MS = 10_000;
// Throttling and gateway errors are retried; the wait follows Retry-After
// when Teams sends one, up to MAX_RETRY_WAIT_MS.
const MAX_SEND_ATTEMPTS = 3;
const RETRY_WAITS_MS = [2_000, 8_000];
const MAX_RETRY_WAIT_MS = 30_000;
const RETRY_STATUSES = new Set([429, 502, 503, 504]);
// Errors raised before Teams received anything, so a retry cannot post twice.
// A timeout is not one of them: Teams may have posted the message already.
const RETRY_ERROR_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]);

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

const bytesOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");

/**
 * One line as a RichTextBlock. A TextRun's text is never read as markdown, so
 * a link or formatting typed into a record's name or description shows as the
 * plain text it is, not as a clickable link.
 */
function lineBlock(text: string, style: Record<string, unknown> = {}, gap = false) {
  return {
    type: "RichTextBlock",
    inlines: [{ type: "TextRun", text, ...style }],
    ...(gap ? { spacing: "Medium" } : {}),
  };
}

/** The longest start of a line whose block fits in `budget` bytes. */
function fitLine(text: string, gap: boolean, budget: number) {
  let chars = Array.from(text);
  let block = lineBlock(text, {}, gap);
  while (chars.length > 0 && bytesOf(block) > budget) {
    chars = chars.slice(0, Math.floor(chars.length * 0.8));
    block = lineBlock(`${chars.join("")}…`, {}, gap);
  }
  return chars.length > 0 ? block : null;
}

/**
 * The message as an Adaptive Card. Each line of the text is its own block,
 * so line breaks show as typed; a blank line adds space before the next.
 * Lines that would take the card past Teams' size limit are left out, and
 * the card ends with "…" to say so.
 */
export function buildTeamsCard(message: ITeamsMessage) {
  const body: Record<string, unknown>[] = [
    lineBlock(cut(message.title.trim(), MAX_TITLE_LENGTH) || "Notification", {
      weight: "Bolder",
      size: "Medium",
    }),
  ];
  const ellipsis = lineBlock("…");
  let used = bytesOf(body[0]) + bytesOf(ellipsis) + 400; // 400: the card around the blocks
  let gap = false;
  for (const line of cut(message.text, MAX_TEXT_LENGTH).split(/\r?\n/)) {
    if (!line.trim()) {
      gap = true;
      continue;
    }
    const block = lineBlock(line, {}, gap);
    const size = bytesOf(block) + 1;
    if (used + size > MAX_CARD_BYTES) {
      const partial = fitLine(line, gap, MAX_CARD_BYTES - used - 1);
      if (partial) body.push(partial);
      else body.push(ellipsis);
      break;
    }
    body.push(block);
    used += size;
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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** How long to wait before the next try, from Retry-After (seconds) when Teams sends it. */
function retryWait(attempt: number, retryAfter: unknown) {
  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, MAX_RETRY_WAIT_MS);
  return RETRY_WAITS_MS[Math.min(attempt - 1, RETRY_WAITS_MS.length - 1)];
}

/**
 * Post a message to a Teams Workflows webhook. Never throws: the result says
 * whether Teams took it. The URL is checked again here, and redirects are not
 * followed, so only an allowed host is ever called. Throttling (429), gateway
 * errors and failures to connect are tried again, up to MAX_SEND_ATTEMPTS.
 */
export async function sendTeamsMessage(
  webhookUrl: string,
  message: ITeamsMessage,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<{ success: boolean; error?: string }> {
  const invalid = teamsWebhookUrlError(webhookUrl);
  if (invalid) return { success: false, error: invalid };
  const card = buildTeamsCard(message);
  // The URL is never logged: its query string is the webhook's signature.
  const hint = teamsWebhookHint(webhookUrl);
  for (let attempt = 1; ; attempt++) {
    const last = attempt >= MAX_SEND_ATTEMPTS;
    try {
      const response = await axios.post(webhookUrl.trim(), card, {
        headers: { "Content-Type": "application/json" },
        timeout: SEND_TIMEOUT_MS,
        maxRedirects: 0,
        validateStatus: () => true,
      });
      if (response.status >= 200 && response.status < 300) return { success: true };
      if (!last && RETRY_STATUSES.has(response.status)) {
        logger.warn(`Teams answered HTTP ${response.status} (${hint}), trying again`);
        await wait(retryWait(attempt, response.headers?.["retry-after"]));
        continue;
      }
      logger.error(`Teams message failed: HTTP ${response.status} from ${hint}`);
      return { success: false, error: `Teams answered with HTTP ${response.status}` };
    } catch (error) {
      const code = axios.isAxiosError(error) ? error.code : undefined;
      if (!last && code && RETRY_ERROR_CODES.has(code)) {
        logger.warn(`Teams could not be reached: ${code} (${hint}), trying again`);
        await wait(retryWait(attempt, undefined));
        continue;
      }
      const reason = axios.isAxiosError(error) ? error.code || error.message : String(error);
      logger.error(`Teams message failed: ${reason} (${hint})`);
      return { success: false, error: "Teams could not be reached" };
    }
  }
}
