"use strict";

/**
 * Evidence suggestions for a use case's framework requirements.
 *
 * When a framework is added to a use case, a background job compares the use
 * case's files that already have an AI analysis with the framework's
 * requirements and stores the matches here. A person accepts or dismisses each
 * one; accepting links the file to the requirement in file_entity_links and
 * never changes the requirement's status.
 *
 * framework_evidence_suggestions holds one row per file and requirement:
 * - framework_type / entity_type / impl_id are the file_entity_links tuple the
 *   accept writes (impl_id = the use case's row: subcontrols_eu for EU AI Act,
 *   the l2/l3 impl table for a bundled framework). impl_id has no foreign key
 *   because the table it points at depends on the framework; the read queries
 *   join the impl table, so a row whose requirement is gone is never served.
 * - struct_id is the requirement's template row, kept for the record.
 * - private_to_user_id is set when the match came from a private analysis:
 *   only that user sees the suggestion. It goes with the user.
 * - The unique key keeps a dismissed suggestion from coming back on a re-run.
 *
 * framework_evidence_suggestion_runs holds the last run per use case and
 * framework, for the status banner. run_token names the job that owns the
 * running row: only that job may finish it. updated_at is the job's
 * heartbeat, refreshed per file, and a running row whose heartbeat is old is
 * treated as abandoned.
 *
 * pending_mode (with pending_user_id and pending_role) holds an "Analyze and
 * match" asked for while a match run was active; the job starts it when it
 * finishes.
 *
 * framework_evidence_analysis_attempts records a file the batch analysis
 * could not analyze: no_text (skipped until the analyzer version changes)
 * or failed (retried after 24 hours). A successful analysis removes the row.
 *
 * framework_evidence_matched_files records, per use case, framework and
 * file, which analysis (id and analyzed_at) was matched against which
 * requirements (a hash of them), so an unchanged file is not matched again.
 * failed_at is set when that match failed: the file is retried after 24
 * hours, or sooner when its analysis or the requirements change.
 *
 * Both tables take the tenant_isolation policy of the other tenant tables.
 */

module.exports = {
  async up(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const statements = [
        `CREATE TABLE IF NOT EXISTS verifywise.framework_evidence_suggestions (
          id                  SERIAL PRIMARY KEY,
          organization_id     INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          project_id          INTEGER NOT NULL REFERENCES verifywise.projects(id) ON DELETE CASCADE,
          framework_id        INTEGER NOT NULL REFERENCES verifywise.frameworks(id) ON DELETE CASCADE,
          framework_type      VARCHAR(50) NOT NULL,
          entity_type         VARCHAR(50) NOT NULL,
          impl_id             INTEGER NOT NULL,
          struct_id           INTEGER NOT NULL,
          file_id             INTEGER NOT NULL REFERENCES verifywise.files(id) ON DELETE CASCADE,
          match_score         SMALLINT NOT NULL CHECK (match_score BETWEEN 0 AND 100),
          rationale           TEXT,
          matched_areas       JSONB NOT NULL DEFAULT '[]',
          status              VARCHAR(20) NOT NULL DEFAULT 'suggested'
                                CHECK (status IN ('suggested', 'accepted', 'dismissed')),
          private_to_user_id  INTEGER REFERENCES verifywise.users(id) ON DELETE CASCADE,
          created_by_user_id  INTEGER REFERENCES verifywise.users(id) ON DELETE SET NULL,
          decided_by_user_id  INTEGER REFERENCES verifywise.users(id) ON DELETE SET NULL,
          decided_at          TIMESTAMPTZ,
          created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT framework_evidence_suggestions_unique
            UNIQUE (organization_id, file_id, framework_type, entity_type, impl_id)
        );`,
        `CREATE INDEX IF NOT EXISTS framework_evidence_suggestions_scope_idx
           ON verifywise.framework_evidence_suggestions
              (organization_id, project_id, framework_id, status);`,
        `ALTER TABLE verifywise.framework_evidence_suggestions ENABLE ROW LEVEL SECURITY;`,
        `DROP POLICY IF EXISTS tenant_isolation ON verifywise.framework_evidence_suggestions;`,
        `CREATE POLICY tenant_isolation ON verifywise.framework_evidence_suggestions
           USING (organization_id = current_setting('app.current_org', true)::int)
           WITH CHECK (organization_id = current_setting('app.current_org', true)::int);`,

        `CREATE TABLE IF NOT EXISTS verifywise.framework_evidence_suggestion_runs (
          id                   SERIAL PRIMARY KEY,
          organization_id      INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          project_id           INTEGER NOT NULL REFERENCES verifywise.projects(id) ON DELETE CASCADE,
          framework_id         INTEGER NOT NULL REFERENCES verifywise.frameworks(id) ON DELETE CASCADE,
          status               VARCHAR(20) NOT NULL
                                 CHECK (status IN ('running', 'done', 'failed', 'no_llm_key')),
          mode                 VARCHAR(20) NOT NULL DEFAULT 'match'
                                 CHECK (mode IN ('match', 'analyze_and_match')),
          requested_by_user_id INTEGER REFERENCES verifywise.users(id) ON DELETE SET NULL,
          files_analyzed       INTEGER NOT NULL DEFAULT 0,
          files_checked        INTEGER NOT NULL DEFAULT 0,
          suggestions_created  INTEGER NOT NULL DEFAULT 0,
          run_token            UUID NOT NULL,
          pending_mode         VARCHAR(20) CHECK (pending_mode IN ('analyze_and_match')),
          pending_user_id      INTEGER REFERENCES verifywise.users(id) ON DELETE SET NULL,
          pending_role         VARCHAR(50),
          started_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          finished_at          TIMESTAMPTZ,
          CONSTRAINT framework_evidence_suggestion_runs_unique
            UNIQUE (organization_id, project_id, framework_id)
        );`,
        // Columns added after this migration's first version: added here too,
        // so a database that ran an earlier version converges.
        `ALTER TABLE verifywise.framework_evidence_suggestion_runs
           ADD COLUMN IF NOT EXISTS run_token UUID;`,
        `UPDATE verifywise.framework_evidence_suggestion_runs
            SET run_token = md5(random()::text || id::text)::uuid
          WHERE run_token IS NULL;`,
        `ALTER TABLE verifywise.framework_evidence_suggestion_runs
           ALTER COLUMN run_token SET NOT NULL;`,
        `ALTER TABLE verifywise.framework_evidence_suggestion_runs
           ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           ADD COLUMN IF NOT EXISTS pending_mode VARCHAR(20)
             CHECK (pending_mode IN ('analyze_and_match')),
           ADD COLUMN IF NOT EXISTS pending_user_id INTEGER
             REFERENCES verifywise.users(id) ON DELETE SET NULL,
           ADD COLUMN IF NOT EXISTS pending_role VARCHAR(50);`,
        `ALTER TABLE verifywise.framework_evidence_suggestion_runs ENABLE ROW LEVEL SECURITY;`,
        `DROP POLICY IF EXISTS tenant_isolation ON verifywise.framework_evidence_suggestion_runs;`,
        `CREATE POLICY tenant_isolation ON verifywise.framework_evidence_suggestion_runs
           USING (organization_id = current_setting('app.current_org', true)::int)
           WITH CHECK (organization_id = current_setting('app.current_org', true)::int);`,
        `CREATE TABLE IF NOT EXISTS verifywise.framework_evidence_analysis_attempts (
          id               SERIAL PRIMARY KEY,
          organization_id  INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          file_id          INTEGER NOT NULL REFERENCES verifywise.files(id) ON DELETE CASCADE,
          outcome          VARCHAR(20) NOT NULL CHECK (outcome IN ('no_text', 'failed')),
          analyzer_version VARCHAR(50) NOT NULL,
          attempted_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT framework_evidence_analysis_attempts_unique UNIQUE (organization_id, file_id)
        );`,
        `ALTER TABLE verifywise.framework_evidence_analysis_attempts ENABLE ROW LEVEL SECURITY;`,
        `DROP POLICY IF EXISTS tenant_isolation ON verifywise.framework_evidence_analysis_attempts;`,
        `CREATE POLICY tenant_isolation ON verifywise.framework_evidence_analysis_attempts
           USING (organization_id = current_setting('app.current_org', true)::int)
           WITH CHECK (organization_id = current_setting('app.current_org', true)::int);`,
        `CREATE TABLE IF NOT EXISTS verifywise.framework_evidence_matched_files (
          id                SERIAL PRIMARY KEY,
          organization_id   INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          project_id        INTEGER NOT NULL REFERENCES verifywise.projects(id) ON DELETE CASCADE,
          framework_id      INTEGER NOT NULL REFERENCES verifywise.frameworks(id) ON DELETE CASCADE,
          file_id           INTEGER NOT NULL REFERENCES verifywise.files(id) ON DELETE CASCADE,
          analysis_id       INTEGER NOT NULL,
          analysis_at       TIMESTAMPTZ,
          requirements_hash VARCHAR(64) NOT NULL,
          matched_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          failed_at         TIMESTAMPTZ,
          CONSTRAINT framework_evidence_matched_files_unique
            UNIQUE (organization_id, project_id, framework_id, file_id)
        );`,
        `ALTER TABLE verifywise.framework_evidence_matched_files
           ADD COLUMN IF NOT EXISTS failed_at TIMESTAMPTZ;`,
        `ALTER TABLE verifywise.framework_evidence_matched_files ENABLE ROW LEVEL SECURITY;`,
        `DROP POLICY IF EXISTS tenant_isolation ON verifywise.framework_evidence_matched_files;`,
        `CREATE POLICY tenant_isolation ON verifywise.framework_evidence_matched_files
           USING (organization_id = current_setting('app.current_org', true)::int)
           WITH CHECK (organization_id = current_setting('app.current_org', true)::int);`,
      ];
      for (const statement of statements) {
        await queryInterface.sequelize.query(statement, { transaction });
      }
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      "DROP TABLE IF EXISTS verifywise.framework_evidence_matched_files;",
    );
    await queryInterface.sequelize.query(
      "DROP TABLE IF EXISTS verifywise.framework_evidence_analysis_attempts;",
    );
    await queryInterface.sequelize.query(
      "DROP TABLE IF EXISTS verifywise.framework_evidence_suggestion_runs;",
    );
    await queryInterface.sequelize.query(
      "DROP TABLE IF EXISTS verifywise.framework_evidence_suggestions;",
    );
  },
};
