"use strict";

/**
 * Organization use case templates: an Admin-managed library of starting points
 * (frameworks and risks) for new use cases, pushed later to linked use cases.
 *
 * - use_case_templates: one row per template, name unique per organization
 *   case-insensitively.
 * - use_case_template_frameworks: frameworks a use case can take (the API
 *   validates EU AI Act or bundled, non-organizational frameworks).
 * - use_case_template_risks: risks copied into the register on create/push;
 *   columns mirror verifywise.risks.
 * - projects.use_case_template_id / risks.use_case_template_risk_id: links,
 *   cleared (SET NULL) when the template or template risk is deleted.
 *
 * All three tables carry the standard tenant_isolation RLS policy.
 */
module.exports = {
  async up(queryInterface) {
    const sql = queryInterface.sequelize;

    await sql.query(`
      CREATE TABLE IF NOT EXISTS verifywise.use_case_templates (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL
          REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
        name TEXT NOT NULL CHECK (char_length(name) <= 128),
        description TEXT NULL,
        goal TEXT NULL CHECK (goal IS NULL OR char_length(goal) <= 256),
        target_industry TEXT NULL,
        ai_risk_classification TEXT NULL,
        high_risk_roles TEXT[] NOT NULL DEFAULT '{}'
          CHECK (high_risk_roles <@ ARRAY['Provider', 'Deployer']::text[]),
        created_by INTEGER NULL
          REFERENCES verifywise.users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS use_case_templates_org_name_uq
        ON verifywise.use_case_templates (organization_id, lower(name));
    `);

    await sql.query(`
      CREATE TABLE IF NOT EXISTS verifywise.use_case_template_frameworks (
        template_id INTEGER NOT NULL
          REFERENCES verifywise.use_case_templates(id) ON DELETE CASCADE,
        framework_id INTEGER NOT NULL
          REFERENCES verifywise.frameworks(id),
        organization_id INTEGER NOT NULL
          REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
        PRIMARY KEY (template_id, framework_id)
      );
    `);

    await sql.query(`
      CREATE TABLE IF NOT EXISTS verifywise.use_case_template_risks (
        id SERIAL PRIMARY KEY,
        template_id INTEGER NOT NULL
          REFERENCES verifywise.use_case_templates(id) ON DELETE CASCADE,
        organization_id INTEGER NOT NULL
          REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
        risk_name TEXT NOT NULL,
        risk_description TEXT NULL,
        risk_category TEXT[] NOT NULL DEFAULT '{}',
        likelihood TEXT NULL,
        severity TEXT NULL,
        ai_lifecycle_phase TEXT NULL,
        impact TEXT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS use_case_template_risks_template_idx
        ON verifywise.use_case_template_risks (template_id);
    `);

    for (const table of [
      "use_case_templates",
      "use_case_template_frameworks",
      "use_case_template_risks",
    ]) {
      await sql.query(`
        ALTER TABLE verifywise.${table} ENABLE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS tenant_isolation ON verifywise.${table};
        CREATE POLICY tenant_isolation ON verifywise.${table}
          USING (organization_id = current_setting('app.current_org', true)::int)
          WITH CHECK (organization_id = current_setting('app.current_org', true)::int);
      `);
    }

    await sql.query(`
      ALTER TABLE verifywise.projects
        ADD COLUMN IF NOT EXISTS use_case_template_id INTEGER NULL
          REFERENCES verifywise.use_case_templates(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS projects_use_case_template_id_idx
        ON verifywise.projects (use_case_template_id);
      ALTER TABLE verifywise.risks
        ADD COLUMN IF NOT EXISTS use_case_template_risk_id INTEGER NULL
          REFERENCES verifywise.use_case_template_risks(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS risks_use_case_template_risk_id_idx
        ON verifywise.risks (use_case_template_risk_id);
    `);
  },

  async down(queryInterface) {
    const sql = queryInterface.sequelize;
    await sql.query(`
      ALTER TABLE verifywise.risks DROP COLUMN IF EXISTS use_case_template_risk_id;
      ALTER TABLE verifywise.projects DROP COLUMN IF EXISTS use_case_template_id;
      DROP TABLE IF EXISTS verifywise.use_case_template_risks CASCADE;
      DROP TABLE IF EXISTS verifywise.use_case_template_frameworks CASCADE;
      DROP TABLE IF EXISTS verifywise.use_case_templates CASCADE;
    `);
  },
};
