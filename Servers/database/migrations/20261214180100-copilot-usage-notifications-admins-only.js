"use strict";

/**
 * Copilot usage: people are notified about new findings, and only Admins can open its pages.
 *
 * - copilot_usage_connections: notify_owner, and notify_user_ids (null: every Admin);
 * - copilot_usage_findings.notified_at: set once, by whichever check announces the finding.
 *   Findings from before count as announced, so the first check after this does not send them;
 * - copilot_usage_reviewers is dropped: it gave people without organization.admin access to the
 *   results. The catalog names the notifications in its place.
 *
 * down() brings the table back empty: who was on the list is not kept.
 */

const FEATURES = {
  new: {
    name: "Notifications",
    description: "You choose which Admins hear about a new finding, in the app and by email",
    displayOrder: 2,
  },
  old: {
    name: "Reviewer access",
    description: "You decide who may see prompts and employee names later",
    displayOrder: 2,
  },
};

/** Replaces the second of the three features and leaves the others. */
const setFeature = (run, feature) =>
  run(
    `UPDATE verifywise.extensions
        SET features = jsonb_set(features, '{1}', CAST(:feature AS JSONB)), updated_at = NOW()
      WHERE key = 'copilot-usage';`,
    { feature: JSON.stringify(feature) },
  );

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql, replacements) =>
        queryInterface.sequelize.query(sql, { transaction, replacements });

      await run(`
        ALTER TABLE verifywise.copilot_usage_connections
          ADD COLUMN IF NOT EXISTS notify_owner BOOLEAN NOT NULL DEFAULT true,
          ADD COLUMN IF NOT EXISTS notify_user_ids INTEGER[];
        ALTER TABLE verifywise.copilot_usage_findings
          ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;
        UPDATE verifywise.copilot_usage_findings SET notified_at = now() WHERE notified_at IS NULL;
        DROP TABLE IF EXISTS verifywise.copilot_usage_reviewers;
      `);
      await setFeature(run, FEATURES.new);
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql, replacements) =>
        queryInterface.sequelize.query(sql, { transaction, replacements });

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
        ALTER TABLE verifywise.copilot_usage_reviewers ENABLE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS tenant_isolation ON verifywise.copilot_usage_reviewers;
        CREATE POLICY tenant_isolation ON verifywise.copilot_usage_reviewers
          USING (organization_id = current_setting('app.current_org', true)::int)
          WITH CHECK (organization_id = current_setting('app.current_org', true)::int);
        ALTER TABLE verifywise.copilot_usage_findings DROP COLUMN IF EXISTS notified_at;
        ALTER TABLE verifywise.copilot_usage_connections
          DROP COLUMN IF EXISTS notify_owner,
          DROP COLUMN IF EXISTS notify_user_ids;
      `);
      await setFeature(run, FEATURES.old);
    });
  },
};
