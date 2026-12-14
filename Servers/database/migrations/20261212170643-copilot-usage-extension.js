"use strict";

/**
 * Copilot usage extension, part 1 (docs/technical/infrastructure/extensions.md).
 *
 * - catalog row `copilot-usage` (monitoring, requires configuration, no config fields: the
 *   Microsoft 365 connection is made on the extension's own page);
 * - copilot_usage_connections: one row per organization (Microsoft tenant, status, limits,
 *   retention, notice confirmation);
 * - copilot_usage_connect_attempts: one row per sign-in or consent attempt, keyed by the
 *   hash of the OAuth state;
 * - copilot_usage_teams: the Microsoft 365 groups the organization chose to watch;
 * - copilot_usage_reviewers: who may see prompts and employee names.
 *
 * Every table has organization_id (ON DELETE CASCADE) and the tenant_isolation policy of the
 * other tenant tables. down() drops the tables and the catalog row.
 */

const EXTENSION = {
  key: "copilot-usage",
  name: "Copilot usage",
  display_name: "Copilot usage",
  description:
    "Connect a Microsoft 365 tenant and choose the teams to cover. Prompts are not checked yet.",
  long_description:
    "Copilot usage connects to your Microsoft 365 tenant. You choose the teams it covers and who may later see prompts and employee names. This version does not read prompts yet, and it never changes anything in Microsoft 365.",
  version: "1.0.0",
  author: "VerifyWise",
  category: "monitoring",
  icon_path: "/assets/extensions/copilot-usage.svg",
  documentation_url: "https://docs.verifywise.com/integrations/copilot-usage",
  support_url: "https://support.verifywise.com",
  requires_configuration: true,
  features: [
    {
      name: "Choose the teams",
      description: "Only the Microsoft 365 groups you pick are covered",
      displayOrder: 1,
    },
    {
      name: "Reviewer access",
      description: "You decide who may see prompts and employee names later",
      displayOrder: 2,
    },
    {
      name: "No prompts read yet",
      description: "This version sets up the connection only",
      displayOrder: 3,
    },
  ],
  tags: ["microsoft 365", "copilot", "usage", "monitoring", "integration"],
};

const TABLES = [
  "copilot_usage_reviewers",
  "copilot_usage_teams",
  "copilot_usage_connect_attempts",
  "copilot_usage_connections",
];

// Same literal form as the extensions seed, so CAST(:tags AS TEXT[]) stays one bound value.
function toPgTextArray(values) {
  return `{${values.map((v) => `"${String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")}}`;
}

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql, replacements) =>
        queryInterface.sequelize.query(sql, { transaction, replacements });

      await run(
        `INSERT INTO verifywise.extensions
           (key, name, display_name, description, long_description, version, author, category,
            icon_path, documentation_url, support_url, requires_configuration, features, tags,
            created_at, updated_at)
         VALUES (:key, :name, :display_name, :description, :long_description, :version, :author,
            :category, :icon_path, :documentation_url, :support_url, :requires_configuration,
            CAST(:features AS JSONB), CAST(:tags AS TEXT[]), NOW(), NOW())
         ON CONFLICT (key) DO NOTHING;`,
        {
          ...EXTENSION,
          features: JSON.stringify(EXTENSION.features),
          tags: toPgTextArray(EXTENSION.tags),
        },
      );

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_connections (
          id                   SERIAL PRIMARY KEY,
          organization_id      INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          tenant_id            UUID NULL,
          tenant_admin_email   TEXT NULL,
          status               VARCHAR(20) NOT NULL DEFAULT 'not_connected',
          status_reason        VARCHAR(64) NULL,
          ai_app_id            INTEGER NULL REFERENCES verifywise.ai_apps(id) ON DELETE SET NULL,
          llm_key_id           INTEGER NULL REFERENCES verifywise.llm_keys(id) ON DELETE SET NULL,
          daily_limit          INTEGER NOT NULL DEFAULT 5000,
          retention_days       INTEGER NOT NULL DEFAULT 90,
          show_employee_names  BOOLEAN NOT NULL DEFAULT true,
          notice_confirmed_at  TIMESTAMPTZ NULL,
          notice_confirmed_by  INTEGER NULL REFERENCES verifywise.users(id) ON DELETE SET NULL,
          connected_at         TIMESTAMPTZ NULL,
          created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_connections_org_unique UNIQUE (organization_id),
          CONSTRAINT copilot_usage_connections_tenant_unique UNIQUE (tenant_id),
          CONSTRAINT copilot_usage_connections_status_chk CHECK (status IN
            ('not_connected', 'pending', 'active', 'needs_attention')),
          CONSTRAINT copilot_usage_connections_daily_limit_chk CHECK (daily_limit BETWEEN 100 AND 50000),
          CONSTRAINT copilot_usage_connections_retention_chk CHECK (retention_days BETWEEN 30 AND 365)
        );
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_connect_attempts (
          id                 SERIAL PRIMARY KEY,
          organization_id    INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          state_hash         CHAR(64) NOT NULL,
          user_id            INTEGER NOT NULL REFERENCES verifywise.users(id) ON DELETE CASCADE,
          step               VARCHAR(16) NOT NULL,
          verifier_encrypted TEXT NULL,
          nonce_encrypted    TEXT NULL,
          tenant_id          UUID NULL,
          tenant_admin_email TEXT NULL,
          expires_at         TIMESTAMPTZ NOT NULL,
          used_at            TIMESTAMPTZ NULL,
          created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_connect_attempts_state_unique UNIQUE (state_hash),
          CONSTRAINT copilot_usage_connect_attempts_step_chk CHECK (step IN ('sign_in', 'consent'))
        );
        CREATE INDEX IF NOT EXISTS idx_copilot_usage_connect_attempts_org
          ON verifywise.copilot_usage_connect_attempts (organization_id, expires_at);
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_teams (
          id              SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          group_id        UUID NOT NULL,
          name            VARCHAR(120) NOT NULL,
          position        INTEGER NOT NULL DEFAULT 0,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_teams_org_group_unique UNIQUE (organization_id, group_id)
        );
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_reviewers (
          id                  SERIAL PRIMARY KEY,
          organization_id     INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          user_id             INTEGER NOT NULL REFERENCES verifywise.users(id) ON DELETE CASCADE,
          can_view_prompts    BOOLEAN NOT NULL DEFAULT false,
          can_view_employees  BOOLEAN NOT NULL DEFAULT false,
          created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_reviewers_org_user_unique UNIQUE (organization_id, user_id)
        );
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
      const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
      for (const table of TABLES) {
        await run(`DROP TABLE IF EXISTS verifywise.${table};`);
      }
      await run(
        `DELETE FROM verifywise.extension_sync_runs WHERE extension_key = 'copilot-usage';`,
      );
      await run(
        `DELETE FROM verifywise.extension_sync_settings WHERE extension_key = 'copilot-usage';`,
      );
      await run(`DELETE FROM verifywise.extensions WHERE key = 'copilot-usage';`);
    });
  },
};
