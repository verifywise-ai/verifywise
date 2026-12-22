"use strict";

/**
 * Agent skill registry: skills, their versions, the agents that use them, and
 * their change history. Also adds the organization switch that requires a
 * second person to approve a skill (feature_settings).
 *
 * agent_skills.current_version_id is the approved version everyone sees, null
 * until the first approval. It points at agent_skill_versions, which points
 * back at agent_skills, so its foreign key is added once both tables exist. It
 * has no ON DELETE action: a version a skill points at cannot be deleted on its
 * own, while deleting the skill or its organization takes both.
 *
 * uq_agent_skill_open_version allows one version per skill that is not
 * approved. uq_agent_skill_approved_name keeps names unique per organization,
 * ignoring case, among skills that have an approved version.
 *
 * References stay inside one organization: versions, links and history point at
 * (id, organization_id) of the skill, links also at that of the agent, and a
 * current version must belong to the skill itself. agent_primitives gets the
 * unique (id, organization_id) index this needs. down() drops it, since this
 * migration is what adds it.
 *
 * User columns are ON DELETE SET NULL, so a skill outlives the people named on
 * it. All four tables take the tenant_isolation policy of the other tenant
 * tables.
 */
const TABLES = [
  "agent_skills",
  "agent_skill_versions",
  "agent_skill_links",
  "agent_skill_change_history",
];

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        CREATE TABLE IF NOT EXISTS verifywise.agent_skills (
          id SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL
            REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          name VARCHAR(255) NOT NULL CHECK (char_length(name) >= 1),
          owner_id INTEGER
            REFERENCES verifywise.users(id) ON DELETE SET NULL,
          current_version_id INTEGER,
          retired_at TIMESTAMP WITH TIME ZONE,
          retired_by INTEGER
            REFERENCES verifywise.users(id) ON DELETE SET NULL,
          created_by INTEGER
            REFERENCES verifywise.users(id) ON DELETE SET NULL,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          CONSTRAINT agent_skills_id_organization_id_key UNIQUE (id, organization_id)
        );
        CREATE INDEX IF NOT EXISTS idx_agent_skills_org
          ON verifywise.agent_skills (organization_id);
        `,
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
        CREATE TABLE IF NOT EXISTS verifywise.agent_skill_versions (
          id SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL
            REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          skill_id INTEGER NOT NULL,
          version INTEGER NOT NULL CHECK (version > 0),
          status VARCHAR(20) NOT NULL DEFAULT 'draft'
            CHECK (status IN ('draft', 'in_review', 'approved')),
          description TEXT NOT NULL CHECK (char_length(description) BETWEEN 1 AND 1024),
          content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 100000),
          source_url TEXT CHECK (char_length(source_url) <= 2000 AND source_url ~* '^https?://'),
          tools TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(tools) <= 100),
          created_by INTEGER
            REFERENCES verifywise.users(id) ON DELETE SET NULL,
          submitted_by INTEGER
            REFERENCES verifywise.users(id) ON DELETE SET NULL,
          submitted_at TIMESTAMP WITH TIME ZONE,
          decided_by INTEGER
            REFERENCES verifywise.users(id) ON DELETE SET NULL,
          decided_at TIMESTAMP WITH TIME ZONE,
          decision_note TEXT CHECK (char_length(decision_note) <= 2000),
          updated_by INTEGER
            REFERENCES verifywise.users(id) ON DELETE SET NULL,
          renamed_by INTEGER
            REFERENCES verifywise.users(id) ON DELETE SET NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          UNIQUE (skill_id, version),
          CONSTRAINT agent_skill_versions_id_skill_id_key UNIQUE (id, skill_id),
          CONSTRAINT agent_skill_versions_skill_org_fkey
            FOREIGN KEY (skill_id, organization_id)
            REFERENCES verifywise.agent_skills (id, organization_id) ON DELETE CASCADE
        );
        `,
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
        ALTER TABLE verifywise.agent_skills
          DROP CONSTRAINT IF EXISTS agent_skills_current_version_id_fkey;
        ALTER TABLE verifywise.agent_skills
          ADD CONSTRAINT agent_skills_current_version_id_fkey
          FOREIGN KEY (current_version_id, id)
          REFERENCES verifywise.agent_skill_versions (id, skill_id);
        `,
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
        CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_skill_open_version
          ON verifywise.agent_skill_versions (skill_id) WHERE status <> 'approved';
        CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_skill_approved_name
          ON verifywise.agent_skills (organization_id, lower(name))
          WHERE current_version_id IS NOT NULL;
        `,
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
        CREATE UNIQUE INDEX IF NOT EXISTS agent_primitives_id_organization_id_key
          ON verifywise.agent_primitives (id, organization_id);
        CREATE TABLE IF NOT EXISTS verifywise.agent_skill_links (
          organization_id INTEGER NOT NULL
            REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          skill_id INTEGER NOT NULL,
          agent_primitive_id INTEGER NOT NULL,
          UNIQUE (skill_id, agent_primitive_id),
          CONSTRAINT agent_skill_links_skill_org_fkey
            FOREIGN KEY (skill_id, organization_id)
            REFERENCES verifywise.agent_skills (id, organization_id) ON DELETE CASCADE,
          CONSTRAINT agent_skill_links_agent_org_fkey
            FOREIGN KEY (agent_primitive_id, organization_id)
            REFERENCES verifywise.agent_primitives (id, organization_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_agent_skill_links_org_agent
          ON verifywise.agent_skill_links (organization_id, agent_primitive_id);
        `,
        { transaction },
      );

      // Same columns and index as evidence_hub_change_history.
      await queryInterface.sequelize.query(
        `
        CREATE TABLE IF NOT EXISTS verifywise.agent_skill_change_history (
          id SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL
            REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          agent_skill_id INTEGER NOT NULL,
          field_name VARCHAR(255),
          old_value TEXT,
          new_value TEXT,
          action VARCHAR(50),
          changed_by_user_id INTEGER
            REFERENCES verifywise.users(id) ON DELETE SET NULL,
          changed_at TIMESTAMP NOT NULL DEFAULT NOW(),
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          changed_by_system BOOLEAN NOT NULL DEFAULT FALSE,
          CONSTRAINT agent_skill_change_history_skill_org_fkey
            FOREIGN KEY (agent_skill_id, organization_id)
            REFERENCES verifywise.agent_skills (id, organization_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_agent_skill_change_history_org_changed
          ON verifywise.agent_skill_change_history (organization_id, changed_at);
        `,
        { transaction },
      );

      for (const table of TABLES) {
        await queryInterface.sequelize.query(
          `
          ALTER TABLE verifywise.${table} ENABLE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS tenant_isolation ON verifywise.${table};
          CREATE POLICY tenant_isolation ON verifywise.${table}
            USING (organization_id = current_setting('app.current_org', true)::int)
            WITH CHECK (organization_id = current_setting('app.current_org', true)::int);
          `,
          { transaction },
        );
      }

      await queryInterface.sequelize.query(
        `
        ALTER TABLE verifywise.feature_settings
          ADD COLUMN IF NOT EXISTS skill_second_approver_required BOOLEAN NOT NULL DEFAULT false;
        `,
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        ALTER TABLE verifywise.feature_settings
          DROP COLUMN IF EXISTS skill_second_approver_required;
        ALTER TABLE IF EXISTS verifywise.agent_skills
          DROP CONSTRAINT IF EXISTS agent_skills_current_version_id_fkey;
        DROP TABLE IF EXISTS verifywise.agent_skill_change_history;
        DROP TABLE IF EXISTS verifywise.agent_skill_links;
        DROP INDEX IF EXISTS verifywise.agent_primitives_id_organization_id_key;
        DROP TABLE IF EXISTS verifywise.agent_skill_versions;
        DROP TABLE IF EXISTS verifywise.agent_skills;
        `,
        { transaction },
      );
    });
  },
};
