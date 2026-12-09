"use strict";

/**
 * The tenant_isolation row-level security policy on mcp_call_logs, like every
 * table in the tenant-isolation registry (docs/technical/security/rls-rollout.md).
 *
 * Rows without an organization (a pure super admin's calls, and super admins'
 * calls to the deployment tools) match no organization, so under RLS
 * enforcement the app role neither writes nor reads them. They belong to the
 * super-admin flows, which the runbook routes through the owner or bypass role
 * before enforcement is switched on. Until then, with enforcement on, those
 * calls are not logged and Super Admin → Settings → MCP shows none.
 *
 * NULLIF: on a pooled connection where an earlier transaction ran SET LOCAL
 * app.current_org, the setting reads back as '' (not NULL) once that
 * transaction ends, and ''::int would fail the statement instead of matching
 * no row.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const statements = [
        `ALTER TABLE verifywise.mcp_call_logs ENABLE ROW LEVEL SECURITY;`,
        `DROP POLICY IF EXISTS tenant_isolation ON verifywise.mcp_call_logs;`,
        `CREATE POLICY tenant_isolation ON verifywise.mcp_call_logs
           USING (organization_id = NULLIF(current_setting('app.current_org', true), '')::int)
           WITH CHECK (organization_id = NULLIF(current_setting('app.current_org', true), '')::int);`,
      ];
      for (const statement of statements) {
        await queryInterface.sequelize.query(statement, { transaction });
      }
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `DROP POLICY IF EXISTS tenant_isolation ON verifywise.mcp_call_logs;`,
        { transaction },
      );
      await queryInterface.sequelize.query(
        `ALTER TABLE verifywise.mcp_call_logs DISABLE ROW LEVEL SECURITY;`,
        { transaction },
      );
    });
  },
};
