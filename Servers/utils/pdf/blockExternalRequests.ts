import type { BrowserContext, Page } from "playwright";

/**
 * Server-side HTML renders (report PDFs, chart screenshots, policy PDFs) carry
 * their styles and images inline, so the page needs nothing from the network.
 * Every request other than an inline data: URI or about:blank is aborted,
 * unless its https host is one the caller lists explicitly.
 */
export interface BlockExternalRequestsOptions {
  /** https hosts the page may still load from, matched exactly. */
  allowedHttpsHosts?: ReadonlySet<string>;
}

export function isAllowedRenderRequest(
  rawUrl: string,
  options: BlockExternalRequestsOptions = {},
): boolean {
  if (rawUrl === "about:blank") return true;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol === "data:") return true;
  return url.protocol === "https:" && (options.allowedHttpsHosts?.has(url.hostname) ?? false);
}

/**
 * Install the request filter on a page or browser context. Call it before
 * setContent so the first request the HTML makes is already filtered.
 */
export async function blockExternalRequests(
  target: Pick<Page, "route"> | Pick<BrowserContext, "route">,
  options: BlockExternalRequestsOptions = {},
): Promise<void> {
  await target.route("**/*", (route) =>
    isAllowedRenderRequest(route.request().url(), options) ? route.continue() : route.abort(),
  );
}
