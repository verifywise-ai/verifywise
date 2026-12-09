import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import {
  OrgUseCaseTemplate,
  OrgUseCaseTemplateRisk,
} from "../domain.layer/interfaces/i.orgUseCaseTemplate";
import {
  ParsedRiskInput,
  ParsedTemplateInput,
} from "../middleware/validators/orgUseCaseTemplate.validator";
import { highRiskRolesArraySql, normalizeHighRiskRoles } from "./highRiskRoles.utils";

type TemplateRow = Omit<OrgUseCaseTemplate, "frameworks" | "risks" | "used_by_count"> & {
  used_by_count: number | string;
};

const TEMPLATE_SELECT = `
  SELECT t.id, t.name, t.description, t.goal, t.target_industry, t.ai_risk_classification,
         t.high_risk_roles, t.created_at, t.updated_at,
         (SELECT COUNT(*) FROM projects p
           WHERE p.use_case_template_id = t.id AND p.organization_id = :organizationId
         ) AS used_by_count
    FROM use_case_templates t
   WHERE t.organization_id = :organizationId`;

/** Templates of the organization (one by id when given) with frameworks and risks attached. */
export async function selectOrgUseCaseTemplates(
  organizationId: number,
  id?: number,
  transaction?: Transaction,
): Promise<OrgUseCaseTemplate[]> {
  const rows = (await sequelize.query(
    `${TEMPLATE_SELECT} ${id === undefined ? "" : "AND t.id = :id"} ORDER BY lower(t.name), t.id`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
  )) as TemplateRow[];
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const frameworks = (await sequelize.query(
    `SELECT tf.template_id, f.id, f.name
       FROM use_case_template_frameworks tf
       JOIN frameworks f ON f.id = tf.framework_id
      WHERE tf.organization_id = :organizationId AND tf.template_id IN (:ids)
      ORDER BY f.id`,
    { replacements: { organizationId, ids }, type: QueryTypes.SELECT, transaction },
  )) as { template_id: number; id: number; name: string }[];

  const risks = (await sequelize.query(
    `SELECT id, template_id, risk_name, risk_description, risk_category, likelihood, severity,
            ai_lifecycle_phase, impact, sort_order
       FROM use_case_template_risks
      WHERE organization_id = :organizationId AND template_id IN (:ids)
      ORDER BY sort_order, id`,
    { replacements: { organizationId, ids }, type: QueryTypes.SELECT, transaction },
  )) as (OrgUseCaseTemplateRisk & { template_id: number })[];

  return rows.map((row) => ({
    ...row,
    high_risk_roles: normalizeHighRiskRoles(row.high_risk_roles),
    used_by_count: Number(row.used_by_count),
    frameworks: frameworks
      .filter((f) => f.template_id === row.id)
      .map((f) => ({ id: Number(f.id), name: f.name })),
    risks: risks
      .filter((r) => r.template_id === row.id)
      .map(({ template_id: _templateId, ...risk }) => risk),
  }));
}

/** Locks the template row for the transaction; false when it is not the organization's. */
export async function lockOrgUseCaseTemplate(
  id: number,
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> {
  const rows = await sequelize.query(
    `SELECT id FROM use_case_templates
      WHERE id = :id AND organization_id = :organizationId FOR UPDATE`,
    { replacements: { id, organizationId }, type: QueryTypes.SELECT, transaction },
  );
  return rows.length > 0;
}

export async function orgUseCaseTemplateNameTaken(
  name: string,
  organizationId: number,
  excludeId: number | null,
  transaction: Transaction,
): Promise<boolean> {
  const rows = await sequelize.query(
    `SELECT id FROM use_case_templates
      WHERE organization_id = :organizationId AND lower(name) = lower(:name)
        AND (CAST(:excludeId AS int) IS NULL OR id <> :excludeId)`,
    { replacements: { organizationId, name, excludeId }, type: QueryTypes.SELECT, transaction },
  );
  return rows.length > 0;
}

/** Ids among `ids` that exist as frameworks (the service checks scope). */
export async function existingFrameworkIds(
  ids: number[],
  transaction: Transaction,
): Promise<number[]> {
  if (ids.length === 0) return [];
  const rows = (await sequelize.query(`SELECT id FROM frameworks WHERE id IN (:ids)`, {
    replacements: { ids },
    type: QueryTypes.SELECT,
    transaction,
  })) as { id: number }[];
  return rows.map((r) => Number(r.id));
}

export async function insertOrgUseCaseTemplate(
  input: ParsedTemplateInput,
  organizationId: number,
  userId: number,
  transaction: Transaction,
): Promise<number> {
  const roles = highRiskRolesArraySql(input.high_risk_roles, "roles");
  const rows = (await sequelize.query(
    `INSERT INTO use_case_templates
       (organization_id, name, description, goal, target_industry, ai_risk_classification,
        high_risk_roles, created_by)
     VALUES (:organizationId, :name, :description, :goal, :targetIndustry, :classification,
             ${roles.sql}, :userId)
     RETURNING id`,
    {
      replacements: {
        organizationId,
        name: input.name,
        description: input.description,
        goal: input.goal,
        targetIndustry: input.target_industry,
        classification: input.ai_risk_classification,
        userId,
        ...roles.replacements,
      },
      type: QueryTypes.SELECT,
      transaction,
    },
  )) as { id: number }[];
  return rows[0].id;
}

export async function updateOrgUseCaseTemplateRow(
  id: number,
  input: ParsedTemplateInput,
  organizationId: number,
  transaction: Transaction,
): Promise<void> {
  const roles = highRiskRolesArraySql(input.high_risk_roles, "roles");
  await sequelize.query(
    `UPDATE use_case_templates
        SET name = :name, description = :description, goal = :goal,
            target_industry = :targetIndustry, ai_risk_classification = :classification,
            high_risk_roles = ${roles.sql}, updated_at = now()
      WHERE id = :id AND organization_id = :organizationId`,
    {
      replacements: {
        id,
        organizationId,
        name: input.name,
        description: input.description,
        goal: input.goal,
        targetIndustry: input.target_industry,
        classification: input.ai_risk_classification,
        ...roles.replacements,
      },
      transaction,
    },
  );
}

export async function replaceTemplateFrameworks(
  templateId: number,
  frameworkIds: number[],
  organizationId: number,
  transaction: Transaction,
): Promise<void> {
  await sequelize.query(
    `DELETE FROM use_case_template_frameworks
      WHERE template_id = :templateId AND organization_id = :organizationId`,
    { replacements: { templateId, organizationId }, transaction },
  );
  for (const frameworkId of frameworkIds) {
    await sequelize.query(
      `INSERT INTO use_case_template_frameworks (template_id, framework_id, organization_id)
       VALUES (:templateId, :frameworkId, :organizationId)`,
      { replacements: { templateId, frameworkId, organizationId }, transaction },
    );
  }
}

export async function selectTemplateRiskIds(
  templateId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<number[]> {
  const rows = (await sequelize.query(
    `SELECT id FROM use_case_template_risks
      WHERE template_id = :templateId AND organization_id = :organizationId`,
    { replacements: { templateId, organizationId }, type: QueryTypes.SELECT, transaction },
  )) as { id: number }[];
  return rows.map((r) => Number(r.id));
}

export async function deleteTemplateRisksExcept(
  templateId: number,
  keepIds: number[],
  organizationId: number,
  transaction: Transaction,
): Promise<void> {
  await sequelize.query(
    `DELETE FROM use_case_template_risks
      WHERE template_id = :templateId AND organization_id = :organizationId
        AND (CAST(:noKeep AS boolean) OR id NOT IN (:keepIds))`,
    {
      replacements: {
        templateId,
        organizationId,
        noKeep: keepIds.length === 0,
        keepIds: keepIds.length === 0 ? [0] : keepIds,
      },
      transaction,
    },
  );
}

/** Updates the risk in place when it has an id (keeping the id), else inserts it. */
export async function saveTemplateRisk(
  templateId: number,
  risk: ParsedRiskInput,
  sortOrder: number,
  organizationId: number,
  transaction: Transaction,
): Promise<void> {
  const replacements = {
    templateId,
    organizationId,
    id: risk.id ?? null,
    riskName: risk.risk_name,
    riskDescription: risk.risk_description,
    riskCategory: risk.risk_category,
    likelihood: risk.likelihood,
    severity: risk.severity,
    phase: risk.ai_lifecycle_phase,
    impact: risk.impact,
    sortOrder,
  };
  // An empty array replacement becomes NULL, so the category goes in as a
  // text[] literal built from a JSON string.
  const category = `COALESCE(ARRAY(SELECT jsonb_array_elements_text(CAST(:categoryJson AS jsonb))), '{}'::text[])`;
  const withCategory = { ...replacements, categoryJson: JSON.stringify(risk.risk_category) };
  if (risk.id !== undefined) {
    await sequelize.query(
      `UPDATE use_case_template_risks
          SET risk_name = :riskName, risk_description = :riskDescription,
              risk_category = ${category}, likelihood = :likelihood, severity = :severity,
              ai_lifecycle_phase = :phase, impact = :impact, sort_order = :sortOrder
        WHERE id = :id AND template_id = :templateId AND organization_id = :organizationId`,
      { replacements: withCategory, transaction },
    );
    return;
  }
  await sequelize.query(
    `INSERT INTO use_case_template_risks
       (template_id, organization_id, risk_name, risk_description, risk_category, likelihood,
        severity, ai_lifecycle_phase, impact, sort_order)
     VALUES (:templateId, :organizationId, :riskName, :riskDescription, ${category}, :likelihood,
             :severity, :phase, :impact, :sortOrder)`,
    { replacements: withCategory, transaction },
  );
}

export async function deleteOrgUseCaseTemplateRow(
  id: number,
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> {
  const rows = await sequelize.query(
    `DELETE FROM use_case_templates WHERE id = :id AND organization_id = :organizationId
     RETURNING id`,
    { replacements: { id, organizationId }, type: QueryTypes.SELECT, transaction },
  );
  return rows.length > 0;
}
