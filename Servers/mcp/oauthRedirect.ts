/**
 * @fileoverview Where an MCP client's sign-in sends the browser back to
 *
 * Any client may register itself (dynamic client registration), under any
 * name. A client that runs on the user's own machine, such as Claude Code,
 * redirects to a loopback address or to an app's own URL scheme, so the code
 * never leaves the device. A redirect to a website hands the code to whoever
 * runs that site. Such clients are allowed, but the consent page warns about
 * them.
 *
 * Anything not known to stay on the device counts as a website, so an unknown
 * scheme (a browser's own scheme can open a web address) is warned about too.
 *
 * @module mcp/oauthRedirect
 */

const LOOPBACK_HOSTNAMES = new Set(["localhost", "[::1]"]);

/** Editors that register a short URL scheme of their own for OAuth callbacks. */
const KNOWN_APP_SCHEMES = new Set([
  "cursor",
  "vscode",
  "vscode-insiders",
  "windsurf",
  "zed",
  "claude",
]);

function isLoopbackHost(hostname: string): boolean {
  return (
    LOOPBACK_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".localhost") ||
    /^127(?:\.\d{1,3}){3}$/.test(hostname)
  );
}

/** Whether a redirect URI sends the browser to a website rather than back to the user's device. */
export function redirectsToWebsite(redirectUri: string): boolean {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return true;
  }
  const scheme = url.protocol.slice(0, -1).toLowerCase();
  if (scheme === "http" || scheme === "https") {
    return !isLoopbackHost(url.hostname.toLowerCase());
  }
  // A web address inside an app URI, e.g. microsoft-edge:https://site.example.
  if (/https?:/i.test(redirectUri.slice(url.protocol.length))) return true;
  // RFC 8252 §7.1: a native app's private-use scheme is a reverse domain name.
  if (scheme.includes(".")) return false;
  return !KNOWN_APP_SCHEMES.has(scheme);
}

/** What the consent page names as the redirect's destination. */
export function redirectDisplayHost(redirectUri: string): string {
  try {
    const url = new URL(redirectUri);
    return url.host || url.protocol.slice(0, -1);
  } catch {
    return redirectUri;
  }
}

/**
 * Web assistants whose connectors sign in to MCP servers, by the exact
 * callback each one publishes. A client registering itself can name any
 * redirect URI it likes, but a code sent to one of these goes to that
 * assistant and nobody else, so the consent page can say which assistant will
 * act for the user instead of warning about an unknown website.
 *
 * Exact matches only: a different path on the same host is not the
 * assistant's OAuth callback and is warned about like any other website.
 */
const HOSTED_ASSISTANT_CALLBACKS: Record<string, string> = {
  // https://support.claude.com: custom connectors, OAuth callback URL.
  "https://claude.ai/api/mcp/auth_callback": "Claude",
  "https://claude.com/api/mcp/auth_callback": "Claude",
  // OpenAI Apps SDK, authentication: the connector redirect, and the one used
  // while an app is reviewed on the platform.
  "https://chatgpt.com/connector_platform_oauth_redirect": "ChatGPT",
  "https://platform.openai.com/apps-manage/oauth": "ChatGPT",
};

/** The web assistant a redirect URI is the published callback of, or null. */
export function hostedAssistantFor(redirectUri: string): string | null {
  return HOSTED_ASSISTANT_CALLBACKS[redirectUri] ?? null;
}
