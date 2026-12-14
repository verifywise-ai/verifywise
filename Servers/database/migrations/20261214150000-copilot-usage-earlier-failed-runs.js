"use strict";

/**
 * Copilot usage: copilot_usage_people.earlier_failed_runs counts the latest checks in a row in
 * which the model failed for a person's earlier prompts (rate limit, timeout, outage) and none of
 * theirs was done. After some of them the prompts it failed for are counted as not checked, so
 * that they are not asked about for good.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE verifywise.copilot_usage_people
        ADD COLUMN IF NOT EXISTS earlier_failed_runs SMALLINT NOT NULL DEFAULT 0;
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE IF EXISTS verifywise.copilot_usage_people
        DROP COLUMN IF EXISTS earlier_failed_runs;
    `);
  },
};
