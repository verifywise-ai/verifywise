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

const isLoopback = (hostname: string): boolean => LOOPBACK_HOSTNAMES.includes(hostname);

/** A bind address ("listen on every interface") is not a place a page is served from. */
const UNSPECIFIED_ADDRESSES = ["0.0.0.0", "::"];

/**
 * The hostnames whose pages may call the API: the configured `HOST` and the
 * hostname of `FRONTEND_URL`, or localhost when neither is set.
 *
 * Loopback names (localhost, 127.0.0.1, ::1) are always allowed outside
 * production. In production `FRONTEND_URL` decides: when it names a domain,
 * a page served from a visitor's own machine is not the app, so loopback
 * names are refused, even when `HOST` was left at a localhost default.
 * They stay allowed when the deployment itself is served from localhost, or
 * with `CORS_ALLOW_LOCALHOST=true` (access through a local port forward).
 */
export function allowedCorsHostnames(env: CorsEnvironment): string[] {
  const host = env.HOST ? normalizeHostname(env.HOST) : undefined;
  const frontend = hostnameOfUrl(env.FRONTEND_URL);
  const configured = [host, frontend].filter(
    (hostname): hostname is string =>
      Boolean(hostname) && !UNSPECIFIED_ADDRESSES.includes(hostname as string),
  );

  if (env.NODE_ENV !== "production" || env.CORS_ALLOW_LOCALHOST === "true") {
    return [...new Set([...configured, ...LOOPBACK_HOSTNAMES])];
  }
  if (frontend && !isLoopback(frontend)) {
    return [...new Set(configured.filter((hostname) => !isLoopback(hostname)))];
  }
  if (configured.length === 0 || configured.some(isLoopback)) {
    return [...new Set([...configured, ...LOOPBACK_HOSTNAMES])];
  }
  return [...new Set(configured)];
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
