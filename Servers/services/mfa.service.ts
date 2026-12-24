/**
 * @fileoverview MFA (TOTP) business logic: enrollment, verification, recovery
 * codes, disable/rotation, and the Admin enforcement policy check at login.
 *
 * Services never touch req/res: controllers map the discriminated results to
 * HTTP responses. Secrets are encrypted at rest with `encryption.utils.ts`.
 */

import bcrypt from "bcrypt";
import { decrypt, encrypt } from "../utils/encryption.utils";
import { getTokenPayload } from "../utils/jwt.utils";
import {
  activateTotp,
  clearTotp,
  ensureTotpGraceStarted,
  getUserMfaRecord,
  recordTotpStep,
  replaceRecoveryCodes,
  setPendingTotpSecret,
  spendRecoveryCode,
  UserMfaRecord,
} from "../utils/mfaRepository.utils";
import {
  buildOtpAuthUrl,
  consumeRecoveryCode,
  generateRecoveryCodes,
  generateTotpSecret,
  getMfaPolicy,
  isAdminMfaOverdue,
  verifyTotpStep,
} from "../utils/mfa.utils";
import { getUserByIdQuery } from "../utils/user.utils";
import { UserOrganization } from "../utils/organizationMember.utils";
import { UserModel } from "../domain.layer/models/user/user.model";

export type MfaTokenError = { status: "invalid_token" } | { status: "token_expired" };

function parseMfaToken(
  token: unknown,
  expectedType: "mfa_challenge" | "mfa_setup",
): MfaTokenError | { userId: number } {
  const decoded = getTokenPayload(token);
  if (
    !decoded ||
    decoded.type !== expectedType ||
    typeof decoded.id !== "number" ||
    decoded.id <= 0
  ) {
    return { status: "invalid_token" };
  }
  if (typeof decoded.expire !== "number" || decoded.expire < Date.now()) {
    return { status: "token_expired" };
  }
  return { userId: decoded.id };
}

function countRecoveryCodes(hashesJson: string | null): number {
  if (!hashesJson) return 0;
  try {
    const parsed = JSON.parse(hashesJson);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

export async function getMfaStatus(userId: number): Promise<{
  enabled: boolean;
  enabledAt: Date | null;
  recoveryCodesRemaining: number;
}> {
  const record = await getUserMfaRecord(userId);
  return {
    enabled: Boolean(record?.totp_enabled && record.totp_secret_encrypted),
    enabledAt: record?.totp_enabled_at ?? null,
    recoveryCodesRemaining: countRecoveryCodes(record?.totp_recovery_codes ?? null),
  };
}

/** Null when MFA is already enabled: replacing the authenticator goes through disable. */
export async function startTotpEnrollment(
  userId: number,
  email: string,
): Promise<{ secret: string; otpauthUrl: string } | null> {
  const record = await getUserMfaRecord(userId);
  if (record?.totp_enabled && record.totp_secret_encrypted) return null;
  const secret = generateTotpSecret();
  await setPendingTotpSecret(userId, encrypt(secret));
  return { secret, otpauthUrl: buildOtpAuthUrl(email, secret) };
}

/**
 * Verifies a TOTP code against the user's active secret and atomically marks
 * its timestep as used so the same code cannot be replayed.
 */
async function verifyActiveTotp(
  userId: number,
  secretEncrypted: string,
  code: unknown,
): Promise<boolean> {
  let secret: string;
  try {
    secret = decrypt(secretEncrypted);
  } catch {
    return false;
  }
  const step = verifyTotpStep(secret, code);
  if (step === null) return false;
  return recordTotpStep(userId, step);
}

async function verifyTotpOrRecovery(
  userId: number,
  record: UserMfaRecord,
  code: unknown,
): Promise<boolean> {
  if (
    record.totp_secret_encrypted &&
    (await verifyActiveTotp(userId, record.totp_secret_encrypted, code))
  ) {
    return true;
  }
  const consumed = await consumeRecoveryCode(code, record.totp_recovery_codes);
  if (!consumed || !record.totp_recovery_codes) return false;
  return spendRecoveryCode(
    userId,
    record.totp_recovery_codes,
    JSON.stringify(consumed.remainingHashes),
  );
}

export type ConfirmEnrollmentResult =
  | { status: "ok"; recoveryCodes: string[] }
  | { status: "not_pending" }
  | { status: "invalid_code" }
  | { status: "already_enabled" };

export async function confirmTotpEnrollment(
  userId: number,
  code: unknown,
): Promise<ConfirmEnrollmentResult> {
  const record = await getUserMfaRecord(userId);
  if (record?.totp_enabled && record.totp_secret_encrypted) return { status: "already_enabled" };
  if (!record?.totp_pending_secret_encrypted) return { status: "not_pending" };

  let secret: string;
  try {
    secret = decrypt(record.totp_pending_secret_encrypted);
  } catch {
    return { status: "not_pending" };
  }
  const step = verifyTotpStep(secret, code);
  if (step === null) return { status: "invalid_code" };

  const { plain, hashes } = await generateRecoveryCodes();
  const activated = await activateTotp(
    userId,
    record.totp_pending_secret_encrypted,
    JSON.stringify(hashes),
    step,
  );
  if (!activated) return { status: "already_enabled" };
  return { status: "ok", recoveryCodes: plain };
}

export type VerifyMfaLoginResult =
  | { status: "ok"; user: UserModel }
  | MfaTokenError
  | { status: "invalid_code" }
  | { status: "not_enabled" };

export async function verifyMfaLogin(
  mfaToken: unknown,
  code: unknown,
): Promise<VerifyMfaLoginResult> {
  const parsed = parseMfaToken(mfaToken, "mfa_challenge");
  if ("status" in parsed) return parsed;

  const user = await getUserByIdQuery(parsed.userId);
  if (!user) return { status: "invalid_token" };
  const record = await getUserMfaRecord(user.id!);
  if (!record?.totp_enabled || !record.totp_secret_encrypted) return { status: "not_enabled" };

  if (!(await verifyTotpOrRecovery(user.id!, record, code))) {
    return { status: "invalid_code" };
  }
  return { status: "ok", user };
}

export type ForcedMfaSetupResult =
  | { status: "ok"; email: string; secret: string; otpauthUrl: string }
  | MfaTokenError
  | { status: "already_enabled" };

export async function startForcedMfaSetup(mfaSetupToken: unknown): Promise<ForcedMfaSetupResult> {
  const parsed = parseMfaToken(mfaSetupToken, "mfa_setup");
  if ("status" in parsed) return parsed;

  const user = await getUserByIdQuery(parsed.userId);
  if (!user) return { status: "invalid_token" };
  const record = await getUserMfaRecord(user.id!);
  if (record?.totp_enabled && record.totp_secret_encrypted) return { status: "already_enabled" };

  if (record?.totp_pending_secret_encrypted) {
    const secret = decrypt(record.totp_pending_secret_encrypted);
    return {
      status: "ok",
      email: user.email,
      secret,
      otpauthUrl: buildOtpAuthUrl(user.email, secret),
    };
  }
  const enrollment = await startTotpEnrollment(user.id!, user.email);
  if (!enrollment) return { status: "already_enabled" };
  return { status: "ok", email: user.email, ...enrollment };
}

export type ConfirmForcedMfaSetupResult =
  | { status: "ok"; user: UserModel; recoveryCodes: string[] }
  | MfaTokenError
  | Exclude<ConfirmEnrollmentResult, { status: "ok" }>;

export async function confirmForcedMfaSetup(
  mfaSetupToken: unknown,
  code: unknown,
): Promise<ConfirmForcedMfaSetupResult> {
  const parsed = parseMfaToken(mfaSetupToken, "mfa_setup");
  if ("status" in parsed) return parsed;
  const user = await getUserByIdQuery(parsed.userId);
  if (!user) return { status: "invalid_token" };
  const confirmed = await confirmTotpEnrollment(user.id!, code);
  if (confirmed.status !== "ok") return confirmed;
  return { status: "ok", user, recoveryCodes: confirmed.recoveryCodes };
}

async function verifyPassword(user: UserModel, password: unknown): Promise<boolean> {
  if (typeof password !== "string" || !password || !user.password_hash) return false;
  try {
    return await user.comparePassword(password);
  } catch {
    return bcrypt.compare(password, user.password_hash);
  }
}

export type DisableMfaResult =
  | { status: "ok" }
  | { status: "invalid_password" }
  | { status: "invalid_code" }
  | { status: "not_enabled" };

export async function disableTotp(
  userId: number,
  password: unknown,
  code: unknown,
): Promise<DisableMfaResult> {
  const user = await getUserByIdQuery(userId);
  if (!user) return { status: "invalid_password" };
  if (!(await verifyPassword(user, password))) return { status: "invalid_password" };
  const record = await getUserMfaRecord(userId);
  if (!record?.totp_enabled || !record.totp_secret_encrypted) return { status: "not_enabled" };
  if (!(await verifyTotpOrRecovery(userId, record, code))) return { status: "invalid_code" };
  await clearTotp(userId);
  return { status: "ok" };
}

export type RotateRecoveryCodesResult =
  | { status: "ok"; recoveryCodes: string[] }
  | { status: "invalid_password" }
  | { status: "invalid_code" }
  | { status: "not_enabled" };

export async function rotateRecoveryCodes(
  userId: number,
  password: unknown,
  code: unknown,
): Promise<RotateRecoveryCodesResult> {
  const user = await getUserByIdQuery(userId);
  if (!user) return { status: "invalid_password" };
  if (!(await verifyPassword(user, password))) return { status: "invalid_password" };
  const record = await getUserMfaRecord(userId);
  if (!record?.totp_enabled || !record.totp_secret_encrypted) return { status: "not_enabled" };
  if (!(await verifyTotpOrRecovery(userId, record, code))) return { status: "invalid_code" };
  const { plain, hashes } = await generateRecoveryCodes();
  await replaceRecoveryCodes(userId, JSON.stringify(hashes));
  return { status: "ok", recoveryCodes: plain };
}

export type LoginMfaDecision =
  { action: "challenge" } | { action: "setup_required" } | { action: "continue" };

/**
 * Decides whether a password-verified user must pass a TOTP challenge or
 * complete forced enrollment before a session is issued. Admins without TOTP
 * get `totp_grace_started_at` stamped on their first login while enforcement
 * is enabled; sessions are only blocked after that grace period expires.
 */
export async function evaluateLoginMfa(
  user: UserModel,
  organizations: UserOrganization[],
  policy = getMfaPolicy(),
): Promise<LoginMfaDecision> {
  const record = await getUserMfaRecord(user.id!);
  if (record?.totp_enabled && record.totp_secret_encrypted) {
    return { action: "challenge" };
  }
  if (!policy.adminEnforcementEnabled) return { action: "continue" };

  const isAdmin = organizations.some((o) => o.role_id === 1);
  if (!isAdmin) return { action: "continue" };

  const graceStartedAt =
    record?.totp_grace_started_at ?? (await ensureTotpGraceStarted(user.id!, new Date()));
  if (isAdminMfaOverdue(true, false, graceStartedAt, policy)) {
    return { action: "setup_required" };
  }
  return { action: "continue" };
}
