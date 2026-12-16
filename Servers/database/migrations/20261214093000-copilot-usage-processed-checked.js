"use strict";

/**
 * copilot_usage_processed.checked: false for a prompt that was handled without an answer of the
 * model, because it was too old, the model failed, or its sensitive use was gone. NULL when that
 * was not noted, which says nothing. The prompt report tells the three apart.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE verifywise.copilot_usage_processed
        ADD COLUMN IF NOT EXISTS checked BOOLEAN;
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE IF EXISTS verifywise.copilot_usage_processed DROP COLUMN IF EXISTS checked;
    `);
  },
};
