/**
 * Risk service — shared business logic for risk creation and update.
 *
 * Extracted from risks.ctrl.ts so the HTTP controller, the AI action executor
 * and the MCP tools share the same in-transaction steps (FAIR validation,
 * write, change-history write). Post-commit side effects (logEvent, portfolio
 * snapshot, risk-owner notification) remain the caller's responsibility.
 */

import { Transaction } from "sequelize";
import {
  createRiskQuery,
  lockRiskApprovalQuery,
  setRisksFieldInBulkQuery,
  updateRiskByIdQuery,
} from "../utils/risk.utils";
import type { RiskViewer } from "../utils/riskVisibility.utils";
import {
  recordFieldChangesBulk,
  trackEntityChanges,
  writtenValues,
} from "../utils/changeHistory.base.utils";
import { RiskModel } from "../domain.layer/models/risks/risk.model";
import { IRisk } from "../domain.layer/interfaces/I.risk";
import {
  recordMultipleFieldChanges,
  recordProjectRiskCreation,
  trackProjectRiskChanges,
} from "../utils/projectRiskChangeHistory.utils";
import {
  calculateRiskLevel,
  computeRiskLevelUpdates,
  normalizeCurrentRiskLevel,
} from "../utils/riskLevel.utils";
import { computeDerivedFields } from "../utils/quantitativeRisk.utils";
import { validateQuantitativeRiskFields } from "../utils/validations/quantitativeRiskValidation.utils";
import { ValidationError } from "../utils/validations/validation.utils";
import { ValidationException } from "../domain.layer/exceptions/custom.exception";
import { resolveRiskApproval } from "../utils/riskApproval.utils";

export type CreateRiskServiceInput = Partial<RiskModel> & {
  projects?: number[];
  frameworks?: number[];
};

export interface CreateRiskServiceContext {
  userId: number;
  organizationId: number;
  /**
   * The acting user as the risk visibility rule sees them. Unless they see
   * every risk, the use cases a risk is linked to must be ones they can write
   * to. MCP (Admin-only) and intake approval (ruling J8) pass
   * SYSTEM_RISK_VIEWER.
   */
  viewer: RiskViewer;
  /**
   * Whether the caller may decide any risk's approval (organization.admin,
   * see callerCanDecideAnyRisk). Otherwise only the risk's approver may set
   * or undo Approved and Rejected (ruling K3). MCP (Admin-only) and system
   * writers that set no approval decision pass true.
   */
  callerIsAdmin: boolean;
}

/**
 * Create a project risk. Runs inside the provided transaction.
 *
 * Steps:
 *  1. Normalize risk_owner (0 → null) — matches the existing controller behavior
 *  2. If FAIR quantitative fields are present: validate + compute derived fields
 *  2b. Resolve the approver and approval status (throws RiskApprovalForbiddenError)
 *  3. INSERT into risks table (+ projects_risks and frameworks_risks junctions)
 *  4. Record creation in change history
 *
 * Caller is responsible for committing the transaction and running any
 * post-commit side effects (logEvent, portfolio snapshot, notifications).
 */
export async function createRiskService(
  input: CreateRiskServiceInput,
  ctx: CreateRiskServiceContext,
  transaction: Transaction,
): Promise<RiskModel> {
  // 1. Normalize risk_owner (matches original controller behavior: 0 → null).
  //    Must be `null` (not `undefined`) because `createRiskQuery` forwards
  //    this value straight into Sequelize named replacements, and Sequelize
  //    rejects `undefined` with "no entry in the replacement map". RiskModel
  //    types risk_owner as `number | undefined`, so we cast.
  const projectRiskData: CreateRiskServiceInput = {
    ...input,
    risk_owner: (input.risk_owner && Number(input.risk_owner) !== 0
      ? Number(input.risk_owner)
      : null) as unknown as number | undefined,
  };

  // 2. FAIR validation + derived field computation (only if present)
  if (projectRiskData.event_frequency_min != null || projectRiskData.ale_estimate != null) {
    const fairErrors = validateQuantitativeRiskFields(projectRiskData as Record<string, unknown>);
    if (fairErrors.length > 0) {
      throw new ValidationException(
        `Quantitative risk validation failed: ${fairErrors.join("; ")}`,
        "quantitative_risk_fields",
        projectRiskData,
      );
    }
    const derived = computeDerivedFields(projectRiskData);
    Object.assign(projectRiskData, derived);
  }

  // 2b. Approval status: one of the four values, Pending when an approver is
  //     named, and a decision only from the approver or an Admin.
  const approval = resolveRiskApproval({
    existing: null,
    submitted: {
      risk_approval: projectRiskData.risk_approval,
      approval_status: projectRiskData.approval_status,
    },
    callerId: ctx.userId,
    callerIsAdmin: ctx.callerIsAdmin,
  });

  // Build a payload where every column `createRiskQuery` reads is present
  // with an explicit value. `createRiskQuery` forwards values straight into
  // Sequelize named replacements, and Sequelize rejects `undefined` with
  // "no entry in the replacement map". The UI path never hits this because
  // the form submits all fields; the AI path does, because the LLM only
  // sends fields it chose to populate.
  const normalized = {
    risk_name: projectRiskData.risk_name,
    risk_owner: projectRiskData.risk_owner ?? null,
    ai_lifecycle_phase: projectRiskData.ai_lifecycle_phase ?? null,
    risk_description: projectRiskData.risk_description ?? null,
    risk_category: projectRiskData.risk_category ?? [],
    impact: projectRiskData.impact ?? null,
    assessment_mapping: projectRiskData.assessment_mapping ?? null,
    controls_mapping: projectRiskData.controls_mapping ?? null,
    likelihood: projectRiskData.likelihood ?? null,
    severity: projectRiskData.severity ?? null,
    // Computed here, never taken from the client (R-M4).
    risk_level_autocalculated: calculateRiskLevel(
      projectRiskData.likelihood,
      projectRiskData.severity,
    ),
    review_notes: projectRiskData.review_notes ?? null,
    // Every mitigation field is optional. An empty enum or date ("") is stored
    // as none, as the update does (updateRiskByIdQuery).
    mitigation_status: projectRiskData.mitigation_status || null,
    current_risk_level: normalizeCurrentRiskLevel(projectRiskData.current_risk_level || null),
    deadline: projectRiskData.deadline || null,
    mitigation_plan: projectRiskData.mitigation_plan ?? null,
    implementation_strategy: projectRiskData.implementation_strategy ?? null,
    mitigation_evidence_document: projectRiskData.mitigation_evidence_document ?? null,
    likelihood_mitigation: projectRiskData.likelihood_mitigation || null,
    risk_severity: projectRiskData.risk_severity || null,
    final_risk_level: calculateRiskLevel(
      projectRiskData.likelihood_mitigation,
      projectRiskData.risk_severity,
    ),
    risk_approval: approval.risk_approval,
    approval_status: approval.approval_status,
    date_of_assessment: projectRiskData.date_of_assessment || null,
    is_demo: projectRiskData.is_demo ?? false,
    // FAIR quantitative fields — createRiskQuery already uses `?? null` on
    // these internally, but we mirror that here for uniformity.
    event_frequency_min: projectRiskData.event_frequency_min ?? null,
    event_frequency_likely: projectRiskData.event_frequency_likely ?? null,
    event_frequency_max: projectRiskData.event_frequency_max ?? null,
    loss_regulatory_min: projectRiskData.loss_regulatory_min ?? null,
    loss_regulatory_likely: projectRiskData.loss_regulatory_likely ?? null,
    loss_regulatory_max: projectRiskData.loss_regulatory_max ?? null,
    loss_operational_min: projectRiskData.loss_operational_min ?? null,
    loss_operational_likely: projectRiskData.loss_operational_likely ?? null,
    loss_operational_max: projectRiskData.loss_operational_max ?? null,
    loss_litigation_min: projectRiskData.loss_litigation_min ?? null,
    loss_litigation_likely: projectRiskData.loss_litigation_likely ?? null,
    loss_litigation_max: projectRiskData.loss_litigation_max ?? null,
    loss_reputational_min: projectRiskData.loss_reputational_min ?? null,
    loss_reputational_likely: projectRiskData.loss_reputational_likely ?? null,
    loss_reputational_max: projectRiskData.loss_reputational_max ?? null,
    total_loss_likely: projectRiskData.total_loss_likely ?? null,
    ale_estimate: projectRiskData.ale_estimate ?? null,
    control_effectiveness: projectRiskData.control_effectiveness ?? null,
    residual_ale: projectRiskData.residual_ale ?? null,
    mitigation_cost_annual: projectRiskData.mitigation_cost_annual ?? null,
    roi_percentage: projectRiskData.roi_percentage ?? null,
    benchmark_id: projectRiskData.benchmark_id ?? null,
    currency: projectRiskData.currency ?? "USD",
    projects: projectRiskData.projects ?? [],
    frameworks: projectRiskData.frameworks ?? [],
  };

  // 3. Insert risk + junctions. The cast matches the original controller:
  //    Sequelize's Partial<RiskModel> doesn't compose cleanly with the extra
  //    projects/frameworks fields due to method type variance.
  const newRisk = await createRiskQuery(
    normalized as unknown as Partial<RiskModel & { projects: number[]; frameworks: number[] }>,
    ctx.organizationId,
    transaction,
    { viewer: ctx.viewer },
  );

  if (!newRisk) {
    throw new Error("createRiskQuery returned null");
  }

  // 4. Change history (in the same transaction)
  await recordProjectRiskCreation(
    newRisk.id!,
    ctx.userId,
    ctx.organizationId,
    projectRiskData,
    transaction,
  );

  return newRisk;
}

/**
 * Thrown when the FAIR quantitative fields do not validate.
 *
 * Carries the individual messages because the controller answers 400 with the
 * whole list, not a single sentence, and the MCP tool reads the same list back
 * to the model so it can correct the call.
 */
export class QuantitativeRiskValidationError extends Error {
  constructor(public readonly errors: ValidationError[]) {
    super("Quantitative risk validation failed");
    this.name = "QuantitativeRiskValidationError";
  }
}

export type UpdateRiskServiceInput = CreateRiskServiceInput;

/**
 * Update a project risk. Runs inside the provided transaction.
 *
 * Steps:
 *  1. Normalize risk_owner (0 → null) — matches the existing controller behavior
 *  2. If FAIR fields are in play: merge them over the stored row, validate the
 *     merged set, then recompute the derived fields
 *  2c. If the approver or approval status was sent: resolve what is stored
 *     (throws RiskApprovalForbiddenError)
 *  3. UPDATE the risk (+ projects_risks and frameworks_risks junctions)
 *  4. Diff the stored row before and after the write, so history records the
 *     values as stored ('' vs NULL and calendar dates normalised), not as sent
 *  5. Record the diff in change history
 *
 * A bulk edit passes recordSnapshots: false and runAutomations: false, and
 * records the risk history snapshots and runs the risk_updated automation once
 * for the whole batch.
 *
 * `existingRisk` is the caller's — it already had to load the row to answer
 * "no such risk", so it is passed in rather than read twice.
 *
 * Caller is responsible for committing the transaction and running any
 * post-commit side effects (logEvent, portfolio snapshot, risk-link recompute,
 * risk-owner notification).
 */
export async function updateRiskService(
  riskId: number,
  input: UpdateRiskServiceInput,
  existingRisk: IRisk,
  ctx: CreateRiskServiceContext,
  transaction: Transaction,
  {
    recordSnapshots = true,
    runAutomations = true,
  }: { recordSnapshots?: boolean; runAutomations?: boolean } = {},
): Promise<RiskModel | null> {
  // 1. Convert optional FK fields (0 => NULL), as the controller did. Only
  //    when the caller sent risk_owner: setting it on every partial edit
  //    logged a false "Risk owner → -" change (R-H2).
  const updateData = { ...input } as Partial<
    RiskModel & { projects: number[]; frameworks: number[] }
  >;
  if ("risk_owner" in input) {
    updateData.risk_owner = (input.risk_owner && Number(input.risk_owner) !== 0
      ? Number(input.risk_owner)
      : null) as unknown as number | undefined;
  }

  if (updateData.current_risk_level !== undefined) {
    updateData.current_risk_level = normalizeCurrentRiskLevel(updateData.current_risk_level);
  }

  // 2. Any one of these three arriving means the whole FAIR set is recomputed,
  //    so the stored values are merged in first — validating only the incoming
  //    subset would pass a set that is inconsistent once combined.
  if (
    updateData.event_frequency_min !== undefined ||
    updateData.control_effectiveness !== undefined ||
    updateData.mitigation_cost_annual !== undefined
  ) {
    const mergedFairFields = {
      event_frequency_min: updateData.event_frequency_min ?? existingRisk.event_frequency_min,
      event_frequency_likely:
        updateData.event_frequency_likely ?? existingRisk.event_frequency_likely,
      event_frequency_max: updateData.event_frequency_max ?? existingRisk.event_frequency_max,
      loss_regulatory_min: updateData.loss_regulatory_min ?? existingRisk.loss_regulatory_min,
      loss_regulatory_likely:
        updateData.loss_regulatory_likely ?? existingRisk.loss_regulatory_likely,
      loss_regulatory_max: updateData.loss_regulatory_max ?? existingRisk.loss_regulatory_max,
      loss_operational_min: updateData.loss_operational_min ?? existingRisk.loss_operational_min,
      loss_operational_likely:
        updateData.loss_operational_likely ?? existingRisk.loss_operational_likely,
      loss_operational_max: updateData.loss_operational_max ?? existingRisk.loss_operational_max,
      loss_litigation_min: updateData.loss_litigation_min ?? existingRisk.loss_litigation_min,
      loss_litigation_likely:
        updateData.loss_litigation_likely ?? existingRisk.loss_litigation_likely,
      loss_litigation_max: updateData.loss_litigation_max ?? existingRisk.loss_litigation_max,
      loss_reputational_min: updateData.loss_reputational_min ?? existingRisk.loss_reputational_min,
      loss_reputational_likely:
        updateData.loss_reputational_likely ?? existingRisk.loss_reputational_likely,
      loss_reputational_max: updateData.loss_reputational_max ?? existingRisk.loss_reputational_max,
      control_effectiveness: updateData.control_effectiveness ?? existingRisk.control_effectiveness,
      mitigation_cost_annual:
        updateData.mitigation_cost_annual ?? existingRisk.mitigation_cost_annual,
    };

    const fairErrors = validateQuantitativeRiskFields(mergedFairFields as Record<string, unknown>);
    if (fairErrors.length > 0) {
      throw new QuantitativeRiskValidationError(fairErrors);
    }
    Object.assign(updateData, computeDerivedFields(mergedFairFields));
  }

  // 2b. The inherent and residual levels are computed here, never taken from
  //     the client (R-M4). Recompute from the merged row only when one of the
  //     inputs was sent; a level the inputs cannot produce is not written.
  delete updateData.risk_level_autocalculated;
  delete updateData.final_risk_level;
  Object.assign(updateData, computeRiskLevelUpdates(updateData, existingRisk));

  // 2c. Approval. Only when the caller sent the approver or the status, so an
  //     edit that names neither (a bulk action, a partial MCP update) leaves
  //     them as stored. A status that is not one of the four is ignored.
  //     The stored values are re-read under a row lock, so a concurrent save
  //     that changed the approver is seen here (the caller's read happened
  //     before the transaction).
  if (input.risk_approval !== undefined || input.approval_status !== undefined) {
    const locked = await lockRiskApprovalQuery(riskId, ctx.organizationId, transaction);
    if (locked) {
      existingRisk = {
        ...existingRisk,
        risk_approval: locked.risk_approval as number,
        approval_status: locked.approval_status as string,
      };
    }
    const approval = resolveRiskApproval({
      existing: {
        risk_approval: existingRisk.risk_approval ?? null,
        approval_status: existingRisk.approval_status ?? null,
      },
      submitted: {
        risk_approval: input.risk_approval,
        approval_status: input.approval_status,
      },
      callerId: ctx.userId,
      callerIsAdmin: ctx.callerIsAdmin,
    });
    if (input.risk_approval !== undefined) {
      updateData.risk_approval = approval.risk_approval as unknown as number;
    }
    if (approval.approval_status !== existingRisk.approval_status) {
      updateData.approval_status = approval.approval_status;
    } else {
      delete updateData.approval_status;
    }
  }

  // 3. Write. An absent projects/frameworks list is sent as empty, as before.
  const updatedRisk = await updateRiskByIdQuery(
    riskId,
    {
      ...updateData,
      projects: input.projects || [],
      frameworks: input.frameworks || [],
    },
    ctx.organizationId,
    transaction,
    { recordSnapshots, runAutomations, viewer: ctx.viewer },
  );

  // 4. Change history (in the same transaction). Diff the row as written:
  //    the query stores dates at noon UTC, turns "" and user 0 into NULL and
  //    skips an empty risk_name, so the request values can differ from it.
  const changes = updatedRisk
    ? await trackProjectRiskChanges(
        existingRisk as RiskModel,
        writtenValues(updatedRisk, updateData as Record<string, unknown>) as Partial<RiskModel>,
      )
    : [];
  if (updatedRisk && changes.length > 0) {
    await recordMultipleFieldChanges(riskId, ctx.userId, ctx.organizationId, changes, transaction);
  }

  return updatedRisk;
}

/**
 * The bulk owner or category edit (PATCH /projectRisks/bulk): what
 * updateRiskService does for each risk when the input is only risk_owner or
 * only risk_category, done for all of them at once. One UPDATE writes the
 * value, the change history is diffed as updateRiskService diffs it (each
 * distinct value formatted once) and written in one INSERT.
 *
 * The caller has checked, in this transaction, that the user may edit every
 * risk and that the new owner belongs to the organization, and passes only
 * the risks whose value actually changes, as read in this transaction. The
 * caller records the snapshots and runs the automation once for the batch.
 *
 * Returns each updated risk with the row before the edit, in the order of
 * `risks`.
 */
export async function setRisksFieldInBulkService(
  risks: IRisk[],
  change: { risk_owner: number } | { risk_category: string[] },
  ctx: { userId: number; organizationId: number },
  transaction: Transaction,
): Promise<Array<{ before: IRisk; after: RiskModel }>> {
  if (risks.length === 0) return [];
  const updatedRows = await setRisksFieldInBulkQuery(
    risks.map((risk) => Number(risk.id)),
    change,
    ctx.organizationId,
    transaction,
  );
  const updatedById = new Map(updatedRows.map((row) => [Number(row.id), row]));

  const results: Array<{ before: IRisk; after: RiskModel }> = [];
  const history: Array<{
    entityId: number;
    fieldName: string;
    oldValue: string;
    newValue: string;
  }> = [];
  const formatCache = new Map<string, Promise<string>>();
  for (const before of risks) {
    const after = updatedById.get(Number(before.id));
    if (!after) continue;
    results.push({ before, after });
    const fieldChanges = await trackEntityChanges(
      "risk",
      before,
      writtenValues(after, change as Record<string, unknown>),
      undefined,
      formatCache,
    );
    for (const fieldChange of fieldChanges) {
      history.push({ entityId: Number(before.id), ...fieldChange });
    }
  }
  await recordFieldChangesBulk("risk", history, ctx.userId, ctx.organizationId, transaction);
  return results;
}
