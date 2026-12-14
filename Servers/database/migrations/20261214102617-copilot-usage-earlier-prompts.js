"use strict";

/**
 * Copilot usage: prompts from before checking began.
 *
 * - copilot_usage_connections.earlier_days: 0 (none, the default), 7 or 30 days before a
 *   person's coverage that are checked too;
 * - copilot_usage_people.earlier_before: the progress, from the newest prompt to the oldest.
 *   Everything from here up to covered_since is done. NULL: this person has no earlier time,
 *   because they were in a team before and came back;
 * - copilot_usage_people.earlier_from: never read before this, whatever the setting says. NULL:
 *   no such limit;
 * - copilot_usage_people.earlier_handled: hashes of the few prompts before earlier_before that
 *   are done all the same;
 * - copilot_usage_occurrences.kept_from: where the retention of a flagged earlier prompt begins.
 *   NULL: with the prompt itself;
 * - copilot_usage_former_people: the keyed hash of each person the cleanup deleted, and nothing
 *   else of them, so that somebody who comes back is not taken for new.
 *
 * Somebody covered without a break since their row was made gets their earlier time. A return
 * shows in a covered_since after created_at. The five minutes are for the two clocks the dates
 * come from; leaving and returning takes two checks, so it takes longer.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

      await run(`
        ALTER TABLE verifywise.copilot_usage_connections
          ADD COLUMN IF NOT EXISTS earlier_days SMALLINT NOT NULL DEFAULT 0
            CONSTRAINT copilot_usage_connections_earlier_days_chk CHECK (earlier_days IN (0, 7, 30));
      `);
      await run(`
        ALTER TABLE verifywise.copilot_usage_people
          ADD COLUMN IF NOT EXISTS earlier_before TIMESTAMPTZ NULL,
          ADD COLUMN IF NOT EXISTS earlier_from TIMESTAMPTZ NULL,
          ADD COLUMN IF NOT EXISTS earlier_handled JSONB NOT NULL DEFAULT '[]';
      `);
      await run(`
        UPDATE verifywise.copilot_usage_people
           SET earlier_before = covered_since
         WHERE covered_since <= created_at + interval '5 minutes';
      `);
      // As readEarlierFloor in people.service.ts does for somebody new: checks from before the
      // extension was last turned on or Microsoft 365 last connected may have read more.
      await run(`
        UPDATE verifywise.copilot_usage_people p
           SET earlier_from = (
             SELECT date_trunc('milliseconds', max(m.at)) + interval '1 millisecond'
               FROM (SELECT ee.enabled_at::timestamptz AS at
                       FROM verifywise.extension_enablements ee
                       JOIN verifywise.extensions e ON e.id = ee.extension_id
                      WHERE ee.organization_id = p.organization_id AND e.key = 'copilot-usage'
                      UNION ALL
                     SELECT c.connected_at FROM verifywise.copilot_usage_connections c
                      WHERE c.organization_id = p.organization_id) m
              WHERE m.at <= p.covered_since
                AND EXISTS (SELECT 1 FROM verifywise.copilot_usage_daily_stats s
                             WHERE s.organization_id = p.organization_id AND s.created_at < m.at))
         WHERE earlier_before IS NOT NULL;
      `);
      await run(`
        ALTER TABLE verifywise.copilot_usage_occurrences
          ADD COLUMN IF NOT EXISTS kept_from TIMESTAMPTZ NULL;
      `);
      await run(`
        CREATE TABLE IF NOT EXISTS verifywise.copilot_usage_former_people (
          id              SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          person_hash     CHAR(64) NOT NULL,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT copilot_usage_former_people_org_hash_unique UNIQUE (organization_id, person_hash)
        );
        ALTER TABLE verifywise.copilot_usage_former_people ENABLE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS tenant_isolation ON verifywise.copilot_usage_former_people;
        CREATE POLICY tenant_isolation ON verifywise.copilot_usage_former_people
          USING (organization_id = current_setting('app.current_org', true)::int)
          WITH CHECK (organization_id = current_setting('app.current_org', true)::int);
      `);
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

      await run(`DROP TABLE IF EXISTS verifywise.copilot_usage_former_people;`);
      await run(`
        ALTER TABLE IF EXISTS verifywise.copilot_usage_occurrences
          DROP COLUMN IF EXISTS kept_from;
      `);
      await run(`
        ALTER TABLE IF EXISTS verifywise.copilot_usage_people
          DROP COLUMN IF EXISTS earlier_handled,
          DROP COLUMN IF EXISTS earlier_from,
          DROP COLUMN IF EXISTS earlier_before;
      `);
      await run(`
        ALTER TABLE IF EXISTS verifywise.copilot_usage_connections
          DROP COLUMN IF EXISTS earlier_days;
      `);
    });
  },
};
