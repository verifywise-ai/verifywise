"use strict";

/**
 * Add `agent_skill` to `enum_notification_entity_type`: the entity a decision
 * on an agent skill version points at. Without it the INSERT of the notice
 * fails with "invalid input value for enum".
 *
 * Down keeps the value: Postgres cannot drop one from an enum without
 * recreating the type and every column that uses it.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `ALTER TYPE verifywise.enum_notification_entity_type ADD VALUE IF NOT EXISTS 'agent_skill';`,
    );
  },

  async down() {},
};
