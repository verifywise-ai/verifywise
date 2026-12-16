/**
 * Whether a hosted assistant (Claude, ChatGPT) could reach this address: they
 * connect from their own servers, so it must be https and not a loopback or
 * private-network host. A hint only, from the address the page is open on.
 */
export function isPublicHttpsOrigin({
  protocol,
  hostname,
}: {
  protocol: string;
  hostname: string;
}): boolean {
  if (protocol !== "https:") return false;
  const host = hostname.toLowerCase();
  return !(
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "[::1]" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
}
