import { createPublicKey, verify, type KeyObject } from "crypto";

/**
 * Offline verification of VerifyWise license files.
 *
 * A license file holds one token: `<payload>.<signature>`, both base64url.
 * The payload is JSON (see LicensePayload); the signature is Ed25519 over the
 * payload segment exactly as it appears in the token. Licenses are issued with
 * `scripts/license/issueLicense.ts` and the private key that never leaves the
 * issuer; this file holds only the public key, so a deployment can verify a
 * license without calling home (air-gapped installs included) and cannot
 * mint one.
 *
 * Rotating the key: add the new public key to LICENSE_PUBLIC_KEYS_PEM and issue
 * new licenses with the new private key. Keep the old key listed until every
 * license it signed has been reissued; removing it invalidates them.
 */
const LICENSE_PUBLIC_KEYS_PEM: readonly string[] = [
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAQWcU4cL0Yqe8/puibafEhQpwzDvyYsHbow1Ozx/LB7s=
-----END PUBLIC KEY-----`,
];

/** The only payload version this server understands. */
export const LICENSE_FORMAT_VERSION = 1;

/** Upper bound on a token, well above any real license, to refuse junk early. */
const MAX_TOKEN_LENGTH = 8192;

export interface LicensePayload {
  /** Format version, LICENSE_FORMAT_VERSION. */
  v: number;
  /** License id, for support and revocation lists. */
  lid: string;
  /** Legal name of the organization the license was issued to. */
  licensee: string;
  /** Plan name shown to the customer, e.g. "Enterprise". */
  plan: string;
  /** Seat limit, or null for unlimited. Informational for now. */
  seats: number | null;
  /** ISO 8601 issue time. */
  issued_at: string;
  /** ISO 8601 expiry time. */
  expires_at: string;
}

export type LicenseVerification =
  | { valid: true; payload: LicensePayload }
  | {
      valid: false;
      reason: "malformed" | "bad_signature" | "unsupported_version" | "expired";
      /** Present when the signature checked out but the license is not usable. */
      payload?: LicensePayload;
    };

let cachedKeys: KeyObject[] | null = null;
const publicKeys = (): KeyObject[] => {
  if (!cachedKeys) cachedKeys = LICENSE_PUBLIC_KEYS_PEM.map((pem) => createPublicKey(pem));
  return cachedKeys;
};

const isNonEmptyString = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isIsoDate = (v: unknown): v is string => isNonEmptyString(v) && !Number.isNaN(Date.parse(v));

const parsePayload = (raw: unknown): LicensePayload | null => {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.v !== "number") return null;
  if (!isNonEmptyString(p.lid) || !isNonEmptyString(p.licensee) || !isNonEmptyString(p.plan)) {
    return null;
  }
  if (!isIsoDate(p.issued_at) || !isIsoDate(p.expires_at)) return null;
  if (p.seats !== null && !(Number.isInteger(p.seats) && (p.seats as number) > 0)) return null;
  return {
    v: p.v,
    lid: p.lid,
    licensee: p.licensee,
    plan: p.plan,
    seats: p.seats as number | null,
    issued_at: p.issued_at,
    expires_at: p.expires_at,
  };
};

export interface VerifyOptions {
  now?: Date;
  /** Override of the trusted keys, for tests only. */
  keys?: KeyObject[];
}

/**
 * Verifies a license token. Accepts surrounding whitespace, so the content of
 * a license file can be passed as read.
 */
export function verifyLicenseToken(
  token: string,
  { now = new Date(), keys = publicKeys() }: VerifyOptions = {},
): LicenseVerification {
  const trimmed = typeof token === "string" ? token.trim() : "";
  if (!trimmed || trimmed.length > MAX_TOKEN_LENGTH) return { valid: false, reason: "malformed" };

  const parts = trimmed.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { valid: false, reason: "malformed" };
  const [payloadSegment, signatureSegment] = parts;

  const signature = Buffer.from(signatureSegment, "base64url");
  // An Ed25519 signature is always 64 bytes.
  if (signature.length !== 64) return { valid: false, reason: "malformed" };

  const signed = Buffer.from(payloadSegment, "utf8");
  const signatureOk = keys.some((key) => verify(null, signed, key, signature));
  if (!signatureOk) return { valid: false, reason: "bad_signature" };

  let payload: LicensePayload | null;
  try {
    payload = parsePayload(JSON.parse(Buffer.from(payloadSegment, "base64url").toString("utf8")));
  } catch {
    payload = null;
  }
  if (!payload) return { valid: false, reason: "malformed" };
  if (payload.v !== LICENSE_FORMAT_VERSION) {
    return { valid: false, reason: "unsupported_version", payload };
  }
  if (Date.parse(payload.expires_at) <= now.getTime()) {
    return { valid: false, reason: "expired", payload };
  }
  return { valid: true, payload };
}
