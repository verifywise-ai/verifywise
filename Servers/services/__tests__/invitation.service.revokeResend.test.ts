import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../utils/invitation.utils", () => ({
  checkedInvitation: jest.fn((row: any) => ({
    id: row.id,
    roleId: row.role_id,
    expiresAtMs: 1,
  })),
  createInvitationQuery: jest.fn(),
  getInvitationByIdQuery: jest.fn(),
  revokeInvitationQuery: jest.fn(),
  updateInvitationExpiryQuery: jest.fn(),
}));
jest.mock("../../utils/inviteEmail.utils", () => ({ sendInviteEmail: jest.fn() }));
jest.mock("../../utils/inviteRole.utils", () => ({
  inviteRoleRefusal: jest.fn(),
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

import { resendInvitationById, revokeInvitationById } from "../invitation.service";
import {
  getInvitationByIdQuery,
  revokeInvitationQuery,
  updateInvitationExpiryQuery,
} from "../../utils/invitation.utils";
import { sendInviteEmail } from "../../utils/inviteEmail.utils";
import { inviteRoleRefusal } from "../../utils/inviteRole.utils";

const mockGet = getInvitationByIdQuery as unknown as jest.Mock<any>;
const mockRevokeQuery = revokeInvitationQuery as unknown as jest.Mock<any>;
const mockUpdateExpiry = updateInvitationExpiryQuery as unknown as jest.Mock<any>;
const mockSend = sendInviteEmail as unknown as jest.Mock<any>;
const mockRefusal = inviteRoleRefusal as unknown as jest.Mock<any>;

const row = { id: 17, role_id: 3, email: "a@b.co", name: "Ann", surname: "Lee", expires_at_ms: 1 };

describe("revokeInvitationById", () => {
  beforeEach(() => jest.clearAllMocks());

  it("revokes for a super admin without checking a role ceiling", async () => {
    mockGet.mockResolvedValue(row);
    mockRevokeQuery.mockResolvedValue(true);
    await expect(
      revokeInvitationById({ organizationId: 4, id: 17, inviterRole: null }),
    ).resolves.toEqual({ revoked: true });
    expect(mockRefusal).not.toHaveBeenCalled();
  });

  it("keeps the ceiling for an organization role", async () => {
    mockGet.mockResolvedValue(row);
    mockRefusal.mockResolvedValue("exceeds_access");
    await expect(
      revokeInvitationById({ organizationId: 4, id: 17, inviterRole: "Editor" }),
    ).resolves.toEqual({ revoked: false, refusal: "exceeds_access" });
    expect(mockRevokeQuery).not.toHaveBeenCalled();
  });

  it("reports not_found for a missing invitation", async () => {
    mockGet.mockResolvedValue(null);
    await expect(
      revokeInvitationById({ organizationId: 4, id: 17, inviterRole: null }),
    ).resolves.toEqual({ revoked: false, refusal: "not_found" });
  });

  it("tells a changed invitation from a gone one when the guarded delete misses", async () => {
    mockRevokeQuery.mockResolvedValue(false);
    mockGet.mockResolvedValueOnce(row).mockResolvedValueOnce(row);
    await expect(
      revokeInvitationById({ organizationId: 4, id: 17, inviterRole: null }),
    ).resolves.toEqual({ revoked: false, refusal: "changed" });

    mockGet.mockResolvedValueOnce(row).mockResolvedValueOnce(null);
    await expect(
      revokeInvitationById({ organizationId: 4, id: 17, inviterRole: null }),
    ).resolves.toEqual({ revoked: false, refusal: "not_found" });
  });
});

describe("resendInvitationById", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGet.mockResolvedValue(row);
    mockRefusal.mockResolvedValue(null);
    mockUpdateExpiry.mockResolvedValue(row);
  });

  it("saves a fresh expiry, then emails a link signed for it", async () => {
    mockSend.mockResolvedValue({ link: "https://app/l", info: {} });
    const result = await resendInvitationById({ organizationId: 4, id: 17, inviterRole: null });
    expect(result).toMatchObject({ resent: true, emailSent: true, link: "https://app/l" });
    const savedExpiry = mockUpdateExpiry.mock.calls[0][2] as Date;
    expect(mockSend.mock.calls[0][0]).toMatchObject({ email: "a@b.co", expiresAt: savedExpiry });
    expect(savedExpiry.getTime()).toBeGreaterThan(Date.now());
  });

  it("returns the working link when the email fails", async () => {
    mockSend.mockResolvedValue({
      link: "https://app/l",
      info: { error: { name: "Error", message: "no SMTP" } },
    });
    await expect(
      resendInvitationById({ organizationId: 4, id: 17, inviterRole: null }),
    ).resolves.toMatchObject({
      resent: true,
      emailSent: false,
      link: "https://app/l",
      error: "Error: no SMTP",
    });
  });

  it("sends nothing when the invitation changed before the save", async () => {
    mockUpdateExpiry.mockResolvedValue(null);
    await expect(
      resendInvitationById({ organizationId: 4, id: 17, inviterRole: null }),
    ).resolves.toEqual({ resent: false, refusal: "changed" });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("refuses an invitation whose role no longer exists", async () => {
    mockRefusal.mockResolvedValue("unknown_role");
    await expect(
      resendInvitationById({ organizationId: 4, id: 17, inviterRole: null }),
    ).resolves.toEqual({ resent: false, refusal: "unknown_role" });
    expect(mockUpdateExpiry).not.toHaveBeenCalled();
  });
});
