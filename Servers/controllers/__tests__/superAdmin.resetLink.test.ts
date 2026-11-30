import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));
jest.mock("../vwmailer.ctrl", () => ({ invite: jest.fn() }));
jest.mock("../../services/superAdmin.service", () => ({
  createOrganizationWithUser: jest.fn(),
  createPasswordResetLink: jest.fn(),
  createUserInOrganization: jest.fn(),
  deleteOrganization: jest.fn(),
  removeUserById: jest.fn(),
  removeUserFromOrganization: jest.fn(),
  updateOrganization: jest.fn(),
  updateUserDetails: jest.fn(),
}));
jest.mock("../../utils/passwordReset.utils", () => ({
  sendPasswordResetEmail: jest.fn(),
}));
jest.mock("../../utils/userPreference.utils", () => ({
  getUserLanguage: jest.fn(async () => "en"),
}));
jest.mock("../../services/superAdminActivity.service", () => {
  const actual = jest.requireActual<typeof import("../../services/superAdminActivity.service")>(
    "../../services/superAdminActivity.service",
  );
  return { ...actual, recordSuperAdminActivity: jest.fn(async () => undefined) };
});

import { createUserResetLink } from "../superAdmin.ctrl";
import { createPasswordResetLink } from "../../services/superAdmin.service";
import { sendPasswordResetEmail } from "../../utils/passwordReset.utils";
import { recordSuperAdminActivity } from "../../services/superAdminActivity.service";
import {
  ForbiddenException,
  NotFoundException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";

const mockCreate = createPasswordResetLink as jest.Mock<any>;
const mockSend = sendPasswordResetEmail as jest.Mock<any>;
const mockRecord = recordSuperAdminActivity as jest.Mock<any>;

const LINK = "https://vw.example.com/set-new-password?token=t";
const EXPIRES_AT = new Date("2026-12-06T10:00:00.000Z");

const createReq = (id: unknown, userId = 1): any => ({
  params: { id },
  userId,
  t: (k: string) => k,
});
const createRes = (): any => {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe("superAdmin.ctrl createUserResetLink", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreate.mockResolvedValue({
      link: LINK,
      expiresAt: EXPIRES_AT,
      email: "ada@example.com",
      name: "Ada",
      surname: "Lovelace",
    });
    mockSend.mockResolvedValue({ id: "msg" });
  });

  it("returns the link, its expiry and emailed: true when the email is sent", async () => {
    const res = createRes();
    await createUserResetLink(createReq("9"), res);

    expect(mockCreate).toHaveBeenCalledWith(9, 1, expect.any(Function));
    expect(mockSend).toHaveBeenCalledWith({
      to: "ada@example.com",
      name: "Ada",
      email: "ada@example.com",
      link: LINK,
      subject: "Password reset request",
      issuedBy: "administrator",
      lang: "en",
    });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json.mock.calls[0][0].data).toEqual({
      link: LINK,
      expiresAt: "2026-12-06T10:00:00.000Z",
      emailed: true,
    });
  });

  it("records the link in the activity log, without the link itself", async () => {
    await createUserResetLink(createReq("9"), createRes());

    expect(mockRecord).toHaveBeenCalledWith(
      { userId: 1, channel: "console" },
      {
        action: "user.reset_link",
        target: { type: "user", id: 9, label: "Ada Lovelace <ada@example.com>" },
        details: { email_sent: true },
      },
    );
    expect(JSON.stringify(mockRecord.mock.calls[0])).not.toContain("token=");
  });

  it("records email_sent: false when the email did not go out", async () => {
    mockSend.mockRejectedValue(new Error("Email ID is not set in environment variables"));
    await createUserResetLink(createReq("9"), createRes());

    expect(mockRecord.mock.calls[0][1].details).toEqual({ email_sent: false });
  });

  it("records nothing when no link was issued", async () => {
    mockCreate.mockRejectedValue(new ForbiddenException("super admin"));
    await createUserResetLink(createReq("2"), createRes());

    expect(mockRecord).not.toHaveBeenCalled();
  });

  it("still returns the link, with emailed: false, when mail is not set up", async () => {
    mockSend.mockRejectedValue(new Error("Email ID is not set in environment variables"));
    const res = createRes();
    await createUserResetLink(createReq("9"), res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json.mock.calls[0][0].data).toEqual({
      link: LINK,
      expiresAt: "2026-12-06T10:00:00.000Z",
      emailed: false,
    });
  });

  it("reports emailed: false when the provider returns an error", async () => {
    mockSend.mockResolvedValue({ error: { name: "SendError", message: "refused" } });
    const res = createRes();
    await createUserResetLink(createReq("9"), res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json.mock.calls[0][0].data.emailed).toBe(false);
  });

  it.each(["abc", "0", "-3", "1.5", "9abc", "99999999999999999999", undefined])(
    "rejects the invalid id %p with 400",
    async (id) => {
      const res = createRes();
      await createUserResetLink(createReq(id), res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(mockCreate).not.toHaveBeenCalled();
    },
  );

  it("refuses the caller's own account with 400", async () => {
    mockCreate.mockRejectedValue(new ValidationException("own account"));
    const res = createRes();
    await createUserResetLink(createReq("1"), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown user", async () => {
    mockCreate.mockRejectedValue(new NotFoundException("User not found", "user", 404));
    const res = createRes();
    await createUserResetLink(createReq("404"), res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("returns 403 for another super admin", async () => {
    mockCreate.mockRejectedValue(new ForbiddenException("super admin"));
    const res = createRes();
    await createUserResetLink(createReq("2"), res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("returns 500 when the link cannot be issued", async () => {
    mockCreate.mockRejectedValue(new Error("Could not sign the password reset link"));
    const res = createRes();
    await createUserResetLink(createReq("9"), res);

    expect(res.status).toHaveBeenCalledWith(500);
  });
});
