jest.mock("../../../database/db", () => ({
  sequelize: { transaction: (work: (t: unknown) => unknown) => work({ id: "tx" }) },
}));

const mockUtils = {
  aiAppBelongsToVendorQuery: jest.fn(),
  cancelAssessmentQuery: jest.fn(),
  getAssessmentByIdQuery: jest.fn(),
  getOrganizationNameQuery: jest.fn(),
  getVendorNameQuery: jest.fn(),
  insertAssessmentQuery: jest.fn(),
  insertDraftRoundQuery: jest.fn(),
  listAssessmentsQuery: jest.fn(),
  listResponsesQuery: jest.fn(),
  listSubmittedFilesQuery: jest.fn(),
  markSentQuery: jest.fn(),
  replaceTokenQuery: jest.fn(),
  revertSendQuery: jest.fn(),
  revokeTokenQuery: jest.fn(),
  updateDraftQuery: jest.fn(),
};
jest.mock("../../../utils/vendorAssessments/assessment.utils", () => mockUtils);
const mockGetTemplate = jest.fn();
jest.mock("../../../utils/vendorAssessments/template.utils", () => ({
  getTemplateByIdQuery: (...args: unknown[]) => mockGetTemplate(...args),
}));
const mockLastAnswers = jest.fn();
jest.mock("../../../utils/vendorAssessments/review.utils", () => ({
  getLastSubmittedAnswersQuery: (...args: unknown[]) => mockLastAnswers(...args),
}));
// The portal's side of response.service is not under test here; only carryOverAnswers is used.
jest.mock("../portalAudit.service", () => ({ recordVendorEvent: jest.fn() }));
jest.mock("../submissionNotice.service", () => ({ notifyStaffOfSubmission: jest.fn() }));
jest.mock("../../../utils/vendorAssessments/portal.utils", () => ({}));
jest.mock("../../../utils/rlsScope.utils", () => ({ inOrganizationScope: jest.fn() }));
jest.mock("../portalAccess.service", () => ({}));
jest.mock("../analysisQueue", () => ({ enqueueAssessmentAnalysis: jest.fn() }));
jest.mock("../../../utils/vendorAssessments/suggestions.utils", () => ({}));
const mockAnalysisOn = jest.fn();
jest.mock("../suggestions.service", () => ({
  isLlmAnalysisOn: (...args: unknown[]) => mockAnalysisOn(...args),
}));
const mockSendInvitation = jest.fn();
jest.mock("../email.service", () => ({
  sendInvitationEmail: (...args: unknown[]) => mockSendInvitation(...args),
}));

import {
  ConflictException,
  NotFoundException,
  ValidationException,
} from "../../../domain.layer/exceptions/custom.exception";
import {
  cancelAssessment,
  createAssessment,
  getAssessmentDetail,
  listAssessments,
  parseListFilters,
  resendInvitation,
  revokeInvitation,
  sendAssessment,
  updateDraft,
} from "../assessment.service";
import { hashInvitationToken } from "../invitation.service";

const ORG = 7;
const USER = 3;
const NOW = new Date("2026-12-18T10:00:00Z");
const SCHEMA = {
  version: "1",
  sections: [],
  fields: [{ id: "q1", type: "text", label: "Product?", order: 0, evidence: "none" }],
};

const template = (overrides: Record<string, unknown> = {}) => ({
  id: 5,
  name: "Security review",
  schema: SCHEMA,
  archived_at: null,
  ...overrides,
});

const assessment = (overrides: Record<string, unknown> = {}) => ({
  id: 21,
  organization_id: ORG,
  vendor_id: 9,
  vendor_name: "Acme",
  ai_app_id: null,
  ai_app_name: null,
  template_id: 5,
  template_name: "Security review",
  questions_snapshot: null,
  contact_name: "Jo Doe",
  contact_email: "jo@acme.test",
  contact_ref: "11111111-1111-4111-8111-111111111111",
  status: "draft",
  current_round: 1,
  due_date: "2027-01-15",
  previous_assessment_id: null,
  has_token: false,
  token_expires_at: null,
  token_revoked_at: null,
  last_opened_at: null,
  ...overrides,
});

const INPUT = {
  vendor_id: 9,
  template_id: 5,
  contact_name: " Jo Doe ",
  contact_email: " Jo@Acme.test ",
  due_date: "2027-01-15",
};

beforeEach(() => {
  jest.resetAllMocks();
  mockUtils.getVendorNameQuery.mockResolvedValue("Acme");
  mockUtils.getOrganizationNameQuery.mockResolvedValue("Globex");
  mockUtils.getAssessmentByIdQuery.mockResolvedValue(assessment());
  mockUtils.insertAssessmentQuery.mockResolvedValue({ id: 21 });
  mockGetTemplate.mockResolvedValue(template());
  mockAnalysisOn.mockResolvedValue(false);
});

describe("createAssessment", () => {
  it("creates a draft with the contact and the due date still open", async () => {
    await createAssessment(ORG, USER, {
      vendor_id: 9,
      template_id: 5,
      contact_name: "  ",
      contact_email: null,
    });
    expect(mockUtils.insertAssessmentQuery.mock.calls[0][1]).toMatchObject({
      contactName: null,
      contactEmail: null,
      dueDate: null,
    });
  });

  it("creates a draft with a trimmed, lower-cased contact and a new contact reference", async () => {
    await createAssessment(ORG, USER, INPUT);
    expect(mockUtils.insertAssessmentQuery).toHaveBeenCalledWith(ORG, {
      aiAppId: null,
      templateId: 5,
      templateName: "Security review",
      contactName: "Jo Doe",
      contactEmail: "jo@acme.test",
      dueDate: "2027-01-15",
      vendorId: 9,
      contactRef: expect.stringMatching(/^[0-9a-f-]{36}$/),
      createdBy: USER,
    });
    expect(mockSendInvitation).not.toHaveBeenCalled();
  });

  it("never returns the organization or the token columns", async () => {
    const created = await createAssessment(ORG, USER, INPUT);
    expect(created).not.toHaveProperty("organization_id");
    expect(created).not.toHaveProperty("has_token");
    expect(created.invitation).toEqual({ state: "none", expires_at: null, last_opened_at: null });
  });

  it.each([
    ["no vendor", { vendor_id: undefined }],
    ["a vendor id that is not a number", { vendor_id: "9" }],
    ["no template", { template_id: undefined }],
    ["a contact name with a line break", { contact_name: "Jo\nBcc: x@y.test" }],
    ["a bad email", { contact_email: "jo@acme" }],
    ["a date that does not exist", { due_date: "2027-02-30" }],
    ["a date in another format", { due_date: "15/01/2027" }],
  ])("refuses %s", async (_name, change) => {
    await expect(createAssessment(ORG, USER, { ...INPUT, ...change })).rejects.toBeInstanceOf(
      ValidationException,
    );
    expect(mockUtils.insertAssessmentQuery).not.toHaveBeenCalled();
  });

  it("refuses a vendor, template or AI app the organization does not have", async () => {
    mockUtils.getVendorNameQuery.mockResolvedValueOnce(null);
    await expect(createAssessment(ORG, USER, INPUT)).rejects.toThrow("Choose a vendor");

    mockGetTemplate.mockResolvedValueOnce(null);
    await expect(createAssessment(ORG, USER, INPUT)).rejects.toThrow("Choose a questionnaire");

    mockGetTemplate.mockResolvedValueOnce(template({ archived_at: new Date() }));
    await expect(createAssessment(ORG, USER, INPUT)).rejects.toThrow("Choose a questionnaire");

    mockUtils.aiAppBelongsToVendorQuery.mockResolvedValueOnce(false);
    await expect(createAssessment(ORG, USER, { ...INPUT, ai_app_id: 4 })).rejects.toThrow(
      "The AI app is not one of this vendor's",
    );
    expect(mockUtils.aiAppBelongsToVendorQuery).toHaveBeenCalledWith(ORG, 4, 9);
    expect(mockUtils.insertAssessmentQuery).not.toHaveBeenCalled();
  });
});

describe("updateDraft", () => {
  it("keeps the fields that were left out and can clear the AI app", async () => {
    mockUtils.getAssessmentByIdQuery.mockResolvedValue(assessment({ ai_app_id: 4 }));
    mockUtils.updateDraftQuery.mockResolvedValue({ id: 21 });
    await updateDraft(ORG, 21, { due_date: "2027-02-01", ai_app_id: null });
    expect(mockUtils.updateDraftQuery).toHaveBeenCalledWith(ORG, 21, {
      aiAppId: null,
      templateId: 5,
      templateName: "Security review",
      contactName: "Jo Doe",
      contactEmail: "jo@acme.test",
      dueDate: "2027-02-01",
    });
  });

  it("keeps a template that was archived after it was chosen, but takes no other archived one", async () => {
    mockUtils.updateDraftQuery.mockResolvedValue({ id: 21 });
    mockGetTemplate.mockResolvedValue(template({ archived_at: new Date() }));
    await expect(updateDraft(ORG, 21, { contact_name: "Sam" })).resolves.toBeDefined();

    // null empties a field; what is not sent keeps its value.
    mockUtils.updateDraftQuery.mockClear();
    await updateDraft(ORG, 21, { due_date: null });
    expect(mockUtils.updateDraftQuery.mock.calls[0][2]).toMatchObject({
      contactName: "Jo Doe",
      dueDate: null,
    });

    mockGetTemplate.mockResolvedValue(template({ id: 6, archived_at: new Date() }));
    await expect(updateDraft(ORG, 21, { template_id: 6 })).rejects.toBeInstanceOf(
      ValidationException,
    );
  });

  it("answers 409 once sent, also when the send lands during the edit", async () => {
    mockUtils.getAssessmentByIdQuery.mockResolvedValueOnce(assessment({ status: "sent" }));
    await expect(updateDraft(ORG, 21, { contact_name: "Sam" })).rejects.toBeInstanceOf(
      ConflictException,
    );

    mockUtils.updateDraftQuery.mockResolvedValue(null);
    await expect(updateDraft(ORG, 21, { contact_name: "Sam" })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it("refuses an empty change and a missing assessment", async () => {
    await expect(updateDraft(ORG, 21, {})).rejects.toBeInstanceOf(ValidationException);
    mockUtils.getAssessmentByIdQuery.mockResolvedValue(null);
    await expect(updateDraft(ORG, 21, { contact_name: "Sam" })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe("sendAssessment", () => {
  beforeEach(() => mockUtils.markSentQuery.mockResolvedValue({ id: 21 }));

  it("stores the questions and only the token's hash, opens round 1 and emails the link", async () => {
    await sendAssessment(ORG, 21, NOW);

    const [, , stored, transaction] = mockUtils.markSentQuery.mock.calls[0];
    expect(stored.snapshot).toEqual(SCHEMA);
    expect(stored.tokenExpiresAt.toISOString()).toBe("2027-01-17T10:00:00.000Z");
    expect(mockUtils.insertDraftRoundQuery).toHaveBeenCalledWith(ORG, 21, 1, {}, transaction);

    const email = mockSendInvitation.mock.calls[0][0];
    expect(email).toMatchObject({
      organizationId: ORG,
      to: "jo@acme.test",
      contactName: "Jo Doe",
      organizationName: "Globex",
      vendorName: "Acme",
      dueDate: "2027-01-15",
    });
    const token = email.portalUrl.split("#")[1];
    expect(hashInvitationToken(token)).toBe(stored.tokenHash);
    expect(JSON.stringify(mockUtils.markSentQuery.mock.calls)).not.toContain(token);
    expect(mockUtils.revertSendQuery).not.toHaveBeenCalled();
  });

  it("fills round 1 of a reassessment from the earlier answers that still fit", async () => {
    mockUtils.getAssessmentByIdQuery.mockResolvedValue(assessment({ previous_assessment_id: 20 }));
    mockLastAnswers.mockResolvedValue({
      q1: { value: "A chatbot", note: "As last year" },
      gone: { value: "An answer to a question that was removed" },
    });

    await sendAssessment(ORG, 21, NOW);

    expect(mockLastAnswers).toHaveBeenCalledWith(ORG, 20);
    expect(mockUtils.insertDraftRoundQuery).toHaveBeenCalledWith(
      ORG,
      21,
      1,
      { q1: { value: "A chatbot", note: "As last year" } },
      expect.anything(),
    );
  });

  it("starts a reassessment empty when the earlier assessment was never submitted", async () => {
    mockUtils.getAssessmentByIdQuery.mockResolvedValue(assessment({ previous_assessment_id: 20 }));
    mockLastAnswers.mockResolvedValue(null);
    await sendAssessment(ORG, 21, NOW);
    expect(mockUtils.insertDraftRoundQuery).toHaveBeenCalledWith(ORG, 21, 1, {}, expect.anything());
  });

  it("takes the send back when the email cannot be sent", async () => {
    mockSendInvitation.mockRejectedValue(new Error("provider down"));
    await expect(sendAssessment(ORG, 21, NOW)).rejects.toThrow("provider down");
    const { tokenHash } = mockUtils.markSentQuery.mock.calls[0][2];
    expect(mockUtils.revertSendQuery).toHaveBeenCalledWith(ORG, 21, tokenHash);
  });

  it("answers 409 and sends nothing when it is not a draft or was sent meanwhile", async () => {
    mockUtils.getAssessmentByIdQuery.mockResolvedValueOnce(assessment({ status: "cancelled" }));
    await expect(sendAssessment(ORG, 21, NOW)).rejects.toBeInstanceOf(ConflictException);
    expect(mockUtils.markSentQuery).not.toHaveBeenCalled();

    mockUtils.markSentQuery.mockResolvedValue(null);
    await expect(sendAssessment(ORG, 21, NOW)).rejects.toBeInstanceOf(ConflictException);
    expect(mockUtils.insertDraftRoundQuery).not.toHaveBeenCalled();
    expect(mockSendInvitation).not.toHaveBeenCalled();
  });

  it("refuses a past due date, an empty questionnaire and a missing contact", async () => {
    mockUtils.getAssessmentByIdQuery.mockResolvedValueOnce(assessment({ due_date: "2026-12-16" }));
    await expect(sendAssessment(ORG, 21, NOW)).rejects.toThrow("The due date has passed");

    // Yesterday in UTC is still today in some time zones.
    mockUtils.getAssessmentByIdQuery.mockResolvedValueOnce(assessment({ due_date: "2026-12-17" }));
    await expect(sendAssessment(ORG, 21, NOW)).resolves.toBeDefined();
    mockUtils.markSentQuery.mockClear();

    mockGetTemplate.mockResolvedValueOnce(template({ schema: { ...SCHEMA, fields: [] } }));
    await expect(sendAssessment(ORG, 21, NOW)).rejects.toThrow("no questions");

    mockUtils.getAssessmentByIdQuery.mockResolvedValueOnce(assessment({ contact_email: null }));
    await expect(sendAssessment(ORG, 21, NOW)).rejects.toBeInstanceOf(ValidationException);
    expect(mockUtils.markSentQuery).not.toHaveBeenCalled();
  });
});

describe("invitation management and cancel", () => {
  it("resends with a new token and keeps it when the email fails", async () => {
    mockUtils.getAssessmentByIdQuery.mockResolvedValue(assessment({ status: "in_progress" }));
    mockUtils.replaceTokenQuery.mockResolvedValue({ id: 21 });
    await resendInvitation(ORG, 21);
    const [, , tokenHash] = mockUtils.replaceTokenQuery.mock.calls[0];
    const token = mockSendInvitation.mock.calls[0][0].portalUrl.split("#")[1];
    expect(hashInvitationToken(token)).toBe(tokenHash);

    mockSendInvitation.mockRejectedValue(new Error("provider down"));
    await expect(resendInvitation(ORG, 21)).rejects.toThrow("provider down");
    expect(mockUtils.revertSendQuery).not.toHaveBeenCalled();
  });

  it("answers 409 when there is nothing to resend, revoke or cancel", async () => {
    mockUtils.replaceTokenQuery.mockResolvedValue(null);
    mockUtils.revokeTokenQuery.mockResolvedValue(null);
    mockUtils.cancelAssessmentQuery.mockResolvedValue(null);
    await expect(resendInvitation(ORG, 21)).rejects.toBeInstanceOf(ConflictException);
    await expect(revokeInvitation(ORG, 21)).rejects.toBeInstanceOf(ConflictException);
    await expect(cancelAssessment(ORG, 21)).rejects.toBeInstanceOf(ConflictException);
    expect(mockSendInvitation).not.toHaveBeenCalled();
  });

  it("answers 404 for an assessment the organization does not have", async () => {
    mockUtils.getAssessmentByIdQuery.mockResolvedValue(null);
    for (const call of [resendInvitation, revokeInvitation, cancelAssessment, sendAssessment]) {
      await expect(call(ORG, 21)).rejects.toBeInstanceOf(NotFoundException);
    }
    await expect(getAssessmentDetail(ORG, 21)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("reads", () => {
  it("shows the answers of submitted rounds only", async () => {
    mockUtils.listResponsesQuery.mockResolvedValue([
      { round: 1, status: "submitted", answers: { q1: { value: "v1" } }, answers_hash: "h" },
      { round: 2, status: "draft", answers: { q1: { value: "being typed" } } },
    ]);
    mockUtils.listSubmittedFilesQuery.mockResolvedValue([
      { id: 1, assessment_id: 21, response_id: 2, file_id: 88, round: 1, question_id: "q1" },
    ]);
    const detail = await getAssessmentDetail(ORG, 21);
    expect(detail.rounds.map((round) => round.answers)).toEqual([{ q1: { value: "v1" } }, null]);
    expect(detail.files).toEqual([{ id: 1, round: 1, question_id: "q1" }]);
    expect(detail.analysis_enabled).toBe(false);
  });

  it("says when the organization has the AI analysis on", async () => {
    mockUtils.listResponsesQuery.mockResolvedValue([]);
    mockUtils.listSubmittedFilesQuery.mockResolvedValue([]);
    mockAnalysisOn.mockResolvedValue(true);
    expect((await getAssessmentDetail(ORG, 21)).analysis_enabled).toBe(true);
    expect(mockAnalysisOn).toHaveBeenCalledWith(ORG);
  });

  it("lists without the questions", async () => {
    mockUtils.listAssessmentsQuery.mockResolvedValue([assessment({ questions_snapshot: SCHEMA })]);
    const [row] = await listAssessments(ORG, {});
    expect(row).not.toHaveProperty("questions_snapshot");
    expect(row.vendor_name).toBe("Acme");
  });

  it("parses the list filters and refuses unknown values", () => {
    expect(parseListFilters({})).toEqual({});
    expect(parseListFilters({ vendorId: "9", status: "sent", due: "overdue" })).toEqual({
      vendorId: 9,
      status: "sent",
      overdue: true,
    });
    expect(() => parseListFilters({ vendorId: "x" })).toThrow(ValidationException);
    expect(() => parseListFilters({ status: "done" })).toThrow(ValidationException);
    expect(() => parseListFilters({ due: "soon" })).toThrow(ValidationException);
  });
});
