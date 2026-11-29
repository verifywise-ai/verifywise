"use strict";

/**
 * Creating, updating and deleting automations needed only a login; they now
 * require automation.edit, and a custom role with no row for a key is denied.
 *
 * Keep existing custom roles working the way 20261111120001 did: a role that
 * already holds any editor permission (`*.edit` allowed) or organization.admin
 * gets the key, so admin-style custom roles keep managing automations. Roles
 * with only read, contributor or other admin keys stay as they are. Built-in roles
 * get the key from code (Servers/config/rolePermissions.config.ts), not from
 * rows.
 *
 * Idempotent (ON CONFLICT DO NOTHING). down() removes nothing: rows granted
 * here cannot be told apart from rows an Admin granted later.
 */

const EDITOR_KEYS = ["automation.edit"];

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        INSERT INTO verifywise.role_permissions (organization_id, role_id, permission_key, allowed)
        SELECT DISTINCT rp.organization_id, rp.role_id, k.key, TRUE
          FROM verifywise.role_permissions rp
          JOIN verifywise.roles r ON r.id = rp.role_id AND r.organization_id = rp.organization_id
         CROSS JOIN unnest(ARRAY[:keys]::varchar[]) AS k(key)
         WHERE rp.allowed
           AND (rp.permission_key LIKE '%.edit' OR rp.permission_key = 'organization.admin')
        ON CONFLICT (organization_id, role_id, permission_key) DO NOTHING;
      `,
        { replacements: { keys: EDITOR_KEYS }, transaction },
      );
    });
  },

  async down() {},
};
