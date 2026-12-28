"use strict";

/**
 * Add the values a Shadow AI alert is stored with: `shadow_ai_alert` in
 * `enum_notification_type` and `shadow_ai_tool` in
 * `enum_notification_entity_type`. Without them the INSERT fails with "invalid
 * input value for enum", so no alert rule ever notified anyone.
 *
 * Down keeps the values: Postgres cannot drop one from an enum without
 * recreating the type and every column that uses it.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `ALTER TYPE verifywise.enum_notification_type ADD VALUE IF NOT EXISTS 'shadow_ai_alert';`,
    );
    await queryInterface.sequelize.query(
      `ALTER TYPE verifywise.enum_notification_entity_type ADD VALUE IF NOT EXISTS 'shadow_ai_tool';`,
    );
  },

  async down() {},
};
