const mockRedis = { incr: jest.fn(), expire: jest.fn() };
jest.mock("../../../database/redis", () => ({ __esModule: true, default: mockRedis }));
const mockSendEmail = jest.fn();
jest.mock("../../emailService", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));
jest.mock("../../../utils/logger/fileLogger", () => ({ logStructuredError: jest.fn() }));

import {
  DEFAULT_DAILY_EMAIL_CAP,
  VendorEmailCapError,
  VendorEmailNotSentError,
  claimEmailQuota,
  dailyEmailCap,
  sendInvitationEmail,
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
