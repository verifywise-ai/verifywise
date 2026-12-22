jest.mock("../../../database/db", () => ({
  sequelize: { transaction: (work: (t: unknown) => unknown) => work({ id: "tx" }) },
}));

const mockAssessmentUtils = {
  aiAppBelongsToVendorQuery: jest.fn(),
  getOrganizationNameQuery: jest.fn(),
  listResponsesQuery: jest.fn(),
  listSubmittedFilesQuery: jest.fn(),
};
jest.mock("../../../utils/vendorAssessments/assessment.utils", () => mockAssessmentUtils);
const mockReviewUtils = {
  decideAssessmentQuery: jest.fn(),
  getSubmittedAnswersQuery: jest.fn(),
  insertClarificationRoundQuery: jest.fn(),
  insertReassessmentQuery: jest.fn(),
  listEarlierAssessmentsQuery: jest.fn(),
  lockVendorReviewQuery: jest.fn(),
  requestClarificationQuery: jest.fn(),
  setVendorReviewQuery: jest.fn(),
};
jest.mock("../../../utils/vendorAssessments/review.utils", () => mockReviewUtils);
const mockGetTemplate = jest.fn();
jest.mock("../../../utils/vendorAssessments/template.utils", () => ({
  getTemplateByIdQuery: (...args: unknown[]) => mockGetTemplate(...args),
}));
const mockTrack = jest.fn();
const mockRecord = jest.fn();
jest.mock("../../../utils/changeHistory.base.utils", () => ({
  trackEntityChanges: (...args: unknown[]) => mockTrack(...args),
  recordMultipleFieldChanges: (...args: unknown[]) => mockRecord(...args),
}));
jest.mock("../../../utils/logger/fileLogger", () => ({ logStructuredError: jest.fn() }));
const mockRequire = jest.fn();
jest.mock("../assessment.service", () => ({
  requireAssessment: (...args: unknown[]) => mockRequire(...args),
  toAssessmentResponse: (row: Record<string, unknown>) => ({ ...row, mapped: true }),
}));
const mockClarificationEmail = jest.fn();
const mockDecisionEmail = jest.fn();
jest.mock("../email.service", () => ({
  sendClarificationEmail: (...args: unknown[]) => mockClarificationEmail(...args),
  sendDecisionEmail: (...args: unknown[]) => mockDecisionEmail(...args),
}));
jest.mock("../response.service", () => ({
  canonicalJson: (value: unknown) => JSON.stringify(value),
}));

import {
  ConflictException,
  ValidationException,
} from "../../../domain.layer/exceptions/custom.exception";
import { hashInvitationToken } from "../invitation.service";
import {
  MAX_REVIEW_NOTE,
  addMonths,
  decideAssessment,
  getAssessmentHistory,
  parseDecision,
  reassess,
} from "../review.service";

const ORG = 7;
const REVIEWER = 4;
const NOW = new Date("2026-12-18T10:00:00Z");
const TX = { id: "tx" };

const assessment = (overrides: Record<string, unknown> = {}) => ({
  id: 21,
  organization_id: ORG,
  vendor_id: 9,
  vendor_name: "Acme",
  ai_app_id: 3,
  template_id: 5,
  template_name: "Security review",
  questions_snapshot: {
    version: "1",
    sections: [],
    fields: [
      { id: "q1", type: "text", label: "Product?", order: 0, evidence: "none" },
      { id: "q2", type: "text", label: "Hosting?", order: 1, evidence: "optional" },
    ],
  },
  contact_name: "Jo Doe",
  contact_email: "jo@acme.test",
  contact_ref: "11111111-1111-4111-8111-111111111111",
  status: "submitted",
  current_round: 1,
  ...overrides,
});

beforeEach(() => {
  jest.resetAllMocks();
  mockRequire.mockResolvedValue(assessment());
  mockAssessmentUtils.getOrganizationNameQuery.mockResolvedValue("Globex");
  mockReviewUtils.decideAssessmentQuery.mockResolvedValue({ id: 21, vendor_id: 9 });
  mockReviewUtils.lockVendorReviewQuery.mockResolvedValue({
    review_status: "In review",
    reviewer: null,
    review_date: null,
  });
  mockTrack.mockResolvedValue([{ fieldName: "Review status", oldValue: "a", newValue: "b" }]);
});

describe("addMonths", () => {
  it("keeps the day, and uses the month's last day when the day does not exist", () => {
    expect(addMonths("2026-12-18", 12)).toBe("2027-12-18");
    expect(addMonths("2028-02-29", 12)).toBe("2029-02-28");
    expect(addMonths("2026-08-31", 1)).toBe("2026-09-30");
  });
});

describe("parseDecision", () => {
  it("defaults an approval's next review to 12 months ahead and trims the notes", () => {
    expect(parseDecision({ outcome: "approve", note: "  fine  ", sharedNote: " " }, NOW)).toEqual({
      outcome: "approve",
      note: "fine",
      sharedNote: null,
      reviewDate: "2027-12-18",
    });
  });

  it("takes a review date after today and refuses today, the past and a date that is none", () => {
    expect(parseDecision({ outcome: "approve", reviewDate: "2027-06-01" }, NOW)).toMatchObject({
      reviewDate: "2027-06-01",
    });
    for (const reviewDate of ["2026-12-18", "2026-01-01", "2027-02-30", "soon", 5]) {
      expect(() => parseDecision({ outcome: "approve", reviewDate }, NOW)).toThrow(
        ValidationException,
      );
    }
  });

  it("needs a reason to reject", () => {
    expect(() => parseDecision({ outcome: "reject" }, NOW)).toThrow(ValidationException);
    expect(() => parseDecision({ outcome: "reject", note: "  " }, NOW)).toThrow(
      ValidationException,
    );
    expect(parseDecision({ outcome: "reject", note: "No SOC 2 report" }, NOW)).toEqual({
      outcome: "reject",
      note: "No SOC 2 report",
      sharedNote: null,
    });
  });

  it("needs a message to clarify and reads the per-question messages", () => {
    expect(() => parseDecision({ outcome: "clarify" }, NOW)).toThrow(ValidationException);
    expect(
      parseDecision(
        {
          outcome: "clarify",
          clarifications: {
            message: " Two points ",
            questions: [{ questionId: "q2", message: " Which region? " }],
          },
        },
        NOW,
      ),
    ).toEqual({
      outcome: "clarify",
      message: "Two points",
      questions: [{ questionId: "q2", message: "Which region?" }],
    });
  });

  it.each([
    ["a list that is none", "q2"],
    ["an empty message", [{ questionId: "q2", message: " " }]],
    [
      "a question named twice",
      [
        { questionId: "q2", message: "a" },
        { questionId: "q2", message: "b" },
      ],
    ],
    ["an entry that is no object", [null]],
  ])("refuses %s among the questions to clarify", (_name, questions) => {
    expect(() =>
      parseDecision({ outcome: "clarify", clarifications: { message: "m", questions } }, NOW),
    ).toThrow(ValidationException);
  });

  it("refuses an unknown outcome and a note that is too long", () => {
    expect(() => parseDecision({ outcome: "maybe" }, NOW)).toThrow(ValidationException);
    expect(() =>
      parseDecision({ outcome: "approve", note: "x".repeat(MAX_REVIEW_NOTE + 1) }, NOW),
    ).toThrow(ValidationException);
  });
});

describe("decideAssessment", () => {
  const approve = parseDecision({ outcome: "approve", note: "ok", sharedNote: "Thanks" }, NOW);

  it("approves: stores the decision, marks the vendor reviewed and records the change", async () => {
    const result = await decideAssessment(ORG, REVIEWER, 21, approve, NOW);

    expect(mockReviewUtils.decideAssessmentQuery).toHaveBeenCalledWith(
      ORG,
      21,
      { status: "approved", userId: REVIEWER, note: "ok", sharedNote: "Thanks" },
      TX,
    );
    expect(mockReviewUtils.setVendorReviewQuery).toHaveBeenCalledWith(
      ORG,
      9,
      { reviewStatus: "Reviewed", reviewer: REVIEWER, reviewDate: "2027-12-18" },
      TX,
    );
    expect(mockRecord).toHaveBeenCalledWith("vendor", 9, REVIEWER, ORG, expect.any(Array), TX);
    expect(mockDecisionEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "jo@acme.test", outcome: "approved", sharedNote: "Thanks" }),
    );
    expect(result).toMatchObject({ mapped: true, contact_notified: true });
  });

  it("rejects: the vendor requires follow-up and keeps its reviewer and date", async () => {
    const reject = parseDecision({ outcome: "reject", note: "Gaps" }, NOW);
    await decideAssessment(ORG, REVIEWER, 21, reject, NOW);
    expect(mockReviewUtils.decideAssessmentQuery.mock.calls[0][2]).toMatchObject({
      status: "rejected",
      note: "Gaps",
    });
    expect(mockReviewUtils.setVendorReviewQuery).toHaveBeenCalledWith(
      ORG,
      9,
      { reviewStatus: "Requires follow-up" },
      TX,
    );
    expect(mockDecisionEmail.mock.calls[0][0]).toMatchObject({ outcome: "rejected" });
  });

  it("never sends the internal note to the vendor", async () => {
    const secret = parseDecision({ outcome: "reject", note: "internal only" }, NOW);
    await decideAssessment(ORG, REVIEWER, 21, secret, NOW);
    expect(JSON.stringify(mockDecisionEmail.mock.calls)).not.toContain("internal only");
  });

  it("answers 409 when the assessment is not submitted, before any write", async () => {
    mockRequire.mockResolvedValue(assessment({ status: "in_progress" }));
    await expect(decideAssessment(ORG, REVIEWER, 21, approve, NOW)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(mockReviewUtils.decideAssessmentQuery).not.toHaveBeenCalled();
  });

  it("answers 409 and touches neither vendor nor contact when another reviewer decided first", async () => {
    mockReviewUtils.decideAssessmentQuery.mockResolvedValue(null);
    await expect(decideAssessment(ORG, REVIEWER, 21, approve, NOW)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(mockReviewUtils.setVendorReviewQuery).not.toHaveBeenCalled();
    expect(mockDecisionEmail).not.toHaveBeenCalled();
  });

  it("keeps the decision and reports it when the email cannot be sent", async () => {
    mockDecisionEmail.mockRejectedValue(new Error("provider down"));
    const result = await decideAssessment(ORG, REVIEWER, 21, approve, NOW);
    expect(result.contact_notified).toBe(false);
  });

  describe("clarify", () => {
    const clarify = parseDecision(
      {
        outcome: "clarify",
        clarifications: {
          message: "Two points",
          questions: [{ questionId: "q2", message: "Which region?" }],
        },
      },
      NOW,
    );

    beforeEach(() => {
      mockReviewUtils.requestClarificationQuery.mockResolvedValue({ current_round: 2 });
      mockReviewUtils.getSubmittedAnswersQuery.mockResolvedValue({ q1: { value: "A chatbot" } });
    });

    it("opens the next round with the earlier answers and what the reviewer asked", async () => {
      await decideAssessment(ORG, REVIEWER, 21, clarify, NOW);

      expect(mockReviewUtils.getSubmittedAnswersQuery).toHaveBeenCalledWith(ORG, 21, 1, TX);
      expect(mockReviewUtils.insertClarificationRoundQuery).toHaveBeenCalledWith(
        ORG,
        21,
        2,
        { q1: { value: "A chatbot" } },
        {
          message: "Two points",
          questions: [{ questionId: "q2", message: "Which region?" }],
          requested_by: REVIEWER,
          requested_at: NOW.toISOString(),
        },
        TX,
      );
      expect(mockReviewUtils.decideAssessmentQuery).not.toHaveBeenCalled();
      expect(mockReviewUtils.setVendorReviewQuery).not.toHaveBeenCalled();
    });

    it("emails a new link and stores only its hash", async () => {
      await decideAssessment(ORG, REVIEWER, 21, clarify, NOW);
      const email = mockClarificationEmail.mock.calls[0][0];
      expect(email).toMatchObject({ to: "jo@acme.test", message: "Two points", questionCount: 1 });
      const token = email.portalUrl.split("#")[1];
      const stored = mockReviewUtils.requestClarificationQuery.mock.calls[0][2];
      expect(stored.tokenHash).toBe(hashInvitationToken(token));
      expect(JSON.stringify(mockReviewUtils.requestClarificationQuery.mock.calls)).not.toContain(
        token,
      );
    });

    it("refuses a question that is not on this assessment", async () => {
      const unknown = parseDecision(
        {
          outcome: "clarify",
          clarifications: { message: "m", questions: [{ questionId: "other", message: "?" }] },
        },
        NOW,
      );
      await expect(decideAssessment(ORG, REVIEWER, 21, unknown, NOW)).rejects.toBeInstanceOf(
        ValidationException,
      );
      expect(mockReviewUtils.requestClarificationQuery).not.toHaveBeenCalled();
    });

    it("answers 409 and opens no round when the assessment was decided meanwhile", async () => {
      mockReviewUtils.requestClarificationQuery.mockResolvedValue(null);
      await expect(decideAssessment(ORG, REVIEWER, 21, clarify, NOW)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(mockReviewUtils.insertClarificationRoundQuery).not.toHaveBeenCalled();
      expect(mockClarificationEmail).not.toHaveBeenCalled();
    });
  });
});

describe("getAssessmentHistory", () => {
  it("names what changed in each submitted round after the first", async () => {
    mockAssessmentUtils.listResponsesQuery.mockResolvedValue([
      {
        round: 1,
        status: "submitted",
        answers: { q1: { value: "A" }, q2: { value: "EU" }, q3: { value: "x" } },
        clarifications: null,
        submitted_at: NOW,
        answers_hash: "h1",
      },
      {
        round: 2,
        status: "submitted",
        answers: { q1: { value: "A" }, q2: { value: "EU", note: "Frankfurt" }, q4: { value: 1 } },
        clarifications: { message: "m", questions: [], requested_by: 4, requested_at: "t" },
        submitted_at: NOW,
        answers_hash: "h2",
      },
      { round: 3, status: "draft", answers: { q1: { value: "B" } }, clarifications: null },
    ]);
    mockAssessmentUtils.listSubmittedFilesQuery.mockResolvedValue([
      { round: 1, question_id: "q1" },
      { round: 2, question_id: "q5" },
    ]);
    mockReviewUtils.listEarlierAssessmentsQuery.mockResolvedValue([{ id: 12 }]);

    const history = await getAssessmentHistory(ORG, 21);

    expect(history.rounds.map((round) => round.changed_question_ids.sort())).toEqual([
      [],
      ["q2", "q3", "q4", "q5"],
      [],
    ]);
    expect(history.earlier_assessments).toEqual([{ id: 12 }]);
  });
});

describe("reassess", () => {
  beforeEach(() => {
    mockRequire.mockResolvedValue(assessment({ status: "approved" }));
    mockGetTemplate.mockResolvedValue({ id: 5, name: "Security review v2", archived_at: null });
    mockAssessmentUtils.aiAppBelongsToVendorQuery.mockResolvedValue(true);
    mockReviewUtils.insertReassessmentQuery.mockResolvedValue({ id: 30 });
  });

  it("creates a draft for the same vendor and contact, linked to the earlier assessment", async () => {
    await reassess(ORG, REVIEWER, 21);
    expect(mockReviewUtils.insertReassessmentQuery).toHaveBeenCalledWith(ORG, {
      previousId: 21,
      vendorId: 9,
      aiAppId: 3,
      templateId: 5,
      templateName: "Security review v2",
      contactName: "Jo Doe",
      contactEmail: "jo@acme.test",
      contactRef: "11111111-1111-4111-8111-111111111111",
      createdBy: REVIEWER,
    });
    expect(mockRequire).toHaveBeenLastCalledWith(ORG, 30);
  });

  it("drops a questionnaire that was archived and an AI app that left the vendor", async () => {
    mockGetTemplate.mockResolvedValue({ id: 5, name: "Old", archived_at: NOW });
    mockAssessmentUtils.aiAppBelongsToVendorQuery.mockResolvedValue(false);
    await reassess(ORG, REVIEWER, 21);
    expect(mockReviewUtils.insertReassessmentQuery.mock.calls[0][1]).toMatchObject({
      aiAppId: null,
      templateId: null,
      templateName: "Security review",
    });
  });

  it.each(["draft", "sent", "in_progress", "submitted", "clarification_requested", "cancelled"])(
    "answers 409 for an assessment that is %s",
    async (status) => {
      mockRequire.mockResolvedValue(assessment({ status }));
      await expect(reassess(ORG, REVIEWER, 21)).rejects.toBeInstanceOf(ConflictException);
      expect(mockReviewUtils.insertReassessmentQuery).not.toHaveBeenCalled();
    },
  );
});
