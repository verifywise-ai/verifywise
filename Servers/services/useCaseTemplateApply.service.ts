/**
 * Copying an organization use case template's risks into the risk register.
 *
 * Shared by creating a use case from a template and by pushing a template's
 * missing items to the use cases linked to it. The risks come from the
 * template rows on the server, never from the client.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { RiskModel } from "../domain.layer/models/risks/risk.model";
import { createRiskService } from "./risk.service";
import { SYSTEM_RISK_VIEWER } from "../utils/riskVisibility.utils";
import { logEvent } from "../utils/logger/dbLogger";
import logger from "../utils/logger/fileLogger";
import { enqueueRiskLinkRecompute } from "./automations/automationProducer";
import {
  ApplyMissingItem,
  ApplyMissingResult,
  ApplySkipReason,
  OrgUseCaseTemplate,
  OrgUseCaseTemplateRisk,
  UseCaseMissingItems,
} from "../domain.layer/interfaces/i.orgUseCaseTemplate";
import { NotFoundException } from "../domain.layer/exceptions/custom.exception";
import { beginOrganizationTransaction } from "../utils/aiDetectionDecisions.utils";
import {
  latestUseCaseApprovalStatus,
  lockUseCaseForTemplate,
  selectMissingItems,
  selectUseCaseTitle,
} from "../utils/orgUseCaseTemplate.utils";
import { recordEntityChange } from "../utils/changeHistory.base.utils";
import { ApprovalRequestStatus } from "../domain.layer/enums/approval-workflow.enum";
import { getOrgUseCaseTemplate, rollbackUnlessFinished } from "./orgUseCaseTemplate.service";
import { addFrameworkToUseCase } from "./useCaseFramework.service";
import { notifyTemplateItemsAdded } from "./useCaseTemplateNotifications.service";
import { startEvidenceSuggestionsOnAdd } from "./frameworkEvidenceSuggestions";

export interface CreateRisksFromTemplateParams {
  useCaseId: number;
  /** The use case's user owner; null for an externally owned use case. */
  ownerId: number | null;
  actorUserId: number;
  organizationId: number;
  templateRiskIds: number[];
}

/**
 * Create one register risk per template risk that the use case does not
 * already have, linked to the use case and to the template risk. Runs inside
 * the caller's transaction.
 *
 * "Already has" means an active (not archived) risk linked to the use case
 * whose use_case_template_risk_id is that template risk. It is checked here,
 * on the caller's transaction, so a caller that locks the use case row first
 * cannot create a risk twice. Ids that are not template risks of this
 * organization are skipped.
 *
 * The owner is the use case owner, or the acting user when the use case has
 * no user owner. Mitigation fields stay empty.
 */
export async function createRisksFromTemplate(
  params: CreateRisksFromTemplateParams,
  tx: Transaction,
): Promise<RiskModel[]> {
  const { useCaseId, ownerId, actorUserId, organizationId } = params;
  const ids = [...new Set(params.templateRiskIds)];
  if (ids.length === 0) return [];

  const templateRisks = await sequelize.query<OrgUseCaseTemplateRisk>(
    `SELECT tr.id, tr.risk_name, tr.risk_description, tr.risk_category, tr.likelihood,
            tr.severity, tr.ai_lifecycle_phase, tr.impact, tr.sort_order
       FROM use_case_template_risks tr
      WHERE tr.organization_id = :organizationId
        AND tr.id IN (:ids)
        AND NOT EXISTS (
          SELECT 1
            FROM risks r
            JOIN projects_risks pr
              ON pr.risk_id = r.id AND pr.organization_id = :organizationId
           WHERE r.organization_id = :organizationId
             AND pr.project_id = :useCaseId
             AND r.is_deleted = false
             AND r.use_case_template_risk_id = tr.id
        )
      ORDER BY tr.sort_order, tr.id`,
    {
      replacements: { organizationId, ids, useCaseId },
      type: QueryTypes.SELECT,
      transaction: tx,
    },
  );

  const riskOwner = ownerId ?? actorUserId;
  const created: RiskModel[] = [];
  for (const templateRisk of templateRisks) {
    const risk = await createRiskService(
      {
        risk_name: templateRisk.risk_name,
        risk_description: templateRisk.risk_description ?? undefined,
        risk_category: templateRisk.risk_category as RiskModel["risk_category"],
        likelihood: (templateRisk.likelihood ?? undefined) as RiskModel["likelihood"],
        severity: (templateRisk.severity ?? undefined) as RiskModel["severity"],
        ai_lifecycle_phase: (templateRisk.ai_lifecycle_phase ??
          undefined) as RiskModel["ai_lifecycle_phase"],
        impact: templateRisk.impact ?? undefined,
        risk_owner: riskOwner,
        projects: [useCaseId],
        frameworks: [],
        is_demo: false,
      },
      {
        userId: actorUserId,
        organizationId,
        viewer: SYSTEM_RISK_VIEWER,
        callerIsAdmin: true,
      },
      tx,
    );
    await sequelize.query(
      `UPDATE risks SET use_case_template_risk_id = :templateRiskId
        WHERE id = :riskId AND organization_id = :organizationId`,
      {
        replacements: { templateRiskId: templateRisk.id, riskId: risk.id, organizationId },
        transaction: tx,
      },
    );
    risk.setDataValue("use_case_template_risk_id", templateRisk.id);
    created.push(risk);
  }
  return created;
}

/**
 * What follows committed template risks: the event log entry and the risk
 * link recompute, as for any created risk. The per-risk owner notification is
 * left out on purpose; the use case owner gets one notification per action
 * (notifyTemplateItemsAdded). Template risks carry no approver and no FAIR
 * fields, so no approver notice or portfolio snapshot applies.
 */
export async function runTemplateRisksCreatedSideEffects(
  risks: RiskModel[],
  organizationId: number,
  userId: number,
): Promise<void> {
  // Each risk on its own, so one failure does not skip the rest.
  for (const risk of risks) {
    try {
      await logEvent("Create", `Project risk created: ${risk.risk_name}`, userId, organizationId);
    } catch (error) {
      logger.error(`Failed to log template risk ${risk.id} creation:`, error);
    }
    enqueueRiskLinkRecompute(organizationId, risk.id!).catch((err) =>
      logger.error("Failed to enqueue risk link recompute:", err),
    );
  }
}

/**
 * The use cases linked to a template that lack some of its frameworks or
 * risks, with the missing ids. Retired and organization-wide projects are
 * left out. Throws NotFoundException when the template is not the
 * organization's.
 */
export async function getMissingItemsForTemplate(
  templateId: number,
  organizationId: number,
): Promise<UseCaseMissingItems[]> {
  if (!(await getOrgUseCaseTemplate(templateId, organizationId))) {
    throw new NotFoundException("Use case template not found", "UseCaseTemplate", templateId);
  }
  return selectMissingItems(templateId, organizationId);
}

export interface ApplyMissingContext {
  organizationId: number;
  userId: number;
  role: string;
}

type Skip = ApplyMissingResult["skipped"][number];

/** What one use case's committed push leaves for the post-commit work. */
interface AppliedUseCase {
  useCase: { id: number; project_title: string; owner: number | null };
  risks: RiskModel[];
  frameworkIds: number[];
  skip: Skip | null;
}

const skipOf = (
  projectId: number,
  projectTitle: string | null,
  reason: ApplySkipReason,
  frameworksOnly = false,
): Skip => ({
  project_id: projectId,
  project_title: projectTitle,
  reason,
  frameworks_only: frameworksOnly,
});

/** One entry per use case: a body naming a use case twice asks for the union. */
function mergeItems(items: ApplyMissingItem[]): ApplyMissingItem[] {
  const byProject = new Map<number, ApplyMissingItem>();
  for (const item of items) {
    const seen = byProject.get(item.project_id);
    byProject.set(
      item.project_id,
      seen
        ? {
            project_id: item.project_id,
            framework_ids: [...new Set([...seen.framework_ids, ...item.framework_ids])],
            template_risk_ids: [...new Set([...seen.template_risk_ids, ...item.template_risk_ids])],
          }
        : item,
    );
  }
  return [...byProject.values()];
}

/**
 * One use case's push, in the caller's transaction. Locks the use case row
 * first, so a second push of the same use case waits and then finds nothing
 * left to add. Only ids that are still in the template and still missing
 * from the use case are added.
 */
async function applyToUseCase(
  template: OrgUseCaseTemplate,
  item: ApplyMissingItem,
  ctx: ApplyMissingContext,
  tx: Transaction,
  seen: { projectTitle: string | null },
): Promise<AppliedUseCase | Skip> {
  const { organizationId, userId } = ctx;
  const useCase = await lockUseCaseForTemplate(item.project_id, organizationId, tx);
  // Kept for the "failed" skip, should a later step throw and roll this back.
  seen.projectTitle = useCase?.project_title ?? null;
  if (!useCase || useCase.use_case_template_id !== template.id || useCase.is_organizational) {
    return skipOf(item.project_id, useCase?.project_title ?? null, "not_linked");
  }
  if (useCase.lifecycle_stage === "retired") {
    return skipOf(useCase.id, useCase.project_title, "retired");
  }

  const approval = await latestUseCaseApprovalStatus(useCase.id, organizationId, tx);
  if (approval === ApprovalRequestStatus.REJECTED) {
    return skipOf(useCase.id, useCase.project_title, "approval_rejected");
  }
  if (approval === ApprovalRequestStatus.WITHDRAWN) {
    return skipOf(useCase.id, useCase.project_title, "approval_withdrawn");
  }

  const [stillMissing] = await selectMissingItems(template.id, organizationId, useCase.id, tx);
  const missingRisks = new Set(stillMissing?.template_risk_ids ?? []);
  const missingFrameworks = new Set(stillMissing?.framework_ids ?? []);
  const riskIds = item.template_risk_ids.filter((id) => missingRisks.has(id));
  const frameworkIds = item.framework_ids.filter((id) => missingFrameworks.has(id));

  const risks = await createRisksFromTemplate(
    {
      useCaseId: useCase.id,
      ownerId: useCase.owner ?? null,
      actorUserId: userId,
      organizationId,
      templateRiskIds: riskIds,
    },
    tx,
  );
  for (const risk of risks) {
    await recordEntityChange(
      "use_case",
      useCase.id,
      "updated",
      userId,
      organizationId,
      "Risk",
      "",
      `Added from template ${template.name}: ${risk.risk_name}`,
      tx,
    );
  }

  const added: number[] = [];
  const refused: number[] = [];
  let skip: Skip | null = null;
  const frameworkNames = new Map(template.frameworks.map((f) => [f.id, f.name]));
  for (const frameworkId of frameworkIds) {
    const outcome = await addFrameworkToUseCase(
      { frameworkId, projectId: useCase.id, organizationId, userId },
      tx,
    );
    if (!outcome.added) {
      if (outcome.reason === "approval_pending") {
        skip = skipOf(useCase.id, useCase.project_title, "approval_pending", true);
        break;
      }
      // Not expected (template frameworks are validated); reported so the Admin sees it.
      logger.warn(
        `Template ${template.id}: framework ${frameworkId} not added to use case ${useCase.id} (${outcome.reason})`,
      );
      refused.push(frameworkId);
      skip = {
        ...skipOf(useCase.id, useCase.project_title, "failed", true),
        framework_ids: refused,
      };
      continue;
    }
    added.push(frameworkId);
    await recordEntityChange(
      "use_case",
      useCase.id,
      "updated",
      userId,
      organizationId,
      "Framework",
      "",
      `Added from template ${template.name}: ${frameworkNames.get(frameworkId) ?? frameworkId}`,
      tx,
    );
  }

  return {
    useCase: { id: useCase.id, project_title: useCase.project_title, owner: useCase.owner },
    risks,
    frameworkIds: added,
    skip,
  };
}

/** Event log, evidence suggestions and the owner's notice; none of it fails the push. */
async function runAppliedSideEffects(
  applied: AppliedUseCase,
  templateName: string,
  ctx: ApplyMissingContext,
): Promise<void> {
  const { organizationId, userId, role } = ctx;
  try {
    await runTemplateRisksCreatedSideEffects(applied.risks, organizationId, userId);
  } catch (error) {
    logger.error("Failed to run use case template risk side effects:", error);
  }
  for (const frameworkId of applied.frameworkIds) {
    try {
      await logEvent(
        "Create",
        `Framework ${frameworkId} added to project ${applied.useCase.id}`,
        userId,
        organizationId,
      );
    } catch (error) {
      logger.error(`Failed to log framework ${frameworkId} addition:`, error);
    }
    // Only when the organization turned on suggest_evidence_on_add; logs its own errors.
    await startEvidenceSuggestionsOnAdd({
      organizationId,
      projectId: applied.useCase.id,
      frameworkId,
      userId,
      role,
      mode: "match",
    });
  }
  try {
    await notifyTemplateItemsAdded({
      organizationId,
      actorUserId: userId,
      useCase: applied.useCase,
      templateName,
      riskCount: applied.risks.length,
      frameworkCount: applied.frameworkIds.length,
    });
  } catch (error) {
    logger.error("Failed to send use case template notification:", error);
  }
}

/** The use case's title read outside the rolled-back transaction; null when unreadable. */
async function titleAfterFailure(
  projectId: number,
  organizationId: number,
): Promise<string | null> {
  try {
    return await selectUseCaseTitle(projectId, organizationId);
  } catch (error) {
    logger.error(`Could not read the title of use case ${projectId}:`, error);
    return null;
  }
}

/**
 * Adds the selected missing frameworks and risks of a template to the use
 * cases linked to it. Additions only. Each use case runs in its own
 * transaction, so one failure does not undo the others.
 *
 * Skipped, with the reason: a use case no longer linked (or not the
 * organization's), a retired one, one whose latest approval request was
 * rejected or withdrawn, and one that failed (a framework the add path
 * refused is a `failed` skip with `frameworks_only` and the refused ids in
 * `framework_ids`; the others still go in). With a pending approval request
 * the risks are added and the frameworks skipped (`frameworks_only`). Ids no
 * longer in the template, or no longer missing, are ignored.
 *
 * `updated` counts use cases that gained at least one item. Throws
 * NotFoundException when the template is not the organization's.
 */
export async function applyMissingItems(
  templateId: number,
  items: ApplyMissingItem[],
  ctx: ApplyMissingContext,
): Promise<ApplyMissingResult> {
  if (!(await getOrgUseCaseTemplate(templateId, ctx.organizationId))) {
    throw new NotFoundException("Use case template not found", "UseCaseTemplate", templateId);
  }

  const result: ApplyMissingResult = { updated: 0, skipped: [] };
  for (const item of mergeItems(items)) {
    const tx = await beginOrganizationTransaction(ctx.organizationId);
    let outcome: AppliedUseCase | Skip;
    let templateName = "";
    const seen: { projectTitle: string | null } = { projectTitle: null };
    try {
      // Read in the use case's transaction: the template may have changed since the review.
      const template = await getOrgUseCaseTemplate(templateId, ctx.organizationId, tx);
      if (!template) {
        outcome = skipOf(item.project_id, null, "not_linked");
      } else {
        templateName = template.name;
        outcome = await applyToUseCase(template, item, ctx, tx, seen);
      }
      await tx.commit();
    } catch (error) {
      await rollbackUnlessFinished(tx);
      logger.error(`Pushing template ${templateId} to use case ${item.project_id} failed:`, error);
      const title =
        seen.projectTitle ?? (await titleAfterFailure(item.project_id, ctx.organizationId));
      result.skipped.push(skipOf(item.project_id, title, "failed"));
      continue;
    }

    if (!("useCase" in outcome)) {
      result.skipped.push(outcome);
      continue;
    }
    if (outcome.skip) result.skipped.push(outcome.skip);
    if (outcome.risks.length + outcome.frameworkIds.length === 0) continue;
    result.updated += 1;
    await runAppliedSideEffects(outcome, templateName, ctx);
  }
  return result;
}
