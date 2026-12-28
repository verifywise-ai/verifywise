"use strict";

/**
 * Give the approval queue's copy of an AI action the outcome of the action:
 * a Pending copy of a completed, rejected or failed action is closed with its
 * Pending steps.
 * Both are dated from the action, so approval timing figures stay true.
 *
 * Down does nothing: a copy closed here is like one closed by the decision.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `WITH closed AS (
         UPDATE verifywise.approval_requests ar
            SET status = CASE WHEN a.state = 'completed' THEN 'Approved' ELSE 'Rejected' END,
                updated_at = a.updated_at
           FROM verifywise.ai_action_approvals a
          WHERE a.approval_request_id = ar.id AND a.organization_id = ar.organization_id
            AND a.state IN ('completed', 'rejected', 'failed')
            AND ar.entity_type = 'ai_action' AND ar.status = 'Pending'
          RETURNING ar.id, ar.organization_id, ar.status, ar.updated_at
       )
       UPDATE verifywise.approval_request_steps s
          SET status = CASE WHEN closed.status = 'Approved' THEN 'Completed' ELSE 'Rejected' END,
              date_completed = closed.updated_at
         FROM closed
        WHERE s.request_id = closed.id AND s.organization_id = closed.organization_id
          AND s.status = 'Pending'`,
    );
  },

  async down() {},
};
