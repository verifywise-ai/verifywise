import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn() },
}));
jest.mock("../../domain.layer/models/organization/organization.model", () => ({
  OrganizationModel: {},
}));
jest.mock("../../utils/organization.utils", () => ({ createOrganizationQuery: jest.fn() }));
jest.mock("../../controllers/user.ctrl", () => ({ createNewUserWrapper: jest.fn() }));
jest.mock("../../utils/invitation.utils", () => ({ createInvitationQuery: jest.fn() }));
jest.mock("../../utils/inviteRole.utils", () => ({ inviteRoleRefusal: jest.fn() }));
jest.mock("../../utils/jwt.utils", () => ({ INVITATION_LIFETIME_MS: 1 }));
jest.mock("../../utils/user.utils", () => ({
  deleteUserAccountQuery: jest.fn(),
  getUserByEmailQuery: jest.fn(),
  getUserByIdQuery: jest.fn(),
  isLastAdminQuery: jest.fn(),
  removeUserFromOrganizationQuery: jest.fn(),
}));
jest.mock("../../utils/organizationMember.utils", () => ({
  addOrganizationMemberQuery: jest.fn(),
  getUserOrganizationsQuery: jest.fn(),
  updateOrganizationMemberRoleQuery: jest.fn(),
}));
jest.mock("../../utils/superAdmin.utils", () => ({ isUserSuperAdmin: jest.fn() }));
jest.mock("../../utils/passwordReset.utils", () => ({
  SUPER_ADMIN_RESET_LINK_LIFETIME_MS: 7 * 24 * 3600 * 1000,
  issuePasswordResetLink: jest.fn(),
}));

import { createPasswordResetLink } from "../superAdmin.service";
import { getUserByIdQuery } from "../../utils/user.utils";
import { isUserSuperAdmin } from "../../utils/superAdmin.utils";
import { issuePasswordResetLink } from "../../utils/passwordReset.utils";
import {
  ForbiddenException,
  NotFoundException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";

const mockGetUser = getUserByIdQuery as jest.Mock<any>;
const mockIsSuperAdmin = isUserSuperAdmin as jest.Mock<any>;
const mockIssue = issuePasswordResetLink as jest.Mock<any>;

const EXPIRES_AT = new Date("2026-12-06T10:00:00.000Z");

describe("superAdmin.service createPasswordResetLink", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUser.mockResolvedValue({ id: 9, name: "Ada", email: "ada@example.com" });
    mockIsSuperAdmin.mockResolvedValue(false);
    mockIssue.mockResolvedValue({
      link: "https://vw/set-new-password?token=t",
      expiresAt: EXPIRES_AT,
    });
  });

  it("issues a seven-day link for the user's stored email", async () => {
    const result = await createPasswordResetLink(9, 1);

    expect(mockIssue).toHaveBeenCalledWith({
      name: "Ada",
      email: "ada@example.com",
      lifetimeMs: 7 * 24 * 3600 * 1000,
      replaceEarlier: true,
    });
    expect(result).toEqual({
      link: "https://vw/set-new-password?token=t",
      expiresAt: EXPIRES_AT,
      email: "ada@example.com",
      name: "Ada",
    });
  });

  it("refuses the caller's own account", async () => {
    await expect(createPasswordResetLink(1, 1)).rejects.toBeInstanceOf(ValidationException);
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(mockIssue).not.toHaveBeenCalled();
  });

  it("is not found for an unknown user", async () => {
    mockGetUser.mockResolvedValue(undefined);
    await expect(createPasswordResetLink(404, 1)).rejects.toBeInstanceOf(NotFoundException);
    expect(mockIssue).not.toHaveBeenCalled();
  });

  it("refuses another super admin", async () => {
    mockIsSuperAdmin.mockResolvedValue(true);
    await expect(createPasswordResetLink(9, 1)).rejects.toBeInstanceOf(ForbiddenException);
    expect(mockIssue).not.toHaveBeenCalled();
  });
});
