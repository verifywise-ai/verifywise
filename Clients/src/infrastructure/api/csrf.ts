const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// Read a cookie value by name (used for the non-httpOnly CSRF cookie).
export const getCookieValue = (name: string): string | null => {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
};

/**
 * Double-submit-cookie CSRF header for manual fetch() calls: echoes the
 * non-httpOnly `csrfToken` cookie on state-changing requests so the server-side
 * CSRF middleware accepts them alongside the httpOnly session cookie.
 */
export const getCsrfHeaders = (method = "GET"): Record<string, string> => {
  if (!MUTATING_METHODS.has(method.toUpperCase())) return {};
  try {
    const csrfToken = getCookieValue("csrfToken");
    return csrfToken ? { "x-csrf-token": csrfToken } : {};
  } catch {
    // document.cookie unavailable in sandboxed contexts.
    return {};
  }
};
