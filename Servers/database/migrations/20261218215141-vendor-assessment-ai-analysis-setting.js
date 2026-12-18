"use strict";

/**
 * A configuration field of the vendor assessments extension, llm_analysis: whether a submitted
 * questionnaire is also read by a language model that suggests risks. Off by default; the
 * suggestions from the answer options of a questionnaire need no model and are made either way.
 */
const KEY = "vendor-assessments";

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `INSERT INTO verifywise.extension_config_fields
         (extension_id, field_key, field_type, label, help_text, is_required, is_secret,
          default_value, display_order, created_at)
       SELECT e.id, 'llm_analysis', 'boolean', 'Suggest risks with AI',
              'When on, the answers of each submitted questionnaire are sent to the language model of your organization''s LLM key, which suggests risks for a person to accept or dismiss. Each submission is one model call, billed to that key. The vendor is told that an AI system may process the answers. The contact''s name and email are never sent.',
              FALSE, FALSE, 'false', 1, NOW()
         FROM verifywise.extensions e
        WHERE e.key = :key
       ON CONFLICT (extension_id, field_key) DO NOTHING;`,
      { replacements: { key: KEY } },
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      `DELETE FROM verifywise.extension_config_fields
        WHERE field_key = 'llm_analysis'
          AND extension_id IN (SELECT id FROM verifywise.extensions WHERE key = :key);`,
      { replacements: { key: KEY } },
    );
  },
};
