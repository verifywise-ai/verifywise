"use strict";

/**
 * Turn stored risk share links off, so that a risk is public only through a
 * link created or turned on with the permission check that applies now. The
 * rows are kept, and the creator can turn a link on again.
 *
 * Down does nothing: which links to turn on is the creator's choice.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `UPDATE verifywise.share_links SET is_enabled = false, updated_at = NOW()
       WHERE resource_type = 'risk' AND is_enabled;`,
    );
  },

  async down() {},
};
