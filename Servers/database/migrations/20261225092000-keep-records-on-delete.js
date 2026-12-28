"use strict";

/**
 * Deleting a user keeps the organization's records and clears the reference;
 * deleting an organization removes its rows from the tables that had no key.
 *
 * 1. User references on organization records become ON DELETE SET NULL (some
 *    had no delete rule and blocked the delete, some cascaded and removed the
 *    record). Assignments and personal data keep their cascade.
 * 2. A trigger settles what is still waiting on the deleted user.
 * 3. organization_id gets a cascading key where it had none. NOT VALID: rows
 *    left by organizations deleted earlier stay as they are.
 */

// [table, column, delete rule before this migration]
const USER_REFERENCES = [
  ["agent_message_history", "user_id", "NO ACTION"],
  ["ai_action_approvals", "approved_by", "NO ACTION"],
  ["ai_action_approvals", "requested_by", "NO ACTION"],
  ["ai_approval_rules", "created_by", "NO ACTION"],
  ["ai_trust_index_settings", "updated_by", "NO ACTION"],
  ["ai_trust_index_tracked_apps", "tracked_by", "NO ACTION"],
  ["evidence_hub", "reviewer_id", "NO ACTION"],
  ["invitations", "invited_by", "NO ACTION"],
  ["approval_request_step_approvals", "approver_id", "CASCADE"],
  ["approval_requests", "requested_by", "CASCADE"],
  ["approval_workflows", "created_by", "CASCADE"],
  ["file_folder_mappings", "assigned_by", "CASCADE"],
  ["model_lifecycle_item_approvals", "user_id", "CASCADE"],
  ["policy_folder_mappings", "assigned_by", "CASCADE"],
  ["virtual_folders", "created_by", "CASCADE"],
];

const WAS_NOT_NULL = [
  ["approval_request_step_approvals", "approver_id"],
  ["model_lifecycle_item_approvals", "user_id"],
  ["policy_folder_mappings", "assigned_by"],
];

const ORGANIZATION_TABLES = [
  "agent_audit_log",
  "agent_discovery_sync_log",
  "agent_primitives",
  "ai_content_metadata",
  "control_readiness_scores",
  "evidence_ai_analysis",
  "framework_readiness_scores",
  "governance_scenario_activations",
  "readiness_history",
];

async function redeclare(queryInterface, table, column, onDelete, transaction) {
  await queryInterface.sequelize.query(
    `DO $$
     DECLARE fk_name text;
     BEGIN
       FOR fk_name IN
         SELECT c.conname FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
          WHERE c.contype = 'f' AND c.conrelid = 'verifywise.${table}'::regclass
            AND c.confrelid = 'verifywise.users'::regclass AND a.attname = '${column}'
       LOOP
         EXECUTE format('ALTER TABLE verifywise.${table} DROP CONSTRAINT %I', fk_name);
       END LOOP;
       ALTER TABLE verifywise.${table} ADD CONSTRAINT ${table}_${column}_fkey
         FOREIGN KEY (${column}) REFERENCES verifywise.users(id) ON DELETE ${onDelete};
     END $$;`,
    { transaction },
  );
}

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

      for (const [table, column] of WAS_NOT_NULL) {
        await run(`ALTER TABLE verifywise.${table} ALTER COLUMN ${column} DROP NOT NULL`);
      }
      for (const [table, column] of USER_REFERENCES) {
        await redeclare(queryInterface, table, column, "SET NULL", transaction);
      }

      // An undecided vote has nobody left to cast it, and a pending advisor
      // action must not run for a requester who no longer exists.
      await run(`
        CREATE OR REPLACE FUNCTION verifywise.settle_pending_work_of_deleted_user()
        RETURNS trigger AS $$
        BEGIN
          DELETE FROM verifywise.approval_request_step_approvals
           WHERE approver_id = OLD.id AND approval_result = 'Pending';
          DELETE FROM verifywise.model_lifecycle_item_approvals
           WHERE user_id = OLD.id AND status = 'pending';
          -- An AI action request runs as its requester, so it can no longer pass.
          UPDATE verifywise.approval_request_steps SET status = 'Rejected', date_completed = now()
           WHERE status = 'Pending' AND request_id IN (
             SELECT id FROM verifywise.approval_requests
              WHERE requested_by = OLD.id AND entity_type = 'ai_action' AND status = 'Pending');
          UPDATE verifywise.approval_requests SET status = 'Rejected', updated_at = now()
           WHERE requested_by = OLD.id AND entity_type = 'ai_action' AND status = 'Pending';
          UPDATE verifywise.ai_action_approvals
             SET state = 'rejected',
                 error_message = 'The account that requested this action was deleted',
                 state_history = COALESCE(state_history, '[]'::jsonb) || jsonb_build_object(
                   'state', 'rejected', 'timestamp', now(), 'actor', 'system',
                   'reason', 'requester account deleted'),
                 updated_at = now()
           WHERE requested_by = OLD.id AND state = 'pending_approval'
             -- A workflow gate does not act for its requester, and its run waits for it.
             AND tool_name <> 'workflow_gate';
          RETURN OLD;
        END;
        $$ LANGUAGE plpgsql;
      `);
      await run(`
        CREATE TRIGGER users_settle_pending_work BEFORE DELETE ON verifywise.users
        FOR EACH ROW EXECUTE FUNCTION verifywise.settle_pending_work_of_deleted_user();
      `);

      for (const table of ORGANIZATION_TABLES) {
        await run(`
          ALTER TABLE verifywise.${table}
            ADD CONSTRAINT ${table}_organization_id_fkey FOREIGN KEY (organization_id)
            REFERENCES verifywise.organizations(id) ON DELETE CASCADE NOT VALID;
        `);
      }
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

      for (const table of ORGANIZATION_TABLES) {
        await run(
          `ALTER TABLE verifywise.${table} DROP CONSTRAINT IF EXISTS ${table}_organization_id_fkey`,
        );
      }
      await run(`DROP TRIGGER IF EXISTS users_settle_pending_work ON verifywise.users`);
      await run(`DROP FUNCTION IF EXISTS verifywise.settle_pending_work_of_deleted_user()`);
      for (const [table, column, onDelete] of USER_REFERENCES) {
        await redeclare(queryInterface, table, column, onDelete, transaction);
      }
      // NOT NULL returns only where no record has lost its user since.
      for (const [table, column] of WAS_NOT_NULL) {
        await run(`
          DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM verifywise.${table} WHERE ${column} IS NULL) THEN
              ALTER TABLE verifywise.${table} ALTER COLUMN ${column} SET NOT NULL;
            END IF;
          END $$;
        `);
      }
    });
  },
};
