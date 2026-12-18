import { MAX_QUESTIONS, parseTemplateSchema } from "../templateSchema";

const risk = {
  description: "No documentation",
  impact: "Misuse",
  actionPlan: "Ask for it",
  likelihood: "Likely",
  severity: "Major",
};

const select = (overrides: Record<string, unknown> = {}) => ({
  id: "q1",
  type: "select",
  label: "Do you provide documentation?",
  options: [
    { value: "yes", label: "Yes" },
    { value: "no", label: "No", risk },
  ],
  ...overrides,
});

const errorsOf = (schema: unknown): string[] => {
  const parsed = parseTemplateSchema(schema);
  return parsed.ok ? [] : parsed.errors;
};

describe("parseTemplateSchema", () => {
  it("accepts an empty questionnaire", () => {
    expect(parseTemplateSchema({ fields: [] })).toEqual({
      ok: true,
      schema: { version: "1", sections: [], fields: [] },
    });
  });

  it("rejects what is not a schema", () => {
    expect(errorsOf(null)).toHaveLength(1);
    expect(errorsOf([])).toHaveLength(1);
    expect(errorsOf({})).toEqual(["The questionnaire must have a list of questions"]);
    expect(
      errorsOf({
        fields: Array.from({ length: MAX_QUESTIONS + 1 }, (_, i) => ({
          id: `q${i}`,
          type: "text",
          label: "x",
        })),
      }),
    ).toEqual([`A questionnaire has at most ${MAX_QUESTIONS} questions`]);
  });

  it("normalizes a question and rewrites order from the position", () => {
    const parsed = parseTemplateSchema({
      fields: [
        { id: "a", type: "text", label: "A", order: 9, validation: { required: true } },
        select({ evidence: "required", evidenceRequiredFor: ["yes"], clauses: ["ISO 42001 A.11"] }),
      ],
    });
    expect(parsed).toEqual({
      ok: true,
      schema: {
        version: "1",
        sections: [],
        fields: [
          {
            id: "a",
            type: "text",
            label: "A",
            order: 0,
            validation: { required: true },
            evidence: "none",
          },
          {
            id: "q1",
            type: "select",
            label: "Do you provide documentation?",
            order: 1,
            validation: { required: false },
            options: [
              { value: "yes", label: "Yes" },
              { value: "no", label: "No", risk },
            ],
            evidence: "required",
            evidenceRequiredFor: ["yes"],
            clauses: ["ISO 42001 A.11"],
          },
        ],
      },
    });
  });

  it("drops the intake builder's keys", () => {
    const parsed = parseTemplateSchema({
      fields: [
        {
          id: "a",
          type: "number",
          label: "A",
          formula: "{b} * 2",
          visibility: { match: "all", conditions: [] },
          entityFieldMapping: "project_title",
          guidanceText: "for the model",
          riskDimension: "data",
        },
      ],
    });
    expect(parsed.ok && Object.keys(parsed.schema.fields[0]).sort()).toEqual(
      ["evidence", "id", "label", "order", "type", "validation"].sort(),
    );
  });

  it("refuses field types that vendor questionnaires do not offer", () => {
    for (const type of ["calculated", "email", "url", "file"]) {
      expect(errorsOf({ fields: [{ id: "a", type, label: "A" }] })).toEqual([
        'Question "a" has a type that vendor questionnaires do not offer',
      ]);
    }
  });

  it("refuses blank labels, missing options and repeated ids", () => {
    expect(errorsOf({ fields: [{ id: "a", type: "text", label: " " }] })).toEqual([
      'Field "a" must have a non-empty label',
    ]);
    expect(errorsOf({ fields: [{ id: "a", type: "select", label: "A", options: [] }] })).toEqual([
      'Field "a" is a select and must have at least one option',
    ]);
    expect(
      errorsOf({
        fields: [
          { id: "a", type: "text", label: "A" },
          { id: "a", type: "text", label: "B" },
        ],
      }),
    ).toEqual(['Question "a" repeats an id']);
    expect(errorsOf({ fields: [{ id: "a b", type: "text", label: "A" }] })).toHaveLength(1);
  });

  it("refuses repeated option values", () => {
    expect(
      errorsOf({
        fields: [
          select({
            options: [
              { value: "yes", label: "Yes" },
              { value: "yes", label: "Also yes" },
            ],
          }),
        ],
      }),
    ).toEqual(['Question "q1" option 2 repeats the value "yes"']);
  });

  it("checks evidence settings", () => {
    expect(errorsOf({ fields: [select({ evidence: "always" })] })).toHaveLength(1);
    // Named answers must be options of the question.
    expect(
      errorsOf({ fields: [select({ evidence: "required", evidenceRequiredFor: ["maybe"] })] }),
    ).toEqual(['Question "q1" answers that need evidence must be options of the question']);
    // They only make sense when evidence is required and the question has options.
    expect(
      errorsOf({ fields: [select({ evidence: "allowed", evidenceRequiredFor: ["yes"] })] }),
    ).toHaveLength(1);
    expect(
      errorsOf({
        fields: [
          { id: "a", type: "text", label: "A", evidence: "required", evidenceRequiredFor: ["x"] },
        ],
      }),
    ).toHaveLength(1);
  });

  it("checks an option's risk against the register's values", () => {
    const withRisk = (changes: Record<string, unknown>) => ({
      fields: [select({ options: [{ value: "no", label: "No", risk: { ...risk, ...changes } }] })],
    });
    expect(errorsOf(withRisk({ likelihood: "Often" }))).toEqual([
      'Question "q1" option 1 risk likelihood must be one of: Rare, Unlikely, Possible, Likely, Almost certain',
    ]);
    expect(errorsOf(withRisk({ severity: "High" }))).toHaveLength(1);
    expect(errorsOf(withRisk({ description: "" }))).toHaveLength(1);
    expect(errorsOf(withRisk({ actionPlan: undefined }))).toHaveLength(1);
    expect(errorsOf(withRisk({}))).toEqual([]);
  });

  it("keeps sections and requires every question to be in one", () => {
    const sections = [
      { id: "s1", title: "Company" },
      { id: "s2", title: "Data" },
    ];
    const parsed = parseTemplateSchema({
      sections,
      fields: [{ id: "a", type: "text", label: "A", sectionId: "s2" }],
    });
    expect(parsed.ok && parsed.schema.sections).toEqual(sections);
    expect(parsed.ok && parsed.schema.fields[0].sectionId).toBe("s2");

    expect(errorsOf({ sections, fields: [{ id: "a", type: "text", label: "A" }] })).toEqual([
      'Question "a" must be in one of the questionnaire\'s sections',
    ]);
    expect(errorsOf({ sections: [...sections, { id: "s1", title: "Again" }], fields: [] })).toEqual(
      ['Section 3 repeats the id "s1"'],
    );
    expect(errorsOf({ sections: [{ id: "s1", title: "" }], fields: [] })).toHaveLength(1);
  });

  it("refuses clauses that are not a short list of texts", () => {
    expect(
      errorsOf({ fields: [{ id: "a", type: "text", label: "A", clauses: "ISO" }] }),
    ).toHaveLength(1);
    expect(
      errorsOf({ fields: [{ id: "a", type: "text", label: "A", clauses: [1] }] }),
    ).toHaveLength(1);
  });
});
