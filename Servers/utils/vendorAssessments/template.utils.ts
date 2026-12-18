/**
 * Data access for vendor_questionnaire_templates. Every statement names the organization.
 */
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import {
  IVendorQuestionnaireSchema,
  IVendorQuestionnaireTemplate,
  IVendorQuestionnaireTemplateSummary,
} from "../../domain.layer/interfaces/i.vendorAssessment";

const TEMPLATE_COLUMNS = `id, organization_id, name, description, schema, is_system, archived_at,
  created_by, created_at, updated_at`;

export const listTemplatesQuery = async (
  organizationId: number,
  includeArchived: boolean,
): Promise<IVendorQuestionnaireTemplateSummary[]> =>
  sequelize.query<IVendorQuestionnaireTemplateSummary>(
    `SELECT t.id, t.name, t.description, t.is_system, t.archived_at, t.created_by,
            t.created_at, t.updated_at,
            jsonb_array_length(COALESCE(t.schema->'fields', '[]'::jsonb))::int AS question_count,
            (SELECT COUNT(*)::int FROM vendor_assessments a
              WHERE a.organization_id = t.organization_id AND a.template_id = t.id) AS assessment_count
       FROM vendor_questionnaire_templates t
      WHERE t.organization_id = :organizationId
        AND (:includeArchived OR t.archived_at IS NULL)
      ORDER BY t.archived_at IS NOT NULL, lower(t.name), t.id`,
    { replacements: { organizationId, includeArchived }, type: QueryTypes.SELECT },
  );

export const getTemplateByIdQuery = async (
  organizationId: number,
  id: number,
  transaction?: Transaction,
): Promise<IVendorQuestionnaireTemplate | null> => {
  const rows = await sequelize.query<IVendorQuestionnaireTemplate>(
    `SELECT ${TEMPLATE_COLUMNS} FROM vendor_questionnaire_templates
      WHERE organization_id = :organizationId AND id = :id`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0] ?? null;
};

export const systemTemplateExistsQuery = async (organizationId: number): Promise<boolean> => {
  const rows = await sequelize.query(
    `SELECT 1 FROM vendor_questionnaire_templates
      WHERE organization_id = :organizationId AND is_system LIMIT 1`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  );
  return rows.length > 0;
};

/**
 * Copies the system template to the organization. Does nothing when the organization
 * already has a system template (another request copied it meanwhile) or a template of
 * that name.
 */
export const insertSystemTemplateQuery = async (
  organizationId: number,
  name: string,
  description: string,
  schema: IVendorQuestionnaireSchema,
): Promise<void> => {
  await sequelize.query(
    `INSERT INTO vendor_questionnaire_templates
       (organization_id, name, description, schema, is_system)
     VALUES (:organizationId, :name, :description, CAST(:schema AS JSONB), TRUE)
     ON CONFLICT DO NOTHING`,
    {
      replacements: { organizationId, name, description, schema: JSON.stringify(schema) },
      type: QueryTypes.INSERT,
    },
  );
};

export const createTemplateQuery = async (
  organizationId: number,
  input: {
    name: string;
    description: string | null;
    schema: IVendorQuestionnaireSchema;
    createdBy: number;
  },
): Promise<IVendorQuestionnaireTemplate> => {
  const rows = await sequelize.query<IVendorQuestionnaireTemplate>(
    `INSERT INTO vendor_questionnaire_templates
       (organization_id, name, description, schema, is_system, created_by)
     VALUES (:organizationId, :name, :description, CAST(:schema AS JSONB), FALSE, :createdBy)
     RETURNING ${TEMPLATE_COLUMNS}`,
    {
      replacements: {
        organizationId,
        name: input.name,
        description: input.description,
        schema: JSON.stringify(input.schema),
        createdBy: input.createdBy,
      },
      type: QueryTypes.SELECT,
    },
  );
  return rows[0];
};

export const updateTemplateQuery = async (
  organizationId: number,
  id: number,
  changes: {
    name?: string;
    description?: string | null;
    schema?: IVendorQuestionnaireSchema;
  },
): Promise<IVendorQuestionnaireTemplate | null> => {
  const rows = await sequelize.query<IVendorQuestionnaireTemplate>(
    `UPDATE vendor_questionnaire_templates
        SET name = CASE WHEN :setName THEN :name ELSE name END,
            description = CASE WHEN :setDescription THEN :description ELSE description END,
            schema = CASE WHEN :setSchema THEN CAST(:schema AS JSONB) ELSE schema END,
            updated_at = now()
      WHERE organization_id = :organizationId AND id = :id
      RETURNING ${TEMPLATE_COLUMNS}`,
    {
      replacements: {
        organizationId,
        id,
        setName: changes.name !== undefined,
        name: changes.name ?? null,
        setDescription: changes.description !== undefined,
        description: changes.description ?? null,
        setSchema: changes.schema !== undefined,
        schema: changes.schema !== undefined ? JSON.stringify(changes.schema) : null,
      },
      type: QueryTypes.SELECT,
    },
  );
  return rows[0] ?? null;
};

/** Archives or restores a template. An archived one keeps the date it was first archived. */
export const setTemplateArchivedQuery = async (
  organizationId: number,
  id: number,
  archived: boolean,
): Promise<IVendorQuestionnaireTemplate | null> => {
  const rows = await sequelize.query<IVendorQuestionnaireTemplate>(
    `UPDATE vendor_questionnaire_templates
        SET archived_at = CASE WHEN :archived THEN COALESCE(archived_at, now()) ELSE NULL END,
            updated_at = now()
      WHERE organization_id = :organizationId AND id = :id
      RETURNING ${TEMPLATE_COLUMNS}`,
    { replacements: { organizationId, id, archived }, type: QueryTypes.SELECT },
  );
  return rows[0] ?? null;
};

/**
 * Deletes a template that is not the system one and that no assessment references. The
 * conditions are part of the statement, so an assessment created meanwhile is never left
 * pointing at nothing. Answers whether a row was deleted.
 */
export const deleteUnusedTemplateQuery = async (
  organizationId: number,
  id: number,
): Promise<boolean> => {
  const rows = await sequelize.query(
    `DELETE FROM vendor_questionnaire_templates t
      WHERE t.organization_id = :organizationId AND t.id = :id AND NOT t.is_system
        AND NOT EXISTS (SELECT 1 FROM vendor_assessments a
                         WHERE a.organization_id = t.organization_id AND a.template_id = t.id)
      RETURNING t.id`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT },
  );
  return rows.length > 0;
};

export const countAssessmentsForTemplateQuery = async (
  organizationId: number,
  templateId: number,
): Promise<number> => {
  const rows = await sequelize.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM vendor_assessments
      WHERE organization_id = :organizationId AND template_id = :templateId`,
    { replacements: { organizationId, templateId }, type: QueryTypes.SELECT },
  );
  return rows[0]?.count ?? 0;
};

/** The names, of those given, that the organization already uses. */
export const findUsedTemplateNamesQuery = async (
  organizationId: number,
  names: string[],
): Promise<string[]> => {
  const rows = await sequelize.query<{ name: string }>(
    `SELECT name FROM vendor_questionnaire_templates
      WHERE organization_id = :organizationId AND name IN (:names)`,
    { replacements: { organizationId, names }, type: QueryTypes.SELECT },
  );
  return rows.map((row) => row.name);
};
