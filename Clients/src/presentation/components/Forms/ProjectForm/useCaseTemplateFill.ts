import type { UseCaseTemplate } from "../../../../application/repository/useCaseTemplates.repository";
import { normalizeHighRiskRoles } from "../../../../application/utils/highRiskRoles";
import type { FormValues } from "./constants";

/** Value of the template picker's "Blank use case" option. */
export const BLANK_TEMPLATE_ID = "blank";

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
 * What a template writes into the form. Text goes in the user's language
 * (`t`), the classification as the form's item id, and only the recommended
 * frameworks this form offers, in the template's order.
 */
export function templateFieldValues(
  template: UseCaseTemplate,
  offeredFrameworks: { _id: number; name: string }[],
  classificationId: (name: string) => number | null,
  t: (key: string) => string,
): TemplateFields {
  return {
    description: t(template.description),
    goal: t(template.goal),
    target_industry: t(template.target_industry),
    ai_risk_classification: classificationId(template.ai_risk_classification),
    high_risk_roles: normalizeHighRiskRoles(template.high_risk_roles),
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

/**
 * Back to a blank use case: each field the template filled and the user has
 * not changed since gets the value it had before a template was chosen.
 * Fields the user changed keep the user's value.
 */
export function clearTemplateFields(
  values: FormValues,
  written: TemplateFields,
  before: TemplateFields,
): FormValues {
  const next = { ...values };
  for (const field of TEMPLATE_FIELDS) {
    if (sameValue(field, values[field], written[field])) {
      (next as Record<TemplateField, unknown>)[field] = before[field];
    }
  }
  return next;
}
