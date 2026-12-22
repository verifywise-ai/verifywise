"use strict";

/**
 * Vendor assessments: the notification enum gains the value sent to staff when a vendor
 * contact submits a round of a questionnaire in the vendor portal.
 *
 * Down is a no-op: removing a Postgres enum value requires recreating the type and
 * migrating every column that uses it, the same decision as
 * 20261002145239-vendor-risk-candidate-notification-type.js.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `ALTER TYPE verifywise.enum_notification_type ADD VALUE IF NOT EXISTS 'vendor_assessment_submitted';`,
    );
  },

  async down() {
    // No-op. See header comment.
  },
};
