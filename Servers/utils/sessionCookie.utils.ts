import { Response } from "express";

/**
 * `secure` and `sameSite` of the session cookies (access_token, refresh_token,
 * csrfToken).
 *
 * In production they are Secure with SameSite=None. The exception is an
 * install served over plain HTTP (FRONTEND_URL starts with http://, as in the
 * README's IP address example): browsers drop Secure cookies there, so nobody
 * could sign in. A request that did arrive over HTTPS always gets Secure
 * cookies, whatever FRONTEND_URL says.
 */
export function sessionCookieSecurity(res: Response): {
  secure: boolean;
  sameSite: "none" | "lax";
} {
  const servedOverHttp =
    /^http:\/\//i.test((process.env.FRONTEND_URL ?? "").trim()) && res.req?.secure !== true;
  const secure = process.env.NODE_ENV === "production" && !servedOverHttp;
  return { secure, sameSite: secure ? "none" : "lax" };
}
