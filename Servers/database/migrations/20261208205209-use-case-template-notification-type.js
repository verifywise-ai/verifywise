"use strict";

/**
 * Organization use case templates: the notification enum gains the value sent
 * to a use case owner when template risks or frameworks are added to their use
 * case (on create from a template, or when an Admin pushes missing items).
 *
 * Down is a no-op: removing a Postgres enum value requires recreating the type
 * and migrating every column that uses it -- same decision as
 * 20260910092735-model-risk-candidate-notification-type.js.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `ALTER TYPE verifywise.enum_notification_type ADD VALUE IF NOT EXISTS 'use_case_template_items_added';`,
    );
  },

  async down() {
    // No-op. See header comment.
  },
};
