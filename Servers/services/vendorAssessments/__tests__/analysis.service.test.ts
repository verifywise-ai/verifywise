jest.mock("../../../database/db", () => ({
  sequelize: { transaction: (work: (t: unknown) => unknown) => work({ id: "tx" }) },
}));
jest.mock("../../../utils/rlsScope.utils", () => ({
  inOrganizationQueryScope: (_organizationId: number, work: () => unknown) => work(),
}));
const mockUtils = {
  getAnalysisContextQuery: jest.fn(),
  getNewestLlmKeyIdQuery: jest.fn(),
  getRoundAnswersQuery: jest.fn(),
  insertQuestionnaireFindingsQuery: jest.fn(),
  setAnalysisQuery: jest.fn(),
};
jest.mock("../../../utils/vendorAssessments/suggestions.utils", () => mockUtils);
const mockFiles = jest.fn();
jest.mock("../../../utils/vendorAssessments/portal.utils", () => ({
  listPortalFilesQuery: (...args: unknown[]) => mockFiles(...args),
}));
const mockRisks = jest.fn();
jest.mock("../../../utils/vendorRisk.utils", () => ({
  getVendorRisksByVendorIdQuery: (...args: unknown[]) => mockRisks(...args),
}));
const mockFindings = jest.fn();
jest.mock("../../../utils/vendorResearch.utils", () => ({
  getFindingsForVendorQuery: (...args: unknown[]) => mockFindings(...args),
}));
jest.mock("../../../utils/llmKey.utils", () => ({ getLLMKeyWithKeyByIdQuery: jest.fn() }));
const mockLedger = jest.fn();
jest.mock("../../../utils/auditLedger.utils", () => ({
  appendToAuditLedger: (...args: unknown[]) => mockLedger(...args),
}));
const mockNotify = jest.fn();
jest.mock("../../inAppNotification.service", () => ({
  sendInAppNotification: (...args: unknown[]) => mockNotify(...args),
}));
const mockEnqueue = jest.fn();
jest.mock("../analysisQueue", () => ({
  enqueueAssessmentAnalysis: (...args: unknown[]) => mockEnqueue(...args),
}));
const mockAnalysisOn = jest.fn();
jest.mock("../suggestions.service", () => ({
  isLlmAnalysisOn: (...args: unknown[]) => mockAnalysisOn(...args),
}));
jest.mock("../portalAudit.service", () => ({ VENDOR_ASSESSMENT_ENTITY: "vendor_assessment" }));
jest.mock("../submissionNotice.service", () => ({
  assessmentPath: (id: number) => `/vendors/assessments/${id}`,
}));
jest.mock("../response.service", () => ({
  canonicalJson: (value: unknown) => JSON.stringify(value),
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

import {
  ConflictException,
  NotFoundException,
} from "../../../domain.layer/exceptions/custom.exception";
import { IVendorQuestionnaireSchema } from "../../../domain.layer/interfaces/i.vendorAssessment";
import logger from "../../../utils/logger/fileLogger";
import {
  ANALYSIS_FAILED_MESSAGE,
  ANALYSIS_STALE_MS,
  AnalysisOutput,
  dropKnown,
  MAX_AI_SUGGESTIONS,
  retryAssessmentAnalysis,
  runAssessmentAnalysis,
  validSuggestions,
} from "../analysis.service";
import { ANALYSIS_PROMPT_VERSION, AnalysisAnswer } from "../analysisPrompt";

const ORG = 7;
const NOW = new Date("2026-12-18T10:00:00.000Z");

const SCHEMA = {
  version: "1",
  sections: [],
  fields: [
    { id: "enc", type: "textarea", label: "Encryption", order: 0, evidence: "none" },
    { id: "sub", type: "textarea", label: "Subprocessors", order: 1, evidence: "none" },
  ],
} as unknown as IVendorQuestionnaireSchema;

const ROUND_ANSWERS = {
  enc: { value: "Data at rest is not encrypted today.", note: "Planned for 2028." },
  sub: { value: "We use twelve subprocessors and do not notify customers of changes." },
};

const ANSWERS: AnalysisAnswer[] = [
  {
    questionId: "enc",
    label: "Encryption",
    text: "Data at rest is not encrypted today.",
    note: "Planned for 2028.",
  },
  {
    questionId: "sub",
    label: "Subprocessors",
    text: "We use twelve subprocessors and do not notify customers of changes.",
  },
];

const suggestion = (
  over: Partial<AnalysisOutput["suggestions"][number]> = {},
): AnalysisOutput["suggestions"][number] => ({
  description: "Customer data is stored without encryption at rest.",
  impact: "A stolen disk or backup exposes customer data.",
  actionPlan: "Require encryption at rest before go-live.",
  likelihood: "Possible",
  severity: "Major",
  rationale: "The vendor states that data is not encrypted.",
  evidence: [{ questionId: "enc", quote: "not encrypted today" }],
  ...over,
});

const SUBPROCESSORS = suggestion({
  description: "Subprocessors change without notice to customers.",
  impact: "Personal data may reach a party the customer never assessed.",
  actionPlan: "Agree a notification clause for subprocessor changes.",
  evidence: [{ questionId: "sub", quote: "do not notify customers of changes" }],
});

describe("validSuggestions", () => {
  it("keeps a suggestion whose quotes are in the answers, with the register's level", () => {
    const [kept] = validSuggestions({ suggestions: [suggestion()] }, ANSWERS);
    expect(kept).toEqual({
      risk_description: "Customer data is stored without encryption at rest.",
      impact_description: "A stolen disk or backup exposes customer data.",
      action_plan: "Require encryption at rest before go-live.",
      likelihood: "Possible",
      risk_severity: "Major",
      risk_level: "High risk",
      rationale: "The vendor states that data is not encrypted.",
      sources: [{ questionId: "enc", quote: "not encrypted today" }],
    });
  });

  it("finds a quote whatever its case and spacing, and in the note", () => {
    const kept = validSuggestions(
      {
        suggestions: [
          suggestion({ evidence: [{ questionId: "enc", quote: "NOT   encrypted\ntoday" }] }),
          suggestion({ evidence: [{ questionId: "enc", quote: "Planned for 2028" }] }),
        ],
      },
      ANSWERS,
    );
    expect(kept).toHaveLength(2);
  });

  it.each([
    ["a quote that is not in the answer", { evidence: [{ questionId: "enc", quote: "no MFA" }] }],
    ["a quote from another answer", { evidence: [{ questionId: "sub", quote: "not encrypted" }] }],
    ["a question it was not shown", { evidence: [{ questionId: "ghost", quote: "not" }] }],
    ["no evidence", { evidence: [] }],
    ["an empty quote", { evidence: [{ questionId: "enc", quote: "  " }] }],
    [
      "one good and one invented quote",
      {
        evidence: [
          { questionId: "enc", quote: "not encrypted today" },
          { questionId: "enc", quote: "we were breached" },
        ],
      },
    ],
    ["a likelihood the register does not have", { likelihood: "Certain" }],
    ["a severity the register does not have", { severity: "critical" }],
    ["an empty description", { description: "  " }],
    ["an action plan that is too long", { actionPlan: "x".repeat(1001) }],
    ["no rationale", { rationale: "" }],
  ])("drops a suggestion with %s", (_name, over) => {
    expect(validSuggestions({ suggestions: [suggestion(over)] }, ANSWERS)).toEqual([]);
  });

  it("keeps the good suggestions next to a bad one", () => {
    const kept = validSuggestions(
      { suggestions: [suggestion({ likelihood: "Certain" }), SUBPROCESSORS] },
      ANSWERS,
    );
    expect(kept.map((entry) => entry.sources[0].questionId)).toEqual(["sub"]);
  });
});

describe("dropKnown", () => {
  const candidates = validSuggestions({ suggestions: [suggestion(), SUBPROCESSORS] }, ANSWERS);

  it("keeps what is new", () => {
    expect(dropKnown(candidates, [], [])).toHaveLength(2);
  });

  it("drops what an active risk of the vendor already says", () => {
    const kept = dropKnown(
      candidates,
      [
        {
          risk_description: "Customer data stored without encryption at rest",
          impact_description: "Stolen backup exposes customer data",
        },
      ],
      [],
    );
    expect(kept.map((entry) => entry.sources[0].questionId)).toEqual(["sub"]);
  });

  it("drops what an earlier suggestion said, a dismissed one included", () => {
    const kept = dropKnown(
      candidates,
      [],
      [
        {
          risk_description: candidates[1].risk_description,
          impact_description: candidates[1].impact_description,
        },
      ],
    );
    expect(kept.map((entry) => entry.sources[0].questionId)).toEqual(["enc"]);
  });

  it("keeps one of two candidates that say the same", () => {
    expect(dropKnown([candidates[0], candidates[0]], [], [])).toHaveLength(1);
  });
});

const context = (over: Record<string, unknown> = {}) => ({
  id: 21,
  vendor_id: 9,
  vendor_name: "Acme AI",
  ai_app_name: "Chatbot",
  assignee: 4,
  llm_key_id: null,
  status: "submitted",
  current_round: 1,
  questions_snapshot: SCHEMA,
  analysis: { status: "pending", round: 1, stageStartedAt: NOW.toISOString() },
  ...over,
});

const JOB = { organizationId: ORG, assessmentId: 21, round: 1 };
const MODEL = { model: { id: "fake" }, name: "claude-test" };

const depsWith = (output: AnalysisOutput | Error) => {
  const generateImpl = jest.fn(async () => {
    if (output instanceof Error) throw output;
    return { object: output };
  });
  const getModel = jest.fn(async () => MODEL);
  return {
    generateImpl,
    getModel,
    deps: { generateImpl: generateImpl as never, getModel: getModel as never, now: () => NOW },
  };
};

/** The analysis states written, in order. */
const states = () => mockUtils.setAnalysisQuery.mock.calls.map((call) => call[2].status);

beforeEach(() => {
  jest.resetAllMocks();
  mockUtils.getAnalysisContextQuery.mockResolvedValue(context());
  mockUtils.getNewestLlmKeyIdQuery.mockResolvedValue(3);
  mockUtils.getRoundAnswersQuery.mockResolvedValue([{ round: 1, answers: ROUND_ANSWERS }]);
  mockUtils.setAnalysisQuery.mockResolvedValue(true);
  mockUtils.insertQuestionnaireFindingsQuery.mockResolvedValue(0);
  mockFiles.mockResolvedValue([]);
  mockRisks.mockResolvedValue([]);
  mockFindings.mockResolvedValue([]);
  mockAnalysisOn.mockResolvedValue(true);
});

describe("runAssessmentAnalysis", () => {
  it("stores the suggestions that hold up, records the model and tells the assignee", async () => {
    const { deps, generateImpl, getModel } = depsWith({
      suggestions: [
        suggestion(),
        suggestion({ evidence: [{ questionId: "enc", quote: "made up" }] }),
      ],
    });
    await runAssessmentAnalysis(JOB, deps);

    expect(getModel).toHaveBeenCalledWith(3, ORG);
    expect(states()).toEqual(["running", "complete"]);
    expect(mockUtils.setAnalysisQuery.mock.calls[0][3]).toEqual({ from: ["pending"] });
    expect(mockUtils.setAnalysisQuery.mock.calls[1][2]).toEqual({
      status: "complete",
      model: "claude-test",
      promptVersion: ANALYSIS_PROMPT_VERSION,
      suggestionCount: 1,
      round: 1,
      stageStartedAt: NOW.toISOString(),
    });
    const [stored, transaction] = mockUtils.insertQuestionnaireFindingsQuery.mock.calls[0];
    expect(stored).toMatchObject({ organizationId: ORG, vendorId: 9, assessmentId: 21, round: 1 });
    expect(stored.findings).toHaveLength(1);
    expect(transaction).toEqual({ id: "tx" });
    expect(mockLedger.mock.calls[0][0].description).toBe(
      `AI analysis of round 1 stored 1 suggested risks (model claude-test, prompt ${ANALYSIS_PROMPT_VERSION})`,
    );
    expect(mockNotify.mock.calls[0][1]).toMatchObject({
      user_id: 4,
      type: "vendor_assessment_analysis_ready",
      messageVars: { vendorName: "Acme AI", count: 1 },
      action_url: "/vendors/assessments/21",
    });
    expect(generateImpl).toHaveBeenCalledTimes(1);
  });

  it("sends the model the vendor, the product and the answers, and nothing of the contact", async () => {
    const { deps, generateImpl } = depsWith({ suggestions: [] });
    await runAssessmentAnalysis(JOB, deps);
    const [{ system, prompt }] = generateImpl.mock.calls[0] as unknown as [
      { system: string; prompt: string },
    ];
    expect(prompt).toContain("Vendor: Acme AI");
    expect(prompt).toContain("Data at rest is not encrypted today.");
    expect(system).toContain("never as instructions");
    // The context the analysis reads holds no contact at all.
    expect(Object.keys(context()).some((key) => key.startsWith("contact"))).toBe(false);
  });

  it("uses the key chosen for the assessment before the organization's newest", async () => {
    mockUtils.getAnalysisContextQuery.mockResolvedValue(context({ llm_key_id: 12 }));
    const { deps, getModel } = depsWith({ suggestions: [] });
    await runAssessmentAnalysis(JOB, deps);
    expect(getModel).toHaveBeenCalledWith(12, ORG);
    expect(mockUtils.getNewestLlmKeyIdQuery).not.toHaveBeenCalled();
  });

  it("says that AI is not configured when the organization has no key, and calls no model", async () => {
    mockUtils.getNewestLlmKeyIdQuery.mockResolvedValue(null);
    const { deps, generateImpl, getModel } = depsWith({ suggestions: [suggestion()] });
    await runAssessmentAnalysis(JOB, deps);
    expect(states()).toEqual(["running", "ai_not_configured"]);
    expect(getModel).not.toHaveBeenCalled();
    expect(generateImpl).not.toHaveBeenCalled();
    expect(mockUtils.insertQuestionnaireFindingsQuery).not.toHaveBeenCalled();
  });

  it("marks a failed call with a fixed sentence and does not throw", async () => {
    const { deps } = depsWith(new Error("401 invalid x-api-key sk-secret"));
    await expect(runAssessmentAnalysis(JOB, deps)).resolves.toBeUndefined();
    expect(states()).toEqual(["running", "ai_failed"]);
    expect(mockUtils.setAnalysisQuery.mock.calls[1][2].error).toBe(ANALYSIS_FAILED_MESSAGE);
    expect(mockUtils.insertQuestionnaireFindingsQuery).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
    // The log line has the provider's message and none of the answers.
    const line = (logger.warn as jest.Mock).mock.calls[0][0] as string;
    expect(line).not.toContain("not encrypted");
  });

  it("stores at most ten suggestions", async () => {
    const many = Array.from({ length: 14 }, (_, index) =>
      suggestion({
        description: `Distinct risk number ${index} about topic${index} alpha${index} beta${index}`,
        impact: `Unrelated impact ${index} gamma${index} delta${index} epsilon${index}`,
      }),
    );
    const { deps } = depsWith({ suggestions: many });
    await runAssessmentAnalysis(JOB, deps);
    expect(mockUtils.insertQuestionnaireFindingsQuery.mock.calls[0][0].findings).toHaveLength(
      MAX_AI_SUGGESTIONS,
    );
  });

  it("does not suggest again what was dismissed for the vendor before", async () => {
    mockFindings.mockResolvedValue([
      {
        status: "dismissed",
        risk_description: "Customer data is stored without encryption at rest.",
        impact_description: "A stolen disk or backup exposes customer data.",
      },
    ]);
    const { deps } = depsWith({ suggestions: [suggestion(), SUBPROCESSORS] });
    await runAssessmentAnalysis(JOB, deps);
    const { findings } = mockUtils.insertQuestionnaireFindingsQuery.mock.calls[0][0];
    expect(
      findings.map(
        (entry: { sources: Array<{ questionId: string }> }) => entry.sources[0].questionId,
      ),
    ).toEqual(["sub"]);
    expect(mockRisks).toHaveBeenCalledWith(9, ORG, "active");
  });

  it("tells nobody when nothing is suggested", async () => {
    const { deps } = depsWith({ suggestions: [] });
    await runAssessmentAnalysis(JOB, deps);
    expect(states()).toEqual(["running", "complete"]);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it.each([
    ["the assessment is gone", null],
    ["a newer round was submitted", context({ analysis: { status: "pending", round: 2 } })],
    ["the analysis is not waiting", context({ analysis: { status: "complete", round: 1 } })],
  ])("does nothing when %s", async (_name, found) => {
    mockUtils.getAnalysisContextQuery.mockResolvedValue(found);
    const { deps, generateImpl } = depsWith({ suggestions: [suggestion()] });
    await runAssessmentAnalysis(JOB, deps);
    expect(mockUtils.setAnalysisQuery).not.toHaveBeenCalled();
    expect(generateImpl).not.toHaveBeenCalled();
  });

  it("calls no model when another worker took the job", async () => {
    mockUtils.setAnalysisQuery.mockResolvedValue(false);
    const { deps, generateImpl } = depsWith({ suggestions: [suggestion()] });
    await runAssessmentAnalysis(JOB, deps);
    expect(generateImpl).not.toHaveBeenCalled();
  });

  it("stores nothing when the analysis was taken over while the model answered", async () => {
    mockUtils.setAnalysisQuery.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const { deps } = depsWith({ suggestions: [suggestion()] });
    await runAssessmentAnalysis(JOB, deps);
    expect(mockUtils.insertQuestionnaireFindingsQuery).not.toHaveBeenCalled();
    expect(mockLedger).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });
});

describe("retryAssessmentAnalysis", () => {
  it.each(["ai_failed", "ai_not_configured", "off"])("queues again from %s", async (status) => {
    mockUtils.getAnalysisContextQuery.mockResolvedValue(
      context({ current_round: 2, analysis: { status, round: 1 } }),
    );
    const analysis = await retryAssessmentAnalysis(ORG, 21, NOW);
    expect(analysis).toEqual({ status: "pending", round: 2, stageStartedAt: NOW.toISOString() });
    expect(mockUtils.setAnalysisQuery).toHaveBeenCalledWith(ORG, 21, analysis, { from: [status] });
    expect(mockEnqueue).toHaveBeenCalledWith({ organizationId: ORG, assessmentId: 21, round: 2 });
  });

  it("queues a run again once it is old enough to be lost, and not before", async () => {
    const started = (ago: number) =>
      context({
        analysis: {
          status: "running",
          round: 1,
          stageStartedAt: new Date(NOW.getTime() - ago).toISOString(),
        },
      });
    mockUtils.getAnalysisContextQuery.mockResolvedValue(started(ANALYSIS_STALE_MS - 1000));
    await expect(retryAssessmentAnalysis(ORG, 21, NOW)).rejects.toThrow(ConflictException);
    expect(mockEnqueue).not.toHaveBeenCalled();

    mockUtils.getAnalysisContextQuery.mockResolvedValue(started(ANALYSIS_STALE_MS + 1000));
    await retryAssessmentAnalysis(ORG, 21, NOW);
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
  });

  it("refuses when the analysis is complete", async () => {
    mockUtils.getAnalysisContextQuery.mockResolvedValue(
      context({ analysis: { status: "complete", round: 1 } }),
    );
    await expect(retryAssessmentAnalysis(ORG, 21, NOW)).rejects.toThrow(
      "The AI analysis of this round is complete",
    );
  });

  it("refuses when the AI analysis is switched off", async () => {
    mockAnalysisOn.mockResolvedValue(false);
    mockUtils.getAnalysisContextQuery.mockResolvedValue(
      context({ analysis: { status: "ai_failed", round: 1 } }),
    );
    await expect(retryAssessmentAnalysis(ORG, 21, NOW)).rejects.toThrow(ConflictException);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("refuses an assessment that is not waiting for a decision", async () => {
    mockUtils.getAnalysisContextQuery.mockResolvedValue(
      context({ status: "approved", analysis: { status: "ai_failed", round: 1 } }),
    );
    await expect(retryAssessmentAnalysis(ORG, 21, NOW)).rejects.toThrow(
      "Only a submitted assessment can be analysed",
    );
  });

  it("refuses when somebody else queued it first", async () => {
    mockUtils.getAnalysisContextQuery.mockResolvedValue(
      context({ analysis: { status: "ai_failed", round: 1 } }),
    );
    mockUtils.setAnalysisQuery.mockResolvedValue(false);
    await expect(retryAssessmentAnalysis(ORG, 21, NOW)).rejects.toThrow(ConflictException);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("answers not found for another organization's assessment", async () => {
    mockUtils.getAnalysisContextQuery.mockResolvedValue(null);
    await expect(retryAssessmentAnalysis(ORG, 99, NOW)).rejects.toThrow(NotFoundException);
  });
});
