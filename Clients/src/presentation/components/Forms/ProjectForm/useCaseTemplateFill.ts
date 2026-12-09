import { normalizeHighRiskRoles } from "../../../../application/utils/highRiskRoles";
import type { FormValues } from "./constants";

/** Value of the template picker's "Blank use case" option. */
export const BLANK_TEMPLATE_ID = "blank";

/** Organization templates are offered as "org:<id>"; built-ins keep their own ids. */
const ORG_TEMPLATE_PREFIX = "org:";

export const orgTemplatePickerId = (id: number): string => `${ORG_TEMPLATE_PREFIX}${id}`;

/** The organization template id behind a picker value, or null for a built-in or blank. */
export function orgTemplateIdFromPickerId(value: string): number | null {
  if (!value.startsWith(ORG_TEMPLATE_PREFIX)) return null;
  const id = Number(value.slice(ORG_TEMPLATE_PREFIX.length));
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** What a template (built-in or the organization's) offers the form. */
export interface TemplateFillSource {
  description: string | null;
  goal: string | null;
  target_industry: string | null;
  ai_risk_classification: string | null;
  high_risk_roles: readonly string[];
  frameworks: Array<{ id: number; name: string }>;
}

/** The fields a template fills. Title, owner, dates and geography are never touched. */
export const TEMPLATE_FIELDS = [
  "description",
  "goal",
  "target_industry",
  "ai_risk_classification",
  "high_risk_roles",
  "monitored_regulations_and_standards",
] as const;

type TemplateField = (typeof TEMPLATE_FIELDS)[number];
export type TemplateFields = Pick<FormValues, TemplateField>;

export const pickTemplateFields = (values: FormValues): TemplateFields => ({
  description: values.description,
  goal: values.goal,
  target_industry: values.target_industry,
  ai_risk_classification: values.ai_risk_classification,
  high_risk_roles: values.high_risk_roles,
  monitored_regulations_and_standards: values.monitored_regulations_and_standards,
});

/**
 * What a template proposes. Text goes through `text`: `t` for a built-in, so
 * it is in the user's language, and as typed for an organization template.
 * The classification goes as the form's item id, and only the recommended
 * frameworks this form offers, in the template's order. A field the template
 * leaves empty, and a role list it leaves empty, is not proposed, so the
 * user's value stays as it is.
 */
export function templateFieldValues(
  template: TemplateFillSource,
  offeredFrameworks: { _id: number; name: string }[],
  classificationId: (name: string) => number | null,
  text: (key: string) => string,
): Partial<TemplateFields> {
  const roles = normalizeHighRiskRoles(template.high_risk_roles);
  return {
    ...(template.description && { description: text(template.description) }),
    ...(template.goal && { goal: text(template.goal) }),
    ...(template.target_industry && { target_industry: text(template.target_industry) }),
    ...(template.ai_risk_classification && {
      ai_risk_classification: classificationId(template.ai_risk_classification),
    }),
    ...(roles.length > 0 && { high_risk_roles: roles }),
    monitored_regulations_and_standards: template.frameworks.flatMap((fw) => {
      const offered = offeredFrameworks.find((option) => option._id === fw.id);
      return offered ? [offered] : [];
    }),
  };
}

const sameValue = (field: TemplateField, a: unknown, b: unknown): boolean => {
  if (field === "monitored_regulations_and_standards") {
    const ids = (list: unknown) => (list as { _id: number }[]).map((fw) => fw._id).join(",");
    return ids(a) === ids(b);
  }
  if (field === "high_risk_roles") {
    return (a as string[]).join(",") === (b as string[]).join(",");
  }
  return a === b;
};

const writtenFields = (written: Partial<TemplateFields>): TemplateField[] =>
  TEMPLATE_FIELDS.filter((field) => Object.prototype.hasOwnProperty.call(written, field));

/** The frameworks already chosen, then the template's ones not among them. */
const mergeFrameworks = (
  current: TemplateFields["monitored_regulations_and_standards"],
  added: TemplateFields["monitored_regulations_and_standards"],
) => [...current, ...added.filter((fw) => !current.some((kept) => kept._id === fw._id))];

/**
 * Back to a blank use case: each field the template wrote and the user has
 * not changed since gets the value it had before a template was chosen.
 * Fields the user changed keep the user's value.
 */
export function clearTemplateFields(
  values: FormValues,
  written: Partial<TemplateFields>,
  before: TemplateFields,
): FormValues {
  const next = { ...values };
  for (const field of writtenFields(written)) {
    if (sameValue(field, values[field], written[field])) {
      (next as Record<TemplateField, unknown>)[field] = before[field];
    }
  }
  return next;
}

/**
 * Applies a template's proposal. When another template was applied before,
 * its untouched fields first go back to their pre-template values, and a field
 * the user changed since is left alone. Frameworks are added to the ones
 * already chosen; none is removed. Returns the new values and what was written.
 */
export function applyTemplateFields(
  values: FormValues,
  proposal: Partial<TemplateFields>,
  previous: Partial<TemplateFields> | null,
  before: TemplateFields,
): { values: FormValues; written: Partial<TemplateFields> } {
  const userChanged = new Set(
    previous
      ? writtenFields(previous).filter((field) => !sameValue(field, values[field], previous[field]))
      : [],
  );
  const next = previous ? clearTemplateFields(values, previous, before) : { ...values };
  const written: Partial<TemplateFields> = {};
  for (const field of writtenFields(proposal)) {
    if (userChanged.has(field)) continue;
    const value =
      field === "monitored_regulations_and_standards"
        ? mergeFrameworks(
            next.monitored_regulations_and_standards,
            proposal.monitored_regulations_and_standards ?? [],
          )
        : proposal[field];
    (next as Record<TemplateField, unknown>)[field] = value;
    (written as Record<TemplateField, unknown>)[field] = value;
  }
  return { values: next, written };
}
