"use strict";

/**
 * Drops the unused billing tables: subscriptions, subscription_history and
 * organizations.subscription_id (with its foreign key).
 *
 * They were created for a billing model that was never built. No code path
 * creates a row or reads one to decide anything, and the /api/subscriptions
 * routes that read and wrote them are removed in the same change. tiers stays:
 * /api/tiers still serves it.
 *
 * down() recreates the tables and the column empty; rows dropped by up() are
 * not restored.
 */

module.exports = {
  async up(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.sequelize.query(
        `ALTER TABLE verifywise.organizations DROP CONSTRAINT IF EXISTS fk_organizations_subscription;`,
        { transaction },
      );
      await queryInterface.sequelize.query(
        `ALTER TABLE verifywise.organizations DROP COLUMN IF EXISTS subscription_id;`,
        { transaction },
      );
      await queryInterface.sequelize.query(
        `DROP TABLE IF EXISTS verifywise.subscription_history;`,
        { transaction },
      );
      await queryInterface.sequelize.query(`DROP TABLE IF EXISTS verifywise.subscriptions;`, {
        transaction,
      });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.sequelize.query(
        `CREATE TABLE IF NOT EXISTS verifywise.subscriptions (
          id SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE ON UPDATE CASCADE,
          tier_id INTEGER NOT NULL REFERENCES verifywise.tiers(id) ON DELETE RESTRICT ON UPDATE CASCADE,
          stripe_sub_id VARCHAR(255) NOT NULL UNIQUE,
          status VARCHAR(10) NOT NULL CHECK (status IN ('active', 'inactive', 'canceled')),
          start_date TIMESTAMP WITH TIME ZONE NOT NULL,
          end_date TIMESTAMP WITH TIME ZONE,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          CONSTRAINT chk_subscriptions_date_range CHECK (end_date IS NULL OR start_date < end_date)
        );`,
        { transaction },
      );
      await queryInterface.sequelize.query(
        `CREATE TABLE IF NOT EXISTS verifywise.subscription_history (
          id SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE ON UPDATE CASCADE,
          subscription_id INTEGER NOT NULL REFERENCES verifywise.subscriptions(id) ON DELETE CASCADE ON UPDATE CASCADE,
          action VARCHAR(50) NOT NULL CHECK (action IN ('created', 'upgraded', 'downgraded', 'canceled')),
          timestamp TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );`,
        { transaction },
      );
      await queryInterface.sequelize.query(
        `ALTER TABLE verifywise.organizations ADD COLUMN IF NOT EXISTS subscription_id INTEGER;`,
        { transaction },
      );
      await queryInterface.sequelize.query(
        `ALTER TABLE verifywise.organizations ADD CONSTRAINT fk_organizations_subscription
          FOREIGN KEY (subscription_id) REFERENCES verifywise.subscriptions(id) ON DELETE SET NULL ON UPDATE CASCADE;`,
        { transaction },
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
