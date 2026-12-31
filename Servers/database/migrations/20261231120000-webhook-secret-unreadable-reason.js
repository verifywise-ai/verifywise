"use strict";

/**
 * Outbound webhooks: `secret_unreadable` joins the error reasons of endpoints
 * and attempts. A delivery fails with it when the stored secret or header value
 * cannot be decrypted, for example after ENCRYPTION_KEY changed.
 *
 * Down clears the reason where it was recorded, which the old checks refuse.
 */

const BEFORE = [
  "timeout",
  "connection",
  "dns",
  "tls",
  "redirect",
  "blocked_address",
  "http_status",
];
const AFTER = [...BEFORE, "secret_unreadable"];

const COLUMNS = [
  { table: "webhook_endpoints", column: "last_error_reason" },
  { table: "webhook_attempts", column: "error_reason" },
];

const list = (values) => values.map((value) => `'${value}'`).join(", ");

const replaceCheck = ({ table, column }, reasons) => `
  ALTER TABLE verifywise.${table}
    DROP CONSTRAINT IF EXISTS ${table}_${column}_check;
  ALTER TABLE verifywise.${table}
    ADD CONSTRAINT ${table}_${column}_check CHECK (${column} IN (${list(reasons)}));
`;

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const target of COLUMNS) {
        await queryInterface.sequelize.query(replaceCheck(target, AFTER), { transaction });
      }
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const target of COLUMNS) {
        const { table, column } = target;
        await queryInterface.sequelize.query(
          `UPDATE verifywise.${table} SET ${column} = NULL WHERE ${column} = 'secret_unreadable';`,
          { transaction },
        );
        await queryInterface.sequelize.query(replaceCheck(target, BEFORE), { transaction });
      }
    });
  },
};
