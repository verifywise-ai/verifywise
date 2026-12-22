/**
 * Checks and normalizes the schema of a vendor questionnaire template.
 *
 * `parseTemplateSchema` returns the schema rebuilt from the known keys only, so whatever
 * else a client sends (the intake builder's visibility rules, formulas, entity mappings)
 * is never stored, or the list of what is wrong with it. It is pure: no database.
 */
import {
  IVendorOptionRisk,
  IVendorQuestion,
  IVendorQuestionOption,
  IVendorQuestionSection,
  IVendorQuestionnaireSchema,
  VENDOR_EVIDENCE_MODES,
  VENDOR_QUESTION_TYPES,
  VENDOR_RISK_LIKELIHOODS,
  VENDOR_RISK_SEVERITIES,
  VendorEvidenceMode,
  VendorQuestionType,
} from "../../domain.layer/interfaces/i.vendorAssessment";
import { validateIntakeFormSchemaLabels } from "../../utils/intakeFormSchema.validation";

export const TEMPLATE_SCHEMA_VERSION = "1";
export const MAX_QUESTIONS = 200;
export const MAX_SECTIONS = 50;
export const MAX_OPTIONS = 50;
export const MAX_CLAUSES = 20;
const MAX_LABEL = 500;
const MAX_TEXT = 2000;
const MAX_CLAUSE = 300;

/** Ids travel in URLs, JSON keys and vendor_assessment_files.question_id. */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const OPTION_TYPES = new Set<VendorQuestionType>(["select", "multiselect"]);

export type ParsedTemplateSchema =
  { ok: true; schema: IVendorQuestionnaireSchema } | { ok: false; errors: string[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;

/** An optional text: absent and blank are both "none"; anything else must be a short string. */
function optionalText(
  value: unknown,
  max: number,
  what: string,
  errors: string[],
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    errors.push(`${what} must be text`);
    return undefined;
  }
  if (value.length > max) {
    errors.push(`${what} must be at most ${max} characters`);
    return undefined;
  }
  return value.trim().length > 0 ? value : undefined;
}

function parseRisk(value: unknown, where: string, errors: string[]): IVendorOptionRisk | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) {
    errors.push(`${where} risk is not valid`);
    return undefined;
  }
  const before = errors.length;
  for (const key of ["description", "impact", "actionPlan"] as const) {
    if (!isText(value[key], MAX_TEXT)) {
      errors.push(`${where} risk needs "${key}" of 1 to ${MAX_TEXT} characters`);
    }
  }
  if (!VENDOR_RISK_LIKELIHOODS.includes(value.likelihood as never)) {
    errors.push(`${where} risk likelihood must be one of: ${VENDOR_RISK_LIKELIHOODS.join(", ")}`);
  }
  if (!VENDOR_RISK_SEVERITIES.includes(value.severity as never)) {
    errors.push(`${where} risk severity must be one of: ${VENDOR_RISK_SEVERITIES.join(", ")}`);
  }
  if (errors.length > before) return undefined;
  return {
    description: value.description as string,
    impact: value.impact as string,
    actionPlan: value.actionPlan as string,
    likelihood: value.likelihood as IVendorOptionRisk["likelihood"],
    severity: value.severity as IVendorOptionRisk["severity"],
  };
}

function parseOptions(value: unknown, where: string, errors: string[]): IVendorQuestionOption[] {
  // An absent or empty list is reported by the shared label check.
  if (!Array.isArray(value)) return [];
  if (value.length > MAX_OPTIONS) {
    errors.push(`${where} has more than ${MAX_OPTIONS} options`);
    return [];
  }
  const seen = new Set<string>();
  const options: IVendorQuestionOption[] = [];
  value.forEach((raw, index) => {
    const at = `${where} option ${index + 1}`;
    // A blank label is reported by the shared label check.
    if (!isRecord(raw) || typeof raw.label !== "string") return;
    if (raw.label.length > MAX_LABEL) {
      errors.push(`${at} label must be at most ${MAX_LABEL} characters`);
      return;
    }
    if (!isText(raw.value, 100)) {
      errors.push(`${at} must have a value of 1 to 100 characters`);
      return;
    }
    if (seen.has(raw.value)) {
      errors.push(`${at} repeats the value "${raw.value}"`);
      return;
    }
    seen.add(raw.value);
    const risk = parseRisk(raw.risk, at, errors);
    options.push({ value: raw.value, label: raw.label, ...(risk ? { risk } : {}) });
  });
  return options;
}

function parseSections(value: unknown, errors: string[]): IVendorQuestionSection[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    errors.push("Sections must be a list");
    return [];
  }
  if (value.length > MAX_SECTIONS) {
    errors.push(`A questionnaire has at most ${MAX_SECTIONS} sections`);
    return [];
  }
  const seen = new Set<string>();
  const sections: IVendorQuestionSection[] = [];
  value.forEach((raw, index) => {
    const at = `Section ${index + 1}`;
    if (!isRecord(raw) || typeof raw.id !== "string" || !ID_PATTERN.test(raw.id)) {
      errors.push(`${at} must have an id of letters, digits, "_" or "-"`);
      return;
    }
    if (seen.has(raw.id)) {
      errors.push(`${at} repeats the id "${raw.id}"`);
      return;
    }
    seen.add(raw.id);
    if (!isText(raw.title, MAX_LABEL)) {
      errors.push(`${at} must have a title of 1 to ${MAX_LABEL} characters`);
      return;
    }
    sections.push({ id: raw.id, title: raw.title });
  });
  return sections;
}

function parseClauses(value: unknown, where: string, errors: string[]): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (
    !Array.isArray(value) ||
    value.length > MAX_CLAUSES ||
    !value.every((clause) => isText(clause, MAX_CLAUSE))
  ) {
    errors.push(
      `${where} clauses must be a list of at most ${MAX_CLAUSES} texts of up to ${MAX_CLAUSE} characters`,
    );
    return undefined;
  }
  return value.length > 0 ? (value as string[]) : undefined;
}

function parseQuestion(
  raw: Record<string, unknown>,
  index: number,
  sectionIds: Set<string>,
  errors: string[],
): IVendorQuestion | null {
  const before = errors.length;
  const id = raw.id as string;
  const where = `Question "${id}"`;

  if (!ID_PATTERN.test(id)) {
    errors.push(`${where} must have an id of up to 64 letters, digits, "_" or "-"`);
  }
  if ((raw.label as string).length > MAX_LABEL) {
    errors.push(`${where} label must be at most ${MAX_LABEL} characters`);
  }
  const type = raw.type as VendorQuestionType;
  if (!VENDOR_QUESTION_TYPES.includes(type)) {
    errors.push(`${where} has a type that vendor questionnaires do not offer`);
  }

  let sectionId: string | undefined;
  if (sectionIds.size > 0) {
    if (typeof raw.sectionId !== "string" || !sectionIds.has(raw.sectionId)) {
      errors.push(`${where} must be in one of the questionnaire's sections`);
    } else {
      sectionId = raw.sectionId;
    }
  }

  const options = OPTION_TYPES.has(type) ? parseOptions(raw.options, where, errors) : [];
  const values = new Set(options.map((option) => option.value));

  const evidence = (raw.evidence ?? "none") as VendorEvidenceMode;
  if (!VENDOR_EVIDENCE_MODES.includes(evidence)) {
    errors.push(`${where} evidence must be one of: ${VENDOR_EVIDENCE_MODES.join(", ")}`);
  }

  let evidenceRequiredFor: string[] | undefined;
  if (raw.evidenceRequiredFor !== undefined && raw.evidenceRequiredFor !== null) {
    const list = raw.evidenceRequiredFor;
    if (evidence !== "required" || !OPTION_TYPES.has(type)) {
      errors.push(
        `${where} can name the answers that need evidence only when it has options and its evidence is required`,
      );
    } else if (
      !Array.isArray(list) ||
      list.length === 0 ||
      !list.every((value) => typeof value === "string" && values.has(value)) ||
      new Set(list).size !== list.length
    ) {
      errors.push(`${where} answers that need evidence must be options of the question`);
    } else {
      evidenceRequiredFor = list as string[];
    }
  }

  const helpText = optionalText(raw.helpText, MAX_TEXT, `${where} help text`, errors);
  const placeholder = optionalText(raw.placeholder, MAX_LABEL, `${where} placeholder`, errors);
  const evidenceHint = optionalText(raw.evidenceHint, MAX_LABEL, `${where} evidence hint`, errors);
  const clauses = parseClauses(raw.clauses, where, errors);

  const validation = isRecord(raw.validation) ? raw.validation : {};
  if (validation.required !== undefined && typeof validation.required !== "boolean") {
    errors.push(`${where} "required" must be true or false`);
  }

  if (errors.length > before) return null;
  return {
    id,
    type,
    label: raw.label as string,
    order: index,
    ...(sectionId ? { sectionId } : {}),
    ...(helpText ? { helpText } : {}),
    ...(placeholder ? { placeholder } : {}),
    validation: { required: validation.required === true },
    ...(OPTION_TYPES.has(type) ? { options } : {}),
    evidence,
    ...(evidenceRequiredFor ? { evidenceRequiredFor } : {}),
    ...(evidenceHint ? { evidenceHint } : {}),
    ...(clauses ? { clauses } : {}),
  };
}

/**
 * The stored form of a template schema, or what is wrong with it. Questions keep the order
 * they were sent in (`order` is rewritten from the position), grouped by section on display.
 */
export function parseTemplateSchema(input: unknown): ParsedTemplateSchema {
  if (!isRecord(input)) return { ok: false, errors: ["The questionnaire must be an object"] };
  if (!Array.isArray(input.fields)) {
    return { ok: false, errors: ["The questionnaire must have a list of questions"] };
  }
  if (input.fields.length > MAX_QUESTIONS) {
    return { ok: false, errors: [`A questionnaire has at most ${MAX_QUESTIONS} questions`] };
  }

  // Ids, labels and option labels: the same check the intake forms use. A field that fails
  // it is not looked at further, so the checks below can rely on its id and label.
  const errors = validateIntakeFormSchemaLabels({ fields: input.fields });
  if (errors.length > 0) return { ok: false, errors };

  const sections = parseSections(input.sections, errors);
  const sectionIds = new Set(sections.map((section) => section.id));

  const seen = new Set<string>();
  const fields: IVendorQuestion[] = [];
  (input.fields as Array<Record<string, unknown>>).forEach((raw, index) => {
    const id = raw.id as string;
    if (seen.has(id)) {
      errors.push(`Question "${id}" repeats an id`);
      return;
    }
    seen.add(id);
    const question = parseQuestion(raw, index, sectionIds, errors);
    if (question) fields.push(question);
  });

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, schema: { version: TEMPLATE_SCHEMA_VERSION, sections, fields } };
}
