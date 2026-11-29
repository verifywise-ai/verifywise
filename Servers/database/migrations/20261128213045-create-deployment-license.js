"use strict";

/**
 * Creates `deployment_license`, the single-row table (id = 1) that holds the
 * signed license file a super admin uploads to a self-hosted deployment.
 *
 * The row stores the license token exactly as uploaded. It is verified against
 * the public key compiled into the server on every read
 * (`services/license/licenseVerifier.ts`), so editing the row by hand cannot
 * produce a valid license. No organization_id: a license covers the deployment.
 */

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE IF NOT EXISTS verifywise.deployment_license (
        id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        license_token TEXT NOT NULL,
        uploaded_by INTEGER REFERENCES verifywise.users(id) ON DELETE SET NULL,
        uploaded_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
      );
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP TABLE IF EXISTS verifywise.deployment_license;");
  },
};
