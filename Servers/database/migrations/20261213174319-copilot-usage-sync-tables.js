"use strict";

/**
 * Copilot usage extension, part 3 (sync, findings, statistics).
 *
 * - catalog row `copilot-usage`: the texts now say that prompts are read, checked and never
 *   stored (down() restores the part 1 texts);
 * - copilot_usage_people: who is read, by keyed hash, with the watermark of what was handled;
 * - copilot_usage_processed: the keyed hashes of handled prompts, so none is counted twice;
 * - copilot_usage_findings: one open finding per purpose and team, with a copy of both names;
 * - copilot_usage_occurrences: one flagged prompt, with its encrypted interaction id and no text;
 * - copilot_usage_daily_stats: counts per UTC day and team, without any person;
 * - copilot_usage_approved_daily: prompts per approval, team and day, to show approved use;
 * - copilot_usage_teams: member_count (null: never read) and not_found;
 * - data_retention_runs accepts the record type copilot_usage_occurrences.
 *
 * Every table has organization_id (ON DELETE CASCADE) and the tenant_isolation policy of the
 * other tenant tables. down() deletes the retention runs of the new record type before it puts
 * the old check back, and drops the tables.
 */

const NEW_VALUES = {
  "copilot-usage": {
    display_name: "Copilot usage",
    description:
      "Reads the prompts of the teams you choose on a schedule and checks them against your sensitive uses. Prompt text is never stored.",
    long_description:
      "Copilot usage connects to your Microsoft 365 tenant. On a schedule it reads the prompts of the teams you choose and checks them against your organization's sensitive uses, with the LLM key you select. Prompt text is never stored. It never changes anything in Microsoft 365.",
  },
};

const OLD_VALUES = {
  "copilot-usage": {
    display_name: "Copilot usage",
    description:
      "Connect a Microsoft 365 tenant and choose the teams to cover. Prompts are not checked yet.",
    long_description:
      "Copilot usage connects to your Microsoft 365 tenant. You choose the teams it covers and who may later see prompts and employee names. This version does not read prompts yet, and it never changes anything in Microsoft 365.",
  },
};

const FEATURES = {
  new: [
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
      name: "Prompts checked on a schedule",
      description: "Prompt text is read to check it and never stored",
      displayOrder: 3,
    },
  ],
  old: [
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
};

// Dropped in this order: the tables that refer to others come first.
const TABLES = [
  "copilot_usage_approved_daily",
  "copilot_usage_daily_stats",
  "copilot_usage_occurrences",
  "copilot_usage_findings",
  "copilot_usage_processed",
  "copilot_usage_people",
];

const RETENTION_TYPES_OLD = [
  "audit_records",
  "ai_gateway_guardrail_logs",
  "ai_gateway_spend_logs",
  "mrm_metrics",
  "shadow_ai_events",
  "shadow_ai_daily_rollups",
  "shadow_ai_alert_history",
];
const RETENTION_TYPES_NEW = [...RETENTION_TYPES_OLD, "copilot_usage_occurrences"];
// The check of 20261011150000-data-retention-tables was written inline, so PostgreSQL named it.
const RETENTION_CHECK = "data_retention_runs_record_type_check";

const inList = (values) => values.map((value) => `'${value}'`).join(", ");

async function writeCatalog(run, values, features) {
  for (const [key, row] of Object.entries(values)) {
    await run(
      `UPDATE verifywise.extensions
          SET display_name = :display_name, description = :description,
              long_description = :long_description, features = CAST(:features AS JSONB),
              updated_at = NOW()
        WHERE key = :key;`,
      { key, ...row, features: JSON.stringify(features) },
    );
  }
}

async function setRetentionCheck(run, types) {
  await run(`
    ALTER TABLE verifywise.data_retention_runs DROP CONSTRAINT IF EXISTS ${RETENTION_CHECK};
    ALTER TABLE verifywise.data_retention_runs
      ADD CONSTRAINT ${RETENTION_CHECK} CHECK (record_type IN (${inList(types)}));
  `);
}

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql, replacements) =>
        queryInterface.sequelize.query(sql, { transaction, replacements });

      await writeCatalog(run, NEW_VALUES, FEATURES.new);

      await run(`
        ALTER TABLE verifywise.copilot_usage_teams
          ADD COLUMN IF NOT EXISTS member_count INTEGER NULL,
          ADD COLUMN IF NOT EXISTS not_found BOOLEAN NOT NULL DEFAULT false;
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_people (
          id                   SERIAL PRIMARY KEY,
          organization_id      INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          person_hash          CHAR(64) NOT NULL,
          user_id_encrypted    TEXT NOT NULL,
          name_encrypted       TEXT NULL,
          email_encrypted      TEXT NULL,
          group_id             UUID NULL,
          covered_since        TIMESTAMPTZ NULL,
          watermark            TIMESTAMPTZ NULL,
          last_tried_at        TIMESTAMPTZ NULL,
          last_result          VARCHAR(20) NULL,
          created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_people_org_hash_unique UNIQUE (organization_id, person_hash),
          CONSTRAINT copilot_usage_people_result_chk CHECK (last_result IS NULL OR last_result IN
            ('read', 'no_activity', 'not_readable', 'failed'))
        );
        CREATE INDEX IF NOT EXISTS idx_copilot_usage_people_org_group_tried
          ON verifywise.copilot_usage_people (organization_id, group_id, last_tried_at);
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_processed (
          id               SERIAL PRIMARY KEY,
          organization_id  INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          interaction_hash CHAR(64) NOT NULL,
          handled_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
          created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_processed_org_hash_unique UNIQUE (organization_id, interaction_hash)
        );
        CREATE INDEX IF NOT EXISTS idx_copilot_usage_processed_org_handled
          ON verifywise.copilot_usage_processed (organization_id, handled_at);
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_findings (
          id              SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          purpose_id      INTEGER NULL REFERENCES verifywise.copilot_usage_purposes(id) ON DELETE SET NULL,
          purpose_name    VARCHAR(120) NOT NULL,
          rule            VARCHAR(20) NOT NULL,
          group_id        UUID NOT NULL,
          team_name       VARCHAR(120) NOT NULL,
          status          VARCHAR(10) NOT NULL DEFAULT 'open',
          outcome         VARCHAR(40) NULL,
          prompt_count    INTEGER NOT NULL DEFAULT 0,
          people_count    INTEGER NOT NULL DEFAULT 0,
          first_seen_at   TIMESTAMPTZ NOT NULL,
          last_seen_at    TIMESTAMPTZ NOT NULL,
          closed_at       TIMESTAMPTZ NULL,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_findings_rule_chk CHECK (rule IN ('prohibited', 'needs_approval')),
          CONSTRAINT copilot_usage_findings_outcome_chk CHECK (outcome IS NULL OR outcome IN
            ('purpose_deleted')),
          CONSTRAINT copilot_usage_findings_closed_chk CHECK (
            (status = 'open' AND closed_at IS NULL AND outcome IS NULL)
            OR (status = 'closed' AND closed_at IS NOT NULL)),
          CONSTRAINT copilot_usage_findings_counts_chk CHECK (prompt_count >= 0 AND people_count >= 0)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS copilot_usage_findings_one_open
          ON verifywise.copilot_usage_findings (organization_id, purpose_id, group_id)
          WHERE status = 'open';
        CREATE INDEX IF NOT EXISTS idx_copilot_usage_findings_purpose
          ON verifywise.copilot_usage_findings (purpose_id);
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_occurrences (
          id                        SERIAL PRIMARY KEY,
          organization_id           INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          finding_id                INTEGER NULL REFERENCES verifywise.copilot_usage_findings(id) ON DELETE SET NULL,
          purpose_id                INTEGER NULL REFERENCES verifywise.copilot_usage_purposes(id) ON DELETE SET NULL,
          purpose_name              VARCHAR(120) NOT NULL,
          rule                      VARCHAR(20) NOT NULL,
          person_id                 INTEGER NOT NULL REFERENCES verifywise.copilot_usage_people(id) ON DELETE CASCADE,
          group_id                  UUID NOT NULL,
          team_name                 VARCHAR(120) NOT NULL,
          interaction_id_encrypted  TEXT NOT NULL,
          occurred_at               TIMESTAMPTZ NOT NULL,
          app_class                 TEXT NOT NULL,
          certainty                 VARCHAR(10) NOT NULL,
          reason_code               VARCHAR(60) NOT NULL,
          created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_occurrences_rule_chk CHECK (rule IN ('prohibited', 'needs_approval')),
          CONSTRAINT copilot_usage_occurrences_certainty_chk CHECK (certainty IN ('likely', 'unclear'))
        );
        CREATE INDEX IF NOT EXISTS idx_copilot_usage_occurrences_org_time
          ON verifywise.copilot_usage_occurrences (organization_id, occurred_at);
        CREATE INDEX IF NOT EXISTS idx_copilot_usage_occurrences_finding
          ON verifywise.copilot_usage_occurrences (finding_id);
        CREATE INDEX IF NOT EXISTS idx_copilot_usage_occurrences_person
          ON verifywise.copilot_usage_occurrences (person_id);
        CREATE INDEX IF NOT EXISTS idx_copilot_usage_occurrences_purpose
          ON verifywise.copilot_usage_occurrences (purpose_id);
        CREATE INDEX IF NOT EXISTS idx_copilot_usage_occurrences_loose
          ON verifywise.copilot_usage_occurrences (organization_id, purpose_id, group_id)
          WHERE finding_id IS NULL;
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_daily_stats (
          id                   SERIAL PRIMARY KEY,
          organization_id      INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          day                  DATE NOT NULL,
          group_id             UUID NOT NULL,
          prompts_read         INTEGER NOT NULL DEFAULT 0,
          prompts_sent         INTEGER NOT NULL DEFAULT 0,
          prompts_checked      INTEGER NOT NULL DEFAULT 0,
          prompts_not_checked  INTEGER NOT NULL DEFAULT 0,
          prompts_approved     INTEGER NOT NULL DEFAULT 0,
          people_covered       INTEGER NULL,
          people_read          INTEGER NULL,
          people_not_readable  INTEGER NULL,
          apps                 JSONB NOT NULL DEFAULT '{}',
          purpose_ids          INTEGER[] NOT NULL DEFAULT '{}',
          created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_daily_stats_org_day_group_unique UNIQUE (organization_id, day, group_id),
          CONSTRAINT copilot_usage_daily_stats_counts_chk CHECK (
            prompts_read >= 0 AND prompts_sent >= 0 AND prompts_checked >= 0
            AND prompts_not_checked >= 0 AND prompts_approved >= 0
            AND (people_covered IS NULL OR people_covered >= 0)
            AND (people_read IS NULL OR people_read >= 0)
            AND (people_not_readable IS NULL OR people_not_readable >= 0))
        );
      `);

      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_approved_daily (
          id              SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          approval_id     INTEGER NOT NULL REFERENCES verifywise.copilot_usage_approvals(id) ON DELETE CASCADE,
          group_id        UUID NOT NULL,
          day             DATE NOT NULL,
          prompts         INTEGER NOT NULL DEFAULT 0,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_approved_daily_unique UNIQUE (organization_id, approval_id, group_id, day),
          CONSTRAINT copilot_usage_approved_daily_prompts_chk CHECK (prompts >= 0)
        );
        CREATE INDEX IF NOT EXISTS idx_copilot_usage_approved_daily_org_day
          ON verifywise.copilot_usage_approved_daily (organization_id, day);
      `);

      for (const table of [...TABLES].reverse()) {
        await run(`
          ALTER TABLE verifywise.${table} ENABLE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS tenant_isolation ON verifywise.${table};
          CREATE POLICY tenant_isolation ON verifywise.${table}
            USING (organization_id = current_setting('app.current_org', true)::int)
            WITH CHECK (organization_id = current_setting('app.current_org', true)::int);
        `);
      }

      await setRetentionCheck(run, RETENTION_TYPES_NEW);
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql, replacements) =>
        queryInterface.sequelize.query(sql, { transaction, replacements });

      await run(`DELETE FROM verifywise.data_retention_runs WHERE record_type = :type;`, {
        type: "copilot_usage_occurrences",
      });
      await setRetentionCheck(run, RETENTION_TYPES_OLD);

      for (const table of TABLES) {
        await run(`DROP TABLE IF EXISTS verifywise.${table};`);
      }
      await run(`
        ALTER TABLE verifywise.copilot_usage_teams
          DROP COLUMN IF EXISTS not_found,
          DROP COLUMN IF EXISTS member_count;
      `);

      await writeCatalog(run, OLD_VALUES, FEATURES.old);
    });
  },
};
