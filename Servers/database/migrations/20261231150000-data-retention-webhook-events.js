"use strict";

/**
 * data_retention_runs accepts the record type webhook_events, the daily
 * cleanup of webhook events with their deliveries and attempts.
 */

const TYPES_OLD = [
  "audit_records",
  "ai_gateway_guardrail_logs",
  "ai_gateway_spend_logs",
  "mrm_metrics",
  "shadow_ai_events",
  "shadow_ai_daily_rollups",
  "shadow_ai_alert_history",
  "copilot_usage_occurrences",
  "ai_gateway_raw_prompts",
];
const TYPES_NEW = [...TYPES_OLD, "webhook_events"];
const CHECK = "data_retention_runs_record_type_check";

async function setCheck(queryInterface, types, transaction) {
  await queryInterface.sequelize.query(
    `ALTER TABLE verifywise.data_retention_runs DROP CONSTRAINT IF EXISTS ${CHECK};
     ALTER TABLE verifywise.data_retention_runs
       ADD CONSTRAINT ${CHECK} CHECK (record_type IN (${types.map((t) => `'${t}'`).join(", ")}));`,
    { transaction },
  );
}

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction((transaction) =>
      setCheck(queryInterface, TYPES_NEW, transaction),
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      // The old check does not take these rows.
      await queryInterface.sequelize.query(
        `DELETE FROM verifywise.data_retention_runs WHERE record_type = 'webhook_events';`,
        { transaction },
      );
      await setCheck(queryInterface, TYPES_OLD, transaction);
    });
  },
};
