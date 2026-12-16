"use strict";

/**
 * Adds per-user TOTP MFA state to verifywise.users (verifywise#4647 item 5):
 * - totp_enabled: whether TOTP verification is active;
 * - totp_secret_encrypted: AES-256-GCM encrypted active secret;
 * - totp_pending_secret_encrypted: staged secret during enrollment, promoted on verification;
 * - totp_enabled_at: when TOTP was last enabled;
 * - totp_recovery_codes: JSON array of bcrypt-hashed single-use recovery codes;
 * - totp_last_step: last accepted 30s timestep, preventing code replay;
 * - totp_grace_started_at: first login after Admin MFA enforcement was enabled.
 */

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        ALTER TABLE verifywise.users
          ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT false,
          ADD COLUMN IF NOT EXISTS totp_secret_encrypted TEXT,
          ADD COLUMN IF NOT EXISTS totp_pending_secret_encrypted TEXT,
          ADD COLUMN IF NOT EXISTS totp_enabled_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS totp_recovery_codes TEXT,
          ADD COLUMN IF NOT EXISTS totp_last_step BIGINT,
          ADD COLUMN IF NOT EXISTS totp_grace_started_at TIMESTAMPTZ;
        `,
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        ALTER TABLE verifywise.users
          DROP COLUMN IF EXISTS totp_enabled,
          DROP COLUMN IF EXISTS totp_secret_encrypted,
          DROP COLUMN IF EXISTS totp_pending_secret_encrypted,
          DROP COLUMN IF EXISTS totp_enabled_at,
          DROP COLUMN IF EXISTS totp_recovery_codes,
          DROP COLUMN IF EXISTS totp_last_step,
          DROP COLUMN IF EXISTS totp_grace_started_at;
        `,
        { transaction },
      );
    });
  },
};
