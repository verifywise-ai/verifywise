/**
 * @fileoverview One-Time Token Utilities
 *
 * Database-backed single-use tokens for sensitive email links
 * (currently: password reset). A SHA-256 hash of every issued token is
 * stored; the token is atomically consumed on first use so a leaked link
 * cannot be replayed.
 *
 * @module utils/oneTimeToken
 */

import crypto from "crypto";
import { Transaction } from "sequelize";
import { sequelize } from "../database/db";

export type OneTimeTokenPurpose = "password_reset";

export interface StoredOneTimeToken {
  id: number;
  token_hash: string;
  email: string;
  purpose: OneTimeTokenPurpose;
  expires_at: Date;
  consumed_at: Date | null;
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Marks every unconsumed token for `email` and `purpose` consumed, so none of
 * them can be used any more. The email is matched case-insensitively: links
 * are issued for the address as typed on the "Forgot password" form as well
 * as for the stored one. Returns how many tokens it cancelled.
 */
export async function revokeUnconsumedOneTimeTokens(
  email: string,
  purpose: OneTimeTokenPurpose,
  transaction?: Transaction,
): Promise<number> {
  const [rows] = (await sequelize.query(
    `UPDATE one_time_tokens SET consumed_at = now()
     WHERE LOWER(email) = LOWER(:email)
       AND purpose = :purpose
       AND consumed_at IS NULL
     RETURNING id`,
    { replacements: { email, purpose }, transaction },
  )) as [{ id: number }[], unknown];
  return rows.length;
}

/**
 * Persists a newly issued one-time token (stores only the hash).
 *
 * With `replaceEarlier`, every unconsumed token for the same email and
 * purpose is marked consumed in the same transaction as the INSERT, so only
 * the newest link works. Only callers that are authenticated as someone
 * entitled to replace links set it (the super-admin "Reset password"
 * action): if the public "Forgot password" form did, anyone who knows an
 * address could keep cancelling the link an administrator made for that
 * person. Every outstanding link is cancelled on a successful reset anyway
 * (resetPassword in user.ctrl).
 */
export async function storeOneTimeToken(params: {
  token: string;
  email: string;
  purpose: OneTimeTokenPurpose;
  expiresAt: Date;
  replaceEarlier?: boolean;
}): Promise<void> {
  await sequelize.transaction(async (transaction) => {
    if (params.replaceEarlier) {
      await revokeUnconsumedOneTimeTokens(params.email, params.purpose, transaction);
    }
    await sequelize.query(
      `INSERT INTO one_time_tokens (token_hash, email, purpose, expires_at)
       VALUES (:tokenHash, :email, :purpose, :expiresAt)`,
      {
        replacements: {
          tokenHash: hashToken(params.token),
          email: params.email,
          purpose: params.purpose,
          expiresAt: params.expiresAt,
        },
        transaction,
      },
    );
  });
}

/**
 * Atomically consumes a one-time token.
 *
 * Returns the stored row when the token exists, is unconsumed, unexpired
 * and matches the expected purpose — and marks it consumed in the same
 * statement (replay-safe). Returns null otherwise.
 */
export async function consumeOneTimeToken(
  token: string,
  purpose: OneTimeTokenPurpose,
  transaction?: Transaction,
): Promise<StoredOneTimeToken | null> {
  const [rows] = (await sequelize.query(
    `UPDATE one_time_tokens SET consumed_at = now()
     WHERE token_hash = :tokenHash
       AND purpose = :purpose
       AND consumed_at IS NULL
       AND expires_at > now()
     RETURNING *`,
    { replacements: { tokenHash: hashToken(token), purpose }, transaction },
  )) as [StoredOneTimeToken[], unknown];
  return rows.length > 0 ? rows[0] : null;
}
