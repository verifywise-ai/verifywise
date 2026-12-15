"use strict";

/**
 * Copilot usage: an Admin can dismiss a finding. The outcome holds the reason.
 *
 * down() keeps dismissed findings closed, without the outcome that the old constraint refuses.
 */

const setOutcomes = (run, outcomes) =>
  run(`
    ALTER TABLE verifywise.copilot_usage_findings
      DROP CONSTRAINT IF EXISTS copilot_usage_findings_outcome_chk;
    ALTER TABLE verifywise.copilot_usage_findings
      ADD CONSTRAINT copilot_usage_findings_outcome_chk CHECK (outcome IS NULL OR outcome IN
        (${outcomes.map((outcome) => `'${outcome}'`).join(", ")}));
  `);

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
      await setOutcomes(run, [
        "purpose_deleted",
        "dismissed_wrong_use",
        "dismissed_fictional_data",
        "dismissed_acceptable_use",
        "dismissed_other",
      ]);
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
      await run(`
        UPDATE verifywise.copilot_usage_findings SET outcome = NULL
         WHERE outcome LIKE 'dismissed%';
      `);
      await setOutcomes(run, ["purpose_deleted"]);
    });
  },
};
