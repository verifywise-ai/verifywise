"use strict";

/**
 * Marks the seven post-market monitoring questions that VerifyWise seeds
 * into each new configuration as system defaults. They were inserted without
 * is_system_default, so they took the column default FALSE: the Monitoring
 * tab showed no Default chip and let them be deleted. New configurations now
 * seed them with the flag; this marks the ones seeded before.
 *
 * A question is matched on its exact seeded text, so a default question whose
 * text was edited stays as it is. Org-wide templates (config_id NULL) are
 * left alone. The texts are copied from
 * services/postMarketMonitoring/defaultQuestions.ts at the time of writing.
 */

const DEFAULT_QUESTION_TEXTS = [
  "Have you reviewed all identified risks and their mitigations for this use case?",
  "Have you reviewed the connected AI models and their associated risks?",
  "Have you reviewed the connected vendors and their associated risks?",
  "Have there been any incidents, malfunctions, or unexpected behaviors to report?",
  "Have any changes been made to the AI system or its operating environment since the last review?",
  "Are all required technical documentation and logs up to date?",
  "Any additional concerns or observations to report?",
];

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `UPDATE verifywise.post_market_monitoring_questions
          SET is_system_default = true
        WHERE config_id IS NOT NULL
          AND is_system_default = false
          AND question_text IN (:texts);`,
      { replacements: { texts: DEFAULT_QUESTION_TEXTS } },
    );
  },

  // Data-only: which rows were marked here is not recorded, so there is
  // nothing safe to undo.
  async down() {},
};
