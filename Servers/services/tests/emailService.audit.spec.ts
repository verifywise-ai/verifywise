/**
 * Sent emails are recorded in the organization's audit ledger when the
 * caller passes an audit context: the address and subject, never the body.
 */
jest.mock("../../tools/mjmlCompiler", () => ({
  compileMjmlToHtml: jest.fn().mockResolvedValue("<html>compiled</html>"),
}));

jest.mock("../email/providers/EmailProviderFactory", () => ({
  EmailProviderFactory: {
    getProviderType: jest.fn().mockReturnValue("resend"),
    createProvider: jest.fn(),
  },
}));

jest.mock("../email/types", () => ({
  validateEmailOptions: jest.fn(),
}));

jest.mock("../../utils/notificationAudit.utils", () => {
  const actual = jest.requireActual("../../utils/notificationAudit.utils");
  return { ...actual, recordNotificationSent: jest.fn().mockResolvedValue(undefined) };
});

import { sendEmail, sendAutomationEmail } from "../emailService";
import { EmailProviderFactory } from "../email/providers/EmailProviderFactory";
import { recordNotificationSent } from "../../utils/notificationAudit.utils";

const mockRecord = recordNotificationSent as jest.MockedFunction<typeof recordNotificationSent>;

const mockProvider = {
  sendEmail: jest.fn(),
  validateConfig: jest.fn(),
  getProviderName: jest.fn().mockReturnValue("MockProvider"),
};

const AUDIT = { organizationId: 7, entityType: "project", entityId: 3 };

describe("emailService audit entries", () => {
  const originalEnv = process.env;

  beforeAll(() => {
    (EmailProviderFactory.createProvider as jest.Mock).mockReturnValue(mockProvider);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv, EMAIL_ID: "sender@example.com" };
    mockProvider.sendEmail.mockResolvedValue({ success: true, messageId: "m1" });
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("sendEmail records a sent entry when audit is given", async () => {
    await sendEmail("to@example.com", "Hello", "<mjml>tpl</mjml>", {}, AUDIT);

    expect(mockRecord).toHaveBeenCalledTimes(1);
    expect(mockRecord).toHaveBeenCalledWith({
      ...AUDIT,
      channel: "email",
      recipient: "to@example.com",
      subject: "Hello",
      ok: true,
    });
  });

  it("sendEmail records failed and rethrows", async () => {
    const error = new Error("provider down");
    mockProvider.sendEmail.mockRejectedValue(error);

    await expect(sendEmail("to@example.com", "Hello", "<mjml>tpl</mjml>", {}, AUDIT)).rejects.toBe(
      error,
    );

    expect(mockRecord).toHaveBeenCalledTimes(1);
    expect(mockRecord).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "email", ok: false, error: "provider down" }),
    );
  });

  it("sendEmail records failed when the provider returns an error", async () => {
    const providerResult = { success: false, error: { name: "X", message: "rejected" } };
    mockProvider.sendEmail.mockResolvedValue(providerResult);

    const result = await sendEmail("to@example.com", "Hello", "<mjml>tpl</mjml>", {}, AUDIT);

    expect(result).toBe(providerResult);
    expect(mockRecord).toHaveBeenCalledWith(
      expect.objectContaining({ ok: false, error: "rejected", recipient: "to@example.com" }),
    );
  });

  it("strips URLs from the recorded error text", async () => {
    mockProvider.sendEmail.mockRejectedValue(
      new Error("POST https://api.example.com/emails?key=secret failed"),
    );

    await expect(
      sendEmail("to@example.com", "Hello", "<mjml>tpl</mjml>", {}, AUDIT),
    ).rejects.toThrow();

    const recorded = JSON.stringify(mockRecord.mock.calls);
    expect(recorded).not.toContain("api.example.com");
    expect(recorded).not.toContain("secret");
  });

  it("sendEmail without audit records nothing", async () => {
    await sendEmail("to@example.com", "Hello", "<mjml>tpl</mjml>", {});

    expect(mockProvider.sendEmail).toHaveBeenCalledTimes(1);
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it("sendAutomationEmail records one entry per recipient", async () => {
    await sendAutomationEmail(
      ["a@example.com", "b@example.com"],
      "Weekly",
      "<p>body</p>",
      undefined,
      { organizationId: 7 },
    );

    expect(mockRecord).toHaveBeenCalledTimes(2);
    expect(mockRecord).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ recipient: "a@example.com", channel: "email", ok: true }),
    );
    expect(mockRecord).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ recipient: "b@example.com", channel: "email", ok: true }),
    );
    expect(JSON.stringify(mockRecord.mock.calls)).not.toContain("<p>body</p>");
  });

  it("sendAutomationEmail records the failed recipient and rethrows", async () => {
    const error = new Error("bounced");
    mockProvider.sendEmail.mockResolvedValueOnce({ success: true }).mockRejectedValueOnce(error);

    await expect(
      sendAutomationEmail(["a@example.com", "b@example.com"], "Weekly", "<p>x</p>", undefined, {
        organizationId: 7,
      }),
    ).rejects.toBe(error);

    expect(mockRecord).toHaveBeenCalledTimes(2);
    expect(mockRecord).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ recipient: "b@example.com", ok: false, error: "bounced" }),
    );
  });

  it("sendAutomationEmail records every recipient as failed when it fails before the first send", async () => {
    delete process.env.EMAIL_ID;

    await expect(
      sendAutomationEmail(["a@example.com", "b@example.com"], "Weekly", "<p>x</p>", undefined, {
        organizationId: 7,
      }),
    ).rejects.toThrow("Email ID is not set in environment variables");

    expect(mockProvider.sendEmail).not.toHaveBeenCalled();
    expect(mockRecord).toHaveBeenCalledTimes(2);
    for (const [n, recipient] of [
      [1, "a@example.com"],
      [2, "b@example.com"],
    ] as const) {
      expect(mockRecord).toHaveBeenNthCalledWith(
        n,
        expect.objectContaining({
          organizationId: 7,
          channel: "email",
          recipient,
          subject: "Weekly",
          ok: false,
          error: "Email ID is not set in environment variables",
        }),
      );
    }
  });
});
