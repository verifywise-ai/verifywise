/**
 * @fileoverview Approval Request Controller
 *
 * Handles approval request operations for use-case and project approval flows.
 * Manages request lifecycle including creation, approval, rejection, and withdrawal.
 *
 * Key Features:
 * - Request creation and tracking
 * - Step-based approval process
 * - Multiple approvers per step
 * - Requestor and approver views
 * - Withdraw functionality
 *
 * @module controllers/approvalRequest
 */

import { Request, Response } from "express";
import { sequelize } from "../database/db";
import { QueryTypes } from "sequelize";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { logStructured } from "../utils/logger/fileLogger";
import {
  ForbiddenException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";
import {
  createApprovalRequestQuery,
  getMyApprovalRequestsQuery,
  getPendingApprovalsQuery,
  getApprovalRequestByIdQuery,
  processApprovalQuery,
  withdrawApprovalRequestQuery,
  tryAutoApproveRequestQuery,
  ApprovalOverride,
  canReadApprovalRequest,
} from "../utils/approvalRequest.utils";
import { assertCanRequestApproval } from "../utils/approvalRequestAccess.utils";
import { POLICY_REQUEST_ELSEWHERE_MESSAGE } from "../constants/policyApproval";
import { roleHasPermission } from "../utils/rolePermissions.utils";
import { TransientApprovalError } from "../advisor/approval/approvalGateway";
import {
  getApprovalWorkflowByIdQuery,
  getWorkflowStepsQuery,
} from "../utils/approvalWorkflow.utils";
import {
  ApprovalResult,
  ApprovalRequestStatus,
  EntityType,
} from "../domain.layer/enums/approval-workflow.enum";
import {
  notifyApprovalRequested,
  notifyApprovalComplete,
  notifyApprovalAutoApproved,
  sendInAppNotification,
  buildEntityUrl,
} from "../services/inAppNotification.service";
import { approvalLinkedEntity, approvalRequestPath } from "../utils/approvalLinks.utils";
import { notifyRequesterStepCompleted } from "../services/notification.service";
import { notifyFirstStepApprovers } from "../services/approvalRequestNotification.service";
import { NotificationType } from "../domain.layer/interfaces/i.notification";
import { EMAIL_TEMPLATES } from "../constants/emailTemplates";

import { translateError } from "../utils/i18n.utils";
import { frontendBaseUrl } from "../utils/frontendUrl.utils";

/**
 * Reads an admin override (`override: true` + `step_number`, validated by
 * validateApprovalActionBody) from an approve/reject body. Only a role with
 * approvalRequest.admin may override; anyone else gets a 403.
 */
async function resolveOverride(req: Request): Promise<ApprovalOverride | undefined> {
  if (req.body?.override !== true) {
    return undefined;
  }
  const allowed =
    !!req.role &&
    (await roleHasPermission(req.organizationId ?? null, req.role, "approvalRequest.admin"));
  if (!allowed) {
    throw new ForbiddenException("Only an admin can override an approval step");
  }
  return { stepNumber: Number(req.body.step_number) };
}

/**
 * Answers a failed resolveOverride. The override is resolved before the
 * decision's transaction opens, so a refusal holds no pooled connection.
 */
function respondOverrideFailure(req: Request, res: Response, error: unknown, fn: string) {
  if (error instanceof ForbiddenException) {
    logStructured(
      "error",
      `override forbidden: user ${req.userId} on request ${req.params.id}: ${error.message}`,
      fn,
      "approvalRequest.ctrl.ts",
    );
    return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
  }
  logStructured("error", "failed to check override permission", fn, "approvalRequest.ctrl.ts");
  return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
}

/**
 * Create new approval request
 * @route POST /api/approval-requests
 * @access All authenticated users
 */
export async function createApprovalRequest(req: Request, res: Response): Promise<any> {
  const transaction = await sequelize.transaction();

  logStructured(
    "processing",
    "creating approval request",
    "createApprovalRequest",
    "approvalRequest.ctrl.ts",
  );

  try {
    const { userId, organizationId } = req;
    const { request_name, workflow_id, entity_id, entity_type, entity_data } = req.body;

    if (!userId || !organizationId) {
      await transaction.rollback();
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    // Only the advisor files AI actions, server-side: an approved one runs the
    // tool its entity_data names.
    if (entity_type === EntityType.AI_ACTION) {
      await transaction.rollback();
      return res.status(400).json(
        STATUS_CODE[400]({
          errors: [
            {
              field: "entity_type",
              message: req.t!("AI action requests can only be filed by the AI advisor"),
              location: "body",
            },
          ],
        }),
      );
    }

    // Policy requests come only from submit for approval, which checks the
    // policy's status, the usable workflow and that nothing is pending. A
    // request made here could approve a policy on any workflow.
    if (entity_type === EntityType.POLICY) {
      await transaction.rollback();
      return res.status(400).json(
        STATUS_CODE[400]({
          errors: [
            {
              field: "entity_type",
              message: req.t!(POLICY_REQUEST_ELSEWHERE_MESSAGE),
              location: "body",
            },
          ],
        }),
      );
    }

    // Get workflow and steps
    const workflow = await getApprovalWorkflowByIdQuery(workflow_id, organizationId, transaction);

    // A deleted workflow is only marked inactive.
    if (!workflow || workflow.is_active === false) {
      await transaction.rollback();
      return res.status(404).json(STATUS_CODE[404](req.t!("Workflow not found")));
    }

    await assertCanRequestApproval(
      workflow,
      entity_type,
      entity_id,
      { userId, role: req.role! },
      organizationId,
    );

    const workflowSteps = await getWorkflowStepsQuery(workflow_id, organizationId, transaction);

    if (!workflowSteps || workflowSteps.length === 0) {
      await transaction.rollback();
      return res.status(400).json(
        STATUS_CODE[400]({
          errors: [
            {
              field: "workflow_id",
              message: req.t!("Workflow must have at least one step"),
              location: "body",
            },
          ],
        }),
      );
    }

    // Create request
    const request = await createApprovalRequestQuery(
      {
        request_name,
        workflow_id,
        entity_id,
        entity_type,
        entity_data,
        status: "Pending",
        requested_by: userId,
      },
      workflowSteps,
      organizationId,
      transaction,
    );

    // Risk-based auto-approval: evaluates the use case's server-side risk
    // classification against the workflow threshold (fail-closed)
    const autoApproval = await tryAutoApproveRequestQuery(
      request.id!,
      workflow,
      entity_type,
      entity_id,
      organizationId,
      transaction,
    );

    if (autoApproval.autoApproved) {
      request.setDataValue("status", ApprovalRequestStatus.APPROVED);
      request.setDataValue("auto_approved_at", new Date());
      request.setDataValue("auto_approval_risk_level", autoApproval.riskLevel ?? null);
    }

    await transaction.commit();

    logStructured(
      "successful",
      autoApproval.autoApproved
        ? `created and auto-approved approval request ${request.id}`
        : `created approval request ${request.id}`,
      "createApprovalRequest",
      "approvalRequest.ctrl.ts",
    );

    // Send notifications (async, don't block response): auto-approved
    // requests notify the requester instead of the step-1 approvers
    (async () => {
      try {
        const baseUrl = frontendBaseUrl();
        const requestEntityId = Number(entity_id) || null;

        if (autoApproval.autoApproved) {
          await notifyApprovalAutoApproved(
            organizationId,
            userId,
            { id: request.id!, name: request_name },
            autoApproval.riskLevel!,
            autoApproval.threshold!,
            baseUrl,
            entity_type === "use_case" ? requestEntityId : null,
          );
          return;
        }

        await notifyFirstStepApprovers({
          organizationId,
          requestId: request.id!,
          requestName: request_name,
          requesterId: userId,
          workflow: workflow as any,
          workflowSteps,
          baseUrl,
          entity:
            entity_type && requestEntityId
              ? { type: String(entity_type), id: requestEntityId }
              : undefined,
        });
      } catch (notifyError) {
        console.error("Failed to send approval request notifications:", notifyError);
      }
    })();

    return res.status(201).json(STATUS_CODE[201](request.toJSON()));
  } catch (error) {
    await transaction.rollback();
    logStructured(
      "error",
      "failed to create approval request",
      "createApprovalRequest",
      "approvalRequest.ctrl.ts",
    );

    if (error instanceof ForbiddenException) {
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }
    if (error instanceof ValidationException) {
      return res.status(400).json(STATUS_CODE[400](translateError(req, error)));
    }
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Get user's own approval requests
 * @route GET /api/approval-requests/my-requests
 * @access All authenticated users
 */
export async function getMyApprovalRequests(req: Request, res: Response): Promise<any> {
  logStructured(
    "processing",
    "fetching my approval requests",
    "getMyApprovalRequests",
    "approvalRequest.ctrl.ts",
  );

  try {
    const { userId, organizationId } = req;

    if (!userId || !organizationId) {
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    const requests = await getMyApprovalRequestsQuery(userId, organizationId);

    logStructured(
      "successful",
      `fetched ${requests.length} requests`,
      "getMyApprovalRequests",
      "approvalRequest.ctrl.ts",
    );

    return res.status(200).json(STATUS_CODE[200](requests));
  } catch (error) {
    logStructured(
      "error",
      "failed to fetch my requests",
      "getMyApprovalRequests",
      "approvalRequest.ctrl.ts",
    );
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Get pending approval requests for current user
 * @route GET /api/approval-requests/pending-approvals
 * @access All authenticated users
 */
export async function getPendingApprovals(req: Request, res: Response): Promise<any> {
  logStructured(
    "processing",
    "fetching pending approvals",
    "getPendingApprovals",
    "approvalRequest.ctrl.ts",
  );

  try {
    const { userId, organizationId } = req;

    if (!userId || !organizationId) {
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    const requests = await getPendingApprovalsQuery(userId, organizationId);

    logStructured(
      "successful",
      `fetched ${requests.length} pending approvals`,
      "getPendingApprovals",
      "approvalRequest.ctrl.ts",
    );

    return res.status(200).json(STATUS_CODE[200](requests));
  } catch (error) {
    logStructured(
      "error",
      "failed to fetch pending approvals",
      "getPendingApprovals",
      "approvalRequest.ctrl.ts",
    );
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Get approval request by ID with timeline
 * @route GET /api/approval-requests/:id
 * @access Requester, approver or escalation user of a step, or approvalRequest.admin
 */
export async function getApprovalRequestById(req: Request, res: Response): Promise<any> {
  logStructured(
    "processing",
    "fetching approval request by ID",
    "getApprovalRequestById",
    "approvalRequest.ctrl.ts",
  );

  try {
    const { userId, organizationId } = req;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    if (!userId || !organizationId) {
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    // id validated by validateApprovalIdParam
    const requestId = parseInt(String(id), 10);

    const request = await getApprovalRequestByIdQuery(requestId, organizationId);

    // The same 404 for a request the caller may not read, so ids are not disclosed.
    if (
      !request ||
      !(await canReadApprovalRequest(request, { userId, role: req.role! }, organizationId))
    ) {
      return res.status(404).json(STATUS_CODE[404](req.t!("Request not found")));
    }

    logStructured(
      "successful",
      `fetched approval request ${requestId}`,
      "getApprovalRequestById",
      "approvalRequest.ctrl.ts",
    );

    return res.status(200).json(STATUS_CODE[200](request));
  } catch (error) {
    logStructured(
      "error",
      "failed to fetch approval request",
      "getApprovalRequestById",
      "approvalRequest.ctrl.ts",
    );
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Approve a request
 * @route POST /api/approval-requests/:id/approve
 * @access Approvers only
 */
export async function approveRequest(req: Request, res: Response): Promise<any> {
  let override: ApprovalOverride | undefined;
  try {
    override = await resolveOverride(req);
  } catch (error) {
    return respondOverrideFailure(req, res, error, "approveRequest");
  }

  const transaction = await sequelize.transaction();

  logStructured("processing", "approving request", "approveRequest", "approvalRequest.ctrl.ts");

  try {
    const { userId, organizationId } = req;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { comments } = req.body;

    if (!userId || !organizationId) {
      await transaction.rollback();
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    // id validated by validateApprovalActionBody
    const requestId = parseInt(String(id), 10);

    // Process the approval
    const notificationInfo = await processApprovalQuery(
      requestId,
      userId,
      ApprovalResult.APPROVED,
      comments,
      organizationId,
      transaction,
      override,
    );

    await transaction.commit();

    logStructured(
      "successful",
      override
        ? `approved request ${requestId} step ${override.stepNumber} by admin override (user ${userId})`
        : `approved request ${requestId}`,
      "approveRequest",
      "approvalRequest.ctrl.ts",
    );

    // Send notifications based on approval result (async, don't block response)
    if (notificationInfo) {
      (async () => {
        try {
          const baseUrl = frontendBaseUrl();

          // Get approver name
          const approverResult = await sequelize.query<{ name: string; surname: string }>(
            `SELECT name, surname FROM users WHERE id = :userId`,
            { replacements: { userId }, type: QueryTypes.SELECT },
          );
          const approver = approverResult[0];
          const approverName = approver ? `${approver.name} ${approver.surname}`.trim() : "Someone";

          if (notificationInfo.type === "step_approvers") {
            // Notify next step approvers
            const nextStepApprovers = await sequelize.query<{ user_id: number }>(
              `SELECT DISTINCT arsa.approver_id as user_id
               FROM approval_request_step_approvals arsa
               JOIN approval_request_steps ars ON arsa.request_step_id = ars.id AND arsa.organization_id = ars.organization_id
               WHERE ars.organization_id = :organizationId AND ars.request_id = :requestId AND ars.step_number = :stepNumber`,
              {
                replacements: {
                  organizationId,
                  requestId,
                  stepNumber: notificationInfo.stepNumber,
                },
                type: QueryTypes.SELECT,
              },
            );

            // Get workflow info
            const [request] = await sequelize.query<{ workflow_id: number }>(
              `SELECT workflow_id FROM approval_requests WHERE organization_id = :organizationId AND id = :requestId`,
              { replacements: { organizationId, requestId }, type: QueryTypes.SELECT },
            );

            const [workflow] = await sequelize.query<{ workflow_title: string }>(
              `SELECT workflow_title FROM approval_workflows WHERE organization_id = :organizationId AND id = :workflowId`,
              {
                replacements: { organizationId, workflowId: request?.workflow_id },
                type: QueryTypes.SELECT,
              },
            );

            const [totalSteps] = await sequelize.query<{ count: string }>(
              `SELECT COUNT(*) as count FROM approval_request_steps WHERE organization_id = :organizationId AND request_id = :requestId`,
              { replacements: { organizationId, requestId }, type: QueryTypes.SELECT },
            );

            for (const approverRow of nextStepApprovers) {
              await notifyApprovalRequested(
                organizationId,
                approverRow.user_id,
                {
                  id: requestId,
                  name: notificationInfo.requestName,
                  workflowName: workflow?.workflow_title || "Approval workflow",
                  stepNumber: notificationInfo.stepNumber!,
                  totalSteps: parseInt(totalSteps?.count || "1", 10),
                },
                approverName,
                baseUrl,
                notificationInfo.entityType && notificationInfo.entityId
                  ? { type: notificationInfo.entityType, id: notificationInfo.entityId }
                  : undefined,
              );
            }

            // Also notify the requester about step completion progress
            if (notificationInfo.requesterId && notificationInfo.completedStep) {
              await notifyRequesterStepCompleted(
                organizationId,
                notificationInfo.requesterId,
                requestId,
                notificationInfo.requestName,
                {
                  completed_step: notificationInfo.completedStep,
                  next_step: notificationInfo.stepNumber!,
                  total_steps: parseInt(totalSteps?.count || "1", 10),
                  approver_name: approverName,
                  workflow_name: workflow?.workflow_title,
                },
                { type: notificationInfo.entityType, id: notificationInfo.entityId },
              );
            }
          } else if (
            notificationInfo.type === "requester_approved" &&
            notificationInfo.requesterId
          ) {
            // Notify requester that request is fully approved
            const [totalSteps] = await sequelize.query<{ count: string }>(
              `SELECT COUNT(*) as count FROM approval_request_steps WHERE organization_id = :organizationId AND request_id = :requestId`,
              { replacements: { organizationId, requestId }, type: QueryTypes.SELECT },
            );

            // Look up entity_type so the notification title/message
            // matches the artifact ("AI action fully approved" instead
            // of always "Use case fully approved").
            const [entityRow] = await sequelize.query<{
              entity_type: string | null;
              entity_id: number | null;
            }>(
              `SELECT entity_type, entity_id FROM approval_requests WHERE organization_id = :organizationId AND id = :requestId`,
              { replacements: { organizationId, requestId }, type: QueryTypes.SELECT },
            );

            await notifyApprovalComplete(
              organizationId,
              notificationInfo.requesterId,
              {
                id: requestId,
                name: notificationInfo.requestName,
                totalSteps: parseInt(totalSteps?.count || "1", 10),
              },
              baseUrl,
              entityRow?.entity_type ?? undefined,
              entityRow?.entity_id ?? undefined,
            );
          }
        } catch (notifyError) {
          console.error("Error sending approval notification:", notifyError);
        }
      })();
    }

    return res
      .status(200)
      .json(STATUS_CODE[200]({ message: req.t!("Request approved successfully") }));
  } catch (error) {
    await transaction.rollback();
    if (error instanceof TransientApprovalError) {
      logStructured(
        "processing",
        `transient approval failure — keeping request pending: ${error.message}`,
        "approveRequest",
        "approvalRequest.ctrl.ts",
      );
      return res.status(409).json(STATUS_CODE[409](error.message));
    }
    if (error instanceof ForbiddenException) {
      logStructured(
        "error",
        `approval forbidden: user ${req.userId} on request ${req.params.id}: ${error.message}`,
        "approveRequest",
        "approvalRequest.ctrl.ts",
      );
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }
    if (error instanceof ValidationException) {
      logStructured(
        "processing",
        `approval refused: ${error.message}`,
        "approveRequest",
        "approvalRequest.ctrl.ts",
      );
      return res.status(409).json(STATUS_CODE[409](translateError(req, error)));
    }
    logStructured(
      "error",
      "failed to approve request",
      "approveRequest",
      "approvalRequest.ctrl.ts",
    );
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Reject a request
 * @route POST /api/approval-requests/:id/reject
 * @access Approvers only
 */
export async function rejectRequest(req: Request, res: Response): Promise<any> {
  let override: ApprovalOverride | undefined;
  try {
    override = await resolveOverride(req);
  } catch (error) {
    return respondOverrideFailure(req, res, error, "rejectRequest");
  }

  const transaction = await sequelize.transaction();

  logStructured("processing", "rejecting request", "rejectRequest", "approvalRequest.ctrl.ts");

  try {
    const { userId, organizationId } = req;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { comments } = req.body;

    if (!userId || !organizationId) {
      await transaction.rollback();
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    // id validated by validateApprovalActionBody
    const requestId = parseInt(String(id), 10);

    // Process the rejection
    const notificationInfo = await processApprovalQuery(
      requestId,
      userId,
      ApprovalResult.REJECTED,
      comments,
      organizationId,
      transaction,
      override,
    );

    await transaction.commit();

    logStructured(
      "successful",
      override
        ? `rejected request ${requestId} step ${override.stepNumber} by admin override (user ${userId})`
        : `rejected request ${requestId}`,
      "rejectRequest",
      "approvalRequest.ctrl.ts",
    );

    // Send rejection notification to requester (async, don't block response)
    if (notificationInfo?.type === "requester_rejected" && notificationInfo.requesterId) {
      (async () => {
        try {
          const baseUrl = frontendBaseUrl();

          // Get rejector name
          const rejectorResult = await sequelize.query<{ name: string; surname: string }>(
            `SELECT name, surname FROM users WHERE id = :userId`,
            { replacements: { userId }, type: QueryTypes.SELECT },
          );
          const rejector = rejectorResult[0];
          const rejectorName = rejector ? `${rejector.name} ${rejector.surname}`.trim() : "Someone";

          // Get requester name
          const requesterResult = await sequelize.query<{ name: string; surname: string }>(
            `SELECT name, surname FROM users WHERE id = :requesterId`,
            {
              replacements: { requesterId: notificationInfo.requesterId },
              type: QueryTypes.SELECT,
            },
          );
          const requester = requesterResult[0];
          const requesterName = requester
            ? `${requester.name} ${requester.surname}`.trim()
            : "User";

          // A rejected policy or use case links to that item, where the
          // requester sees the outcome and can resubmit it (a policy after
          // editing, a use case with "Resubmit for approval"). Other entities
          // link to the request in the approvals modal.
          const linked = approvalLinkedEntity(
            notificationInfo.entityType,
            notificationInfo.entityId,
          );
          const requestUrl = linked
            ? `${baseUrl}${buildEntityUrl(linked.type, linked.id)}`
            : `${baseUrl}${approvalRequestPath(requestId)}`;

          // Send rejection notification
          await sendInAppNotification(
            organizationId,
            {
              user_id: notificationInfo.requesterId!,
              type: NotificationType.APPROVAL_REJECTED,
              title: "Approval request rejected",
              message: `${rejectorName} rejected your approval request: ${notificationInfo.requestName}`,
              // Other entities name no entity: labelling them a use case with
              // the request's id pointed at an unrelated use case. The
              // column's enum does not cover every approval entity type, so
              // they are left empty rather than mapped.
              entity_type: linked?.type,
              entity_id: linked?.id,
              entity_name: notificationInfo.requestName,
              action_url: requestUrl,
            },
            true,
            {
              template: EMAIL_TEMPLATES.APPROVAL_REJECTED,
              subject: `Rejected: ${notificationInfo.requestName}`,
              variables: {
                requester_name: requesterName,
                rejector_name: rejectorName,
                request_name: notificationInfo.requestName,
                rejection_reason: comments || "No reason provided",
                request_url: requestUrl,
              },
            },
          );
        } catch (notifyError) {
          console.error("Error sending rejection notification:", notifyError);
        }
      })();
    }

    return res
      .status(200)
      .json(STATUS_CODE[200]({ message: req.t!("Request rejected successfully") }));
  } catch (error) {
    await transaction.rollback();
    if (error instanceof ForbiddenException) {
      logStructured(
        "error",
        `rejection forbidden: user ${req.userId} on request ${req.params.id}: ${error.message}`,
        "rejectRequest",
        "approvalRequest.ctrl.ts",
      );
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }
    if (error instanceof ValidationException) {
      logStructured(
        "processing",
        `rejection refused: ${error.message}`,
        "rejectRequest",
        "approvalRequest.ctrl.ts",
      );
      return res.status(409).json(STATUS_CODE[409](translateError(req, error)));
    }
    logStructured("error", "failed to reject request", "rejectRequest", "approvalRequest.ctrl.ts");
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Withdraw a request
 * @route POST /api/approval-requests/:id/withdraw
 * @access Requestor only
 */
export async function withdrawRequest(req: Request, res: Response): Promise<any> {
  const transaction = await sequelize.transaction();

  logStructured("processing", "withdrawing request", "withdrawRequest", "approvalRequest.ctrl.ts");

  try {
    const { userId, organizationId } = req;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    if (!userId || !organizationId) {
      await transaction.rollback();
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    // id validated by validateApprovalIdParam
    const requestId = parseInt(String(id), 10);

    // Verify user is the requestor
    const request = await getApprovalRequestByIdQuery(requestId, organizationId, transaction);
    if (!request || request.requested_by !== userId) {
      await transaction.rollback();
      return res
        .status(403)
        .json(STATUS_CODE[403](req.t!("Only the requestor can withdraw this request")));
    }

    // A decided request keeps its outcome: withdrawing it would move its
    // entity (a use case, a policy) back as if it had never been decided.
    if (request.status !== ApprovalRequestStatus.PENDING) {
      await transaction.rollback();
      return res
        .status(409)
        .json(STATUS_CODE[409](req.t!("Only a pending request can be withdrawn")));
    }

    await withdrawApprovalRequestQuery(requestId, organizationId, transaction, {
      changedBy: userId,
    });

    await transaction.commit();

    logStructured(
      "successful",
      `withdrew request ${requestId}`,
      "withdrawRequest",
      "approvalRequest.ctrl.ts",
    );

    return res
      .status(200)
      .json(STATUS_CODE[200]({ message: req.t!("Request withdrawn successfully") }));
  } catch (error) {
    await transaction.rollback();
    logStructured(
      "error",
      "failed to withdraw request",
      "withdrawRequest",
      "approvalRequest.ctrl.ts",
    );
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Get all approval requests (admin view)
 * @route GET /api/approval-requests
 * @access Admin only
 */
export async function getAllApprovalRequests(req: Request, res: Response): Promise<any> {
  logStructured(
    "processing",
    "fetching all approval requests",
    "getAllApprovalRequests",
    "approvalRequest.ctrl.ts",
  );

  try {
    const { organizationId } = req;

    if (!organizationId) {
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    const requests = await sequelize.query(
      `SELECT * FROM approval_requests WHERE organization_id = :organizationId ORDER BY created_at DESC`,
      {
        replacements: { organizationId },
        type: "SELECT",
      },
    );

    logStructured(
      "successful",
      `fetched ${requests.length} requests`,
      "getAllApprovalRequests",
      "approvalRequest.ctrl.ts",
    );

    return res.status(200).json(STATUS_CODE[200](requests));
  } catch (error) {
    logStructured(
      "error",
      "failed to fetch all requests",
      "getAllApprovalRequests",
      "approvalRequest.ctrl.ts",
    );
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}
