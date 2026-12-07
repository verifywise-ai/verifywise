"use strict";

module.exports = {
  async up(queryInterface) {
    // ALTER TYPE ... ADD VALUE cannot run inside a transaction block on the
    // PostgreSQL versions we support, so it runs on its own, before the
    // transaction below. IF NOT EXISTS keeps it re-runnable.
    await queryInterface.sequelize.query(
      `ALTER TYPE verifywise.enum_sso_configuration_providers ADD VALUE IF NOT EXISTS 'OIDC';`,
    );

    const transaction = await queryInterface.sequelize.transaction();
    try {
      // The issuer scopes sso_user_id: a subject is only unique per issuer.
      await queryInterface.sequelize.query(
        `ALTER TABLE verifywise.users ADD COLUMN IF NOT EXISTS sso_issuer VARCHAR(512);`,
        { transaction },
      );
      await queryInterface.sequelize.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS users_sso_identity_uidx
           ON verifywise.users (sso_issuer, sso_user_id)
           WHERE sso_issuer IS NOT NULL;`,
        { transaction },
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    // The 'OIDC' enum value stays: PostgreSQL cannot drop a value from an enum
    // type, and an unused value is harmless.
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.sequelize.query(
        `DROP INDEX IF EXISTS verifywise.users_sso_identity_uidx;`,
        {
          transaction,
        },
      );
      await queryInterface.sequelize.query(
        `ALTER TABLE verifywise.users DROP COLUMN IF EXISTS sso_issuer;`,
        { transaction },
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
