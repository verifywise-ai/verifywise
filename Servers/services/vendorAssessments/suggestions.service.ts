/**
 * Risks suggested from the answers of a vendor questionnaire, by rule: an answer option can
 * carry a risk, and a vendor who picks that option gets it suggested. No model is involved.
 * The suggestions are stored with the submit, as pending `vendor_risk_findings` rows that a
 * person accepts or dismisses (services/vendorResearch/findings.service.ts).
 */
import {
  IVendorAnswer,
  IVendorQuestionnaireSchema,
  VENDOR_ASSESSMENTS_EXTENSION_KEY,
} from "../../domain.layer/interfaces/i.vendorAssessment";
import { QuestionnaireFindingSource } from "../../domain.layer/interfaces/i.vendorResearch";
import { calculateRiskLevel } from "../../utils/riskLevel.utils";
import {
  getExtensionStateQuery,
  NewQuestionnaireFinding,
} from "../../utils/vendorAssessments/suggestions.utils";

/** The extension's configuration field that switches the AI analysis on. */
export const LLM_ANALYSIS_FIELD = "llm_analysis";

/** True only for a stored `true`: a missing or damaged setting never sends answers to a model. */
export const llmAnalysisOn = (configuration: Record<string, unknown> | null | undefined): boolean =>
  configuration?.[LLM_ANALYSIS_FIELD] === true;

/** Whether the organization has the extension on and chose the AI analysis. */
export async function isLlmAnalysisOn(organizationId: number): Promise<boolean> {
  const state = await getExtensionStateQuery(organizationId, VENDOR_ASSESSMENTS_EXTENSION_KEY);
  return state?.enabled === true && llmAnalysisOn(state.configuration);
}

/** The options the vendor picked for a question, as stored values. */
const chosenValues = (answer: IVendorAnswer | undefined): string[] => {
  const value = answer?.value;
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
};

/**
 * One suggestion per picked option that carries a risk, in the order of the questionnaire.
 * Each cites its question and quotes the option as the vendor saw it. The level is the one
 * the vendor risk register computes for the pair.
 */
export function ruleSuggestions(
  questions: IVendorQuestionnaireSchema,
  answers: Record<string, IVendorAnswer>,
): NewQuestionnaireFinding[] {
  const suggestions: NewQuestionnaireFinding[] = [];
  const fields = [...questions.fields].sort((a, b) => a.order - b.order);
  for (const field of fields) {
    if (field.type !== "select" && field.type !== "multiselect") continue;
    const chosen = new Set(chosenValues(answers[field.id]));
    for (const option of field.options ?? []) {
      if (!option.risk || !chosen.has(option.value)) continue;
      const level = calculateRiskLevel(option.risk.likelihood, option.risk.severity);
      if (level === null) continue;
      suggestions.push({
        risk_description: option.risk.description,
        impact_description: option.risk.impact,
        action_plan: option.risk.actionPlan,
        likelihood: option.risk.likelihood,
        risk_severity: option.risk.severity,
        risk_level: level,
        rationale: null,
        sources: [{ questionId: field.id, quote: option.label }],
      });
    }
  }
  return suggestions;
}

const normalise = (value: string): string => value.replace(/\s+/g, " ").trim().toLowerCase();

/** What makes two suggestions of one assessment the same: the question and the wording. */
const keyOf = (suggestion: {
  risk_description: string;
  sources: QuestionnaireFindingSource[];
}): string =>
  `${suggestion.sources[0]?.questionId ?? ""}\u0000${normalise(suggestion.risk_description)}`;

/**
 * The candidates the assessment does not hold yet. A suggestion made in an earlier round,
 * whether still pending, accepted or dismissed, is not made again when the answer stays.
 */
export function withoutStored(
  candidates: NewQuestionnaireFinding[],
  stored: Array<{ risk_description: string; sources: QuestionnaireFindingSource[] }>,
): NewQuestionnaireFinding[] {
  const seen = new Set(stored.map(keyOf));
  return candidates.filter((candidate) => {
    const key = keyOf(candidate);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
