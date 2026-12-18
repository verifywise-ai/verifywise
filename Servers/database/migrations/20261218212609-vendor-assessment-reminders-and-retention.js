"use strict";

/**
 * Vendor assessments, review step:
 *
 * - vendor_assessments.reminders_sent: which due date reminders ('due_soon', 'due_today',
 *   'overdue') the contact already got, so each is sent once however often the daily job
 *   runs.
 * - a configuration field of the extension, retention_months: how long a closed assessment
 *   (approved, rejected or cancelled) is kept. "0" keeps it indefinitely and is the default;
 *   the daily vendor_assessment_retention job applies any other value.
 */
const KEY = "vendor-assessments";

const RETENTION_OPTIONS = [
  { value: "0", label: "Keep indefinitely" },
  { value: "12", label: "1 year" },
  { value: "24", label: "2 years" },
  { value: "36", label: "3 years" },
  { value: "60", label: "5 years" },
  { value: "84", label: "7 years" },
  { value: "120", label: "10 years" },
];

module.exports = {
  async up(queryInterface) {
    const { sequelize } = queryInterface;
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(
        `ALTER TABLE verifywise.vendor_assessments
           ADD COLUMN IF NOT EXISTS reminders_sent TEXT[] NOT NULL DEFAULT '{}';`,
        { transaction },
      );
      await sequelize.query(
        `INSERT INTO verifywise.extension_config_fields
           (extension_id, field_key, field_type, label, help_text, is_required, is_secret,
            default_value, display_order, options, created_at)
         SELECT e.id, 'retention_months', 'select', 'Keep closed assessments for',
                'Approved, rejected and cancelled assessments are deleted this long after they were closed, with their answers and evidence files. Open assessments are never deleted.',
                FALSE, FALSE, '0', 0, CAST(:options AS JSONB), NOW()
           FROM verifywise.extensions e
          WHERE e.key = :key
         ON CONFLICT (extension_id, field_key) DO NOTHING;`,
        { transaction, replacements: { key: KEY, options: JSON.stringify(RETENTION_OPTIONS) } },
      );
    });
  },

  async down(queryInterface) {
    const { sequelize } = queryInterface;
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(
        `DELETE FROM verifywise.extension_config_fields
          WHERE field_key = 'retention_months'
            AND extension_id IN (SELECT id FROM verifywise.extensions WHERE key = :key);`,
        { transaction, replacements: { key: KEY } },
      );
      await sequelize.query(
        `ALTER TABLE verifywise.vendor_assessments DROP COLUMN IF EXISTS reminders_sent;`,
        { transaction },
      );
    });
  },
};
