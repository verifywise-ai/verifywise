"use strict";

/**
 * Copilot usage: the notification enum gains the value sent when a check opens findings.
 *
 * Down is a no-op: removing a Postgres enum value requires recreating the type and migrating
 * every column that uses it -- same decision as
 * 20260910092735-model-risk-candidate-notification-type.js.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `ALTER TYPE verifywise.enum_notification_type ADD VALUE IF NOT EXISTS 'copilot_usage_finding';`,
    );
  },

  async down() {
    // No-op. See header comment.
  },
};
