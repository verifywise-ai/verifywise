"use strict";

/**
 * Vendor assessments extension, part 1 (docs/technical/infrastructure/extensions.md).
 *
 * - catalog row `vendor-assessments` (off until an Admin enables it for their organization);
 * - vendor_questionnaire_templates: the questionnaires an organization sends, as a JSONB
 *   field schema. No versions: an assessment copies its questions when it is sent;
 * - vendor_assessments: one questionnaire sent to one contact at a vendor, with its status,
 *   decision and invitation (only hashes of the link token and of the sign-in code);
 * - vendor_assessment_responses: one row per round. The portal autosaves into the round's
 *   draft row; a submitted row is never updated;
 * - vendor_assessment_files: which evidence file belongs to which question and round.
 *
 * Every table has organization_id (ON DELETE CASCADE) and the tenant_isolation policy of the
 * other tenant tables. The two child tables reference (assessment_id, organization_id), so a
 * row can only belong to an assessment of its own organization.
 *
 * vendor_assessments.vendor_id has no ON DELETE action on purpose. Deleting a vendor that
 * has assessments must fail (assessment data is never removed by default), but RESTRICT is
 * checked at once and would also block deleting an organization, whose cascade removes the
 * vendors and the assessments in one statement. NO ACTION is checked at the end of the
 * statement, so the organization cascade passes and a vendor delete alone still fails.
 *
 * down() drops the tables and the catalog row.
 */

const EXTENSION = {
  key: "vendor-assessments",
  name: "Vendor assessments",
  display_name: "Vendor assessments",
  description:
    "Send a due diligence questionnaire to a vendor contact, who answers it and uploads evidence in a separate portal.",
  long_description:
    "Vendor assessments lets you build questionnaires and send them to a contact at a vendor. The contact signs in to a separate portal with a link and a code sent by email, answers the questions and uploads evidence. The contact never becomes a VerifyWise user. Sending needs the app address (FRONTEND_URL) and a working email provider.",
  version: "1.0.0",
  author: "VerifyWise",
  category: "security",
  icon_path: "/assets/extensions/vendor-assessments.svg",
  documentation_url: "https://docs.verifywise.com/integrations/vendor-assessments",
  support_url: "https://support.verifywise.com",
  requires_configuration: false,
  features: [
    {
      name: "Questionnaire templates",
      description: "Build your own, or start from the AI vendor due diligence questionnaire",
      displayOrder: 1,
    },
    {
      name: "Vendor portal",
      description: "The contact signs in with a link and an emailed code, with no account",
      displayOrder: 2,
    },
    {
      name: "Evidence per question",
      description: "The contact uploads files next to the answers they support",
      displayOrder: 3,
    },
  ],
  tags: ["vendors", "questionnaire", "due diligence", "third-party risk", "portal"],
};

// Children first, for down().
const TABLES = [
  "vendor_assessment_files",
  "vendor_assessment_responses",
  "vendor_assessments",
  "vendor_questionnaire_templates",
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
        CREATE TABLE IF NOT EXISTS verifywise.vendor_questionnaire_templates (
          id              SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          name            VARCHAR(255) NOT NULL,
          description     TEXT NULL,
          schema          JSONB NOT NULL,
          is_system       BOOLEAN NOT NULL DEFAULT false,
          archived_at     TIMESTAMPTZ NULL,
          created_by      INTEGER NULL REFERENCES verifywise.users(id) ON DELETE SET NULL,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT vendor_questionnaire_templates_org_name_unique UNIQUE (organization_id, name),
          CONSTRAINT vendor_questionnaire_templates_schema_chk CHECK (jsonb_typeof(schema) = 'object')
        );
        -- One system template per organization, so two first lists at once copy it once.
        CREATE UNIQUE INDEX IF NOT EXISTS vendor_questionnaire_templates_system_uniq
          ON verifywise.vendor_questionnaire_templates (organization_id) WHERE is_system;
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.vendor_assessments (
          id                      SERIAL PRIMARY KEY,
          organization_id         INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          vendor_id               INTEGER NOT NULL REFERENCES verifywise.vendors(id),
          ai_app_id               INTEGER NULL REFERENCES verifywise.ai_apps(id) ON DELETE SET NULL,
          template_id             INTEGER NULL REFERENCES verifywise.vendor_questionnaire_templates(id) ON DELETE SET NULL,
          template_name           VARCHAR(255) NOT NULL,
          questions_snapshot      JSONB NULL,
          contact_name            VARCHAR(255) NULL,
          contact_email           VARCHAR(320) NULL,
          contact_ref             UUID NOT NULL,
          status                  VARCHAR(30) NOT NULL DEFAULT 'draft',
          current_round           INTEGER NOT NULL DEFAULT 1,
          due_date                DATE NULL,
          sent_at                 TIMESTAMPTZ NULL,
          submitted_at            TIMESTAMPTZ NULL,
          decided_by              INTEGER NULL REFERENCES verifywise.users(id) ON DELETE SET NULL,
          decided_at              TIMESTAMPTZ NULL,
          decision_note           TEXT NULL,
          shared_note             TEXT NULL,
          previous_assessment_id  INTEGER NULL REFERENCES verifywise.vendor_assessments(id) ON DELETE SET NULL,
          llm_key_id              INTEGER NULL REFERENCES verifywise.llm_keys(id) ON DELETE SET NULL,
          analysis                JSONB NOT NULL DEFAULT '{"status": "off"}'::jsonb,
          token_hash              CHAR(64) NULL,
          token_expires_at        TIMESTAMPTZ NULL,
          token_revoked_at        TIMESTAMPTZ NULL,
          last_opened_at          TIMESTAMPTZ NULL,
          code_hash               CHAR(64) NULL,
          code_expires_at         TIMESTAMPTZ NULL,
          code_attempts           INTEGER NOT NULL DEFAULT 0,
          codes_sent_count        INTEGER NOT NULL DEFAULT 0,
          codes_sent_window_start TIMESTAMPTZ NULL,
          created_by              INTEGER NULL REFERENCES verifywise.users(id) ON DELETE SET NULL,
          created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT vendor_assessments_id_org_unique UNIQUE (id, organization_id),
          CONSTRAINT vendor_assessments_token_hash_unique UNIQUE (token_hash),
          CONSTRAINT vendor_assessments_status_chk CHECK (status IN
            ('draft', 'sent', 'in_progress', 'submitted', 'clarification_requested',
             'approved', 'rejected', 'cancelled')),
          CONSTRAINT vendor_assessments_round_chk CHECK (current_round >= 1),
          CONSTRAINT vendor_assessments_snapshot_chk CHECK
            (status IN ('draft', 'cancelled') OR questions_snapshot IS NOT NULL),
          CONSTRAINT vendor_assessments_analysis_chk CHECK (jsonb_typeof(analysis) = 'object')
        );
        CREATE INDEX IF NOT EXISTS idx_vendor_assessments_org_vendor_created
          ON verifywise.vendor_assessments (organization_id, vendor_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_vendor_assessments_org_status
          ON verifywise.vendor_assessments (organization_id, status);
        CREATE INDEX IF NOT EXISTS idx_vendor_assessments_template
          ON verifywise.vendor_assessments (template_id);
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.vendor_assessment_responses (
          id                       SERIAL PRIMARY KEY,
          organization_id          INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          assessment_id            INTEGER NOT NULL,
          round                    INTEGER NOT NULL,
          answers                  JSONB NOT NULL DEFAULT '{}'::jsonb,
          clarifications           JSONB NULL,
          status                   VARCHAR(10) NOT NULL DEFAULT 'draft',
          submitted_by_contact_ref UUID NULL,
          submitted_at             TIMESTAMPTZ NULL,
          answers_hash             CHAR(64) NULL,
          created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT vendor_assessment_responses_assessment_fk
            FOREIGN KEY (assessment_id, organization_id)
            REFERENCES verifywise.vendor_assessments (id, organization_id) ON DELETE CASCADE,
          CONSTRAINT vendor_assessment_responses_round_unique
            UNIQUE (organization_id, assessment_id, round),
          CONSTRAINT vendor_assessment_responses_id_org_unique UNIQUE (id, organization_id),
          CONSTRAINT vendor_assessment_responses_round_chk CHECK (round >= 1),
          CONSTRAINT vendor_assessment_responses_status_chk CHECK (status IN ('draft', 'submitted')),
          CONSTRAINT vendor_assessment_responses_submitted_chk CHECK
            (status = 'draft' OR (submitted_at IS NOT NULL AND answers_hash IS NOT NULL))
        );
        CREATE INDEX IF NOT EXISTS idx_vendor_assessment_responses_assessment
          ON verifywise.vendor_assessment_responses (assessment_id);
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.vendor_assessment_files (
          id                      SERIAL PRIMARY KEY,
          organization_id         INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          assessment_id           INTEGER NOT NULL,
          response_id             INTEGER NOT NULL,
          question_id             VARCHAR(100) NOT NULL,
          file_id                 INTEGER NOT NULL REFERENCES verifywise.files(id) ON DELETE CASCADE,
          uploaded_by_contact_ref UUID NULL,
          created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT vendor_assessment_files_assessment_fk
            FOREIGN KEY (assessment_id, organization_id)
            REFERENCES verifywise.vendor_assessments (id, organization_id) ON DELETE CASCADE,
          CONSTRAINT vendor_assessment_files_response_fk
            FOREIGN KEY (response_id, organization_id)
            REFERENCES verifywise.vendor_assessment_responses (id, organization_id) ON DELETE CASCADE,
          CONSTRAINT vendor_assessment_files_file_unique UNIQUE (file_id)
        );
        CREATE INDEX IF NOT EXISTS idx_vendor_assessment_files_assessment
          ON verifywise.vendor_assessment_files (assessment_id);
        CREATE INDEX IF NOT EXISTS idx_vendor_assessment_files_response
          ON verifywise.vendor_assessment_files (response_id);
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
      await run(`DELETE FROM verifywise.extensions WHERE key = 'vendor-assessments';`);
    });
  },
};
