/**
 * Phase 6 — Framework Gap Remediation Workflow.
 *
 * Trigger: compliance score below threshold (scheduled daily check + ad-hoc).
 * Identifies frameworks with low readiness, surfaces the weakest controls,
 * and notifies admins to drive remediation.
 */

import { sequelize } from "../../../database/db";
import { QueryTypes } from "sequelize";
import { sendBulkInAppNotifications } from "../../inAppNotification.service";
import {
  NotificationType,
  NotificationEntityType,
} from "../../../domain.layer/interfaces/i.notification";
import { WorkflowDefinition } from "../types";

const READINESS_THRESHOLD = 70;
const MAX_WEAK_CONTROLS = 5;

/** A framework readiness row scanned by the first step. */
interface FrameworkScore {
  framework_type: string;
  avg_score: number;
}

/**
 * Get all admin users (role_id = 1) for an organization.
 */
async function getOrgAdmins(organizationId: number): Promise<Array<{ id: number }>> {
  const rows = (await sequelize.query(
    `SELECT user_id AS id FROM organization_members WHERE organization_id = :orgId AND role_id = 1`,
    {
      replacements: { orgId: organizationId },
      type: QueryTypes.SELECT,
    },
  )) as Array<{ id: number }>;
  return rows.map((r) => ({ id: Number(r.id) }));
}

// The run reports to every admin, so it reads public scores only: a private
// calculation is its author's alone.
export const frameworkGapWorkflow: WorkflowDefinition = {
  id: "framework_gap_remediation",
  name: "Framework Gap Remediation",
  triggerName: "compliance.score.below_threshold",
  agents: ["compliance", "policy"],
  steps: [
    {
      id: "scan_frameworks",
      description: `Find frameworks with readiness below ${READINESS_THRESHOLD}`,
      agent: "compliance",
      isWrite: false,
      handler: async (ctx) => {
        const rows = (await sequelize.query(
          `SELECT framework_type, avg_score::int AS avg_score
             FROM framework_readiness_scores
            WHERE organization_id = :orgId
              AND project_id IS NULL
              AND visibility = 'public'
              AND avg_score < :threshold
            ORDER BY avg_score ASC`,
          {
            replacements: {
              orgId: ctx.organizationId,
              threshold: READINESS_THRESHOLD,
            },
            type: QueryTypes.SELECT,
          },
        )) as FrameworkScore[];
        return { type: "ok", output: rows };
      },
    },
    {
      id: "check_any_low",
      description: "End the run if no framework is below threshold",
      agent: "compliance",
      isWrite: false,
      handler: async (ctx) => {
        const frameworks = ctx.results.scan_frameworks as FrameworkScore[] | undefined;
        if (!frameworks || frameworks.length === 0) {
          // Branch, not skip: `skip` marks the step and advances to the next
          // one, so this short-circuit never short-circuited. The run walked on
          // to notify_admins, which read an empty scan result and sent every
          // admin "Frameworks below 70%: ." — daily, per org, from the 07:00
          // scheduler, most visibly to a brand-new org with no readiness rows
          // at all. Branching to the terminal no-op is the only way a
          // definition can end a run early.
          return { type: "branch", gotoStepId: "no_gaps" };
        }
        return { type: "ok", output: { lowFrameworks: frameworks.length } };
      },
    },
    {
      id: "fetch_weakest_controls",
      description: `Identify the ${MAX_WEAK_CONTROLS} lowest-scoring controls`,
      agent: "compliance",
      isWrite: false,
      handler: async (ctx) => {
        const rows = await sequelize.query(
          `SELECT framework_type,
                  control_id,
                  overall_score::int AS score,
                  readiness_level    AS level
             FROM control_readiness_scores
            WHERE organization_id = :orgId
              AND project_id IS NULL
              AND visibility = 'public'
            ORDER BY overall_score ASC
            LIMIT :limit`,
          {
            replacements: {
              orgId: ctx.organizationId,
              limit: MAX_WEAK_CONTROLS,
            },
            type: QueryTypes.SELECT,
          },
        );
        return { type: "ok", output: rows };
      },
    },
    {
      id: "notify_admins",
      description: "Notify admins with the gap report",
      agent: "compliance",
      isWrite: false,
      handler: async (ctx) => {
        const frameworks = ctx.results.scan_frameworks as FrameworkScore[] | undefined;
        // Belt and braces with the branch above: this step must never be the
        // thing that decides an empty gap list is worth an org-wide broadcast.
        if (!frameworks || frameworks.length === 0) {
          return { type: "skip", reason: "No framework below threshold" };
        }
        const admins = await getOrgAdmins(ctx.organizationId);
        if (admins.length === 0) {
          return { type: "skip", reason: "No admins in organization" };
        }
        const summary = frameworks.map((f) => `${f.framework_type}: ${f.avg_score}%`).join(", ");
        await sendBulkInAppNotifications(ctx.organizationId, {
          user_ids: admins.map((a) => a.id),
          type: NotificationType.SYSTEM,
          title: "Framework gap remediation needed",
          message: `Frameworks below ${READINESS_THRESHOLD}%: ${summary}.`,
          entity_type: NotificationEntityType.ASSESSMENT,
          metadata: { workflow_run_id: ctx.workflowRunId },
        });
        return { type: "ok", output: { notified_admins: admins.length } };
      },
    },
    {
      // Terminal no-op. The engine has no "end the run here" result, so a
      // definition that wants to finish early branches to a last step that
      // does nothing. Must stay last.
      id: "no_gaps",
      description: "No framework is below threshold — nothing to remediate",
      agent: "compliance",
      isWrite: false,
      handler: async () => ({ type: "ok", output: { gaps: 0 } }),
    },
  ],
};
