import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../utils/invitation.utils", () => ({
  checkedInvitation: jest.fn((row: any) => ({ id: row.id, roleId: row.role_id, expiresAtMs: 1 })),
  createInvitationQuery: jest.fn(),
  getInvitationByIdQuery: jest.fn(),
  revokeInvitationQuery: jest.fn(),
  updateInvitationExpiryQuery: jest.fn(),
}));
jest.mock("../../utils/inviteEmail.utils", () => ({ sendInviteEmail: jest.fn() }));
jest.mock("../../utils/inviteRole.utils", () => ({
  inviteRoleRefusal: jest.fn(async () => null),
  pendingInvitationToReplace: jest.fn(),
}));
jest.mock("../../utils/organizationMember.utils", () => ({ inviteeRefusalQuery: jest.fn() }));
jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn(),
  logFailure: jest.fn(),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn() },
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

import { resendInvitationById, revokeInvitationById } from "../invitation.service";
import {
  getInvitationByIdQuery,
  revokeInvitationQuery,
  updateInvitationExpiryQuery,
} from "../../utils/invitation.utils";
import { sendInviteEmail } from "../../utils/inviteEmail.utils";
import { recordSuperAdminActivity } from "../superAdminActivity.service";

const mockGet = getInvitationByIdQuery as unknown as jest.Mock<any>;
const mockRevokeQuery = revokeInvitationQuery as unknown as jest.Mock<any>;
const mockUpdateExpiry = updateInvitationExpiryQuery as unknown as jest.Mock<any>;
const mockSend = sendInviteEmail as unknown as jest.Mock<any>;
const record = recordSuperAdminActivity as unknown as jest.Mock<any>;

const row = { id: 17, role_id: 3, email: "a@b.co", name: "Ann", surname: "Lee", expires_at_ms: 1 };
const actor = { userId: 1, channel: "console" as const };
const input = { organizationId: 4, id: 17, inviterRole: null };

describe("invitation.service records a super admin's revoke", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGet.mockResolvedValue(row);
  });

  it("records the revoked invitation with its role", async () => {
    mockRevokeQuery.mockResolvedValue(true);
    await revokeInvitationById({ ...input, activity: actor });
    expect(record).toHaveBeenCalledWith(actor, {
      action: "user.invite_revoke",
      target: { type: "user", label: "Ann Lee <a@b.co>" },
      organization: { id: 4 },
      details: { role: "Editor" },
    });
  });

  it("records nothing when the invitation changed meanwhile", async () => {
    mockRevokeQuery.mockResolvedValue(false);
    await revokeInvitationById({ ...input, activity: actor });
    expect(record).not.toHaveBeenCalled();
  });

  it("records nothing without an actor (an Admin revoking from Team settings)", async () => {
    mockRevokeQuery.mockResolvedValue(true);
    await revokeInvitationById(input);
    expect(record).not.toHaveBeenCalled();
  });
});

describe("invitation.service records a super admin's resend", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGet.mockResolvedValue(row);
    mockUpdateExpiry.mockResolvedValue(row);
  });

  it("records the resend, without the link", async () => {
    mockSend.mockResolvedValue({ link: "http://x/user-reg?token=t", info: {} });
    await resendInvitationById({ ...input, activity: actor });
    expect(record).toHaveBeenCalledWith(actor, {
      action: "user.invite_resend",
      target: { type: "user", label: "Ann Lee <a@b.co>" },
      organization: { id: 4 },
      details: { role: "Editor", email_sent: true },
    });
    expect(JSON.stringify(record.mock.calls[0])).not.toContain("token=");
  });

  it("records email_sent: false when the email could not be sent", async () => {
    mockSend.mockResolvedValue({
      link: "http://x/user-reg?token=t",
      info: { error: { name: "SMTP", message: "down" } },
    });
    await resendInvitationById({ ...input, activity: actor });
    expect(record.mock.calls[0][1].details).toEqual({ role: "Editor", email_sent: false });
  });

  it("records nothing when the invitation changed meanwhile", async () => {
    mockUpdateExpiry.mockResolvedValue(null);
    await resendInvitationById({ ...input, activity: actor });
    expect(record).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("records nothing without an actor", async () => {
    mockSend.mockResolvedValue({ link: "http://x/user-reg?token=t", info: {} });
    await resendInvitationById(input);
    expect(record).not.toHaveBeenCalled();
  });
});
