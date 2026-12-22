import { Request } from "express";
import { ACCESS_COOKIE_NAME } from "./auth.utils";

/**
 * The token of an Authorization header, or undefined when there is none.
 *
 * A Basic header is not ours: a proxy that puts HTTP Basic auth in front of
 * the app makes the browser send one with every request, and it must not
 * replace the session cookie.
 */
export function bearerTokenOf(req: Request): string | undefined {
  const [scheme, token] = req.headers?.authorization?.split(" ") ?? [];
  if (!token || scheme.toLowerCase() === "basic") return undefined;
  return token;
}

/** The httpOnly access cookie of a browser session, or undefined. */
export function accessCookieOf(req: Request): string | undefined {
  const cookie = req.cookies?.[ACCESS_COOKIE_NAME];
  return typeof cookie === "string" && cookie.length > 0 ? cookie : undefined;
}

/**
 * The token that authenticates a request: an explicit Authorization header
 * (API clients, API tokens, MCP) wins over the browser session's cookie.
 */
export function requestTokenOf(req: Request): string | undefined {
  return bearerTokenOf(req) ?? accessCookieOf(req);
}
