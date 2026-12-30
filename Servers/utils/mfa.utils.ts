/**
 * @fileoverview Time-based one-time password (TOTP) MFA helpers.
 *
 * Wraps `otplib` (RFC 6238: HMAC-SHA1, 6 digits, 30s step, ±1 step drift)
 * and single-use recovery codes hashed with bcrypt. TOTP secrets are stored
 * encrypted at rest by the caller via `encryption.utils.ts`.
 */

import crypto from "crypto";
import bcrypt from "bcrypt";
import { generateSecret, generateURI, verifySync } from "otplib";

const TOTP_ISSUER = "VerifyWise";
const TOTP_DIGITS = 6;
const TOTP_STEP_SECONDS = 30;
const TOTP_WINDOW_STEPS = 1;
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const BCRYPT_ROUNDS = 10;

export function generateTotpSecret(): string {
  return generateSecret();
}

export function buildOtpAuthUrl(email: string, secret: string): string {
  return generateURI({
    issuer: TOTP_ISSUER,
    label: email,
    secret,
    digits: TOTP_DIGITS,
    period: TOTP_STEP_SECONDS,
  });
}

export function normalizeTotpCode(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const normalized = code.replace(/\s+/g, "");
  return /^\d{6}$/.test(normalized) ? normalized : null;
}

/**
 * Verifies a 6-digit TOTP code against the secret and returns the matched
 * 30-second timestep, or null when invalid. The timestep lets the caller
 * reject replay of the same code within its validity window.
 */
export function verifyTotpStep(secret: string, code: unknown, nowMs = Date.now()): number | null {
  const normalized = normalizeTotpCode(code);
  if (!normalized) return null;
  // Functional options are per-call, so the explicit epoch never mutates
  // shared settings across concurrent requests.
  try {
    const result = verifySync({
      secret,
      token: normalized,
      digits: TOTP_DIGITS,
      period: TOTP_STEP_SECONDS,
      epoch: Math.floor(nowMs / 1000),
      epochTolerance: TOTP_WINDOW_STEPS * TOTP_STEP_SECONDS,
    });
    return result.valid && "timeStep" in result ? result.timeStep : null;
  } catch {
    // Malformed stored secrets or rejected inputs fail closed.
    return null;
  }
}

function formatRecoveryCode(raw: string): string {
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export function normalizeRecoveryCode(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const compact = code.toUpperCase().replace(/[\s-]+/g, "");
  if (compact.length !== 8 || ![...compact].every((c) => RECOVERY_ALPHABET.includes(c))) {
    return null;
  }
  return formatRecoveryCode(compact);
}

/** Generates 10 single-use recovery codes and their bcrypt hashes. */
export async function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): Promise<{
  plain: string[];
  hashes: string[];
}> {
  const plain: string[] = [];
  for (let i = 0; i < count; i++) {
    let raw = "";
    for (let j = 0; j < 8; j++) {
      // crypto.randomInt uses rejection sampling, avoiding modulo bias.
      raw += RECOVERY_ALPHABET[crypto.randomInt(RECOVERY_ALPHABET.length)];
    }
    plain.push(formatRecoveryCode(raw));
  }
  const hashes = await Promise.all(plain.map((code) => bcrypt.hash(code, BCRYPT_ROUNDS)));
  return { plain, hashes };
}

/**
 * Verifies a recovery code against the stored bcrypt hashes. On success,
 * returns the remaining hashes (the matched code is consumed).
 */
export async function consumeRecoveryCode(
  code: unknown,
  hashesJson: string | null,
): Promise<{ remainingHashes: string[] } | null> {
  const normalized = normalizeRecoveryCode(code);
  if (!normalized || !hashesJson) return null;
  let hashes: unknown;
  try {
    hashes = JSON.parse(hashesJson);
  } catch {
    return null;
  }
  if (!Array.isArray(hashes)) return null;

  for (let i = 0; i < hashes.length; i++) {
    const hash = hashes[i];
    if (typeof hash !== "string") continue;
    if (await bcrypt.compare(normalized, hash)) {
      return { remainingHashes: hashes.filter((_, idx) => idx !== i) as string[] };
    }
  }
  return null;
}

export const MFA_CHALLENGE_LIFETIME_MS = 5 * 60 * 1000;
export const MFA_SETUP_LIFETIME_MS = 10 * 60 * 1000;

export interface MfaPolicy {
  adminEnforcementEnabled: boolean;
  gracePeriodMs: number;
}

export function getMfaPolicy(env: NodeJS.ProcessEnv = process.env): MfaPolicy {
  // Unset or blank means the default; Number("") would otherwise be 0 days.
  const rawGraceDays = env.MFA_ENFORCEMENT_GRACE_DAYS?.trim();
  const graceDays = rawGraceDays ? Number(rawGraceDays) : NaN;
  return {
    adminEnforcementEnabled: env.MFA_ENFORCEMENT_ENABLED === "true",
    gracePeriodMs:
      Number.isFinite(graceDays) && graceDays >= 0
        ? graceDays * 24 * 60 * 60 * 1000
        : 7 * 24 * 60 * 60 * 1000,
  };
}

/**
 * True when an Admin without TOTP has exceeded the grace period since MFA
 * enforcement was first seen. `graceStartedAt` is stamped on the first login
 * after `MFA_ENFORCEMENT_ENABLED` is turned on (never retroactive).
 */
export function isAdminMfaOverdue(
  isAdmin: boolean,
  totpEnabled: boolean,
  graceStartedAt: Date | null,
  policy: MfaPolicy = getMfaPolicy(),
  nowMs = Date.now(),
): boolean {
  if (!policy.adminEnforcementEnabled || !isAdmin || totpEnabled) return false;
  if (!graceStartedAt) return false;
  return nowMs > graceStartedAt.getTime() + policy.gracePeriodMs;
}
