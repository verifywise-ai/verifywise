"use strict";

/**
 * One risk portfolio snapshot per day: one row for the organization
 * (project_id NULL) and one per use case. The daily upsert needs these indexes.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      // Keep the newest of any duplicates.
      await queryInterface.sequelize.query(
        `DELETE FROM verifywise.risk_portfolio_snapshots a
          USING verifywise.risk_portfolio_snapshots b
          WHERE a.organization_id = b.organization_id
            AND a.project_id IS NOT DISTINCT FROM b.project_id
            AND a.snapshot_date = b.snapshot_date
            AND (a.created_at, a.id) < (b.created_at, b.id);`,
        { transaction },
      );
      await queryInterface.sequelize.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS uq_risk_portfolio_snapshots_org_day
           ON verifywise.risk_portfolio_snapshots (organization_id, snapshot_date)
           WHERE project_id IS NULL;`,
        { transaction },
      );
      await queryInterface.sequelize.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS uq_risk_portfolio_snapshots_project_day
           ON verifywise.risk_portfolio_snapshots (organization_id, project_id, snapshot_date)
           WHERE project_id IS NOT NULL;`,
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      `DROP INDEX IF EXISTS verifywise.uq_risk_portfolio_snapshots_org_day;
       DROP INDEX IF EXISTS verifywise.uq_risk_portfolio_snapshots_project_day;`,
    );
  },
};
