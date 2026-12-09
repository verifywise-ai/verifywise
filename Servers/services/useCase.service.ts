/**
 * Use case service — shared business logic for use case creation and update.
 *
 * Extracted from project.ctrl.ts so the HTTP controller and the MCP tools share
 * the same in-transaction steps (write, framework instantiation, change
 * history, approval request). Post-commit side effects — the Slack message, the
 * creation email, the owner and approver notifications — remain the caller's
 * responsibility, which is why the approval result is handed back rather than
 * acted on here.
 */

import { Transaction } from "sequelize";
import { ProjectModel } from "../domain.layer/models/project/project.model";
import { IProjectAttributes } from "../domain.layer/interfaces/i.project";
import { HighRiskRole } from "../domain.layer/enums/high-risk-role.enum";
import {
  canViewProjectQuery,
  createNewProjectQuery,
  ensureProjectMemberQuery,
  getCurrentProjectMembers,
  hasProjectColumnUpdate,
  isOrganizationWideProject,
  keepPreviousOwnerAsMemberQuery,
  updateProjectByIdQuery,
} from "../utils/project.utils";
import { resolveHighRiskRolesWrite } from "../utils/highRiskRoles.utils";
import {
  assertFrameworksBuildable,
  buildProjectFrameworkQuery,
  frameworkResultKey,
} from "../utils/framework.utils";
import {
  recordMultipleFieldChanges,
  recordUseCaseCreation,
  trackUseCaseChanges,
} from "../utils/useCaseChangeHistory.utils";
import {
  createUseCaseApprovalRequest,
  getUsableUseCaseWorkflow,
} from "./projects/approvalRequest.service";
import { logStructured } from "../utils/logger/fileLogger";
import { seesAllProjects } from "../utils/projectVisibility.utils";
import { changesExternalOwner } from "../utils/externalOwner.utils";
import {
  ForbiddenException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";
import { recordEntityChange, writtenValues } from "../utils/changeHistory.base.utils";
import { RiskModel } from "../domain.layer/models/risks/risk.model";
import { OrgUseCaseTemplate } from "../domain.layer/interfaces/i.orgUseCaseTemplate";
import { getOrgUseCaseTemplate } from "./orgUseCaseTemplate.service";
import { createRisksFromTemplate } from "./useCaseTemplateApply.service";

export interface UseCaseServiceContext {
  userId: number;
  organizationId: number;
  /** The acting user's role, when the caller has one (HTTP requests do). */
  actorRole?: string;
  /** Reject a write that leaves no owner of either kind. On for the v1 API only. */
  requireOwner?: boolean;
}

const isExternallyOwned = (useCase: Pick<IProjectAttributes, "owner" | "external_owner_email">) =>
  !useCase.owner && Boolean(useCase.external_owner_email);

/** Non-Admins see a use case only as its owner or a member. */
const needsMembershipForAccess = (actorRole: string | undefined): boolean =>
  actorRole !== undefined && !seesAllProjects(actorRole);

export type CreateUseCaseServiceInput = Partial<ProjectModel> & {
  members?: number[];
  framework?: number[];
  enable_ai_data_insertion?: boolean;
  /** Legacy single-role field; resolved against `high_risk_roles` then dropped. */
  type_of_high_risk_role?: HighRiskRole | null;
  /** An organization use case template of this organization; its risks are copied in. */
  use_case_template_id?: number | null;
};

export interface CreateUseCaseServiceResult {
  useCase: ProjectModel;
  /** The framework rows instantiated for this use case, keyed by framework. */
  frameworks: { [key: string]: object };
  approvalResult: Awaited<ReturnType<typeof createUseCaseApprovalRequest>>;
  /** Register risks copied from the use case template, for the post-commit side effects. */
  templateRisks: RiskModel[];
  /** The template's name, or null when the use case was not created from one. */
  templateName: string | null;
}

/**
 * The organization template a new use case is created from, or null when none
 * was asked for or the project is organization-wide (which never takes one).
 * An id that is not a template of this organization is a 400.
 */
async function loadTemplateForCreate(
  input: CreateUseCaseServiceInput,
  organizationId: number,
  transaction: Transaction,
): Promise<OrgUseCaseTemplate | null> {
  const raw = input.use_case_template_id as unknown;
  if (raw === undefined || raw === null || isOrganizationWideProject(input)) return null;
  const id = Number(raw);
  const template =
    Number.isInteger(id) && id > 0
      ? await getOrgUseCaseTemplate(id, organizationId, transaction)
      : null;
  if (!template) {
    throw new ValidationException("Use case template not found", "use_case_template_id", raw, {
      i18nKey: "Use case template not found",
    });
  }
  return template;
}

/**
 * Create a use case. Runs inside the provided transaction.
 *
 * Steps:
 *  1. Resolve the high-risk role list from either role field, dropping the legacy one
 *  2. INSERT the use case (+ projects_members)
 *  3. Instantiate each chosen framework, unless an approval workflow defers it
 *  4. Record the creation in use case history
 *  4b. Copy the organization template's risks, when created from one
 *  5. Open an approval request when a workflow is attached
 */
export async function createUseCaseService(
  input: CreateUseCaseServiceInput,
  ctx: UseCaseServiceContext,
  transaction: Transaction,
): Promise<CreateUseCaseServiceResult> {
  const projectData = { ...input, framework: input.framework || [] };

  // Every picked framework is built (now or after approval), so one with no
  // builder is refused before anything is written.
  assertFrameworksBuildable(projectData.framework);

  // 1. Either role field may be sent; store the resolved list only.
  const highRiskRoles = resolveHighRiskRolesWrite(projectData, []) ?? [];
  delete projectData.type_of_high_risk_role;

  // The template is checked before anything is written; only its id is stored.
  const template = await loadTemplateForCreate(projectData, ctx.organizationId, transaction);
  projectData.use_case_template_id = template?.id;

  const newProject = { ...projectData, high_risk_roles: highRiskRoles } as Partial<ProjectModel> & {
    members: number[] | undefined;
    framework: number[];
    enable_ai_data_insertion: boolean;
  };

  // 2. Insert. A workflow that cannot review a use case is refused first: a
  //    missing id would otherwise fail the foreign key (500), and another
  //    organization's would be saved and park the frameworks with no review.
  const usableWorkflow = newProject.approval_workflow_id
    ? await getUsableUseCaseWorkflow(
        Number(newProject.approval_workflow_id),
        ctx.organizationId,
        transaction,
      )
    : null;
  const createdProject = await createNewProjectQuery(
    newProject,
    newProject.members ?? [],
    newProject.framework || [],
    ctx.organizationId,
    ctx.userId,
    transaction,
    false,
    { requireOwner: ctx.requireOwner ?? false },
  );

  // owner is NULL, so a non-Admin creator would otherwise lose the use case.
  if (isExternallyOwned(createdProject) && needsMembershipForAccess(ctx.actorRole)) {
    await ensureProjectMemberQuery(createdProject.id!, ctx.userId, ctx.organizationId, transaction);
    const members: number[] = (createdProject.dataValues as any).members ?? [];
    if (!members.includes(ctx.userId)) members.push(ctx.userId);
    (createdProject.dataValues as any).members = members;
  }

  // 3. Only create frameworks immediately if NO approval workflow is assigned.
  //    Otherwise they stay on the use case as pending_frameworks and are
  //    created once the request is approved. Core and bundled frameworks are
  //    built alike; createNewProjectQuery has inserted their link rows.
  const frameworks: { [key: string]: object } = {};
  if (!createdProject.approval_workflow_id) {
    for (const framework of newProject.framework || []) {
      frameworks[frameworkResultKey(framework)] = await buildProjectFrameworkQuery(
        framework,
        createdProject.id!,
        newProject.enable_ai_data_insertion,
        ctx.organizationId,
        transaction,
        ctx.userId,
      );
    }
  }

  // 4. Change history.
  if (createdProject.id) {
    await recordUseCaseCreation(
      createdProject.id,
      ctx.userId,
      ctx.organizationId,
      {
        project_title: createdProject.project_title,
        owner: createdProject.owner,
        external_owner_name: createdProject.external_owner_name,
        external_owner_email: createdProject.external_owner_email,
        start_date: createdProject.start_date,
        geography: createdProject.geography,
        ai_risk_classification: createdProject.ai_risk_classification,
        // An empty list is no value, so creation records no roles line.
        high_risk_roles: createdProject.high_risk_roles?.length
          ? createdProject.high_risk_roles
          : undefined,
        goal: createdProject.goal,
        target_industry: createdProject.target_industry,
        description: createdProject.description,
        status: createdProject.status,
      },
      transaction,
    );
  }

  // The response carries the template name as the list query does, so the
  // client's cached row shows it straight away.
  if (template) {
    Object.assign(createdProject.dataValues, { use_case_template_name: template.name });
  }

  // 4b. The template's risks, created even when an approval workflow parks the
  //     frameworks: they help the approver judge the use case.
  let templateRisks: RiskModel[] = [];
  if (template && createdProject.id) {
    templateRisks = await createRisksFromTemplate(
      {
        useCaseId: createdProject.id,
        ownerId: createdProject.owner ?? null,
        actorUserId: ctx.userId,
        organizationId: ctx.organizationId,
        templateRiskIds: template.risks.map((r) => r.id),
      },
      transaction,
    );
    await recordEntityChange(
      "use_case",
      createdProject.id,
      "updated",
      ctx.userId,
      ctx.organizationId,
      "Template",
      "",
      template.name,
      transaction,
    );
  }

  // Log strings kept verbatim from project.ctrl.ts so existing log searches
  // keep matching after the extraction.
  logStructured(
    "processing",
    `use case ${createdProject.id} created with approval_workflow_id=${createdProject.approval_workflow_id ?? "none"} (body sent ${input.approval_workflow_id ?? "none"})`,
    "createProject",
    "project.ctrl.ts",
  );

  // 5. Open the request under the workflow checked in step 2.
  const approvalResult = await createUseCaseApprovalRequest(
    createdProject,
    ctx.userId,
    ctx.organizationId,
    transaction,
    usableWorkflow,
  );

  return {
    useCase: createdProject,
    frameworks,
    approvalResult,
    templateRisks,
    templateName: template?.name ?? null,
  };
}

export type UpdateUseCaseServiceInput = Partial<ProjectModel> & {
  members?: number[] | null;
  /** Legacy single-role field; resolved against the stored list then dropped. */
  type_of_high_risk_role?: HighRiskRole | null;
};

export interface UpdateUseCaseServiceResult {
  useCase: (IProjectAttributes & { members: number[] }) | null;
  /** The member list as it stood before the update, for "who was just added". */
  currentMembers: number[];
}

/**
 * Update a use case. Runs inside the provided transaction.
 *
 * Steps:
 *  1. Resolve the high-risk role list against the stored one
 *  2. Read the current members, so the caller can tell who was added
 *  3. UPDATE the use case (+ projects_members when a list was sent)
 *  4. Diff the fields and the member list, and record both in use case history
 *
 * `input` is mutated the way the controller mutated its request body — the
 * members, id and legacy role fields are removed before the write, and the
 * caller still reads `approval_workflow_id` off it afterwards.
 *
 * Returns a null `useCase` when the row disappeared between the caller's
 * existence check and the locking read inside the update query.
 */
export async function updateUseCaseService(
  useCaseId: number,
  input: UpdateUseCaseServiceInput,
  existingUseCase: IProjectAttributes,
  ctx: UseCaseServiceContext,
  transaction: Transaction,
): Promise<UpdateUseCaseServiceResult> {
  // A numeric owner replaces an external owner, which useCase.edit alone must
  // not allow. Rows with no external owner are not checked, so the frozen legacy
  // contract is unchanged for them. A caller with no role is not trusted.
  if (
    existingUseCase.external_owner_email &&
    changesExternalOwner(input, existingUseCase) &&
    !(await canViewProjectQuery(
      useCaseId,
      { userId: ctx.userId, role: ctx.actorRole ?? "" },
      ctx.organizationId,
      transaction,
    ))
  ) {
    throw new ForbiddenException("Access denied", "use_case", "change_external_owner", {
      i18nKey: "Access denied",
    });
  }

  // Only replace members when the request sends a list; a missing field leaves
  // them unchanged. null still clears them, as it did before.
  const rawMembers = input.members as number[] | null | undefined;
  const members = rawMembers === null ? [] : Array.isArray(rawMembers) ? rawMembers : undefined;

  delete input.members;
  delete input.id;

  // 1. Either role field may be sent. Resolve them against the stored list, so
  //    a client that writes back the derived single role cannot drop the other.
  const highRiskRoles = resolveHighRiskRolesWrite(input, existingUseCase.high_risk_roles);
  delete input.type_of_high_risk_role;
  if (highRiskRoles === undefined) delete input.high_risk_roles;
  else input.high_risk_roles = highRiskRoles;

  // The server records who changed the use case and when. Values in the body
  // (the org-wide framework form sent its start date) are never trusted. A
  // members-only update writes no project column, so it is not stamped.
  delete input.last_updated;
  delete input.last_updated_by;
  if (hasProjectColumnUpdate(input)) {
    input.last_updated = new Date();
    input.last_updated_by = ctx.userId;
  }

  // 2. Members before the update, to identify the newly added ones.
  const currentMembers = await getCurrentProjectMembers(useCaseId, ctx.organizationId, transaction);

  // 3. Write.
  const useCase = await updateProjectByIdQuery(
    useCaseId,
    input,
    members,
    ctx.organizationId,
    transaction,
    { requireOwner: ctx.requireOwner ?? false },
  );

  // Moved from a user to an external owner: owner is now NULL, so anyone who
  // relied on it would lose access. Neither the previous owner nor a non-Admin
  // who made the change should.
  const keptAsMembers: number[] = [];
  if (useCase && existingUseCase.owner && isExternallyOwned(useCase)) {
    await keepPreviousOwnerAsMemberQuery(
      useCaseId,
      existingUseCase.owner,
      ctx.organizationId,
      transaction,
    );
    keptAsMembers.push(Number(existingUseCase.owner));
    if (needsMembershipForAccess(ctx.actorRole)) {
      await ensureProjectMemberQuery(useCaseId, ctx.userId, ctx.organizationId, transaction);
      keptAsMembers.push(ctx.userId);
    }
    useCase.members = (
      await getCurrentProjectMembers(useCaseId, ctx.organizationId, transaction)
    ).map(Number);
  }

  // 4. Change history.
  if (useCase) {
    // members is removed from input above, so compare it on its own. Sorted, so
    // the same members in another order are not recorded as a change.
    const byId = (a: number, b: number) => a - b;
    const memberChanges =
      members !== undefined || keptAsMembers.length > 0
        ? await trackUseCaseChanges(
            { members: currentMembers.map(Number).sort(byId) } as any,
            { members: [...useCase.members].sort(byId) } as any,
          )
        : [];
    // Diff what the UPDATE stored, not the request. Keys it never writes
    // (framework, monitored_regulations_and_standards: frameworks change
    // through their own endpoints) drop out, so a save cannot log a change
    // that did not happen. The context lets the workflow formatter show the
    // workflow's name, read inside this organization and on this transaction.
    const changes = [
      ...(await trackUseCaseChanges(existingUseCase, writtenValues(useCase, input), {
        organizationId: ctx.organizationId,
        transaction,
      })),
      ...memberChanges,
    ];
    if (changes.length > 0) {
      await recordMultipleFieldChanges(
        useCaseId,
        ctx.userId,
        ctx.organizationId,
        changes,
        transaction,
      );
    }
  }

  // Kept members count as already present, so the "you were added" email skips them.
  const before = currentMembers.map(Number);
  return { useCase, currentMembers: [...before, ...keptAsMembers] };
}
