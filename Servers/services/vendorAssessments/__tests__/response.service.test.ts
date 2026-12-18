import {
  AnswersInvalidError,
  carryOverAnswers,
  checkAnswers,
  evidenceIsRequired,
  findSubmitProblems,
  hashAnswers,
  MAX_NOTE_LENGTH,
  MAX_TEXT_LENGTH,
  toVendorClarifications,
  toVendorQuestions,
} from "../response.service";
import {
  IVendorQuestion,
  IVendorQuestionnaireSchema,
} from "../../../domain.layer/interfaces/i.vendorAssessment";

jest.mock("../../../utils/vendorAssessments/portal.utils", () => ({}));
jest.mock("../../../utils/rlsScope.utils", () => ({}));
jest.mock("../portalAccess.service", () => ({}));
jest.mock("../portalAudit.service", () => ({}));
jest.mock("../submissionNotice.service", () => ({}));

const question = (id: string, extra: Partial<IVendorQuestion>): IVendorQuestion => ({
  id,
  type: "text",
  label: id,
  order: 0,
  evidence: "none",
  ...extra,
});

const OPTIONS = [
  { value: "yes", label: "Yes" },
  { value: "partly", label: "Partly" },
  {
    value: "no",
    label: "No",
    risk: {
      description: "No policy",
      impact: "High",
      actionPlan: "Ask for one",
      likelihood: "Likely" as const,
      severity: "Major" as const,
    },
  },
];

const schema: IVendorQuestionnaireSchema = {
  version: "1",
  sections: [{ id: "s1", title: "Company" }],
  fields: [
    question("name", { type: "text", order: 0, sectionId: "s1", validation: { required: true } }),
    question("about", { type: "textarea", order: 1 }),
    question("policy", {
      type: "select",
      order: 2,
      options: OPTIONS,
      validation: { required: true },
      evidence: "required",
      evidenceRequiredFor: ["yes", "partly"],
      clauses: ["ISO 42001 A.11"],
    }),
    question("regions", { type: "multiselect", order: 3, options: OPTIONS }),
    question("agree", { type: "checkbox", order: 4, validation: { required: true } }),
    question("since", { type: "date", order: 5 }),
    question("staff", { type: "number", order: 6 }),
    question("report", { type: "text", order: 7, evidence: "required" }),
  ],
};

const problemsOf = (input: unknown) => {
  try {
    checkAnswers(schema, input);
  } catch (error) {
    expect(error).toBeInstanceOf(AnswersInvalidError);
    return (error as AnswersInvalidError).problems.map((problem) => problem.questionId);
  }
  return [];
};

describe("checkAnswers", () => {
  it("keeps the value and the note of known questions only", () => {
    const stored = checkAnswers(schema, {
      name: { value: "Acme", note: "Legal name", extra: "dropped" },
      policy: { value: "yes" },
      regions: { value: ["yes", "no", "yes"] },
      agree: { value: false },
      since: { value: "2024-02-29" },
      staff: { value: 0 },
      unknown: { value: "dropped" },
      organization_id: 7,
    });
    expect(stored).toEqual({
      name: { value: "Acme", note: "Legal name" },
      policy: { value: "yes" },
      regions: { value: ["yes", "no"] },
      agree: { value: false },
      since: { value: "2024-02-29" },
      staff: { value: 0 },
    });
  });

  it("drops empty answers and keeps a note without a value", () => {
    expect(
      checkAnswers(schema, {
        name: { value: "   " },
        about: { value: "" },
        regions: { value: [] },
        policy: { value: null, note: "We are writing one" },
        staff: null,
      }),
    ).toEqual({ policy: { note: "We are writing one" } });
  });

  it.each([
    ["a select value that is not an option", { policy: { value: "maybe" } }],
    ["a multiselect value that is not an option", { regions: { value: ["yes", "maybe"] } }],
    ["a multiselect that is not a list", { regions: { value: "yes" } }],
    ["a checkbox that is not a boolean", { agree: { value: "true" } }],
    ["a date that does not exist", { since: { value: "2023-02-29" } }],
    ["a date in another format", { since: { value: "29/02/2024" } }],
    ["a number sent as text", { staff: { value: "12" } }],
    ["a number that is not finite", { staff: { value: Infinity } }],
    ["text that is not text", { name: { value: { $ne: null } } }],
    ["text over the limit", { name: { value: "x".repeat(MAX_TEXT_LENGTH + 1) } }],
    ["a note over the limit", { about: { note: "x".repeat(MAX_NOTE_LENGTH + 1) } }],
    ["a note that is not text", { about: { note: 5 } }],
    ["an answer that is not an object", { name: "Acme" }],
  ])("refuses %s", (_name, input) => {
    expect(problemsOf(input)).toHaveLength(1);
  });

  it("names every answer that does not fit", () => {
    expect(
      problemsOf({ policy: { value: "x" }, staff: { value: "1" }, name: { value: "ok" } }),
    ).toEqual(["policy", "staff"]);
  });

  it.each([[null], ["text"], [[]], [undefined]])(
    "refuses a body that is not an object: %p",
    (input) => {
      expect(() => checkAnswers(schema, input)).toThrow(AnswersInvalidError);
    },
  );
});

describe("evidenceIsRequired", () => {
  const policy = schema.fields[2];
  it("follows the options that make a file mandatory", () => {
    expect(evidenceIsRequired(policy, { value: "yes" })).toBe(true);
    expect(evidenceIsRequired(policy, { value: "partly" })).toBe(true);
    expect(evidenceIsRequired(policy, { value: "no" })).toBe(false);
    expect(evidenceIsRequired(policy, undefined)).toBe(false);
  });
  it("is always required without such a list, and never when evidence is only allowed", () => {
    expect(evidenceIsRequired(schema.fields[7], undefined)).toBe(true);
    expect(evidenceIsRequired({ ...policy, evidence: "allowed" }, { value: "yes" })).toBe(false);
  });
  it("counts any chosen option of a multiselect", () => {
    const multi = { ...policy, type: "multiselect" as const };
    expect(evidenceIsRequired(multi, { value: ["no", "partly"] })).toBe(true);
    expect(evidenceIsRequired(multi, { value: ["no"] })).toBe(false);
  });
});

describe("findSubmitProblems", () => {
  const complete = {
    name: { value: "Acme" },
    policy: { value: "yes" },
    agree: { value: true },
  };
  const files = [{ question_id: "policy" }, { question_id: "report" }];

  it("passes a complete round", () => {
    expect(findSubmitProblems(schema, complete, files)).toEqual([]);
  });

  it("lists missing required answers and missing required evidence in question order", () => {
    expect(
      findSubmitProblems(schema, { policy: { value: "partly" }, agree: { value: false } }, []),
    ).toEqual([
      { questionId: "name", problem: "answer_required" },
      { questionId: "policy", problem: "evidence_required" },
      { questionId: "agree", problem: "answer_required" },
      { questionId: "report", problem: "evidence_required" },
    ]);
  });

  it("does not ask for a file when the chosen option needs none", () => {
    const answers = { ...complete, policy: { value: "no" } };
    expect(findSubmitProblems(schema, answers, [{ question_id: "report" }])).toEqual([]);
  });

  it("does not count a note as an answer", () => {
    const answers = { ...complete, name: { note: "see attachment" } };
    expect(findSubmitProblems(schema, answers, files)).toEqual([
      { questionId: "name", problem: "answer_required" },
    ]);
  });
});

describe("hashAnswers", () => {
  it("is the same for the same answers in any key order", () => {
    const a = hashAnswers({ name: { value: "Acme", note: "n" }, staff: { value: 3 } });
    const b = hashAnswers({ staff: { value: 3 }, name: { note: "n", value: "Acme" } });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
  it("changes with any answer, and keeps the order of a list", () => {
    const base = hashAnswers({ regions: { value: ["yes", "no"] } });
    expect(hashAnswers({ regions: { value: ["no", "yes"] } })).not.toBe(base);
    expect(hashAnswers({ regions: { value: ["yes", "no"] }, name: { value: "" } })).not.toBe(base);
  });
});

describe("toVendorQuestions", () => {
  it("gives a vendor no clauses and no prepared risks", () => {
    const shown = toVendorQuestions(schema);
    const text = JSON.stringify(shown);
    expect(text).not.toContain("clauses");
    expect(text).not.toContain("ISO 42001");
    expect(text).not.toContain("risk");
    expect(text).not.toContain("No policy");
    expect(shown.sections).toEqual([{ id: "s1", title: "Company" }]);
    expect(shown.fields[2]).toMatchObject({
      id: "policy",
      required: true,
      evidence: "required",
      evidenceRequiredFor: ["yes", "partly"],
      options: [
        { value: "yes", label: "Yes" },
        { value: "partly", label: "Partly" },
        { value: "no", label: "No" },
      ],
    });
  });
});

describe("carryOverAnswers", () => {
  const questions: IVendorQuestionnaireSchema = {
    version: "1",
    sections: [],
    fields: [
      question("kept", {}),
      question("retyped", { type: "number" }),
      question("choice", {
        type: "select",
        options: [
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ],
      }),
      question("new", {}),
    ],
  };

  it("keeps the answers that still fit and drops the rest", () => {
    expect(
      carryOverAnswers(questions, {
        kept: { value: "A chatbot", note: "As before" },
        retyped: { value: "was text" },
        choice: { value: "maybe" },
        removed: { value: "gone" },
      }),
    ).toEqual({ kept: { value: "A chatbot", note: "As before" } });
  });

  it("keeps a choice that is still offered", () => {
    expect(carryOverAnswers(questions, { choice: { value: "no" } })).toEqual({
      choice: { value: "no" },
    });
  });
});

describe("toVendorClarifications", () => {
  it("leaves out who asked", () => {
    const shown = toVendorClarifications({
      message: "Two points",
      questions: [{ questionId: "q2", message: "Which region?" }],
      requested_by: 4,
      requested_at: "2026-12-18T10:00:00.000Z",
    });
    expect(shown).toEqual({
      message: "Two points",
      questions: [{ questionId: "q2", message: "Which region?" }],
      requested_at: "2026-12-18T10:00:00.000Z",
    });
    expect(toVendorClarifications(null)).toBeNull();
  });
});
