jest.mock("../../../utils/rlsScope.utils", () => ({
  inOrganizationScope: (_organizationId: number, work: () => unknown) => work(),
}));
const mockSubmit = jest.fn();
jest.mock("../../../utils/vendorAssessments/portal.utils", () => ({
  submitRoundQuery: (...args: unknown[]) => mockSubmit(...args),
}));
const mockUtils = {
  insertQuestionnaireFindingsQuery: jest.fn(),
  listAssessmentSuggestionKeysQuery: jest.fn(),
  setAnalysisQuery: jest.fn(),
  getExtensionStateQuery: jest.fn(),
};
jest.mock("../../../utils/vendorAssessments/suggestions.utils", () => mockUtils);
const mockEnqueue = jest.fn();
jest.mock("../analysisQueue", () => ({
  enqueueAssessmentAnalysis: (...args: unknown[]) => mockEnqueue(...args),
}));
const mockEvent = jest.fn();
jest.mock("../portalAudit.service", () => ({
  recordVendorEvent: (...args: unknown[]) => mockEvent(...args),
}));
const mockNotice = jest.fn();
jest.mock("../submissionNotice.service", () => ({
  notifyStaffOfSubmission: (...args: unknown[]) => mockNotice(...args),
}));
jest.mock("../portalAccess.service", () => ({}));
jest.mock("../../../utils/logger/fileLogger", () => ({ logStructuredError: jest.fn() }));

import { IVendorQuestionnaireSchema } from "../../../domain.layer/interfaces/i.vendorAssessment";
import { submitRound } from "../response.service";

const SESSION = { organizationId: 7, assessmentId: 21, contactRef: "ref" } as never;
const TX = { id: "tx" };
const SUBMITTED_AT = new Date("2026-12-18T10:00:00.000Z");

const SCHEMA = {
  version: "1",
  sections: [],
  fields: [
    {
      id: "enc",
      type: "select",
      label: "Is data encrypted at rest?",
      order: 0,
      evidence: "none",
      options: [
        { value: "yes", label: "Yes" },
        {
          value: "no",
          label: "No",
          risk: {
            description: "Data is not encrypted at rest.",
            impact: "A stolen disk exposes data.",
            actionPlan: "Ask for encryption.",
            likelihood: "Possible",
            severity: "Major",
          },
        },
      ],
    },
  ],
} as unknown as IVendorQuestionnaireSchema;

/** A submit that passes the review and runs the hook as the real query does. */
const submitWith = (answers: Record<string, { value: string }>, round = 1) =>
  mockSubmit.mockImplementation(async (_org, _id, _ref, review, afterFreeze) => {
    const verdict = review(SCHEMA, answers, [], round);
    if ("problems" in verdict) return { status: "incomplete", problems: verdict.problems };
    await afterFreeze({ vendorId: 9, round, questions: SCHEMA, answers }, TX);
    return {
      status: "submitted",
      round,
      answersHash: verdict.answersHash,
      submittedAt: SUBMITTED_AT,
    };
  });

const analysisOn = (on: boolean) =>
  mockUtils.getExtensionStateQuery.mockResolvedValue({
    enabled: true,
    configuration: { llm_analysis: on },
  });

beforeEach(() => {
  jest.resetAllMocks();
  mockUtils.listAssessmentSuggestionKeysQuery.mockResolvedValue([]);
  mockUtils.insertQuestionnaireFindingsQuery.mockResolvedValue(0);
  mockUtils.setAnalysisQuery.mockResolvedValue(true);
  analysisOn(false);
});

describe("submitRound and suggested risks", () => {
  it("stores the risk of a risky answer in the submit's transaction, with no model", async () => {
    submitWith({ enc: { value: "no" } });
    await submitRound(SESSION);

    const [stored, transaction] = mockUtils.insertQuestionnaireFindingsQuery.mock.calls[0];
    expect(transaction).toBe(TX);
    expect(stored).toMatchObject({ organizationId: 7, vendorId: 9, assessmentId: 21, round: 1 });
    expect(stored.findings).toEqual([
      expect.objectContaining({
        risk_description: "Data is not encrypted at rest.",
        rationale: null,
        sources: [{ questionId: "enc", quote: "No" }],
      }),
    ]);
    expect(mockUtils.setAnalysisQuery).toHaveBeenCalledWith(
      7,
      21,
      { status: "off" },
      {
        transaction: TX,
      },
    );
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(mockNotice).toHaveBeenCalledWith(7, 21, 1);
  });

  it("stores nothing for safe answers", async () => {
    submitWith({ enc: { value: "yes" } });
    await submitRound(SESSION);
    expect(mockUtils.insertQuestionnaireFindingsQuery.mock.calls[0][0].findings).toEqual([]);
  });

  it("does not suggest again in round 2 what round 1 suggested, dismissed or not", async () => {
    mockUtils.listAssessmentSuggestionKeysQuery.mockResolvedValue([
      {
        risk_description: "Data is not encrypted at rest.",
        sources: [{ questionId: "enc", quote: "No" }],
      },
    ]);
    submitWith({ enc: { value: "no" } }, 2);
    await submitRound(SESSION);
    expect(mockUtils.listAssessmentSuggestionKeysQuery).toHaveBeenCalledWith(7, 21, TX);
    expect(mockUtils.insertQuestionnaireFindingsQuery.mock.calls[0][0].findings).toEqual([]);
  });

  it("marks the analysis pending and queues it after the submit when the AI analysis is on", async () => {
    analysisOn(true);
    submitWith({ enc: { value: "no" } });
    await submitRound(SESSION);
    expect(mockUtils.setAnalysisQuery.mock.calls[0][2]).toMatchObject({
      status: "pending",
      round: 1,
    });
    expect(mockEnqueue).toHaveBeenCalledWith({ organizationId: 7, assessmentId: 21, round: 1 });
    // The rule suggestions are stored either way.
    expect(mockUtils.insertQuestionnaireFindingsQuery.mock.calls[0][0].findings).toHaveLength(1);
  });

  it("queues nothing while the extension is off, whatever the setting says", async () => {
    mockUtils.getExtensionStateQuery.mockResolvedValue({
      enabled: false,
      configuration: { llm_analysis: true },
    });
    submitWith({ enc: { value: "no" } });
    await submitRound(SESSION);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("keeps the submit when the analysis cannot be queued", async () => {
    analysisOn(true);
    mockEnqueue.mockRejectedValue(new Error("redis down"));
    submitWith({ enc: { value: "no" } });
    await expect(submitRound(SESSION)).resolves.toMatchObject({ round: 1 });
    expect(mockNotice).toHaveBeenCalled();
  });

  it("queues nothing for a round that was not submitted", async () => {
    analysisOn(true);
    mockSubmit.mockResolvedValue({ status: "not_open" });
    await expect(submitRound(SESSION)).rejects.toThrow();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });
});
