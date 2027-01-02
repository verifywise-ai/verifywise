"use strict";

/**
 * Webhooks are off for every organization until an Admin turns them on.
 *
 * webhooks_enabled_at is when that last happened: an event from before it is not
 * sent, which an event whose transaction was still open at that time can be.
 *
 * The index serves the saves that may store an event, each of which reads the switch.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        ALTER TABLE verifywise.feature_settings
          ADD COLUMN IF NOT EXISTS webhooks_enabled BOOLEAN NOT NULL DEFAULT false,
          ADD COLUMN IF NOT EXISTS webhooks_enabled_at TIMESTAMPTZ;
        ALTER TABLE verifywise.feature_settings
          DROP CONSTRAINT IF EXISTS feature_settings_webhooks_enabled_at_check;
        ALTER TABLE verifywise.feature_settings
          ADD CONSTRAINT feature_settings_webhooks_enabled_at_check
          CHECK (NOT webhooks_enabled OR webhooks_enabled_at IS NOT NULL);
        CREATE INDEX IF NOT EXISTS idx_feature_settings_organization
          ON verifywise.feature_settings (organization_id);
        `,
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        DROP INDEX IF EXISTS verifywise.idx_feature_settings_organization;
        ALTER TABLE verifywise.feature_settings
          DROP CONSTRAINT IF EXISTS feature_settings_webhooks_enabled_at_check,
          DROP COLUMN IF EXISTS webhooks_enabled_at,
          DROP COLUMN IF EXISTS webhooks_enabled;
        `,
        { transaction },
      );
    });
  },
};
