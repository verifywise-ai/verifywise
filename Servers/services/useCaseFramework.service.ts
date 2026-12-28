/**
 * Adding a framework to a use case, inside the caller's transaction.
 *
 * Shared by the manual add (POST /frameworks/toProject) and by pushing a use
 * case template's missing frameworks, so both refuse a use case with a
 * pending approval request the same way. Nothing runs after the commit here:
 * the caller owns the transaction and runs the event log and evidence
 * suggestions once it has committed.
 */

import { Transaction } from "sequelize";
import { NotFoundException } from "../domain.layer/exceptions/custom.exception";
import { FrameworkModel } from "../domain.layer/models/frameworks/frameworks.model";
import { hasPendingApprovalQuery } from "../utils/approvalRequest.utils";
import { addFrameworkToProjectQuery } from "../utils/framework.utils";

export interface AddFrameworkToUseCaseParams {
  frameworkId: number;
  projectId: number;
  organizationId: number;
  userId: number;
  /** False when the caller writes its own history entry for the framework. */
  recordHistory?: boolean;
}

export type AddFrameworkToUseCaseResult =
  | { added: true; result: unknown }
  | { added: false; reason: "approval_pending" | "framework_not_found" | "not_added" };

/**
 * Adds the framework and builds its structure for the use case.
 *
 * - `approval_pending`: the use case has a pending approval request.
 * - `framework_not_found`: no framework with that id.
 * - `not_added`: already on the use case, an organizational mismatch, or a
 *   framework with no builder.
 *
 * Throws what `addFrameworkToProjectQuery` throws (for example the
 * ValidationException for EU AI Act (organization)); the caller rolls back.
 */
export async function addFrameworkToUseCase(
  params: AddFrameworkToUseCaseParams,
  tx: Transaction,
): Promise<AddFrameworkToUseCaseResult> {
  const { frameworkId, projectId, organizationId, userId, recordHistory = true } = params;

  if (await hasPendingApprovalQuery(projectId, "use_case", organizationId, tx)) {
    return { added: false, reason: "approval_pending" };
  }

  try {
    if (!(await FrameworkModel.findByIdWithValidation(frameworkId))) {
      return { added: false, reason: "framework_not_found" };
    }
  } catch (error) {
    if (error instanceof NotFoundException) {
      return { added: false, reason: "framework_not_found" };
    }
    throw error;
  }

  const result = await addFrameworkToProjectQuery(
    frameworkId,
    projectId,
    organizationId,
    tx,
    userId,
    { recordHistory },
  );
  return result ? { added: true, result } : { added: false, reason: "not_added" };
}
