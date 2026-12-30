"use strict";

/**
 * intake_submissions.suggested_fix — reviewer's actionable suggested fix
 * recorded alongside rejection_reason when rejecting an intake submission (#5249).
 * NULL for submissions that have not been rejected or pre-date this column.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE verifywise.intake_submissions
        ADD COLUMN IF NOT EXISTS suggested_fix TEXT NULL;
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE verifywise.intake_submissions
        DROP COLUMN IF EXISTS suggested_fix;
    `);
  },
};
