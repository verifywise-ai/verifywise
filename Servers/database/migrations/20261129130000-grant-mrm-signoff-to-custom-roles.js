"use strict";

/**
 * Model risk management writes now need a permission:
 *   - model.edit  -> every MRM change except sign-off (existing key, so
 *                    custom roles that edit models keep editing MRM)
 *   - mrm.signoff -> sign off a validation (new key; built in: Admin,
 *                    Reviewer, Editor)
 *
 * A custom role with no row for a key is denied. Grant mrm.signoff the way
 * the built-in roles hold it: to roles that hold organization.admin, an
 * editor key (*.edit) or a contributor-tier key (file.contribute,
 * fileManager.contribute, riskLinks.review). Read-only roles get nothing.
 * Built-in roles get their keys from code
 * (Servers/config/rolePermissions.config.ts).
 *
 * Idempotent (ON CONFLICT DO NOTHING). down() removes nothing: rows granted
 * here cannot be told apart from rows an Admin granted later.
 */

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `
      INSERT INTO verifywise.role_permissions (organization_id, role_id, permission_key, allowed)
      SELECT DISTINCT rp.organization_id, rp.role_id, 'mrm.signoff', TRUE
        FROM verifywise.role_permissions rp
        JOIN verifywise.roles r ON r.id = rp.role_id AND r.organization_id = rp.organization_id
       WHERE rp.allowed
         AND (
           rp.permission_key = 'organization.admin'
           OR rp.permission_key LIKE '%.edit'
           OR rp.permission_key IN ('file.contribute', 'fileManager.contribute', 'riskLinks.review')
         )
      ON CONFLICT (organization_id, role_id, permission_key) DO NOTHING;
    `,
    );
  },

  async down() {},
};
