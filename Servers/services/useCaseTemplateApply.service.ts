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
import { OrgUseCaseTemplateRisk } from "../domain.layer/interfaces/i.orgUseCaseTemplate";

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
