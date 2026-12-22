/**
 * Which browser origins may call the API with the session's cookies.
 *
 * The session is an httpOnly cookie, so an allowed origin can act as the
 * signed-in user. Only hostnames are compared: any port and either scheme of
 * an allowed hostname passes, as the app and the API often differ in port.
 */

const LOOPBACK_HOSTNAMES = ["localhost", "127.0.0.1", "::1"];

export interface CorsEnvironment {
  HOST?: string;
  FRONTEND_URL?: string;
  NODE_ENV?: string;
  CORS_ALLOW_LOCALHOST?: string;
}

/** URL.hostname keeps the brackets of an IPv6 address; names compare lowercase. */
function normalizeHostname(hostname: string): string {
  return hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
}

function hostnameOfUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return normalizeHostname(new URL(url).hostname);
  } catch {
    return undefined;
  }
}

/**
 * The hostnames whose pages may call the API: the configured `HOST` and the
 * hostname of `FRONTEND_URL`, or localhost when neither is set.
 *
 * Loopback names (localhost, 127.0.0.1, ::1) are added outside production,
 * and in production only when the deployment itself is served from one of
 * them or `CORS_ALLOW_LOCALHOST=true`. On a deployment with its own domain,
 * a page served from a visitor's own machine is not the app.
 */
export function allowedCorsHostnames(env: CorsEnvironment): string[] {
  const configured = [
    env.HOST ? normalizeHostname(env.HOST) : undefined,
    hostnameOfUrl(env.FRONTEND_URL),
  ].filter((hostname): hostname is string => Boolean(hostname));
  const hostnames = configured.length > 0 ? configured : ["localhost"];

  const allowLoopback =
    env.NODE_ENV !== "production" ||
    env.CORS_ALLOW_LOCALHOST === "true" ||
    hostnames.some((hostname) => LOOPBACK_HOSTNAMES.includes(hostname));

  return [...new Set(allowLoopback ? [...hostnames, ...LOOPBACK_HOSTNAMES] : hostnames)];
}

/**
 * Whether a request's Origin header is allowed. Requests without one (curl,
 * server-to-server, same-origin GETs) are not cross-origin browser calls.
 * Returns "invalid" for an Origin that is not a URL.
 */
export function checkCorsOrigin(
  origin: string | undefined,
  allowedHostnames: string[],
): "allowed" | "denied" | "invalid" {
  if (!origin) return "allowed";
  let hostname: string;
  try {
    hostname = normalizeHostname(new URL(origin).hostname);
  } catch {
    return "invalid";
  }
  return allowedHostnames.includes(hostname) ? "allowed" : "denied";
}
