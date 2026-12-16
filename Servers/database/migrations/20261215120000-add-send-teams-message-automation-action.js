"use strict";

/**
 * Adds the "Send Teams message" automation action and offers it on every
 * trigger except scheduled_report, whose point is the report files attached
 * to its email (a Teams message cannot carry them).
 *
 * The action posts to a Teams Workflows webhook URL set on the action; the
 * URL is stored encrypted (Servers/utils/automation/teamsActionParams.utils.ts).
 */

const ACTION_KEY = "send_teams_message";

module.exports = {
  async up(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.sequelize.query(
        `INSERT INTO verifywise.automation_actions (key, label, description, default_params)
         VALUES (:key, 'Send Teams message', 'Posts a message to a Microsoft Teams channel through a Workflows webhook.',
                 '{"webhook_url": "", "subject": "Notification", "body": "This is an automated notification."}'::jsonb)
         ON CONFLICT (key) DO NOTHING;`,
        { transaction, replacements: { key: ACTION_KEY } },
      );
      await queryInterface.sequelize.query(
        `INSERT INTO verifywise.automation_triggers_actions (trigger_id, action_id)
           SELECT t.id, a.id
             FROM verifywise.automation_triggers t, verifywise.automation_actions a
            WHERE a.key = :key AND t.key <> 'scheduled_report'
         ON CONFLICT DO NOTHING;`,
        { transaction, replacements: { key: ACTION_KEY } },
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      // Automations' Teams actions go first: automation_actions_data points at the action type.
      await queryInterface.sequelize.query(
        `DELETE FROM verifywise.automation_actions_data
          WHERE action_type_id IN (SELECT id FROM verifywise.automation_actions WHERE key = :key);`,
        { transaction, replacements: { key: ACTION_KEY } },
      );
      await queryInterface.sequelize.query(
        `DELETE FROM verifywise.automation_actions WHERE key = :key;`,
        { transaction, replacements: { key: ACTION_KEY } },
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
