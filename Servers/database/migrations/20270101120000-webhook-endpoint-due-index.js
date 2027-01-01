"use strict";

/**
 * Finds the oldest due delivery of one endpoint without reading what is due for
 * the other endpoints of the organization. That can be a lot: the deliveries of
 * a paused endpoint stay due until it is turned on again.
 *
 * idx_webhook_deliveries_org_due stays, for the queries over an organization.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_endpoint_due
          ON verifywise.webhook_deliveries (endpoint_id, next_attempt_at)
          WHERE status = 'pending';
        `,
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `DROP INDEX IF EXISTS verifywise.idx_webhook_deliveries_endpoint_due;`,
        { transaction },
      );
    });
  },
};
