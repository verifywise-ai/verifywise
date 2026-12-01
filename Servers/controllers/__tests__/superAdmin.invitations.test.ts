import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));
jest.mock("../../services/invitation.service", () => ({
  revokeInvitationById: jest.fn(),
  resendInvitationById: jest.fn(),
}));

import { resendOrgInvitation, revokeOrgInvitation } from "../superAdmin.ctrl";
import { resendInvitationById, revokeInvitationById } from "../../services/invitation.service";

const mockRevoke = revokeInvitationById as jest.MockedFunction<typeof revokeInvitationById>;
const mockResend = resendInvitationById as jest.MockedFunction<typeof resendInvitationById>;

const createRes = (): any => {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

const createReq = (params: Record<string, string>): any => ({
  params,
  lang: "en",
  t: (s: string) => s,
  userId: 1,
});
const actor = { userId: 1, channel: "console" };

describe("superAdmin.ctrl revokeOrgInvitation", () => {
  beforeEach(() => jest.clearAllMocks());

  it("revokes in the given organization without a role ceiling", async () => {
    mockRevoke.mockResolvedValue({ revoked: true });
    const res = createRes();
    await revokeOrgInvitation(createReq({ id: "4", invitationId: "17" }), res);
    expect(mockRevoke).toHaveBeenCalledWith({
      organizationId: 4,
      id: 17,
      inviterRole: null,
      activity: actor,
    });
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("rejects ids that are not numbers", async () => {
    const res = createRes();
    await revokeOrgInvitation(createReq({ id: "4", invitationId: "abc" }), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  it("answers 404 when the invitation is gone and 409 when it changed", async () => {
    mockRevoke.mockResolvedValueOnce({ revoked: false, refusal: "not_found" });
    const gone = createRes();
    await revokeOrgInvitation(createReq({ id: "4", invitationId: "17" }), gone);
    expect(gone.status).toHaveBeenCalledWith(404);

    mockRevoke.mockResolvedValueOnce({ revoked: false, refusal: "changed" });
    const changed = createRes();
    await revokeOrgInvitation(createReq({ id: "4", invitationId: "17" }), changed);
    expect(changed.status).toHaveBeenCalledWith(409);
  });

  it("answers 500 on an unexpected failure", async () => {
    mockRevoke.mockRejectedValue(new Error("db down"));
    const res = createRes();
    await revokeOrgInvitation(createReq({ id: "4", invitationId: "17" }), res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe("superAdmin.ctrl resendOrgInvitation", () => {
  beforeEach(() => jest.clearAllMocks());

  const expiresAt = new Date("2026-12-29T10:00:00Z");

  it("returns the new link with 200 when the email went out", async () => {
    mockResend.mockResolvedValue({
      resent: true,
      emailSent: true,
      link: "https://app/register?token=t",
      expiresAt,
    });
    const res = createRes();
    await resendOrgInvitation(createReq({ id: "4", invitationId: "17" }), res);
    expect(mockResend).toHaveBeenCalledWith({
      organizationId: 4,
      id: 17,
      inviterRole: null,
      lang: "en",
      activity: actor,
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual({
      link: "https://app/register?token=t",
      expiresAt: expiresAt.toISOString(),
      emailSent: true,
    });
  });

  it("still returns the link, with 206, when the email could not be sent", async () => {
    mockResend.mockResolvedValue({
      resent: true,
      emailSent: false,
      link: "https://app/register?token=t",
      expiresAt,
      error: "Error: no SMTP",
    });
    const res = createRes();
    await resendOrgInvitation(createReq({ id: "4", invitationId: "17" }), res);
    expect(res.status).toHaveBeenCalledWith(206);
    expect(res.json.mock.calls[0][0].data).toMatchObject({
      link: "https://app/register?token=t",
      emailSent: false,
    });
  });

  it("maps refusals to their status codes", async () => {
    const cases: [Parameters<typeof mockResend.mockResolvedValueOnce>[0], number][] = [
      [{ resent: false, refusal: "not_found" }, 404],
      [{ resent: false, refusal: "changed" }, 409],
      [{ resent: false, refusal: "unknown_role" }, 400],
    ];
    for (const [result, status] of cases) {
      mockResend.mockResolvedValueOnce(result);
      const res = createRes();
      await resendOrgInvitation(createReq({ id: "4", invitationId: "17" }), res);
      expect(res.status).toHaveBeenCalledWith(status);
    }
  });
});
