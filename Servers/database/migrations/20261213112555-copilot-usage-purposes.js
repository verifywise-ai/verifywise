"use strict";

/**
 * Copilot usage extension, part 2 (docs/technical/infrastructure/extensions.md).
 *
 * - copilot_usage_purposes: the purposes an organization cares about, each prohibited or in
 *   need of an approved use case. The owner and the policy go to NULL when they are deleted.
 *   `starter_key` is set on one added from the starter list, so that it is added only once;
 * - copilot_usage_approvals: which use case approves a purpose, for which Microsoft 365
 *   groups and days. `group_ids` NULL means every team. An empty list is refused, so that
 *   removing groups can never turn into "every team".
 *
 * Both tables have organization_id (ON DELETE CASCADE) and the tenant_isolation policy of
 * the other tenant tables. down() drops them.
 */

// Approvals refer to purposes, so they are dropped first.
const TABLES = ["copilot_usage_approvals", "copilot_usage_purposes"];

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_purposes (
          id              SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          starter_key     VARCHAR(40) NULL,
          name            VARCHAR(120) NOT NULL,
          description     TEXT NOT NULL DEFAULT '',
          examples        TEXT[] NOT NULL DEFAULT '{}',
          rule            VARCHAR(20) NOT NULL DEFAULT 'needs_approval',
          owner_id        INTEGER NULL REFERENCES verifywise.users(id) ON DELETE SET NULL,
          policy_id       INTEGER NULL REFERENCES verifywise.policy_manager(id) ON DELETE SET NULL,
          enabled         BOOLEAN NOT NULL DEFAULT false,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_purposes_org_starter_unique UNIQUE (organization_id, starter_key),
          CONSTRAINT copilot_usage_purposes_examples_chk CHECK (cardinality(examples) <= 5),
          CONSTRAINT copilot_usage_purposes_rule_chk CHECK (rule IN ('prohibited', 'needs_approval'))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS copilot_usage_purposes_org_name_unique
          ON verifywise.copilot_usage_purposes (organization_id, lower(name));
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_approvals (
          id              SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          purpose_id      INTEGER NOT NULL REFERENCES verifywise.copilot_usage_purposes(id) ON DELETE CASCADE,
          project_id      INTEGER NOT NULL REFERENCES verifywise.projects(id) ON DELETE CASCADE,
          group_ids       UUID[] NULL,
          starts_on       DATE NOT NULL,
          ends_on         DATE NULL,
          created_by      INTEGER NULL REFERENCES verifywise.users(id) ON DELETE SET NULL,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_approvals_groups_chk CHECK (cardinality(group_ids) > 0),
          CONSTRAINT copilot_usage_approvals_dates_chk CHECK (ends_on >= starts_on)
        );
        CREATE INDEX IF NOT EXISTS idx_copilot_usage_approvals_org_purpose
          ON verifywise.copilot_usage_approvals (organization_id, purpose_id);
        CREATE INDEX IF NOT EXISTS idx_copilot_usage_approvals_project
          ON verifywise.copilot_usage_approvals (project_id);
      `);

      for (const table of TABLES) {
        await run(`
          ALTER TABLE verifywise.${table} ENABLE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS tenant_isolation ON verifywise.${table};
          CREATE POLICY tenant_isolation ON verifywise.${table}
            USING (organization_id = current_setting('app.current_org', true)::int)
            WITH CHECK (organization_id = current_setting('app.current_org', true)::int);
        `);
      }
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const table of TABLES) {
        await queryInterface.sequelize.query(`DROP TABLE IF EXISTS verifywise.${table};`, {
          transaction,
        });
      }
    });
  },
};
