"use strict";

/**
 * Adds flag_reason to post_market_monitoring_responses: why a response was
 * flagged for concern. The flag endpoint and the advisor's flag tool take a
 * concern text; it was only put in the escalation email, so it was lost when
 * no email went out (question already flagged, no escalation contact). The
 * report shows it under the flagged question. Cleared when the response is
 * unflagged.
 *
 * The table is already organization-scoped (organization_id); a column on it
 * needs no new isolation registration.
 */

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `ALTER TABLE verifywise.post_market_monitoring_responses
         ADD COLUMN IF NOT EXISTS flag_reason TEXT NULL;`,
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      `ALTER TABLE verifywise.post_market_monitoring_responses
         DROP COLUMN IF EXISTS flag_reason;`,
    );
  },
};
