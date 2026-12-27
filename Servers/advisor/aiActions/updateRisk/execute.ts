/**
 * Post-approval executor for `agent_update_risk`.
 *
 * Delegates to `updateRiskByIdQuery` which only touches fields that are
 * present (defined + truthy, per its internal filter) in the payload.
 * That's exactly the partial-update semantics we want — callers send
 * only the fields they're changing.
 *
 * Two nuances over create:
 *   - The derived levels must be RE-computed when their inputs change. We
 *     load the current row inside the approve transaction and let
 *     `computeRiskLevelUpdates` merge the new values with the stored ones.
 *   - ISO date strings need to be converted to `Date` objects before
 *     hitting Sequelize, same as in the create executor.
 *   - Approver and approval status go through `resolveRiskApproval`, the
 *     same rule as a REST save, with the requester as the caller: only the
 *     approver or an Admin decides, and a new approver resets to Pending and
 *     is notified after commit. A refused decision throws, which rolls the
 *     approval back and shows the message to whoever approved the action.
 */

import {
  updateRiskByIdQuery,
  getRiskByIdQuery,
  lockRiskApprovalQuery,
} from "../../../utils/risk.utils";
import { riskViewerForUserQuery } from "../../../utils/riskVisibility.utils";
import { computeRiskLevelUpdates, normalizeCurrentRiskLevel } from "../../../utils/riskLevel.utils";
import { recordUpdateChanges, writtenValues } from "../../../utils/changeHistory.base.utils";
import { callerCanDecideAnyRisk, resolveRiskApproval } from "../../../utils/riskApproval.utils";
import { notifyNewRiskApprover } from "../../../services/riskApproverNotification.service";
import logger from "../../../utils/logger/fileLogger";
import type { AiActionExecuteContext, AiActionExecuteResult } from "../types";
import type { AgentUpdateRiskInput } from "./schema";

export async function executeUpdateRisk(
  ctx: AiActionExecuteContext<AgentUpdateRiskInput>,
): Promise<AiActionExecuteResult> {
  const input = ctx.inputParams;

  // Load current row so we can merge the level inputs for the
  // risk-level recompute and so the mutation fails fast if the row
  // disappeared between file-time and approve-time.
  // A risk the requester cannot see is a missing one to them.
  const viewer = await riskViewerForUserQuery(ctx.requesterId, ctx.organizationId);
  const current = await getRiskByIdQuery(input.risk_id, ctx.organizationId, viewer);

  if (!current) {
    throw new Error(`Risk #${input.risk_id} no longer exists — cannot apply update.`);
  }

  // Build the partial payload for updateRiskByIdQuery. Only set fields
  // the LLM asked to change, plus the recomputed risk_level if we
  // decided to touch it above.
  const partial: Record<string, unknown> = {};

  if (input.risk_name !== undefined) partial.risk_name = input.risk_name;
  if (input.risk_description !== undefined) partial.risk_description = input.risk_description;
  if (input.ai_lifecycle_phase !== undefined) partial.ai_lifecycle_phase = input.ai_lifecycle_phase;
  if (input.risk_category !== undefined) partial.risk_category = input.risk_category;
  if (input.impact !== undefined) partial.impact = input.impact;
  if (input.severity !== undefined) partial.severity = input.severity;
  if (input.likelihood !== undefined) partial.likelihood = input.likelihood;
  if (input.review_notes !== undefined) partial.review_notes = input.review_notes;
  if (input.risk_owner !== undefined) partial.risk_owner = input.risk_owner;
  if (input.mitigation_status !== undefined) partial.mitigation_status = input.mitigation_status;
  if (input.mitigation_plan !== undefined) partial.mitigation_plan = input.mitigation_plan;
  if (input.current_risk_level !== undefined)
    partial.current_risk_level = normalizeCurrentRiskLevel(input.current_risk_level);
  if (input.implementation_strategy !== undefined)
    partial.implementation_strategy = input.implementation_strategy;
  if (input.deadline !== undefined) partial.deadline = new Date(input.deadline);
  let approverChangedTo: number | null = null;
  // The row the change history is compared with.
  let before: Record<string, unknown> = { ...current };
  if (input.approver !== undefined || input.approval_status !== undefined) {
    // Resolve against the row as locked in this transaction, not the read
    // above, so a concurrent approval change is not overwritten.
    const stored =
      (await lockRiskApprovalQuery(input.risk_id, ctx.organizationId, ctx.transaction)) ?? current;
    // A concurrent approval change is not this action's, so it is not recorded as one.
    before = {
      ...before,
      risk_approval: stored.risk_approval,
      approval_status: stored.approval_status,
    };
    const approval = resolveRiskApproval({
      existing: {
        risk_approval: stored.risk_approval ?? null,
        approval_status: stored.approval_status ?? null,
      },
      submitted: { risk_approval: input.approver, approval_status: input.approval_status },
      callerId: ctx.requesterId,
      callerIsAdmin: await callerCanDecideAnyRisk(ctx.organizationId, viewer.role),
    });
    partial.risk_approval = approval.risk_approval;
    partial.approval_status = approval.approval_status;
    approverChangedTo = approval.approverChangedTo;
  }
  if (input.date_of_assessment !== undefined)
    partial.date_of_assessment = new Date(input.date_of_assessment);

  // Same rule as updateRiskService: recompute a level only when one of its
  // inputs is sent, from sent-else-stored values; never default a missing one.
  Object.assign(partial, computeRiskLevelUpdates(input, current));

  // Projects / frameworks go through the same partial as separate keys.
  // `updateRiskByIdQuery` handles them via its own junction-table logic.
  if (input.project_ids !== undefined) {
    (partial as { projects?: number[] }).projects = input.project_ids;
  }
  if (input.framework_ids !== undefined) {
    (partial as { frameworks?: number[] }).frameworks = input.framework_ids;
  }

  const updated = await updateRiskByIdQuery(
    input.risk_id,
    partial,
    ctx.organizationId,
    ctx.transaction,
    { viewer },
  );

  if (!updated || updated.id == null) {
    throw new Error(
      `updateRiskByIdQuery returned no row for risk #${input.risk_id} — refusing to record an empty execution result.`,
    );
  }

  await recordUpdateChanges(
    "risk",
    input.risk_id,
    before,
    writtenValues(updated, partial),
    ctx.requesterId,
    ctx.organizationId,
    ctx.transaction,
  );

  // Tell a newly named approver once the update is committed.
  if (approverChangedTo !== null) {
    ctx.transaction.afterCommit(() => {
      void notifyNewRiskApprover(ctx.organizationId, ctx.requesterId, updated).catch((err) =>
        logger.error("Failed to send risk approver notification:", err),
      );
    });
  }

  return { entityId: updated.id };
}
