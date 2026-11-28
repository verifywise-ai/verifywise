/**
 * Decoded JWT token payload structure
 */
export interface DecodedToken {
  id: string;
  email: string;
  name: string;
  surname: string;
  roleId: string;
  expire: string;
  iat: string;
  roleName: string;
  organizationId: string;
  tenantId: string;
}

/**
 * Extracts and decodes the payload from a JWT token.
 *
 * SECURITY WARNING:
 * This function performs client-side JWT decoding WITHOUT signature verification.
 * The decoded data should ONLY be used for UI display purposes (e.g., showing user name).
 *
 * NEVER use this data for:
 * - Authorization decisions (e.g., checking if user is admin)
 * - Access control (e.g., showing/hiding features based on role)
 * - Any security-sensitive operations
 *
 * All authorization and permission checks MUST be performed on the backend,
 * which validates the JWT signature before trusting the payload.
 *
 * @param token - The JWT token string to decode
 * @returns The decoded token payload or null if invalid
 */
/**
 * Decodes one base64url segment of a JWT (RFC 7515: `-` and `_` instead of
 * `+` and `/`, padding dropped) as UTF-8 text. Plain base64 is accepted too.
 * Throws on input that is not base64url or not valid UTF-8.
 */
export const decodeBase64UrlSegment = (segment: string): string => {
  if (!/^[A-Za-z0-9_\-+/]*={0,2}$/.test(segment)) {
    throw new Error("Not a base64url segment");
  }
  const base64 = segment.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
};

export const extractUserToken = (token: string): DecodedToken | null => {
  if (!token) {
    return null;
  }

  try {
    const parts = token.split(".");
    if (parts.length !== 3) {
      return null;
    }
    const payload = JSON.parse(decodeBase64UrlSegment(parts[1]));
    return payload && typeof payload === "object" ? (payload as DecodedToken) : null;
  } catch {
    return null;
  }
};
