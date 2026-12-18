const mockRedis = { incr: jest.fn(), expire: jest.fn() };
jest.mock("../../../database/redis", () => ({ __esModule: true, default: mockRedis }));
const mockSendEmail = jest.fn();
jest.mock("../../emailService", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));
jest.mock("../../../utils/logger/fileLogger", () => ({ logStructuredError: jest.fn() }));
const mockAnalysisOn = jest.fn();
jest.mock("../suggestions.service", () => ({
  isLlmAnalysisOn: (...args: unknown[]) => mockAnalysisOn(...args),
}));

import {
  DEFAULT_DAILY_EMAIL_CAP,
  VendorEmailCapError,
  VendorEmailNotSentError,
  claimEmailQuota,
  dailyEmailCap,
  sendClarificationEmail,
  sendDecisionEmail,
  sendInvitationEmail,
  sendReminderEmail,
} from "../email.service";

const EMAIL = {
  organizationId: 7,
  to: "jo@acme.test",
  contactName: "Jo <b>Doe</b>",
  organizationName: "Globex",
  vendorName: "Acme",
  templateName: "AI vendor due diligence",
  dueDate: "2027-01-15",
  expiresAt: new Date("2027-01-17T10:00:00Z"),
  portalUrl: "https://app.example.com/vendor-portal#token",
};

beforeEach(() => {
  jest.resetAllMocks();
  delete process.env.VENDOR_ASSESSMENT_DAILY_EMAIL_CAP;
  mockRedis.incr.mockResolvedValue(1);
  mockSendEmail.mockResolvedValue({ data: { id: "1" } });
  mockAnalysisOn.mockResolvedValue(false);
});

describe("claimEmailQuota", () => {
  it("counts per organization and UTC day", async () => {
    await claimEmailQuota(7, new Date("2026-12-18T23:59:00Z"));
    expect(mockRedis.incr).toHaveBeenCalledWith("vendor-assessments:emails:2026-12-18:org_7");
    expect(mockRedis.expire).toHaveBeenCalledTimes(1);
  });

  it("refuses past the cap, which an environment variable can change", async () => {
    mockRedis.incr.mockResolvedValue(DEFAULT_DAILY_EMAIL_CAP);
    await expect(claimEmailQuota(7)).resolves.toBeUndefined();
    mockRedis.incr.mockResolvedValue(DEFAULT_DAILY_EMAIL_CAP + 1);
    await expect(claimEmailQuota(7)).rejects.toBeInstanceOf(VendorEmailCapError);

    process.env.VENDOR_ASSESSMENT_DAILY_EMAIL_CAP = "2";
    expect(dailyEmailCap()).toBe(2);
    mockRedis.incr.mockResolvedValue(3);
    await expect(claimEmailQuota(7)).rejects.toBeInstanceOf(VendorEmailCapError);
    process.env.VENDOR_ASSESSMENT_DAILY_EMAIL_CAP = "zero";
    expect(dailyEmailCap()).toBe(DEFAULT_DAILY_EMAIL_CAP);
  });

  it("fails closed when the counter cannot be read", async () => {
    mockRedis.incr.mockRejectedValue(new Error("redis down"));
    await expect(claimEmailQuota(7)).rejects.toBeInstanceOf(VendorEmailNotSentError);
  });
});

describe("sendInvitationEmail", () => {
  it("sends the invitation template with no audit context and no raw HTML key", async () => {
    await sendInvitationEmail(EMAIL);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const args = mockSendEmail.mock.calls[0];
    const [to, subject, template, data] = args;
    expect(to).toBe("jo@acme.test");
    expect(subject).toBe("Globex asks you to complete a questionnaire");
    expect(template).toContain("{{portal_url}}");
    expect(data).toMatchObject({
      contact_name: "Jo <b>Doe</b>",
      due_date: "2027-01-15",
      expires_on: "2027-01-17",
      portal_url: EMAIL.portalUrl,
    });
    // Escaped by the compiler unless a key ends in Html or _html.
    expect(Object.keys(data).some((key) => /(Html|_html)$/.test(key))).toBe(false);
    // The audit context would write the address to the ledger.
    expect(args).toHaveLength(4);
  });

  it("says nothing about AI while the organization has the AI analysis off", async () => {
    await sendInvitationEmail(EMAIL);
    expect(mockAnalysisOn).toHaveBeenCalledWith(7);
    expect(mockSendEmail.mock.calls[0][3].ai_notice).toBe("");
    expect(mockSendEmail.mock.calls[0][2]).toContain("{{ai_notice}}");
  });

  it("tells the contact that an AI system may read the answers when it is on", async () => {
    mockAnalysisOn.mockResolvedValue(true);
    await sendInvitationEmail(EMAIL);
    expect(mockSendEmail.mock.calls[0][3].ai_notice).toBe(
      "Globex may use an AI system to help review your answers. A person makes every decision.",
    );
  });

  it("tells the contact too when the setting cannot be read", async () => {
    mockAnalysisOn.mockRejectedValue(new Error("database down"));
    await sendInvitationEmail(EMAIL);
    expect(mockSendEmail.mock.calls[0][3].ai_notice).toContain("AI system");
  });

  it("does not send past the cap", async () => {
    mockRedis.incr.mockResolvedValue(DEFAULT_DAILY_EMAIL_CAP + 1);
    await expect(sendInvitationEmail(EMAIL)).rejects.toBeInstanceOf(VendorEmailCapError);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("reports a thrown or a returned provider failure with a fixed message", async () => {
    mockSendEmail.mockRejectedValueOnce(new Error("550 jo@acme.test rejected"));
    const thrown = sendInvitationEmail(EMAIL);
    await expect(thrown).rejects.toBeInstanceOf(VendorEmailNotSentError);
    await expect(thrown).rejects.toThrow("The email could not be sent. Try again later.");

    mockSendEmail.mockResolvedValueOnce({ error: { message: "bad" } });
    await expect(sendInvitationEmail(EMAIL)).rejects.toBeInstanceOf(VendorEmailNotSentError);
  });
});

describe("review and reminder emails", () => {
  /** Every `{{key}}` of the template is given, and no key passes raw HTML. */
  const expectComplete = () => {
    const [, , template, data] = mockSendEmail.mock.calls[0];
    const used = [...template.matchAll(/{{(\w+)}}/g)]
      .map((match: RegExpMatchArray) => match[1])
      .filter((key: string) => !key.startsWith("color"));
    for (const key of used) expect(Object.keys(data)).toContain(key);
    expect(Object.keys(data).some((key) => /(Html|_html)$/.test(key))).toBe(false);
    expect(mockSendEmail.mock.calls[0]).toHaveLength(4);
    return data;
  };

  it("sends the clarification with the reviewer's message and the new link", async () => {
    await sendClarificationEmail({ ...EMAIL, message: "Two <i>points</i>", questionCount: 2 });
    expect(mockSendEmail.mock.calls[0][1]).toBe("Globex has questions about your answers");
    expect(expectComplete()).toMatchObject({
      message: "Two <i>points</i>",
      question_count: "2",
      portal_url: EMAIL.portalUrl,
    });
  });

  it("sends the decision with the shared note and no link", async () => {
    await sendDecisionEmail({ ...EMAIL, outcome: "rejected", sharedNote: null });
    const data = expectComplete();
    expect(data).toMatchObject({
      heading: "Your questionnaire was not approved",
      outcome: "Not approved",
      shared_note: "The reviewer added no note.",
    });
    expect(JSON.stringify(data)).not.toContain("vendor-portal");

    mockSendEmail.mockClear();
    await sendDecisionEmail({ ...EMAIL, outcome: "approved", sharedNote: "Thanks" });
    expect(mockSendEmail.mock.calls[0][3]).toMatchObject({
      heading: "Your questionnaire was approved",
      shared_note: "Thanks",
    });
  });

  it.each([
    ["due_soon", "Your questionnaire is due in 3 days"],
    ["due_today", "Your questionnaire is due today"],
    ["overdue", "Your questionnaire is overdue"],
  ] as const)("sends the %s reminder, counted against the cap", async (kind, heading) => {
    await sendReminderEmail({ ...EMAIL, kind });
    expect(expectComplete()).toMatchObject({ heading, due_date: "2027-01-15" });
    expect(mockRedis.incr).toHaveBeenCalledTimes(1);
  });
});
