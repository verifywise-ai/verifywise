import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { Request, Response } from "express";

jest.mock("../../services/mfa.service", () => ({
  getMfaStatus: jest.fn(),
  startTotpEnrollment: jest.fn(),
  confirmTotpEnrollment: jest.fn(),
  disableTotp: jest.fn(),
  rotateRecoveryCodes: jest.fn(),
}));
jest.mock("../../utils/user.utils", () => ({ getUserByIdQuery: jest.fn() }));
jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (d: any) => ({ data: d }),
    400: (d: any) => ({ data: d }),
    401: (d: any) => ({ data: d }),
    404: (d: any) => ({ data: d }),
    500: (d: any) => ({ data: d }),
  },
}));
jest.mock("../../utils/i18n.utils", () => ({ translateError: jest.fn((_, e) => e.message) }));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn() },
  logStructured: jest.fn(),
}));
jest.mock("../../utils/logger/dbLogger", () => ({ logEvent: jest.fn(async () => undefined) }));

import {
  confirmMfaEnrollmentHandler,
  disableMfaHandler,
  enrollMfaHandler,
  getMfaStatusHandler,
  rotateRecoveryCodesHandler,
} from "../mfa.ctrl";
import {
  confirmTotpEnrollment,
  disableTotp,
  getMfaStatus,
  rotateRecoveryCodes,
  startTotpEnrollment,
} from "../../services/mfa.service";
import { getUserByIdQuery } from "../../utils/user.utils";
import { logEvent } from "../../utils/logger/dbLogger";

const res = () => {
  const r = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  return r as unknown as Response & { status: jest.Mock; json: jest.Mock };
};
const req = (body: any = {}) =>
  ({ userId: 5, organizationId: 1, body, t: (s: string) => s }) as unknown as Request;

describe("mfa.ctrl", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns MFA status for the session user", async () => {
    (getMfaStatus as jest.Mock).mockResolvedValue({ enabled: true, recoveryCodesRemaining: 8 });
    const r = res();
    await getMfaStatusHandler(req(), r);
    expect(r.status).toHaveBeenCalledWith(200);
    expect(getMfaStatus).toHaveBeenCalledWith(5);
  });

  it("maps invalid enrollment code to 401 and valid code to 200", async () => {
    (confirmTotpEnrollment as jest.Mock).mockResolvedValueOnce({ status: "invalid_code" });
    const bad = res();
    await confirmMfaEnrollmentHandler(req({ code: "000000" }), bad);
    expect(bad.status).toHaveBeenCalledWith(401);

    (confirmTotpEnrollment as jest.Mock).mockResolvedValueOnce({
      status: "ok",
      recoveryCodes: ["ABCD-EFGH"],
    });
    const ok = res();
    await confirmMfaEnrollmentHandler(req({ code: "123456" }), ok);
    expect(ok.status).toHaveBeenCalledWith(200);
  });

  it("answers 400 to enroll and verify when MFA is already enabled", async () => {
    (getUserByIdQuery as jest.Mock).mockResolvedValue({ id: 5, email: "a@b.com" });
    (startTotpEnrollment as jest.Mock).mockResolvedValue(null);
    const enroll = res();
    await enrollMfaHandler(req(), enroll);
    expect(enroll.status).toHaveBeenCalledWith(400);
    expect(enroll.json).toHaveBeenCalledWith({ data: "MFA is already enabled" });

    (confirmTotpEnrollment as jest.Mock).mockResolvedValue({ status: "already_enabled" });
    const verify = res();
    await confirmMfaEnrollmentHandler(req({ code: "123456" }), verify);
    expect(verify.status).toHaveBeenCalledWith(400);
    expect(logEvent).not.toHaveBeenCalled();
  });

  it("rejects disable when the current password is wrong", async () => {
    (disableTotp as jest.Mock).mockResolvedValue({ status: "invalid_password" });
    const r = res();
    await disableMfaHandler(req({ password: "bad", code: "123456" }), r);
    expect(r.status).toHaveBeenCalledWith(401);
  });

  it("enrolls with the user's email and rotates recovery codes", async () => {
    (getUserByIdQuery as jest.Mock).mockResolvedValue({ id: 5, email: "a@b.com" });
    (startTotpEnrollment as jest.Mock).mockResolvedValue({
      secret: "s",
      otpauthUrl: "otpauth://x",
    });
    const r = res();
    await enrollMfaHandler(req(), r);
    expect(startTotpEnrollment).toHaveBeenCalledWith(5, "a@b.com");
    expect(r.status).toHaveBeenCalledWith(200);

    (rotateRecoveryCodes as jest.Mock).mockResolvedValue({
      status: "ok",
      recoveryCodes: ["WXYZ-2345"],
    });
    const r2 = res();
    await rotateRecoveryCodesHandler(req({ password: "pw", code: "123456" }), r2);
    expect(r2.status).toHaveBeenCalledWith(200);
  });
});
