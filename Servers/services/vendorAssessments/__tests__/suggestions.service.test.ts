const mockState = jest.fn();
jest.mock("../../../utils/vendorAssessments/suggestions.utils", () => ({
  getExtensionStateQuery: (...args: unknown[]) => mockState(...args),
}));

import { IVendorQuestionnaireSchema } from "../../../domain.layer/interfaces/i.vendorAssessment";
import {
  isLlmAnalysisOn,
  llmAnalysisOn,
  ruleSuggestions,
  withoutStored,
} from "../suggestions.service";
import { buildSeededTemplateSchema } from "../seededTemplate";

const RISK = {
  description: "Customer data is not encrypted at rest.",
  impact: "A stolen disk exposes customer data.",
  actionPlan: "Ask for encryption at rest.",
  likelihood: "Possible",
  severity: "Major",
} as const;

const SCHEMA = {
  version: "1",
  sections: [],
  fields: [
    {
      id: "late",
      type: "multiselect",
      label: "Which controls are missing?",
      order: 2,
      evidence: "none",
      options: [
        {
          value: "mfa",
          label: "No multi-factor sign-in",
          risk: { ...RISK, description: "No MFA." },
        },
        { value: "log", label: "No audit log", risk: { ...RISK, description: "No audit log." } },
        { value: "none", label: "None of these" },
      ],
    },
    {
      id: "enc",
      type: "select",
      label: "Is data encrypted at rest?",
      order: 1,
      evidence: "none",
      options: [
        { value: "yes", label: "Yes" },
        { value: "no", label: "No, not encrypted", risk: RISK },
      ],
    },
    { id: "name", type: "text", label: "Product", order: 0, evidence: "none" },
  ],
} as unknown as IVendorQuestionnaireSchema;

describe("ruleSuggestions", () => {
  it("suggests the risk of each picked option, citing the question and the option's label", () => {
    const [first, ...rest] = ruleSuggestions(SCHEMA, {
      name: { value: "No, not encrypted" },
      enc: { value: "no" },
      late: { value: ["mfa", "none"] },
    });
    expect(first).toEqual({
      risk_description: RISK.description,
      impact_description: RISK.impact,
      action_plan: RISK.actionPlan,
      likelihood: "Possible",
      risk_severity: "Major",
      risk_level: "High risk",
      rationale: null,
      sources: [{ questionId: "enc", quote: "No, not encrypted" }],
    });
    // In the order of the questionnaire, and only for what was picked.
    expect(rest.map((suggestion) => suggestion.risk_description)).toEqual(["No MFA."]);
  });

  it("suggests nothing for a safe answer, no answer or a text that reads like an option", () => {
    expect(ruleSuggestions(SCHEMA, { enc: { value: "yes" }, late: { value: ["none"] } })).toEqual(
      [],
    );
    expect(ruleSuggestions(SCHEMA, {})).toEqual([]);
    expect(ruleSuggestions(SCHEMA, { name: { value: "no" } })).toEqual([]);
  });

  it("suggests one risk for each risky option of a multi-select", () => {
    const found = ruleSuggestions(SCHEMA, { late: { value: ["log", "mfa"] } });
    expect(found.map((suggestion) => suggestion.sources[0])).toEqual([
      { questionId: "late", quote: "No multi-factor sign-in" },
      { questionId: "late", quote: "No audit log" },
    ]);
  });

  it("gives every risk of the built-in questionnaire a level the register knows", () => {
    const schema = buildSeededTemplateSchema();
    const answers: Record<string, { value: string | string[] }> = {};
    let risky = 0;
    for (const field of schema.fields) {
      const options = (field.options ?? []).filter((option) => option.risk);
      if (options.length === 0) continue;
      risky += field.type === "multiselect" ? options.length : 1;
      answers[field.id] =
        field.type === "multiselect"
          ? { value: options.map((option) => option.value) }
          : { value: options[0].value };
    }
    const found = ruleSuggestions(schema, answers);
    expect(risky).toBeGreaterThan(0);
    expect(found).toHaveLength(risky);
    for (const suggestion of found) {
      expect(suggestion.risk_level).toMatch(/risk$/);
      expect(suggestion.sources).toHaveLength(1);
    }
  });
});

describe("withoutStored", () => {
  const candidates = ruleSuggestions(SCHEMA, { enc: { value: "no" }, late: { value: ["mfa"] } });

  it("leaves out what the assessment already holds, whatever its wording's case or spacing", () => {
    const kept = withoutStored(candidates, [
      {
        risk_description: "  customer data is NOT encrypted   at rest. ",
        sources: [{ questionId: "enc", quote: "No, not encrypted" }],
      },
    ]);
    expect(kept.map((suggestion) => suggestion.risk_description)).toEqual(["No MFA."]);
  });

  it("keeps the same wording when it comes from another question", () => {
    const kept = withoutStored(candidates, [
      { risk_description: RISK.description, sources: [{ questionId: "other", quote: "x" }] },
    ]);
    expect(kept).toHaveLength(2);
  });

  it("keeps one of two candidates that say the same of one question", () => {
    expect(withoutStored([candidates[0], candidates[0]], [])).toHaveLength(1);
  });
});

describe("the AI analysis switch", () => {
  it("is on only for a stored true", () => {
    expect(llmAnalysisOn({ llm_analysis: true })).toBe(true);
    for (const configuration of [
      null,
      undefined,
      {},
      { llm_analysis: "true" },
      { llm_analysis: 1 },
    ]) {
      expect(llmAnalysisOn(configuration as Record<string, unknown> | null)).toBe(false);
    }
  });

  it("needs the extension to be enabled as well", async () => {
    mockState.mockResolvedValueOnce({ enabled: true, configuration: { llm_analysis: true } });
    expect(await isLlmAnalysisOn(7)).toBe(true);
    expect(mockState).toHaveBeenCalledWith(7, "vendor-assessments");
    mockState.mockResolvedValueOnce({ enabled: false, configuration: { llm_analysis: true } });
    expect(await isLlmAnalysisOn(7)).toBe(false);
    mockState.mockResolvedValueOnce(null);
    expect(await isLlmAnalysisOn(7)).toBe(false);
  });
});
