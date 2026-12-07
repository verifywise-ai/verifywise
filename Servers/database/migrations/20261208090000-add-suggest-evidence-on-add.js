"use strict";

/**
 * use_case_org_settings.suggest_evidence_on_add: whether adding a framework to
 * a use case starts an evidence suggestions run (which spends the
 * organization's LLM key). Off by default, for existing organizations too;
 * an Admin turns it on in Settings, Organization. "Analyze and match" works
 * on demand either way.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE verifywise.use_case_org_settings
        ADD COLUMN IF NOT EXISTS suggest_evidence_on_add BOOLEAN NOT NULL DEFAULT false;
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE verifywise.use_case_org_settings
        DROP COLUMN IF EXISTS suggest_evidence_on_add;
    `);
  },
};
