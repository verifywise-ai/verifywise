/**
 * Vendor questionnaire templates: the rules around the rows.
 *
 * - An organization gets a copy of the system template the first time it lists its
 *   templates. The copy is the organization's to edit and archive, but it cannot be
 *   deleted: its presence is what says the organization already received it.
 * - Templates have no versions. An assessment copies the questions when it is sent, so
 *   editing or archiving a template never changes a questionnaire a vendor is answering.
 * - A template that an assessment references is archived, not deleted.
 */
import { UniqueConstraintError } from "sequelize";
import {
  ConflictException,
  NotFoundException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";
import {
  IVendorQuestionnaireSchema,
  IVendorQuestionnaireTemplate,
  IVendorQuestionnaireTemplateSummary,
} from "../../domain.layer/interfaces/i.vendorAssessment";
import {
  countAssessmentsForTemplateQuery,
  createTemplateQuery,
  deleteUnusedTemplateQuery,
  findUsedTemplateNamesQuery,
  getTemplateByIdQuery,
  insertSystemTemplateQuery,
  listTemplatesQuery,
  setTemplateArchivedQuery,
  systemTemplateExistsQuery,
  updateTemplateQuery,
} from "../../utils/vendorAssessments/template.utils";
import {
  SEEDED_TEMPLATE_DESCRIPTION,
  SEEDED_TEMPLATE_NAME,
  buildSeededTemplateSchema,
} from "./seededTemplate";
import { parseTemplateSchema } from "./templateSchema";

export const MAX_TEMPLATE_NAME = 255;
export const MAX_TEMPLATE_DESCRIPTION = 2000;
const MAX_COPY_ATTEMPTS = 50;

/** A schema that failed its checks; `details` lists every problem, in English. */
export class TemplateSchemaError extends ValidationException {
  readonly details: string[];
  constructor(details: string[]) {
    super("The questionnaire is not valid", "schema");
    this.details = details;
    Object.setPrototypeOf(this, TemplateSchemaError.prototype);
  }
}

export type TemplateResponse = Omit<IVendorQuestionnaireTemplate, "organization_id">;

/** What leaves the server: the row without its organization. */
export const toTemplateResponse = (row: IVendorQuestionnaireTemplate): TemplateResponse => ({
  id: row.id,
  name: row.name,
  description: row.description,
  schema: row.schema,
  is_system: row.is_system,
  archived_at: row.archived_at,
  created_by: row.created_by,
  created_at: row.created_at,
  updated_at: row.updated_at,
});

function parseName(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ValidationException("Template name is required", "name");
  }
  const name = value.trim();
  if (name.length > MAX_TEMPLATE_NAME) {
    throw new ValidationException("Template name is too long", "name");
  }
  return name;
}

function parseDescription(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || value.length > MAX_TEMPLATE_DESCRIPTION) {
    throw new ValidationException("Template description is too long", "description");
  }
  return value.trim().length > 0 ? value.trim() : null;
}

function parseSchema(value: unknown): IVendorQuestionnaireSchema {
  const parsed = parseTemplateSchema(value);
  if (!parsed.ok) throw new TemplateSchemaError(parsed.errors);
  return parsed.schema;
}

/** The unique index on (organization_id, name) is what decides; this only words its refusal. */
async function refusingDuplicateName<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      throw new ConflictException(
        "A template with this name already exists",
        "vendor_questionnaire_template",
        "name",
      );
    }
    throw error;
  }
}

export async function ensureSystemTemplate(organizationId: number): Promise<void> {
  if (await systemTemplateExistsQuery(organizationId)) return;
  await insertSystemTemplateQuery(
    organizationId,
    SEEDED_TEMPLATE_NAME,
    SEEDED_TEMPLATE_DESCRIPTION,
    buildSeededTemplateSchema(),
  );
}

export async function listTemplates(
  organizationId: number,
  includeArchived: boolean,
): Promise<IVendorQuestionnaireTemplateSummary[]> {
  await ensureSystemTemplate(organizationId);
  return listTemplatesQuery(organizationId, includeArchived);
}

export async function getTemplate(
  organizationId: number,
  id: number,
): Promise<IVendorQuestionnaireTemplate> {
  const template = await getTemplateByIdQuery(organizationId, id);
  if (!template) throw new NotFoundException("Template not found");
  return template;
}

export async function createTemplate(
  organizationId: number,
  userId: number,
  input: { name?: unknown; description?: unknown; schema?: unknown },
): Promise<IVendorQuestionnaireTemplate> {
  const name = parseName(input.name);
  const description = parseDescription(input.description);
  // A template may be created before its questions are written.
  const schema = parseSchema(input.schema ?? { fields: [] });
  return refusingDuplicateName(() =>
    createTemplateQuery(organizationId, { name, description, schema, createdBy: userId }),
  );
}

export async function updateTemplate(
  organizationId: number,
  id: number,
  input: { name?: unknown; description?: unknown; schema?: unknown },
): Promise<IVendorQuestionnaireTemplate> {
  const changes: Parameters<typeof updateTemplateQuery>[2] = {};
  if (input.name !== undefined) changes.name = parseName(input.name);
  if (input.description !== undefined) changes.description = parseDescription(input.description);
  if (input.schema !== undefined) changes.schema = parseSchema(input.schema);
  if (Object.keys(changes).length === 0) {
    throw new ValidationException("Nothing to update");
  }
  const updated = await refusingDuplicateName(() =>
    updateTemplateQuery(organizationId, id, changes),
  );
  if (!updated) throw new NotFoundException("Template not found");
  return updated;
}

export async function setTemplateArchived(
  organizationId: number,
  id: number,
  archived: boolean,
): Promise<IVendorQuestionnaireTemplate> {
  const updated = await setTemplateArchivedQuery(organizationId, id, archived);
  if (!updated) throw new NotFoundException("Template not found");
  return updated;
}

/** "Copy of X", then "Copy of X (2)" and so on, cut to fit the name column. */
function copyName(original: string, attempt: number): string {
  const suffix = attempt === 1 ? "" : ` (${attempt})`;
  return `Copy of ${original}`.slice(0, MAX_TEMPLATE_NAME - suffix.length) + suffix;
}

export async function duplicateTemplate(
  organizationId: number,
  userId: number,
  id: number,
): Promise<IVendorQuestionnaireTemplate> {
  const source = await getTemplate(organizationId, id);
  const candidates = Array.from({ length: MAX_COPY_ATTEMPTS }, (_, i) =>
    copyName(source.name, i + 1),
  );
  const used = new Set(await findUsedTemplateNamesQuery(organizationId, candidates));
  const name = candidates.find((candidate) => !used.has(candidate));
  if (!name) {
    throw new ConflictException(
      "A template with this name already exists",
      "vendor_questionnaire_template",
      "name",
    );
  }
  return refusingDuplicateName(() =>
    createTemplateQuery(organizationId, {
      name,
      description: source.description,
      schema: source.schema,
      createdBy: userId,
    }),
  );
}

export async function deleteTemplate(organizationId: number, id: number): Promise<void> {
  if (await deleteUnusedTemplateQuery(organizationId, id)) return;

  // Nothing was deleted: say why.
  const template = await getTemplateByIdQuery(organizationId, id);
  if (!template) throw new NotFoundException("Template not found");
  if (template.is_system) {
    throw new ConflictException(
      "The built-in template cannot be deleted. Archive it instead.",
      "vendor_questionnaire_template",
    );
  }
  const assessments = await countAssessmentsForTemplateQuery(organizationId, id);
  throw new ConflictException(
    "This template is used by assessments. Archive it instead.",
    "vendor_questionnaire_template",
    undefined,
    { metadata: { assessments } },
  );
}
