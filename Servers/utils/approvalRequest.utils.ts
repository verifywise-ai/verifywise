import { QueryTypes, Transaction } from "sequelize";
import { releaseUseCaseFromReview } from "./lifecycle.utils";
import { latestApprovalStatusSql } from "./approvalState.utils";
import { buildProjectFrameworkQuery, hasFrameworkBuilder } from "./framework.utils";
import { recordUseCaseFrameworksChanged } from "./useCaseFrameworkHistory.utils";
import { sequelize } from "../database/db";
import { ApprovalRequestModel } from "../domain.layer/models/approvalWorkflow/approvalRequest.model";
import { ApprovalRequestStepModel } from "../domain.layer/models/approvalWorkflow/approvalRequestStep.model";
import { ApprovalWorkflowModel } from "../domain.layer/models/approvalWorkflow/approvalWorkflow.model";
import { ApprovalWorkflowStepModel } from "../domain.layer/models/approvalWorkflow/approvalWorkflowStep.model";
import {
  ApprovalRequestStatus,
  ApprovalStepStatus,
  ApprovalResult,
  EntityType,
  AUTO_APPROVABLE_RISK_RANKS,
} from "../domain.layer/enums/approval-workflow.enum";
import {
  ForbiddenException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";
import { logStructured } from "./logger/fileLogger";
import { withLegacyHighRiskRole } from "./highRiskRoles.utils";
import { executeAiAction } from "../advisor/aiActions";
import { applyPolicyApprovalDecision } from "./policyApprovalDecision.utils";
import { roleHasPermission } from "./rolePermissions.utils";
import { resolveConfirmation } from "../advisor/confirmation/confirmationStore";
import { logStateHistory } from "../services/aiAuditTrail.service";
import { captureApprovalEvent } from "../services/webhooks/captureWebhookEvents";
import type { StateHistoryEntry } from "../advisor/approval/types";

/**
 * Notification info to be sent after transaction commits
 */
export interface NotificationInfo {
  type: "step_approvers" | "requester_approved" | "requester_rejected";
  organizationId: number;
  requestId: number;
  requesterId?: number;
  requestName: string;
  stepNumber?: number;
  // Additional fields for step completion notifications to requester
  completedStep?: number;
  totalSteps?: number;
  /** The request's entity, so a notification can link to it (e.g. a policy). */
  entityType?: string | null;
  entityId?: number | null;
}

/**
 * Create approval request
 */
export const createApprovalRequestQuery = async (
  requestData: {
    request_name: string;
    workflow_id: number;
    entity_id?: number;
    entity_type?: string;
    entity_data?: any;
    status: string;
    requested_by: number;
  },
  workflowSteps: ApprovalWorkflowStepModel[],
  organizationId: number,
  transaction: Transaction,
): Promise<ApprovalRequestModel> => {
  // Create request
  const [request] = await sequelize.query(
    `INSERT INTO approval_requests
     (organization_id, request_name, workflow_id, entity_id, entity_type, entity_data, status, requested_by, current_step, created_at, updated_at)
     VALUES (:organizationId, :request_name, :workflow_id, :entity_id, :entity_type, :entity_data, :status, :requested_by, 1, NOW(), NOW())
     RETURNING *`,
    {
      replacements: {
        organizationId,
        request_name: requestData.request_name,
        workflow_id: requestData.workflow_id,
        entity_id: requestData.entity_id || null,
        entity_type: requestData.entity_type || null,
        entity_data: requestData.entity_data ? JSON.stringify(requestData.entity_data) : null,
        status: requestData.status,
        requested_by: requestData.requested_by,
      },
      mapToModel: true,
      model: ApprovalRequestModel,
      transaction,
    },
  );

  // Create request steps from workflow steps. sla_hours / escalation_user_id
  // are snapshotted from the template so later workflow edits don't disturb
  // in-flight requests; due_at is set only for the step that is active now.
  for (const workflowStep of workflowSteps) {
    const slaHours = (workflowStep as any).sla_hours ?? null;
    const isCurrentStep = workflowStep.step_number === 1;
    const [requestStep] = await sequelize.query(
      `INSERT INTO approval_request_steps
       (organization_id, request_id, step_number, step_name, status, sla_hours, escalation_user_id, due_at, date_assigned, created_at)
       VALUES (:organizationId, :request_id, :step_number, :step_name, :status, :sla_hours, :escalation_user_id,
               CASE WHEN :is_current_step AND :sla_hours IS NOT NULL
                    THEN NOW() + make_interval(hours => :sla_hours)
                    ELSE NULL END,
               NOW(), NOW())
       RETURNING *`,
      {
        replacements: {
          organizationId,
          request_id: (request as any).id,
          step_number: workflowStep.step_number,
          step_name: workflowStep.step_name,
          status: ApprovalStepStatus.PENDING,
          sla_hours: slaHours,
          escalation_user_id: (workflowStep as any).escalation_user_id ?? null,
          is_current_step: isCurrentStep,
        },
        mapToModel: true,
        model: ApprovalRequestStepModel,
        transaction,
      },
    );

    // Create approval records for each approver
    // Get approvers from the Sequelize model properly
    const approvers = workflowStep.get ? workflowStep.get("approvers") : workflowStep.approvers;

    if (approvers && approvers.length > 0) {
      for (const approver of approvers) {
        await sequelize.query(
          `INSERT INTO approval_request_step_approvals
           (organization_id, request_step_id, approver_id, approval_result, created_at)
           VALUES (:organizationId, :request_step_id, :approver_id, :approval_result, NOW())`,
          {
            replacements: {
              organizationId,
              request_step_id: (requestStep as any).id,
              approver_id: approver.approver_id,
              approval_result: ApprovalResult.PENDING,
            },
            transaction,
          },
        );
      }
    }
  }

  await captureApprovalEvent(
    {
      outcome: "requested",
      requestId: (request as any).id,
      approvalEntityType: requestData.entity_type || null,
      approvalEntityId: requestData.entity_id || null,
      actor: { userId: requestData.requested_by, system: false },
      organizationId,
    },
    transaction,
  );

  return request as ApprovalRequestModel;
};

/**
 * Decide whether a request may be auto-approved based on the workflow's
 * configured risk threshold. Fails closed: anything other than a use_case
 * whose server-side AI risk classification ranks at or below the threshold
 * (per AUTO_APPROVABLE_RISK_RANKS) is ineligible. Missing, unsupported
 * (GPAI / General Risk), or unrecognized classifications are never approved.
 */
export const evaluateAutoApproval = (
  autoApproveMaxRisk: string | null | undefined,
  entityType: string | null | undefined,
  serverRiskClassification: string | null | undefined,
): { eligible: boolean; reason: string } => {
  if (!autoApproveMaxRisk) {
    return { eligible: false, reason: "no auto-approval threshold configured" };
  }
  const thresholdRank = AUTO_APPROVABLE_RISK_RANKS[autoApproveMaxRisk];
  if (thresholdRank === undefined) {
    return {
      eligible: false,
      reason: `unsupported auto-approval threshold: ${autoApproveMaxRisk}`,
    };
  }
  if (entityType !== EntityType.USE_CASE) {
    return {
      eligible: false,
      reason: `entity type ${entityType ?? "unknown"} is not eligible for auto-approval`,
    };
  }
  if (!serverRiskClassification) {
    return { eligible: false, reason: "use case has no AI risk classification" };
  }
  const riskRank = AUTO_APPROVABLE_RISK_RANKS[serverRiskClassification];
  if (riskRank === undefined) {
    return {
      eligible: false,
      reason: `risk classification "${serverRiskClassification}" is not auto-approvable`,
    };
  }
  if (riskRank > thresholdRank) {
    return {
      eligible: false,
      reason: `risk classification "${serverRiskClassification}" is above threshold "${autoApproveMaxRisk}"`,
    };
  }
  return {
    eligible: true,
    reason: `risk classification "${serverRiskClassification}" at or below threshold "${autoApproveMaxRisk}"`,
  };
};

/**
 * Create the compliance frameworks a use case had queued while awaiting
 * approval, and move it from in review to planned. Shared by the manual final-step approval path, the risk-based
 * auto-approval path, and an edit that clears the use case's workflow (the
 * approval the frameworks waited for no longer exists).
 *
 * Do not call it in a savepoint the caller may roll back alone: attaching EU AI
 * Act (organization) registers its ledger and notification hooks on the
 * outermost transaction partway through, and those survive such a rollback.
 */
export const createPendingFrameworksForApprovedUseCase = async (
  entityId: number,
  organizationId: number,
  transaction: Transaction,
  /** Who ended the approval; null for automatic approval. */
  changedBy: number | null = null,
): Promise<void> => {
  // The approval it waited on is over, so the use case leaves review (#5187).
  await releaseUseCaseFromReview(organizationId, entityId, changedBy, transaction);

  const [projectData] = await sequelize.query(
    `SELECT id, pending_frameworks, enable_ai_data_insertion
     FROM projects
     WHERE organization_id = :organizationId AND id = :entityId`,
    {
      replacements: { organizationId, entityId },
      type: "SELECT",
      transaction,
    },
  );

  if (!projectData || !(projectData as any).pending_frameworks) {
    return;
  }

  const pendingFrameworks = (projectData as any).pending_frameworks as number[];
  const enableAiDataInsertion = (projectData as any).enable_ai_data_insertion || false;

  const added: number[] = [];

  // Create frameworks. Core and bundled frameworks are built alike, the way
  // creation without a workflow builds them.
  for (const frameworkId of pendingFrameworks) {
    // A pending id with no builder (queued before creation checked for one)
    // would be attached with nothing behind it, so it is left off instead.
    if (!hasFrameworkBuilder(frameworkId)) {
      logStructured(
        "error",
        `pending framework ${frameworkId} has no builder; not attached to use case ${entityId}`,
        "createPendingFrameworksForApprovedUseCase",
        "approvalRequest.utils.ts",
      );
      continue;
    }

    // Create project_framework record FIRST (required by framework creation functions).
    // A framework attached meanwhile (through "add framework" after a
    // rejection) was built then, so it is neither linked nor built again.
    const [inserted] = (await sequelize.query(
      `INSERT INTO projects_frameworks (organization_id, project_id, framework_id, is_demo)
       VALUES (:organizationId, :project_id, :framework_id, false)
       ON CONFLICT (project_id, framework_id) DO NOTHING
       RETURNING id`,
      {
        replacements: {
          organizationId,
          project_id: entityId,
          framework_id: frameworkId,
        },
        transaction,
      },
    )) as [{ id: number }[], number];
    if (!inserted?.length) continue;

    // Create framework-specific records
    await buildProjectFrameworkQuery(
      frameworkId,
      entityId,
      enableAiDataInsertion,
      organizationId,
      transaction,
      changedBy,
    );
    added.push(frameworkId);
  }

  // Clear pending frameworks after creation
  await sequelize.query(
    `UPDATE projects
     SET pending_frameworks = NULL, enable_ai_data_insertion = FALSE
     WHERE organization_id = :organizationId AND id = :entityId`,
    {
      replacements: { organizationId, entityId },
      transaction,
    },
  );

  // One entry for everything this approval added.
  if (added.length > 0) {
    await recordUseCaseFrameworksChanged(
      { projectId: entityId, added, actorUserId: changedBy, organizationId },
      transaction,
    );
  }
};

/**
 * Auto-approve a freshly created approval request when the workflow's
 * risk threshold allows it. Runs inside the caller's creation transaction,
 * so it is atomic with the request and idempotent by construction; the
 * request-status guard additionally protects against concurrent decisions.
 *
 * The risk classification is always re-read from the projects table — the
 * client-supplied entity_data is never trusted for this decision.
 */
export const tryAutoApproveRequestQuery = async (
  requestId: number,
  workflow: ApprovalWorkflowModel,
  entityType: string | undefined,
  entityId: number | undefined,
  organizationId: number,
  transaction: Transaction,
): Promise<{ autoApproved: boolean; riskLevel?: string; threshold?: string }> => {
  const threshold = (workflow as any).auto_approve_max_risk as string | null | undefined;

  if (!threshold || entityType !== EntityType.USE_CASE || !entityId) {
    return { autoApproved: false };
  }

  // Server-side risk re-read (client payloads are not authoritative)
  const [project] = await sequelize.query(
    `SELECT ai_risk_classification FROM projects
     WHERE organization_id = :organizationId AND id = :entityId`,
    {
      replacements: { organizationId, entityId },
      type: "SELECT",
      transaction,
    },
  );
  const riskLevel = ((project as any)?.ai_risk_classification ?? null) as string | null;

  const decision = evaluateAutoApproval(threshold, entityType, riskLevel);
  if (!decision.eligible) {
    logStructured(
      "processing",
      `auto-approval skipped for request ${requestId}: ${decision.reason}`,
      "tryAutoApproveRequestQuery",
      "approvalRequest.utils.ts",
    );
    return { autoApproved: false };
  }

  // Approve the request first — the status guard means a concurrent manual
  // decision wins and none of the step writes below happen for it
  const approvedRows = (await sequelize.query(
    `UPDATE approval_requests
     SET status = :approvedStatus, auto_approved_at = NOW(),
         auto_approval_risk_level = :riskLevel, updated_at = NOW()
     WHERE organization_id = :organizationId
       AND id = :requestId
       AND status = :pendingStatus
     RETURNING id`,
    {
      replacements: {
        organizationId,
        requestId,
        riskLevel,
        approvedStatus: ApprovalRequestStatus.APPROVED,
        pendingStatus: ApprovalRequestStatus.PENDING,
      },
      type: "SELECT",
      transaction,
    },
  )) as any[];

  if (!approvedRows || approvedRows.length === 0) {
    logStructured(
      "processing",
      `auto-approval aborted for request ${requestId}: request no longer pending`,
      "tryAutoApproveRequestQuery",
      "approvalRequest.utils.ts",
    );
    return { autoApproved: false };
  }

  // Complete every step with a system audit note
  const stepDetails = JSON.stringify({
    auto_approved: true,
    actor: "system",
    risk_level: riskLevel,
    threshold,
    reason: decision.reason,
  });
  await sequelize.query(
    `UPDATE approval_request_steps
     SET status = :completedStatus, date_completed = NOW(),
         step_details = CAST(:stepDetails AS jsonb)
     WHERE organization_id = :organizationId
       AND request_id = :requestId
       AND status = :pendingStatus`,
    {
      replacements: {
        organizationId,
        requestId,
        stepDetails,
        completedStatus: ApprovalStepStatus.COMPLETED,
        pendingStatus: ApprovalStepStatus.PENDING,
      },
      transaction,
    },
  );

  // Resolve the pre-created approver rows so no audit view shows them
  // as perpetually awaiting a human decision
  await sequelize.query(
    `UPDATE approval_request_step_approvals
     SET approval_result = :approvedResult, comments = :comments, approved_at = NOW()
     WHERE organization_id = :organizationId
       AND approval_result = :pendingResult
       AND request_step_id IN (
         SELECT id FROM approval_request_steps
         WHERE organization_id = :organizationId AND request_id = :requestId
       )`,
    {
      replacements: {
        organizationId,
        requestId,
        approvedResult: ApprovalResult.APPROVED,
        pendingResult: ApprovalResult.PENDING,
        comments: `Auto-approved by system: ${decision.reason}`,
      },
      transaction,
    },
  );

  // Same entity side effect as a manual final-step approval
  await createPendingFrameworksForApprovedUseCase(entityId, organizationId, transaction);

  await captureApprovalEvent(
    {
      outcome: "approved",
      requestId,
      approvalEntityType: entityType,
      approvalEntityId: entityId,
      actor: { userId: null, system: true },
      organizationId,
    },
    transaction,
  );

  logStructured(
    "successful",
    `auto-approved request ${requestId}: ${decision.reason}`,
    "tryAutoApproveRequestQuery",
    "approvalRequest.utils.ts",
  );

  return { autoApproved: true, riskLevel: riskLevel!, threshold };
};

/**
 * Get requests waiting on this user's decision: they are an approver on the
 * current step and have not responded yet. A step that needs every approver
 * stays pending after this user approves, so without the result filter the
 * request would stay in their list.
 */
export const getPendingApprovalsQuery = async (
  userId: number,
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<any[]> => {
  const requests = await sequelize.query(
    `SELECT DISTINCT
       ar.id,
       ar.request_name,
       ar.workflow_id,
       ar.entity_id,
       ar.entity_type,
       ar.status,
       ar.requested_by,
       ar.current_step,
       ar.created_at,
       ar.updated_at
     FROM approval_requests ar
     JOIN approval_request_steps ars ON ar.id = ars.request_id AND ar.organization_id = ars.organization_id
     JOIN approval_request_step_approvals arsa ON ars.id = arsa.request_step_id AND ars.organization_id = arsa.organization_id
     WHERE ar.organization_id = :organizationId
       AND arsa.approver_id = :userId
       AND arsa.approval_result = :pendingResult
       AND ars.step_number = ar.current_step
       AND ar.status = :status
     ORDER BY ar.created_at DESC`,
    {
      replacements: {
        organizationId,
        userId,
        status: ApprovalRequestStatus.PENDING,
        pendingResult: ApprovalResult.PENDING,
      },
      type: "SELECT",
      ...(transaction && { transaction }),
    },
  );

  return requests as any[];
};

/**
 * Get user's own approval requests
 */
export const getMyApprovalRequestsQuery = async (
  userId: number,
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<any[]> => {
  const requests = await sequelize.query(
    `SELECT * FROM approval_requests
     WHERE organization_id = :organizationId
       AND requested_by = :userId
       AND status = :status
     ORDER BY created_at DESC`,
    {
      replacements: { organizationId, userId, status: ApprovalRequestStatus.PENDING },
      mapToModel: true,
      model: ApprovalRequestModel,
      ...(transaction && { transaction }),
    },
  );

  return requests as any[];
};

/**
 * Get approval request by ID with timeline
 */
export const getApprovalRequestByIdQuery = async (
  requestId: number,
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<any | null> => {
  // Get approval request with project/use-case/file details and workflow info
  const [requestData] = await sequelize.query(
    `SELECT
      ar.*,
      -- Project/use-case fields
      p.project_title,
      p.uc_id,
      p.description as project_description,
      p.owner as project_owner_id,
      p.status as project_status,
      p.goal,
      p.target_industry,
      p.ai_risk_classification,
      p.high_risk_roles,
      p.start_date,
      p.geography,
      COALESCE(owner_user.name, p.external_owner_name || ' (external)') as owner_name,
      owner_user.surname as owner_surname,
      COALESCE(owner_user.email, p.external_owner_email) as owner_email,
      -- File fields
      f.filename as file_name,
      f.size as file_size,
      f.type as file_type,
      f.review_status as file_review_status,
      f.uploaded_time as file_uploaded_time,
      file_uploader.name as file_uploader_name,
      file_uploader.surname as file_uploader_surname,
      -- AI Action fields (entity_type = 'ai_action')
      aia.tool_name as ai_tool_name,
      aia.risk_level as ai_risk_level,
      aia.state as ai_state,
      aia.action_type as ai_action_type,
      -- Without the server's internal requester date (approvalGateway).
      aia.input_params - '_requesterClientDate' as ai_input_params,
      -- Risk fields (entity_type = 'risk')
      r.risk_name,
      r.severity as risk_severity,
      -- Vendor fields (entity_type = 'vendor')
      v.vendor_name,
      -- Policy fields (entity_type = 'policy')
      pol.title as policy_title,
      pol.content_html as policy_content,
      pol.status as policy_status,
      -- Incident fields (entity_type = 'incident')
      inc.ai_project as incident_title,
      inc.severity as incident_severity,
      inc.status as incident_status,
      -- Common fields
      requester_user.name as requester_name,
      requester_user.surname as requester_surname,
      requester_user.email as requester_email,
      aw.workflow_title as workflow_name
     FROM approval_requests ar
     LEFT JOIN projects p ON ar.entity_id = p.id AND ar.entity_type = 'use_case' AND ar.organization_id = p.organization_id
     LEFT JOIN files f ON ar.entity_id = f.id AND ar.entity_type = 'file' AND ar.organization_id = f.organization_id
     LEFT JOIN ai_action_approvals aia ON (ar.entity_data->>'ai_approval_id')::uuid = aia.id AND ar.entity_type = 'ai_action'
     LEFT JOIN risks r ON ar.entity_id = r.id AND ar.entity_type = 'risk' AND ar.organization_id = r.organization_id
     LEFT JOIN vendors v ON ar.entity_id = v.id AND ar.entity_type = 'vendor' AND ar.organization_id = v.organization_id
     LEFT JOIN policy_manager pol ON ar.entity_id = pol.id AND ar.entity_type = 'policy' AND ar.organization_id = pol.organization_id
     LEFT JOIN ai_incident_managements inc ON ar.entity_id = inc.id AND ar.entity_type = 'incident' AND ar.organization_id = inc.organization_id
     LEFT JOIN users owner_user ON p.owner = owner_user.id
     LEFT JOIN users file_uploader ON f.uploaded_by = file_uploader.id
     LEFT JOIN users requester_user ON ar.requested_by = requester_user.id
     LEFT JOIN approval_workflows aw ON ar.workflow_id = aw.id AND ar.organization_id = aw.organization_id
     WHERE ar.organization_id = :organizationId
       AND ar.id = :requestId`,
    {
      replacements: { organizationId, requestId },
      type: "SELECT",
      ...(transaction && { transaction }),
    },
  );

  if (!requestData) {
    return null;
  }

  const request = withLegacyHighRiskRole(requestData as any);

  // Load steps
  const steps = await sequelize.query(
    `SELECT * FROM approval_request_steps
     WHERE organization_id = :organizationId
       AND request_id = :requestId
     ORDER BY step_number ASC`,
    {
      replacements: { organizationId, requestId },
      mapToModel: true,
      model: ApprovalRequestStepModel,
      ...(transaction && { transaction }),
    },
  );

  // Load approvals for all steps in one query
  const stepIds = steps
    .map((step) => (step as any).id as number | undefined)
    .filter((id): id is number => typeof id === "number");
  const approvalRows = (
    stepIds.length > 0
      ? await sequelize.query(
          `SELECT arsa.*, u.name, u.surname, u.email
           FROM approval_request_step_approvals arsa
           LEFT JOIN users u ON arsa.approver_id = u.id AND EXISTS (
             SELECT 1 FROM organization_members om
              WHERE om.user_id = u.id AND om.organization_id = :organizationId)
           WHERE arsa.organization_id = :organizationId
             AND arsa.request_step_id IN (:stepIds)`,
          {
            replacements: { organizationId, stepIds },
            type: "SELECT",
            ...(transaction && { transaction }),
          },
        )
      : []
  ) as { request_step_id: number }[];
  const approvalsByStep = new Map<number, { request_step_id: number }[]>();
  for (const row of approvalRows) {
    const bucket = approvalsByStep.get(row.request_step_id);
    if (bucket) {
      bucket.push(row);
    } else {
      approvalsByStep.set(row.request_step_id, [row]);
    }
  }
  for (const step of steps) {
    // setDataValue (not a plain property assignment) so the field is part of
    // dataValues and survives Model#toJSON() serialization to the HTTP response.
    (step as any).setDataValue("approvals", approvalsByStep.get((step as any).id) ?? []);
  }

  request.steps = steps;

  return request;
};

/**
 * Who may read a request (from getApprovalRequestByIdQuery): its requester, an
 * approver or the escalation user of any step, and approval admins.
 */
export const canReadApprovalRequest = async (
  request: any,
  { userId, role }: { userId: number; role: string },
  organizationId: number,
): Promise<boolean> =>
  Number(request.requested_by) === userId ||
  request.steps.some(
    (step: any) =>
      // The person the overdue step is escalated to is sent a link to it.
      step.getDataValue("escalation_user_id") === userId ||
      step.getDataValue("approvals").some((a: any) => a.approver_id === userId),
  ) ||
  (await roleHasPermission(organizationId, role, "approvalRequest.admin"));

/**
 * A request that copies an advisor AI action into the queue
 * (entity_data.ai_approval_id): refusing the copy refuses the action, so the
 * chat card cannot run it afterwards. Returns false when the action already ran.
 */
const rejectLinkedAiAction = async (
  entityData: { ai_approval_id?: string } | null | undefined,
  userId: number | null,
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> => {
  const id = entityData?.ai_approval_id;
  if (!id) return true;

  // Locks the row the chat card claims, so only one of the two decides.
  const [action] = (await sequelize.query(
    `SELECT state, tool_name, state_history FROM ai_action_approvals
      WHERE organization_id = :organizationId AND id = :id
      FOR UPDATE`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
  )) as { state: string; tool_name: string; state_history: StateHistoryEntry[] | null }[];
  if (!action) return true;
  if (action.state !== "pending_approval") {
    return action.state !== "executing" && action.state !== "completed";
  }

  const history: StateHistoryEntry[] = [
    ...(action.state_history ?? []),
    {
      state: "rejected",
      timestamp: new Date().toISOString(),
      actor: userId ? `user:${userId}` : "system",
      reason: "rejected in the approval queue",
    },
  ];
  await sequelize.query(
    `UPDATE ai_action_approvals
        SET state = 'rejected', state_history = :history, updated_at = NOW()
      WHERE organization_id = :organizationId AND id = :id`,
    { replacements: { organizationId, id, history: JSON.stringify(history) }, transaction },
  );
  transaction.afterCommit(() => {
    // Not awaited: the database already refuses the action.
    resolveConfirmation(organizationId, id, "rejected", userId ?? 0).catch(() => {});
    logStateHistory(organizationId, id, history, action.tool_name).catch(() => {});
  });
  return true;
};

/**
 * Only an assigned approver of the current step may decide, and only once.
 * Without this, any user in the org could reject a request (the vote UPDATE
 * matches no row but the rejection branch still runs).
 */
const assertPendingApprover = async (
  requestId: number,
  requestStepId: number,
  userId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  const [myApproval] = (await sequelize.query(
    `SELECT approval_result
     FROM approval_request_step_approvals
     WHERE organization_id = :organizationId
       AND request_step_id = :requestStepId
       AND approver_id = :userId`,
    {
      replacements: { organizationId, requestStepId, userId },
      type: "SELECT",
      transaction,
    },
  )) as { approval_result: string }[];

  if (!myApproval) {
    // A retry or double submit after this user's vote moved the request to
    // the next step lands here too. That is a repeat, not an outsider.
    const [earlierVote] = await sequelize.query(
      `SELECT 1
       FROM approval_request_step_approvals arsa
       JOIN approval_request_steps ars
         ON ars.id = arsa.request_step_id AND ars.organization_id = arsa.organization_id
       WHERE arsa.organization_id = :organizationId
         AND ars.request_id = :requestId
         AND arsa.approver_id = :userId
         AND arsa.approval_result <> :pending
       LIMIT 1`,
      {
        replacements: { organizationId, requestId, userId, pending: ApprovalResult.PENDING },
        type: "SELECT",
        transaction,
      },
    );
    if (earlierVote) {
      throw new ValidationException("You have already responded to this step");
    }
    throw new ForbiddenException("You are not an approver on the current step");
  }
  if (myApproval.approval_result !== ApprovalResult.PENDING) {
    throw new ValidationException("You have already responded to this step");
  }
};

/**
 * An admin deciding a step they were not (or not only) assigned to, e.g. one
 * stuck on an approver who left. The caller checks the permission;
 * `stepNumber` is the step the admin meant, so a retry cannot carry the
 * override on to the next step.
 */
export interface ApprovalOverride {
  stepNumber: number;
}

/**
 * Approve or reject a request step
 */
export const processApprovalQuery = async (
  requestId: number,
  userId: number,
  approvalResult: ApprovalResult,
  comments: string | undefined,
  organizationId: number,
  transaction: Transaction,
  override?: ApprovalOverride,
): Promise<NotificationInfo | null> => {
  // Get current request. FOR UPDATE serialises every decision on this request:
  // without it, two approvers on a requires-all step each lock only their own
  // vote row, neither sees the other's uncommitted vote, and the step never
  // completes. A waiting decision re-reads the row after the first commits.
  const [request] = await sequelize.query(
    `SELECT * FROM approval_requests
     WHERE organization_id = :organizationId AND id = :requestId
     FOR UPDATE`,
    {
      replacements: { organizationId, requestId },
      mapToModel: true,
      model: ApprovalRequestModel,
      transaction,
    },
  );

  if (!request) {
    throw new Error("Request not found");
  }

  // Only a pending request may be acted on.
  if ((request as any).status !== ApprovalRequestStatus.PENDING) {
    throw new ValidationException("Request is no longer pending");
  }

  // A queue copy of an advisor action holds nothing to run; the action's card does.
  if (
    approvalResult === ApprovalResult.APPROVED &&
    (request as any).entity_type === EntityType.AI_ACTION &&
    (request as any).entity_data?.ai_approval_id
  ) {
    const message = "This AI action is approved on its own card, not in the approval queue";
    throw new ValidationException(message, undefined, undefined, { i18nKey: message });
  }

  const currentStep = (request as any).current_step;

  // Get current step
  const [requestStep] = await sequelize.query(
    `SELECT * FROM approval_request_steps
     WHERE organization_id = :organizationId
       AND request_id = :requestId AND step_number = :stepNumber`,
    {
      replacements: { organizationId, requestId, stepNumber: currentStep },
      mapToModel: true,
      model: ApprovalRequestStepModel,
      transaction,
    },
  );

  if (!requestStep) {
    throw new Error("Request step not found");
  }

  if (override) {
    if (override.stepNumber !== currentStep) {
      throw new ValidationException("The request has moved to another step");
    }
    if (Number((request as any).requested_by) === userId) {
      throw new ForbiddenException("You cannot override your own request");
    }
    // The validator already requires it; kept for callers that bypass it.
    if (!comments?.trim()) {
      throw new ValidationException("An override needs a comment explaining why");
    }
    const [myVote] = (await sequelize.query(
      `SELECT approval_result
       FROM approval_request_step_approvals
       WHERE organization_id = :organizationId
         AND request_step_id = :requestStepId
         AND approver_id = :userId`,
      {
        replacements: { organizationId, requestStepId: (requestStep as any).id, userId },
        type: "SELECT",
        transaction,
      },
    )) as { approval_result: string }[];

    if (myVote && myVote.approval_result !== ApprovalResult.PENDING) {
      // A vote already cast stays as cast: an override must not rewrite it.
      if (myVote.approval_result !== approvalResult) {
        throw new ValidationException("You have already responded to this step");
      }
    } else {
      // The admin's vote goes on the step like any other, so the timeline
      // shows who decided and why.
      await sequelize.query(
        `INSERT INTO approval_request_step_approvals
           (organization_id, request_step_id, approver_id, approval_result, comments, approved_at)
         VALUES (:organizationId, :requestStepId, :userId, :approvalResult, :comments, NOW())
         ON CONFLICT (request_step_id, approver_id) DO UPDATE
           SET approval_result = EXCLUDED.approval_result,
               comments = EXCLUDED.comments,
               approved_at = EXCLUDED.approved_at`,
        {
          replacements: {
            organizationId,
            requestStepId: (requestStep as any).id,
            userId,
            approvalResult,
            comments,
          },
          transaction,
        },
      );
    }

    // Mark the step itself, so an override can be told apart from a normal
    // decision and the reason survives even when the vote row was kept.
    await sequelize.query(
      `UPDATE approval_request_steps
       SET step_details = COALESCE(step_details, '{}'::jsonb) || CAST(:stepDetails AS jsonb)
       WHERE organization_id = :organizationId AND id = :requestStepId`,
      {
        replacements: {
          organizationId,
          requestStepId: (requestStep as any).id,
          stepDetails: JSON.stringify({
            admin_override: true,
            actor_id: userId,
            result: approvalResult,
            reason: comments.trim(),
          }),
        },
        transaction,
      },
    );
  } else {
    await assertPendingApprover(
      requestId,
      (requestStep as any).id,
      userId,
      organizationId,
      transaction,
    );

    // Update approval record
    await sequelize.query(
      `UPDATE approval_request_step_approvals
       SET approval_result = :approvalResult,
           comments = :comments,
           approved_at = NOW()
       WHERE organization_id = :organizationId
         AND request_step_id = :requestStepId
         AND approver_id = :userId`,
      {
        replacements: {
          organizationId,
          requestStepId: (requestStep as any).id,
          userId,
          approvalResult,
          comments: comments || null,
        },
        transaction,
      },
    );
  }

  // Get the workflow step to check requires_all_approvers
  const [workflowStep] = await sequelize.query(
    `SELECT aws.requires_all_approvers
     FROM approval_workflow_steps aws
     JOIN approval_request_steps ars ON ars.step_number = aws.step_number AND ars.organization_id = aws.organization_id
     WHERE ars.organization_id = :organizationId
       AND ars.id = :requestStepId
       AND aws.workflow_id = (
         SELECT workflow_id FROM approval_requests WHERE organization_id = :organizationId AND id = :requestId
       )`,
    {
      replacements: {
        organizationId,
        requestStepId: (requestStep as any).id,
        requestId,
      },
      type: "SELECT",
      transaction,
    },
  );

  const requiresAllApprovers = workflowStep ? (workflowStep as any).requires_all_approvers : true;

  // Get ALL approvals for this step AFTER the update
  // Query them directly instead of using COUNT to avoid transaction visibility issues
  const allApprovals = (await sequelize.query(
    `SELECT approver_id, approval_result
     FROM approval_request_step_approvals
     WHERE organization_id = :organizationId
       AND request_step_id = :requestStepId`,
    {
      replacements: {
        organizationId,
        requestStepId: (requestStep as any).id,
      },
      type: "SELECT",
      transaction,
    },
  )) as any[];

  // Count in code instead of SQL to ensure we see the updated values
  const pendingCount = allApprovals.filter(
    (a: any) => a.approval_result === ApprovalResult.PENDING,
  ).length;
  const approvedCount = allApprovals.filter(
    (a: any) => a.approval_result === ApprovalResult.APPROVED,
  ).length;

  const hasPending = pendingCount > 0;
  const hasApproved = approvedCount > 0;

  // Determine if step should be completed based on requires_all_approvers
  // setting. An admin override completes it whoever is still pending.
  const shouldComplete = override
    ? true
    : requiresAllApprovers
      ? !hasPending // All approvers must respond
      : hasApproved; // At least one approver must approve

  // If rejected, mark step and request as rejected
  if (approvalResult === ApprovalResult.REJECTED) {
    await sequelize.query(
      `UPDATE approval_request_steps
       SET status = :status, date_completed = NOW()
       WHERE organization_id = :organizationId AND id = :requestStepId`,
      {
        replacements: {
          organizationId,
          requestStepId: (requestStep as any).id,
          status: ApprovalStepStatus.REJECTED,
        },
        transaction,
      },
    );

    await sequelize.query(
      `UPDATE approval_requests
       SET status = :status, updated_at = NOW()
       WHERE organization_id = :organizationId AND id = :requestId`,
      {
        replacements: {
          organizationId,
          requestId,
          status: ApprovalRequestStatus.REJECTED,
        },
        transaction,
      },
    );

    if (
      (request as any).entity_type === EntityType.AI_ACTION &&
      !(await rejectLinkedAiAction(
        (request as any).entity_data,
        userId,
        organizationId,
        transaction,
      ))
    ) {
      const message = "This AI action has already run";
      throw new ValidationException(message, undefined, undefined, { i18nKey: message });
    }

    // ===== FILE STATUS UPDATE AFTER REJECTION =====
    const entityId = (request as any).entity_id;
    const entityType = (request as any).entity_type;

    // A rejected use case is no longer waiting on anyone (#5187).
    if (entityType === "use_case" && entityId) {
      await releaseUseCaseFromReview(organizationId, entityId, userId, transaction);
    }

    // A rejected policy goes back to Draft with the reviewer's comment.
    if (entityType === "policy" && entityId) {
      await applyPolicyApprovalDecision({
        organizationId,
        policyId: entityId,
        requestId,
        decision: "rejected",
        actorId: userId,
        comment: comments,
        transaction,
      });
    }

    if (entityType === "file" && entityId) {
      // Update file review_status to 'rejected'
      await sequelize.query(
        `UPDATE files
         SET review_status = 'rejected', updated_at = NOW()
         WHERE organization_id = :organizationId AND id = :entityId`,
        {
          replacements: { organizationId, entityId },
          transaction,
        },
      );
    }

    await captureApprovalEvent(
      {
        outcome: "rejected",
        requestId,
        approvalEntityType: entityType,
        approvalEntityId: entityId,
        actor: { userId, system: false },
        organizationId,
      },
      transaction,
    );

    // Return notification info for requester rejection
    return {
      type: "requester_rejected",
      organizationId,
      requestId,
      requesterId: (request as any).requested_by,
      requestName: (request as any).request_name,
      entityType,
      entityId,
    };
  }
  // If approved and conditions met (all/any), move to next step or complete
  else if (approvalResult === ApprovalResult.APPROVED && shouldComplete) {
    await sequelize.query(
      `UPDATE approval_request_steps
       SET status = :status, date_completed = NOW()
       WHERE organization_id = :organizationId AND id = :requestStepId`,
      {
        replacements: {
          organizationId,
          requestStepId: (requestStep as any).id,
          status: ApprovalStepStatus.COMPLETED,
        },
        transaction,
      },
    );

    // Check if there are more steps
    const totalSteps = await sequelize.query(
      `SELECT COUNT(*) as count FROM approval_request_steps WHERE organization_id = :organizationId AND request_id = :requestId`,
      {
        replacements: { organizationId, requestId },
        type: "SELECT",
        transaction,
      },
    );

    const stepCount = parseInt((totalSteps[0] as any).count, 10);

    if (currentStep < stepCount) {
      // Move to next step
      await sequelize.query(
        `UPDATE approval_requests
         SET current_step = :nextStep, updated_at = NOW()
         WHERE organization_id = :organizationId AND id = :requestId`,
        {
          replacements: {
            organizationId,
            requestId,
            nextStep: currentStep + 1,
          },
          transaction,
        },
      );

      // The next step becomes active now: start its SLA clock from the
      // snapshotted sla_hours (date_assigned is set for all steps at
      // creation, so it cannot be used for this)
      await sequelize.query(
        `UPDATE approval_request_steps
         SET due_at = CASE WHEN sla_hours IS NOT NULL
                           THEN NOW() + make_interval(hours => sla_hours)
                           ELSE NULL END
         WHERE organization_id = :organizationId
           AND request_id = :requestId
           AND step_number = :nextStep`,
        {
          replacements: {
            organizationId,
            requestId,
            nextStep: currentStep + 1,
          },
          transaction,
        },
      );

      // Return notification info for next step approvers AND requester progress update
      return {
        type: "step_approvers",
        organizationId,
        requestId,
        requesterId: (request as any).requested_by,
        stepNumber: currentStep + 1,
        requestName: (request as any).request_name,
        completedStep: currentStep,
        totalSteps: stepCount,
        entityType: (request as any).entity_type ?? null,
        entityId: (request as any).entity_id ?? null,
      };
    } else {
      // All steps completed - mark as approved
      await sequelize.query(
        `UPDATE approval_requests
         SET status = :status, updated_at = NOW()
         WHERE organization_id = :organizationId AND id = :requestId`,
        {
          replacements: {
            organizationId,
            requestId,
            status: ApprovalRequestStatus.APPROVED,
          },
          transaction,
        },
      );

      // ===== FRAMEWORK CREATION AFTER APPROVAL =====
      // Get the entity (use-case/project) to check if it has pending frameworks
      const entityId = (request as any).entity_id;
      const entityType = (request as any).entity_type;

      // Store notification info to be sent after transaction commits
      const notificationInfo: NotificationInfo = {
        type: "requester_approved",
        organizationId,
        requestId,
        requesterId: (request as any).requested_by,
        requestName: (request as any).request_name,
        entityType,
        entityId,
      };

      if (entityType === "use_case" && entityId) {
        await createPendingFrameworksForApprovedUseCase(
          entityId,
          organizationId,
          transaction,
          userId,
        );
      }

      // ===== POLICY STATUS UPDATE AFTER FINAL APPROVAL =====
      if (entityType === "policy" && entityId) {
        await applyPolicyApprovalDecision({
          organizationId,
          policyId: entityId,
          requestId,
          decision: "approved",
          actorId: userId,
          comment: comments,
          transaction,
        });
      }

      // ===== FILE STATUS UPDATE AFTER APPROVAL =====
      if (entityType === "file" && entityId) {
        // Update file review_status to 'approved'
        await sequelize.query(
          `UPDATE files
           SET review_status = 'approved', updated_at = NOW()
           WHERE organization_id = :organizationId AND id = :entityId`,
          {
            replacements: { organizationId, entityId },
            transaction,
          },
        );
      }

      // ===== AI ACTION EXECUTION AFTER APPROVAL =====
      // For ai_action approval requests, run the proposed write operation
      // (e.g. agent_create_risk) inside this same transaction. If the
      // executor throws, the transaction rolls back and the approval state
      // change is reverted — the approver will see an error.
      if (entityType === "ai_action") {
        console.log(
          `[processApprovalQuery] ai_action branch — invoking executeAiAction(requestId=${requestId}, org=${organizationId})`,
        );
        await executeAiAction(requestId, organizationId, transaction);

        console.log(
          `[processApprovalQuery] executeAiAction returned for requestId=${requestId} — transaction will commit on outer return`,
        );
      } else {
        console.log(
          `[processApprovalQuery] entityType=${entityType} (not ai_action) — no executor dispatched for requestId=${requestId}`,
        );
      }

      await captureApprovalEvent(
        {
          outcome: "approved",
          requestId,
          approvalEntityType: entityType,
          approvalEntityId: entityId,
          actor: { userId, system: false },
          organizationId,
        },
        transaction,
      );

      // Return notification info after all processing is done
      return notificationInfo;
    }
  }

  // No notification needed if approval is pending (not all approvers have responded)
  return null;
};

/**
 * Withdraw approval request
 */
export const withdrawApprovalRequestQuery = async (
  requestId: number,
  organizationId: number,
  transaction: Transaction,
  options: {
    /** Who withdrew it; null for the system. */
    changedBy?: number | null;
    /**
     * Move a use case that waited on this request back to planned (#5187).
     * Off only when the use case itself is being deleted.
     */
    releaseUseCase?: boolean;
  } = {},
): Promise<boolean> => {
  // Only a pending request can be withdrawn: a decided one keeps its outcome,
  // and its entity (a use case, a policy) is not moved back. Returns whether
  // a pending request was withdrawn.
  const rows = (await sequelize.query(
    `UPDATE approval_requests
     SET status = :status, updated_at = NOW()
     WHERE organization_id = :organizationId AND id = :requestId AND status = :pending
     RETURNING entity_type, entity_id, entity_data`,
    {
      replacements: {
        organizationId,
        requestId,
        status: ApprovalRequestStatus.WITHDRAWN,
        pending: ApprovalRequestStatus.PENDING,
      },
      type: QueryTypes.SELECT,
      transaction,
    },
  )) as { entity_type: string; entity_id: number | null; entity_data: any }[];
  const withdrawn = rows[0];
  // An action that already ran stays run; withdrawing only clears the copy.
  if (withdrawn?.entity_type === EntityType.AI_ACTION) {
    await rejectLinkedAiAction(
      withdrawn.entity_data,
      options.changedBy ?? null,
      organizationId,
      transaction,
    );
  }
  if (
    (options.releaseUseCase ?? true) &&
    withdrawn?.entity_type === "use_case" &&
    withdrawn.entity_id
  ) {
    await releaseUseCaseFromReview(
      organizationId,
      withdrawn.entity_id,
      options.changedBy ?? null,
      transaction,
    );
  }
  // A withdrawn policy goes back to Draft.
  if (withdrawn?.entity_type === "policy" && withdrawn.entity_id) {
    await applyPolicyApprovalDecision({
      organizationId,
      policyId: withdrawn.entity_id,
      requestId,
      decision: "withdrawn",
      actorId: options.changedBy ?? null,
      transaction,
    });
  }
  if (withdrawn) {
    const changedBy = options.changedBy ?? null;
    await captureApprovalEvent(
      {
        outcome: "withdrawn",
        requestId,
        approvalEntityType: withdrawn.entity_type,
        approvalEntityId: withdrawn.entity_id,
        actor: { userId: changedBy, system: changedBy === null },
        organizationId,
      },
      transaction,
    );
  }
  return Boolean(withdrawn);
};

/**
 * Get pending approval request ID by entity
 */
export const getPendingApprovalRequestIdQuery = async (
  entityId: number,
  entityType: string,
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<number | null> => {
  const results = await sequelize.query(
    `SELECT id
     FROM approval_requests
     WHERE organization_id = :organizationId
       AND entity_id = :entityId
       AND entity_type = :entityType
       AND status = :status
     LIMIT 1`,
    {
      replacements: {
        organizationId,
        entityId,
        entityType,
        status: ApprovalRequestStatus.PENDING,
      },
      type: "SELECT",
      ...(transaction && { transaction }),
    },
  );

  if (results && results.length > 0) {
    return (results[0] as any).id;
  }
  return null;
};

/**
 * Check if an entity has a pending approval request
 */
export const hasPendingApprovalQuery = async (
  entityId: number,
  entityType: string,
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<boolean> => {
  const results = await sequelize.query(
    `SELECT COUNT(*) as count
     FROM approval_requests
     WHERE organization_id = :organizationId
       AND entity_id = :entityId
       AND entity_type = :entityType
       AND status = :status`,
    {
      replacements: {
        organizationId,
        entityId,
        entityType,
        status: ApprovalRequestStatus.PENDING,
      },
      type: "SELECT",
      ...(transaction && { transaction }),
    },
  );

  const count = parseInt((results[0] as any).count, 10);
  return count > 0;
};

/**
 * The approval status of a use case (or another entity): 'pending' while a
 * request is open, 'rejected' when the latest decided request was rejected,
 * otherwise null. A rejection followed by a new review that is approved is no
 * longer rejected; a re-review that is withdrawn leaves the rejection.
 */
export const getApprovalStatusQuery = async (
  entityId: number,
  entityType: string,
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<"pending" | "rejected" | null> => {
  const results = (await sequelize.query(
    `SELECT ${latestApprovalStatusSql(":organizationId", ":entityType", ":entityId")} AS status`,
    {
      replacements: { organizationId, entityId, entityType },
      type: QueryTypes.SELECT,
      ...(transaction && { transaction }),
    },
  )) as { status: string | null }[];

  const status = results[0]?.status;
  if (status === ApprovalRequestStatus.PENDING) return "pending";
  if (status === ApprovalRequestStatus.REJECTED) return "rejected";
  return null;
};

/**
 * Batched hasPendingApprovalQuery + getApprovalStatusQuery for many entities:
 * one query returning, per entity, whether any request is pending and the
 * latest decided status (same semantics as latestApprovalStatusSql: withdrawn
 * requests never decided anything and are skipped, so a rejection followed by
 * a withdrawn re-review stays rejected).
 */
export const getApprovalStatusesForEntitiesQuery = async (
  entityIds: number[],
  entityType: string,
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<Map<number, { hasPending: boolean; status: "pending" | "rejected" | null }>> => {
  const statuses = new Map<
    number,
    { hasPending: boolean; status: "pending" | "rejected" | null }
  >();
  if (entityIds.length === 0) return statuses;

  const rows = (await sequelize.query(
    `SELECT ar.entity_id,
            BOOL_OR(ar.status = '${ApprovalRequestStatus.PENDING}') AS has_pending,
            (ARRAY_AGG(ar.status ORDER BY ar.created_at DESC, ar.id DESC)
              FILTER (WHERE ar.status IN ('${ApprovalRequestStatus.PENDING}', '${ApprovalRequestStatus.APPROVED}', '${ApprovalRequestStatus.REJECTED}')))[1] AS latest_status
     FROM approval_requests ar
     WHERE ar.organization_id = :organizationId
       AND ar.entity_type = :entityType
       AND ar.entity_id IN (:entityIds)
     GROUP BY ar.entity_id`,
    {
      replacements: { organizationId, entityType, entityIds },
      type: QueryTypes.SELECT,
      ...(transaction && { transaction }),
    },
  )) as { entity_id: number; has_pending: boolean; latest_status: string | null }[];

  for (const row of rows) {
    statuses.set(Number(row.entity_id), {
      hasPending: row.has_pending === true,
      status:
        row.latest_status === ApprovalRequestStatus.PENDING
          ? "pending"
          : row.latest_status === ApprovalRequestStatus.REJECTED
            ? "rejected"
            : null,
    });
  }
  return statuses;
};

/**
 * Reject an approval request when the associated entity is deleted (a file, a
 * policy). Pass `outerTransaction` to reject inside the delete's transaction;
 * the caller then commits or rolls back. Without it the function runs its own.
 * Returns null when the request does not exist or is no longer pending.
 */
export const rejectApprovalRequestOnEntityDelete = async (
  approvalRequestId: number,
  organizationId: number,
  reason: string = "The associated entity has been deleted.",
  outerTransaction?: Transaction,
): Promise<NotificationInfo | null> => {
  const transaction = outerTransaction ?? (await sequelize.transaction());
  const ownsTransaction = !outerTransaction;

  try {
    // Get the approval request
    const [request] = (await sequelize.query(
      `SELECT id, request_name, requested_by, status, entity_type, entity_id
       FROM approval_requests
       WHERE organization_id = :organizationId AND id = :requestId
       FOR UPDATE`,
      {
        replacements: { organizationId, requestId: approvalRequestId },
        type: "SELECT",
        transaction,
      },
    )) as any[];

    if (!request || request.status !== ApprovalRequestStatus.PENDING) {
      if (ownsTransaction) await transaction.rollback();
      return null; // Request doesn't exist or is not pending
    }

    // Update request status to Rejected
    await sequelize.query(
      `UPDATE approval_requests
       SET status = :status, updated_at = NOW()
       WHERE organization_id = :organizationId AND id = :requestId`,
      {
        replacements: {
          organizationId,
          status: ApprovalRequestStatus.REJECTED,
          requestId: approvalRequestId,
        },
        transaction,
      },
    );

    // Update all pending steps to Rejected
    await sequelize.query(
      `UPDATE approval_request_steps
       SET status = :status, date_completed = NOW()
       WHERE organization_id = :organizationId AND request_id = :requestId AND status = :pendingStatus`,
      {
        replacements: {
          organizationId,
          status: ApprovalStepStatus.REJECTED,
          requestId: approvalRequestId,
          pendingStatus: ApprovalStepStatus.PENDING,
        },
        transaction,
      },
    );

    // Update all pending step approvals with the rejection reason
    await sequelize.query(
      `UPDATE approval_request_step_approvals
       SET approval_result = :result, comments = :reason, approved_at = NOW()
       WHERE organization_id = :organizationId
         AND request_step_id IN (
           SELECT id FROM approval_request_steps WHERE organization_id = :organizationId AND request_id = :requestId
         ) AND approval_result = :pendingResult`,
      {
        replacements: {
          organizationId,
          result: ApprovalResult.REJECTED,
          reason,
          requestId: approvalRequestId,
          pendingResult: ApprovalResult.PENDING,
        },
        transaction,
      },
    );

    await captureApprovalEvent(
      {
        outcome: "rejected",
        requestId: approvalRequestId,
        approvalEntityType: request.entity_type ?? null,
        approvalEntityId: request.entity_id ?? null,
        actor: { userId: null, system: true },
        organizationId,
      },
      transaction,
    );

    if (ownsTransaction) await transaction.commit();

    logStructured(
      "successful",
      `approval request ${approvalRequestId} rejected: ${reason}`,
      "rejectApprovalRequestOnEntityDelete",
      "approvalRequest.utils.ts",
    );

    // Return notification info to notify the requester
    return {
      type: "requester_rejected",
      organizationId,
      requestId: approvalRequestId,
      requesterId: request.requested_by,
      requestName: request.request_name,
      entityType: request.entity_type ?? null,
      entityId: request.entity_id ?? null,
    };
  } catch (error) {
    if (ownsTransaction) await transaction.rollback();
    logStructured(
      "error",
      `failed to reject approval request ${approvalRequestId}: ${(error as Error)?.message ?? error}`,
      "rejectApprovalRequestOnEntityDelete",
      "approvalRequest.utils.ts",
    );
    throw error;
  }
};

/**
 * Row returned by getOverdueApprovalStepsQuery
 */
export interface OverdueApprovalStepRow {
  request_step_id: number;
  request_id: number;
  step_number: number;
  step_name: string;
  due_at: Date;
  escalation_user_id: number;
  request_name: string;
  entity_type: string | null;
  entity_id: number | null;
}

/**
 * Active steps of pending requests whose SLA has elapsed and that have not
 * been escalated yet. Only the request's current step can be overdue — later
 * steps are still Pending but have no due_at, and withdrawn/rejected requests
 * are excluded via the request status join. Range comparison (due_at < NOW())
 * so a missed sweep run catches up on the next one.
 */
export const getOverdueApprovalStepsQuery = async (
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<OverdueApprovalStepRow[]> => {
  const rows = await sequelize.query(
    `SELECT ars.id AS request_step_id,
            ars.request_id,
            ars.step_number,
            ars.step_name,
            ars.due_at,
            ars.escalation_user_id,
            ar.request_name,
            ar.entity_type,
            ar.entity_id
     FROM approval_request_steps ars
     JOIN approval_requests ar
       ON ar.id = ars.request_id AND ar.organization_id = ars.organization_id
     WHERE ars.organization_id = :organizationId
       AND ar.status = :requestPending
       AND ars.step_number = ar.current_step
       AND ars.status = :stepPending
       AND ars.due_at IS NOT NULL
       AND ars.due_at < NOW()
       AND ars.escalated_at IS NULL
       AND ars.escalation_user_id IS NOT NULL
     ORDER BY ars.due_at ASC`,
    {
      replacements: {
        organizationId,
        requestPending: ApprovalRequestStatus.PENDING,
        stepPending: ApprovalStepStatus.PENDING,
      },
      type: "SELECT",
      ...(transaction && { transaction }),
    },
  );

  return rows as OverdueApprovalStepRow[];
};

/**
 * Claim escalation of an overdue step. The conditional UPDATE returns the row
 * only when escalated_at was still NULL, so exactly one caller wins under
 * retries or concurrent sweep workers. Returns true when this call claimed it.
 */
export const markApprovalStepEscalatedQuery = async (
  organizationId: number,
  requestStepId: number,
): Promise<boolean> => {
  const rows = await sequelize.query(
    `UPDATE approval_request_steps
     SET escalated_at = NOW()
     WHERE organization_id = :organizationId
       AND id = :requestStepId
       AND escalated_at IS NULL
     RETURNING id`,
    {
      replacements: { organizationId, requestStepId },
      type: "SELECT",
    },
  );

  return Array.isArray(rows) && rows.length > 0;
};
