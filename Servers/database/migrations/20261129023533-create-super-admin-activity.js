"use strict";

/**
 * Activity log of super admin actions (services/superAdminActivity.service.ts).
 *
 * Deployment-wide, like super_admins and monitoring_config: one table for the
 * whole deployment, read only by super admins (GET /api/v1/super-admin/activity).
 * It has no organization_id column on purpose. target_organization_id names the
 * organization an action touched, for display and filtering; it is not tenancy,
 * and no organization reads these rows. See docs/technical/security/tenant-isolation.md §2.3.
 *
 * No foreign keys: a row must outlive the user who acted, the user acted on and
 * the organization it touched, so it keeps snapshots of their names instead.
 *
 * action is free text (validated in code, not by a CHECK) so a new action needs
 * one recording call and no migration.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE IF NOT EXISTS verifywise.super_admin_activity (
        id BIGSERIAL PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        actor_user_id INTEGER,
        actor_email VARCHAR(255),
        actor_name VARCHAR(255),
        action VARCHAR(64) NOT NULL,
        target_type VARCHAR(32) NOT NULL,
        target_id INTEGER,
        target_label VARCHAR(512),
        target_organization_id INTEGER,
        target_organization_name VARCHAR(255),
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        channel VARCHAR(16) NOT NULL
          CHECK (channel IN ('console', 'mcp', 'api_token'))
      );
    `);
    await queryInterface.sequelize.query(`
      CREATE INDEX IF NOT EXISTS idx_super_admin_activity_created
        ON verifywise.super_admin_activity (created_at DESC, id DESC);
    `);
    await queryInterface.sequelize.query(`
      CREATE INDEX IF NOT EXISTS idx_super_admin_activity_action_created
        ON verifywise.super_admin_activity (action, created_at DESC, id DESC);
    `);
    await queryInterface.sequelize.query(`
      CREATE INDEX IF NOT EXISTS idx_super_admin_activity_actor_created
        ON verifywise.super_admin_activity (actor_user_id, created_at DESC, id DESC);
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP TABLE IF EXISTS verifywise.super_admin_activity;");
  },
};
