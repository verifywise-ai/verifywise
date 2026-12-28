"use strict";

/**
 * Copilot usage: the organization's own Microsoft app registration.
 *
 * copilot_usage_credentials holds, per organization, the client ID of the Microsoft app the
 * organization registered, its certificate and private key (both encrypted with
 * utils/encryption.utils.ts), the certificate thumbprint and expiry, and the generated hash
 * key (encrypted). One row per organization, tenant_isolation policy like the other
 * copilot_usage tables. down() drops the table.
 */

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_credentials (
          id                      SERIAL PRIMARY KEY,
          organization_id         INTEGER NOT NULL UNIQUE REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          client_id               TEXT NULL,
          certificate_encrypted   TEXT NULL,
          private_key_encrypted   TEXT NULL,
          certificate_thumbprint  TEXT NULL,
          certificate_expires_at  TIMESTAMPTZ NULL,
          hash_key_encrypted      TEXT NULL,
          created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_credentials_registration_chk CHECK (
            (client_id IS NULL AND certificate_encrypted IS NULL AND private_key_encrypted IS NULL)
            OR (client_id IS NOT NULL AND certificate_encrypted IS NOT NULL AND private_key_encrypted IS NOT NULL)
          )
        );
      `);

      await run(`
        ALTER TABLE verifywise.copilot_usage_credentials ENABLE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS tenant_isolation ON verifywise.copilot_usage_credentials;
        CREATE POLICY tenant_isolation ON verifywise.copilot_usage_credentials
          USING (organization_id = current_setting('app.current_org', true)::int)
          WITH CHECK (organization_id = current_setting('app.current_org', true)::int);
      `);
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      `DROP TABLE IF EXISTS verifywise.copilot_usage_credentials;`,
    );
  },
};
