import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { ApprovalWorkflowModel } from "../domain.layer/models/approvalWorkflow/approvalWorkflow.model";
import { ApprovalWorkflowStepModel } from "../domain.layer/models/approvalWorkflow/approvalWorkflowStep.model";
import { ApprovalStepApproversModel } from "../domain.layer/models/approvalWorkflow/approvalStepApprovers.model";
import { EntityType } from "../domain.layer/enums/approval-workflow.enum";
import { ValidationException } from "../domain.layer/exceptions/custom.exception";

/**
 * Workflow steps with their approvers, for many workflows at once: one steps
 * query and one approvers query instead of one query per workflow and one per
 * step. Approvers are attached with setDataValue so they survive toJSON().
 */
const getWorkflowStepsForWorkflowIdsQuery = async (
  workflowIds: number[],
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<Map<number, ApprovalWorkflowStepModel[]>> => {
  const stepsByWorkflow = new Map<number, ApprovalWorkflowStepModel[]>();
  if (workflowIds.length === 0) return stepsByWorkflow;

  const steps = await sequelize.query(
    `SELECT * FROM approval_workflow_steps
     WHERE organization_id = :organizationId
       AND workflow_id IN (:workflowIds)
     ORDER BY step_number ASC`,
    {
      replacements: { organizationId, workflowIds },
      mapToModel: true,
      model: ApprovalWorkflowStepModel,
      ...(transaction && { transaction }),
    },
  );

  const stepIds = steps.map((s) => s.id).filter((id): id is number => typeof id === "number");
  const approverRows = (
    stepIds.length > 0
      ? await sequelize.query(
          `SELECT * FROM approval_step_approvers WHERE organization_id = :organizationId AND workflow_step_id IN (:stepIds)`,
          {
            replacements: { organizationId, stepIds },
            mapToModel: true,
            model: ApprovalStepApproversModel,
            ...(transaction && { transaction }),
          },
        )
      : []
  ) as ApprovalStepApproversModel[];
  const approversByStep = new Map<number, ApprovalStepApproversModel[]>();
  for (const approver of approverRows) {
    const bucket = approversByStep.get(approver.workflow_step_id!);
    if (bucket) {
      bucket.push(approver);
    } else {
      approversByStep.set(approver.workflow_step_id!, [approver]);
    }
  }

  for (const step of steps) {
    step.setDataValue("approvers", approversByStep.get(step.id!) ?? []);
    const bucket = stepsByWorkflow.get(step.workflow_id!);
    if (bucket) {
      bucket.push(step);
    } else {
      stepsByWorkflow.set(step.workflow_id!, [step]);
    }
  }

  return stepsByWorkflow;
};

/**
 * Get all approval workflows for an organization
 */
export const getAllApprovalWorkflowsQuery = async (
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<ApprovalWorkflowModel[]> => {
  const workflows = await sequelize.query(
    `SELECT * FROM approval_workflows WHERE organization_id = :organizationId AND is_active = true ORDER BY created_at DESC`,
    {
      replacements: { organizationId },
      mapToModel: true,
      model: ApprovalWorkflowModel,
      ...(transaction && { transaction }),
    },
  );

  // Load steps for all workflows in one batched read
  const stepsByWorkflow = await getWorkflowStepsForWorkflowIdsQuery(
    workflows.map((w) => w.id!),
    organizationId,
    transaction,
  );
  for (const workflow of workflows) {
    workflow.setDataValue("steps", stepsByWorkflow.get(workflow.id!) ?? []);
  }

  return workflows;
};

/**
 * Get approval workflow by ID
 */
export const getApprovalWorkflowByIdQuery = async (
  workflowId: number,
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<ApprovalWorkflowModel | null> => {
  const workflows = await sequelize.query(
    `SELECT * FROM approval_workflows WHERE organization_id = :organizationId AND id = :workflowId`,
    {
      replacements: { organizationId, workflowId },
      mapToModel: true,
      model: ApprovalWorkflowModel,
      ...(transaction && { transaction }),
    },
  );

  if (!workflows || workflows.length === 0) {
    return null;
  }

  const workflow = workflows[0];

  // Load steps
  const steps = await getWorkflowStepsQuery(workflowId, organizationId, transaction);

  // Set steps on workflow instance
  workflow.setDataValue("steps", steps);

  return workflow;
};

/**
 * Get workflow steps with approvers
 */
export const getWorkflowStepsQuery = async (
  workflowId: number,
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<ApprovalWorkflowStepModel[]> => {
  const stepsByWorkflow = await getWorkflowStepsForWorkflowIdsQuery(
    [workflowId],
    organizationId,
    transaction,
  );
  return stepsByWorkflow.get(workflowId) ?? [];
};

/**
 * Insert a workflow's steps and their approvers in two multi-row inserts.
 * RETURNING rows are paired back to the step data by step_number, since
 * Postgres does not guarantee RETURNING order.
 */
const insertWorkflowStepsAndApproversBatch = async (
  workflowId: number,
  steps: Array<{
    step_name: string;
    description?: string;
    approver_ids: number[];
    requires_all_approvers: boolean;
    sla_hours?: number | null;
    escalation_user_id?: number | null;
  }>,
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  if (steps.length === 0) return;

  // Every path that writes steps comes through here.
  const approverIds = [...new Set(steps.flatMap((s) => s.approver_ids).map(Number))];
  if (approverIds.length > 0) {
    const members = await sequelize.query(
      `SELECT user_id FROM organization_members
        WHERE organization_id = :organizationId AND user_id IN (:approverIds)`,
      { replacements: { organizationId, approverIds }, type: QueryTypes.SELECT, transaction },
    );
    if (members.length !== approverIds.length) {
      const message = "Step approvers must be members of this organization";
      throw new ValidationException(message, "approver_ids", undefined, { i18nKey: message });
    }
  }

  const stepReplacements: Record<string, any> = {
    organizationId,
    workflow_id: workflowId,
  };
  const stepClauses = steps.map((stepData, i) => {
    stepReplacements[`step_number_${i}`] = i + 1;
    stepReplacements[`step_name_${i}`] = stepData.step_name;
    stepReplacements[`description_${i}`] = stepData.description || null;
    stepReplacements[`requires_all_approvers_${i}`] = stepData.requires_all_approvers;
    stepReplacements[`sla_hours_${i}`] = stepData.sla_hours ?? null;
    stepReplacements[`escalation_user_id_${i}`] = stepData.escalation_user_id ?? null;
    return `(:organizationId, :workflow_id, :step_number_${i}, :step_name_${i}, :description_${i}, :requires_all_approvers_${i}, :sla_hours_${i}, :escalation_user_id_${i}, NOW())`;
  });
  const insertedSteps = (await sequelize.query(
    `INSERT INTO approval_workflow_steps
     (organization_id, workflow_id, step_number, step_name, description, requires_all_approvers, sla_hours, escalation_user_id, created_at)
     VALUES ${stepClauses.join(", ")}
     RETURNING id, step_number`,
    {
      replacements: stepReplacements,
      type: QueryTypes.SELECT,
      transaction,
    },
  )) as { id: number; step_number: number }[];
  const stepIdByNumber = new Map(insertedSteps.map((s) => [s.step_number, s.id]));

  const approverReplacements: Record<string, any> = { organizationId };
  const approverClauses: string[] = [];
  steps.forEach((stepData, i) => {
    const stepId = stepIdByNumber.get(i + 1)!;
    for (const approverId of stepData.approver_ids) {
      const k = approverClauses.length;
      approverReplacements[`step_id_${k}`] = stepId;
      approverReplacements[`approver_id_${k}`] = approverId;
      approverClauses.push(`(:organizationId, :step_id_${k}, :approver_id_${k}, NOW())`);
    }
  });
  if (approverClauses.length > 0) {
    await sequelize.query(
      `INSERT INTO approval_step_approvers
       (organization_id, workflow_step_id, approver_id, created_at)
       VALUES ${approverClauses.join(", ")}`,
      {
        replacements: approverReplacements,
        transaction,
      },
    );
  }
};

/**
 * Create new approval workflow
 */
export const createApprovalWorkflowQuery = async (
  workflowData: {
    workflow_title: string;
    entity_type: EntityType;
    description?: string;
    auto_approve_max_risk?: string | null;
    created_by: number;
    steps: Array<{
      step_name: string;
      description?: string;
      approver_ids: number[];
      requires_all_approvers: boolean;
      sla_hours?: number | null;
      escalation_user_id?: number | null;
    }>;
  },
  organizationId: number,
  transaction: Transaction,
): Promise<ApprovalWorkflowModel> => {
  // Create workflow
  const [workflow] = await sequelize.query(
    `INSERT INTO approval_workflows
     (organization_id, workflow_title, entity_type, description, auto_approve_max_risk, created_by, is_active, created_at, updated_at)
     VALUES (:organizationId, :workflow_title, :entity_type, :description, :auto_approve_max_risk, :created_by, true, NOW(), NOW())
     RETURNING *`,
    {
      replacements: {
        organizationId,
        workflow_title: workflowData.workflow_title,
        entity_type: workflowData.entity_type,
        description: workflowData.description || null,
        auto_approve_max_risk: workflowData.auto_approve_max_risk ?? null,
        created_by: workflowData.created_by,
      },
      mapToModel: true,
      model: ApprovalWorkflowModel,
      transaction,
    },
  );

  // Create steps and approvers in two multi-row inserts
  await insertWorkflowStepsAndApproversBatch(
    (workflow as any).id,
    workflowData.steps,
    organizationId,
    transaction,
  );

  // Fetch and return the complete workflow with steps
  const createdWorkflow = await getApprovalWorkflowByIdQuery(
    (workflow as any).id,
    organizationId,
    transaction,
  );

  if (!createdWorkflow) {
    throw new Error("Failed to retrieve created workflow");
  }

  return createdWorkflow;
};

/**
 * Update approval workflow
 */
export const updateApprovalWorkflowQuery = async (
  workflowId: number,
  workflowData: {
    workflow_title?: string;
    description?: string;
    auto_approve_max_risk?: string | null;
    steps?: Array<{
      step_name: string;
      description?: string;
      approver_ids: number[];
      requires_all_approvers: boolean;
      sla_hours?: number | null;
      escalation_user_id?: number | null;
    }>;
  },
  organizationId: number,
  transaction: Transaction,
): Promise<ApprovalWorkflowModel | null> => {
  // Update workflow. auto_approve_max_risk is only touched when the key is
  // present in the payload, so callers can clear it with an explicit null.
  await sequelize.query(
    `UPDATE approval_workflows
     SET workflow_title = COALESCE(:workflow_title, workflow_title),
         description = COALESCE(:description, description),
         auto_approve_max_risk = CASE
           WHEN :auto_approve_max_risk_provided THEN :auto_approve_max_risk
           ELSE auto_approve_max_risk
         END,
         updated_at = NOW()
     WHERE organization_id = :organizationId AND id = :workflowId`,
    {
      replacements: {
        organizationId,
        workflowId,
        workflow_title: workflowData.workflow_title || null,
        description: workflowData.description || null,
        auto_approve_max_risk: workflowData.auto_approve_max_risk ?? null,
        auto_approve_max_risk_provided: workflowData.auto_approve_max_risk !== undefined,
      },
      transaction,
    },
  );

  // If steps are provided, delete old steps and create new ones
  if (workflowData.steps) {
    // Delete old approvers
    await sequelize.query(
      `DELETE FROM approval_step_approvers
       WHERE organization_id = :organizationId
         AND workflow_step_id IN (
           SELECT id FROM approval_workflow_steps WHERE organization_id = :organizationId AND workflow_id = :workflowId
         )`,
      {
        replacements: { organizationId, workflowId },
        transaction,
      },
    );

    // Delete old steps
    await sequelize.query(
      `DELETE FROM approval_workflow_steps WHERE organization_id = :organizationId AND workflow_id = :workflowId`,
      {
        replacements: { organizationId, workflowId },
        transaction,
      },
    );

    // Create new steps and approvers in two multi-row inserts
    await insertWorkflowStepsAndApproversBatch(
      workflowId,
      workflowData.steps,
      organizationId,
      transaction,
    );
  }

  return await getApprovalWorkflowByIdQuery(workflowId, organizationId, transaction);
};

/**
 * Delete (soft delete) approval workflow
 */
export const deleteApprovalWorkflowQuery = async (
  workflowId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE approval_workflows
     SET is_active = false, updated_at = NOW()
     WHERE organization_id = :organizationId AND id = :workflowId`,
    {
      replacements: { organizationId, workflowId },
      transaction,
    },
  );
};
