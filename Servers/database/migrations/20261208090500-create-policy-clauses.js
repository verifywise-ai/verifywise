"use strict";

/**
 * policy_clauses: the short list of rules a policy states, kept apart from the
 * policy's HTML document (policy_manager.content_html is not touched).
 *
 * Each clause may point at one item in VerifyWise that carries it out
 * (link_type + link_id). link_id has no foreign key because the table it
 * points at depends on link_type, and the AI Gateway tables
 * (ai_gateway_guardrails, ai_gateway_mcp_agent_keys) are created by the
 * gateway's own migrations, not by this service. Reads resolve the link
 * against the target table, scoped by organization, so a link whose item was
 * deleted reads as "Written only".
 *
 * Deleting the policy deletes its clauses (ON DELETE CASCADE). The table takes
 * the tenant_isolation policy of the other tenant tables.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        CREATE TABLE IF NOT EXISTS verifywise.policy_clauses (
          id SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL
            REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          policy_id INTEGER NOT NULL
            REFERENCES verifywise.policy_manager(id) ON DELETE CASCADE,
          text TEXT NOT NULL CHECK (char_length(text) BETWEEN 1 AND 1000),
          link_type VARCHAR(40) NULL CHECK (
            link_type IN (
              'ai_gateway_guardrail',
              'agent_control_key',
              'shadow_ai_rule',
              'approval_workflow',
              'training'
            )
          ),
          link_id INTEGER NULL CHECK (link_id > 0),
          position INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER
            REFERENCES verifywise.users(id) ON DELETE SET NULL,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          CONSTRAINT policy_clauses_link_pair CHECK ((link_type IS NULL) = (link_id IS NULL))
        );
        `,
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
        CREATE INDEX IF NOT EXISTS idx_policy_clauses_org_policy
          ON verifywise.policy_clauses(organization_id, policy_id, position);
        `,
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
        ALTER TABLE verifywise.policy_clauses ENABLE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS tenant_isolation ON verifywise.policy_clauses;
        CREATE POLICY tenant_isolation ON verifywise.policy_clauses
          USING (organization_id = current_setting('app.current_org', true)::int)
          WITH CHECK (organization_id = current_setting('app.current_org', true)::int);
        `,
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP TABLE IF EXISTS verifywise.policy_clauses CASCADE;");
  },
};
