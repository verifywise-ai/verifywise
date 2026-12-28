/**
 * The email queue carries each item's audit context to sendEmail, so an
 * entry is recorded for the organization that queued it.
 */
jest.mock("../emailService", () => ({
  sendEmail: jest.fn(),
}));

jest.mock("../../constants/emailTemplates", () => ({
  TEMPLATES_DIR: "/mock/templates",
}));

jest.mock("fs/promises", () => ({
  readFile: jest.fn(),
  writeFile: jest.fn(),
}));

import { NotificationService } from "../notificationService";
import { sendEmail } from "../emailService";
import fs from "fs/promises";

const mockSendEmail = sendEmail as jest.MockedFunction<typeof sendEmail>;
const mockReadFile = fs.readFile as jest.MockedFunction<typeof fs.readFile>;
const mockWriteFile = fs.writeFile as jest.MockedFunction<typeof fs.writeFile>;

describe("NotificationService audit context", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (NotificationService as any).instance = undefined;
    mockWriteFile.mockResolvedValue(undefined);
    mockReadFile
      .mockRejectedValueOnce(new Error("ENOENT")) // rate-limit state
      .mockResolvedValue("<mjml>template</mjml>" as any); // template file
    mockSendEmail.mockResolvedValue({ success: true } as any);
  });

  it("sendEmailWithTemplate passes audit through the queue", async () => {
    const audit = { organizationId: 4, entityType: "incident", entityId: 9 };
    const service = NotificationService.getInstance();

    await service.sendEmailWithTemplate("to@test.com", "Subject", "template.mjml", {}, audit);

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][4]).toEqual(audit);
  });

  it("passes no audit when the caller gives none", async () => {
    const service = NotificationService.getInstance();

    await service.sendEmailWithTemplate("to@test.com", "Subject", "template.mjml", {});

    expect(mockSendEmail.mock.calls[0][4]).toBeUndefined();
  });
});
