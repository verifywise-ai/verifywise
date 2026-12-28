"use strict";

/**
 * SSO email domain discovery: the domains an organization has claimed.
 *
 * sso_domains holds, per organization, each email domain it claims, the verification token
 * for its DNS TXT challenge, and when the check last passed. A domain is verified once
 * verified_at is set; the partial unique index lets only one organization hold a verified
 * domain. Unverified claims may coexist across organizations.
 *
 * No row-level security policy: the public login lookup and the cross-organization
 * conflict check read across organizations, as for sso_configurations.
 * down() drops the table.
 */

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.sso_domains (
          id                  SERIAL PRIMARY KEY,
          organization_id     INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          domain              TEXT NOT NULL,
          verification_token  TEXT NOT NULL,
          verified_at         TIMESTAMPTZ NULL,
          last_check_at       TIMESTAMPTZ NULL,
          last_check_error    TEXT NULL CHECK (last_check_error IN ('not_found', 'dns_error', 'taken')),
          created_by          INTEGER NULL REFERENCES verifywise.users(id) ON DELETE SET NULL,
          created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (organization_id, domain)
        );
      `);

      await run(`
        CREATE UNIQUE INDEX IF NOT EXISTS sso_domains_verified_domain_uq
          ON verifywise.sso_domains (domain) WHERE verified_at IS NOT NULL;
        CREATE INDEX IF NOT EXISTS sso_domains_organization_id_idx
          ON verifywise.sso_domains (organization_id);
      `);
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`DROP TABLE IF EXISTS verifywise.sso_domains;`);
  },
};
