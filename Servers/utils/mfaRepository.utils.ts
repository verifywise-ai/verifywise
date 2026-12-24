/**
 * @fileoverview Database helpers for per-user TOTP MFA state.
 *
 * Keeps encrypted secrets and recovery-code hashes out of UserModel reads so
 * generic user endpoints can never serialize them.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";

export interface UserMfaRecord {
  totp_enabled: boolean;
  totp_secret_encrypted: string | null;
  totp_pending_secret_encrypted: string | null;
  totp_recovery_codes: string | null;
  totp_last_step: string | null;
  totp_enabled_at: Date | null;
  totp_grace_started_at: Date | null;
}

const MFA_COLUMNS = `totp_enabled, totp_secret_encrypted, totp_pending_secret_encrypted,
  totp_recovery_codes, totp_last_step::text AS totp_last_step, totp_enabled_at, totp_grace_started_at`;

export async function getUserMfaRecord(
  userId: number,
  transaction?: Transaction,
): Promise<UserMfaRecord | null> {
  const [row] = (await sequelize.query(`SELECT ${MFA_COLUMNS} FROM users WHERE id = :userId`, {
    replacements: { userId },
    type: QueryTypes.SELECT,
    ...(transaction ? { transaction } : {}),
  })) as UserMfaRecord[];
  return row ?? null;
}

export async function setPendingTotpSecret(userId: number, encryptedSecret: string): Promise<void> {
  await sequelize.query(
    `UPDATE users SET totp_pending_secret_encrypted = :encryptedSecret WHERE id = :userId`,
    { replacements: { userId, encryptedSecret } },
  );
}

/**
 * Promotes the pending secret. `verifiedStep` is the timestep of the code
 * that confirmed enrollment, recorded so that code cannot be replayed.
 * Returns false, writing nothing, when MFA is already enabled.
 */
export async function activateTotp(
  userId: number,
  encryptedSecret: string,
  recoveryHashesJson: string,
  verifiedStep: number,
): Promise<boolean> {
  const [rows] = (await sequelize.query(
    `UPDATE users
        SET totp_enabled = true,
            totp_secret_encrypted = :encryptedSecret,
            totp_pending_secret_encrypted = NULL,
            totp_recovery_codes = :recoveryHashesJson,
            totp_enabled_at = NOW(),
            totp_last_step = :verifiedStep
      WHERE id = :userId
        AND (totp_enabled IS NOT TRUE OR totp_secret_encrypted IS NULL)
      RETURNING id`,
    {
      replacements: { userId, encryptedSecret, recoveryHashesJson, verifiedStep },
      type: QueryTypes.UPDATE,
    },
  )) as unknown as [Array<{ id: number }>, number];
  return Array.isArray(rows) && rows.length > 0;
}

export async function clearTotp(userId: number): Promise<void> {
  await sequelize.query(
    `UPDATE users
        SET totp_enabled = false,
            totp_secret_encrypted = NULL,
            totp_pending_secret_encrypted = NULL,
            totp_recovery_codes = NULL,
            totp_enabled_at = NULL,
            totp_last_step = NULL
      WHERE id = :userId`,
    { replacements: { userId } },
  );
}

export async function replaceRecoveryCodes(
  userId: number,
  recoveryHashesJson: string,
): Promise<void> {
  await sequelize.query(
    `UPDATE users SET totp_recovery_codes = :recoveryHashesJson WHERE id = :userId`,
    { replacements: { userId, recoveryHashesJson } },
  );
}

/**
 * Spends a recovery code: stores `remainingHashesJson` only while the stored
 * list is still `expectedHashesJson`. Returns false when another request
 * changed the list first, so one code cannot be used by two requests at once.
 */
export async function spendRecoveryCode(
  userId: number,
  expectedHashesJson: string,
  remainingHashesJson: string,
): Promise<boolean> {
  const [rows] = (await sequelize.query(
    `UPDATE users SET totp_recovery_codes = :remainingHashesJson
      WHERE id = :userId AND totp_recovery_codes = :expectedHashesJson
      RETURNING id`,
    {
      replacements: { userId, expectedHashesJson, remainingHashesJson },
      type: QueryTypes.UPDATE,
    },
  )) as unknown as [Array<{ id: number }>, number];
  return Array.isArray(rows) && rows.length > 0;
}

/**
 * Atomically advances `totp_last_step` only when `step` is newer than the
 * stored step. Returns false when the same (or an older) timestep was already
 * used, preventing concurrent replay of a valid code.
 */
export async function recordTotpStep(userId: number, step: number): Promise<boolean> {
  const [rows] = (await sequelize.query(
    `UPDATE users SET totp_last_step = :step
      WHERE id = :userId AND (totp_last_step IS NULL OR totp_last_step < :step)
      RETURNING id`,
    { replacements: { userId, step }, type: QueryTypes.UPDATE },
  )) as unknown as [Array<{ id: number }>, number];
  return Array.isArray(rows) && rows.length > 0;
}

/** Stamps the start of the Admin MFA grace period on the user's first login. */
export async function ensureTotpGraceStarted(userId: number, startedAt: Date): Promise<Date> {
  const [rows] = (await sequelize.query(
    `UPDATE users
        SET totp_grace_started_at = COALESCE(totp_grace_started_at, :startedAt)
      WHERE id = :userId
      RETURNING totp_grace_started_at`,
    { replacements: { userId, startedAt }, type: QueryTypes.UPDATE },
  )) as unknown as [Array<{ totp_grace_started_at: Date }>, number];
  return rows[0]?.totp_grace_started_at ?? startedAt;
}
