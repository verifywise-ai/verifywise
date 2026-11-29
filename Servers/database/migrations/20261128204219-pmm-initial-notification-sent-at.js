"use strict";

/**
 * Records when a post-market monitoring cycle's initial email was queued.
 * The hourly scheduler sent the initial email on every run of a cycle's
 * start day because nothing recorded it; it now sends it only while this
 * column is NULL.
 *
 * Cycles that already exist are backfilled with their start time: they were
 * either already emailed or are past their start day, so they must not get
 * an initial email now.
 */

module.exports = {
  async up(queryInterface) {
    const sequelize = queryInterface.sequelize;
    const transaction = await sequelize.transaction();
    try {
      await sequelize.query(
        `ALTER TABLE verifywise.post_market_monitoring_cycles
           ADD COLUMN IF NOT EXISTS initial_notification_sent_at TIMESTAMP NULL;`,
        { transaction },
      );
      await sequelize.query(
        `UPDATE verifywise.post_market_monitoring_cycles
            SET initial_notification_sent_at = COALESCE(started_at, created_at, NOW())
          WHERE initial_notification_sent_at IS NULL;`,
        { transaction },
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      `ALTER TABLE verifywise.post_market_monitoring_cycles
         DROP COLUMN IF EXISTS initial_notification_sent_at;`,
    );
  },
};
