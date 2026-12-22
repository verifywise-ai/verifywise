"use strict";

/**
 * The notice a vendor's assignee gets when the AI analysis of a submitted questionnaire has
 * stored its suggested risks. Its own migration: a new enum value cannot be used until the
 * statement that added it has committed.
 *
 * Down is a no-op: removing a Postgres enum value requires recreating the type and migrating
 * every column that uses it, the same decision as
 * 20261002145239-vendor-risk-candidate-notification-type.js.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `ALTER TYPE verifywise.enum_notification_type ADD VALUE IF NOT EXISTS 'vendor_assessment_analysis_ready';`,
    );
  },

  async down() {
    // No-op. See header comment.
  },
};
