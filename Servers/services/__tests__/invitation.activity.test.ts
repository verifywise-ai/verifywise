import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../utils/organizationMember.utils", () => ({
  inviteeRefusalQuery: jest.fn(async () => null),
}));
jest.mock("../../utils/inviteEmail.utils", () => ({ sendInviteEmail: jest.fn() }));
jest.mock("../../utils/invitation.utils", () => ({ createInvitationQuery: jest.fn() }));
jest.mock("../../utils/inviteRole.utils", () => ({
  inviteRoleRefusal: jest.fn(async () => null),
  pendingInvitationToReplace: jest.fn(async () => ({ replace: null, refused: false })),
}));
jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn(),
  logFailure: jest.fn(),
}));
jest.mock("../superAdminActivity.service", () => {
  const actual = jest.requireActual<typeof import("../superAdminActivity.service")>(
    "../superAdminActivity.service",
  );
  return {
    ...actual,
    recordSuperAdminActivity: jest.fn(async () => undefined),
    activityRoleName: jest.fn(async () => "Editor"),
  };
});

import { inviteUserToOrganization, InviteRefusalError } from "../invitation.service";
import { sendInviteEmail } from "../../utils/inviteEmail.utils";
import { createInvitationQuery } from "../../utils/invitation.utils";
import { inviteeRefusalQuery } from "../../utils/organizationMember.utils";
import { recordSuperAdminActivity } from "../superAdminActivity.service";

const record = recordSuperAdminActivity as jest.MockedFunction<typeof recordSuperAdminActivity>;
const mockSend = sendInviteEmail as jest.MockedFunction<typeof sendInviteEmail>;
const input = {
  organizationId: 12,
  email: "new@acme.com",
  name: "New",
  surname: "User",
  roleId: 3,
  invitedBy: 7,
  inviterRole: null,
};
const actor = { userId: 7, channel: "mcp" as const };

describe("invitation.service records a super admin's invitation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (createInvitationQuery as jest.Mock<any>).mockResolvedValue({ id: 1 });
    mockSend.mockResolvedValue({ link: "http://x/user-reg?token=t", info: {} } as any);
  });

  it("records the invitation once the email went out, without the link", async () => {
    await inviteUserToOrganization({ ...input, activity: actor });
    expect(record).toHaveBeenCalledWith(actor, {
      action: "user.invite",
      target: { type: "user", label: "New User <new@acme.com>" },
      organization: { id: 12 },
      details: { role: "Editor", email_sent: true },
    });
    expect(JSON.stringify(record.mock.calls[0])).not.toContain("token=");
  });

  it("records it as not emailed when delivery failed: the invitation still exists", async () => {
    mockSend.mockResolvedValue({
      link: "http://x/user-reg?token=t",
      info: { error: { name: "SMTP", message: "down" } },
    } as any);
    await inviteUserToOrganization({ ...input, activity: actor });
    expect(record.mock.calls[0][1].details).toEqual({ role: "Editor", email_sent: false });
  });

  it("records it as not emailed when sending threw after the row was saved", async () => {
    mockSend.mockRejectedValue(new Error("boom"));
    await expect(inviteUserToOrganization({ ...input, activity: actor })).rejects.toThrow("boom");
    expect(record.mock.calls[0][1].details).toEqual({ role: "Editor", email_sent: false });
  });

  it("records nothing for a refused invitation", async () => {
    (inviteeRefusalQuery as jest.Mock<any>).mockResolvedValueOnce("already_member");
    await expect(inviteUserToOrganization({ ...input, activity: actor })).rejects.toBeInstanceOf(
      InviteRefusalError,
    );
    expect(record).not.toHaveBeenCalled();
  });

  it("records nothing without an actor (an Admin inviting from Team settings or MCP)", async () => {
    await inviteUserToOrganization({ ...input, inviterRole: "Admin" });
    expect(record).not.toHaveBeenCalled();
  });
});
