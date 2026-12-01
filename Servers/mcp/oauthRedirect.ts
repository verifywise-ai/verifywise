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
 * @module mcp/oauthRedirect
 */

const LOOPBACK_HOSTNAMES = new Set(["localhost", "[::1]"]);

/** Whether a redirect URI sends the browser to a website rather than back to the user's device. */
export function redirectsToWebsite(redirectUri: string): boolean {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    // Unparseable addresses are rejected at registration; warn to be safe.
    return true;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const hostname = url.hostname.toLowerCase();
  if (LOOPBACK_HOSTNAMES.has(hostname)) return false;
  if (hostname.endsWith(".localhost")) return false;
  return !/^127(?:\.\d{1,3}){3}$/.test(hostname);
}
