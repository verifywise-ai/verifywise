"use strict";

/**
 * llm_keys.name was the four-value enum verifywise.enum_llm_keys_provider
 * (Anthropic, OpenAI, OpenRouter, Custom). Providers now come from the
 * registry in advisor/llmProviders.ts and are validated in the API, so the
 * column becomes plain text and the enum is dropped.
 *
 * down restores the enum, but only while every stored key names one of the
 * four original providers; otherwise it refuses rather than lose keys.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `ALTER TABLE verifywise.llm_keys ALTER COLUMN name TYPE TEXT USING name::text;`,
        { transaction },
      );
      await queryInterface.sequelize.query(
        `DROP TYPE IF EXISTS verifywise.enum_llm_keys_provider;`,
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const rows = await queryInterface.sequelize.query(
        `SELECT 1 FROM verifywise.llm_keys WHERE name NOT IN ('Anthropic','OpenAI','OpenRouter','Custom') LIMIT 1;`,
        { transaction, type: queryInterface.sequelize.QueryTypes.SELECT },
      );
      if (rows.length > 0) {
        throw new Error(
          "llm_keys holds keys for providers this version cannot store; delete them before downgrading",
        );
      }
      await queryInterface.sequelize.query(
        `CREATE TYPE verifywise.enum_llm_keys_provider AS ENUM ('Anthropic', 'OpenAI', 'OpenRouter', 'Custom');`,
        { transaction },
      );
      await queryInterface.sequelize.query(
        `ALTER TABLE verifywise.llm_keys ALTER COLUMN name TYPE verifywise.enum_llm_keys_provider USING name::verifywise.enum_llm_keys_provider;`,
        { transaction },
      );
    });
  },
};
