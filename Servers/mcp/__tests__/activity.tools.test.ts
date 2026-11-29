import { describe, it, expect, jest, beforeEach } from "@jest/globals";

/**
 * MCP writes go through the same services as the console, so the super admin
 * tools pass an "mcp" actor and the services record them; an organization
 * Admin's tools pass none and are not recorded.
 */

jest.mock("../../services/superAdmin.service", () => ({
  createOrganizationWithUser: jest.fn(async () => ({ organizationId: 30, existingAccount: false })),
  createUserInOrganization: jest.fn(async () => ({ id: 41, email: "a@x.com" })),
  deleteOrganization: jest.fn(async () => ({ usersRemoved: 1 })),
  removeUserById: jest.fn(async () => ({ deleted: true, userId: 9 })),
  removeUserFromOrganization: jest.fn(async () => ({ removed: true })),
  updateOrganization: jest.fn(async () => ({ id: 2, name: "N" })),
  updateUserDetails: jest.fn(async () => ({ id: 9, name: "J", surname: "D", email: "j@x" })),
}));
jest.mock("../../utils/superAdmin.utils", () => ({
  listAllUsersQuery: jest.fn(),
  listOrganizationUsersQuery: jest.fn(),
  listOrganizationsQuery: jest.fn(async () => [{ id: 2, name: "Acme" }]),
  organizationExists: jest.fn(async () => true),
}));
jest.mock("../../services/invitation.service", () => ({
  InviteRefusalError: class InviteRefusalError extends Error {},
  inviteUserToOrganization: jest.fn(async () => ({ emailSent: true, link: "l" })),
}));
jest.mock("../../utils/roleMap", () => ({
  getRoleByName: jest.fn(async () => ({ id: 3, name: "Editor" })),
}));
jest.mock("../../utils/invitation.utils", () => ({ getInvitationsByOrganizationQuery: jest.fn() }));

import * as service from "../../services/superAdmin.service";
import { inviteUserToOrganization } from "../../services/invitation.service";
import { organizationTools } from "../tools/organizations";
import { organizationUserTools, userTools } from "../tools/users";
import { scopeToOrganization } from "../scope";

const SUPER_ADMIN = { userId: 7, organizationId: null, role: "SuperAdmin", isSuperAdmin: true };
const ADMIN = { userId: 8, organizationId: 3, role: "Admin", isSuperAdmin: false };
const MCP = { userId: 7, channel: "mcp" };

const tool = (list: typeof userTools, name: string) => {
  const found = list.find((t) => t.name === name);
  if (!found) throw new Error(`no tool named ${name}`);
  return found;
};

describe("MCP super admin tools record their writes", () => {
  beforeEach(() => jest.clearAllMocks());

  it("organization tools pass the mcp actor", async () => {
    await tool(organizationTools, "create_organization_with_admin").handler(
      { organizationName: "Acme", adminEmail: "a@x.com", adminFirstName: "A", adminLastName: "B" },
      SUPER_ADMIN,
    );
    expect((service.createOrganizationWithUser as jest.Mock).mock.calls[0][0]).toMatchObject({
      activity: MCP,
    });

    await tool(organizationTools, "update_organization").handler(
      { organizationId: 2, name: "New name" },
      SUPER_ADMIN,
    );
    expect((service.updateOrganization as jest.Mock).mock.calls[0][3]).toEqual(MCP);

    await tool(organizationTools, "delete_organization").handler(
      { organizationId: 2, confirmOrganizationName: "Acme" },
      SUPER_ADMIN,
    );
    expect(service.deleteOrganization).toHaveBeenCalledWith(2, MCP);
  });

  it("user tools pass the mcp actor", async () => {
    await tool(userTools, "create_user").handler(
      { organizationId: 2, email: "a@x.com", firstName: "A", lastName: "B", role: "Editor" },
      SUPER_ADMIN,
    );
    expect((service.createUserInOrganization as jest.Mock).mock.calls[0][0]).toMatchObject({
      activity: MCP,
    });

    await tool(userTools, "update_user").handler(
      { userId: 9, role: "Editor", organizationId: 2 },
      SUPER_ADMIN,
    );
    expect((service.updateUserDetails as jest.Mock).mock.calls[0][3]).toEqual(MCP);

    await tool(userTools, "remove_user").handler({ organizationId: 2, userId: 9 }, SUPER_ADMIN);
    expect((service.removeUserFromOrganization as jest.Mock).mock.calls[0][3]).toEqual(MCP);

    await tool(userTools, "delete_user").handler({ userId: 9 }, SUPER_ADMIN);
    expect((service.removeUserById as jest.Mock).mock.calls[0][2]).toEqual(MCP);

    await tool(userTools, "invite_user").handler(
      { organizationId: 2, email: "n@x.com", firstName: "N", role: "Editor" },
      SUPER_ADMIN,
    );
    expect((inviteUserToOrganization as jest.Mock).mock.calls[0][0]).toMatchObject({
      activity: MCP,
    });
  });
});

describe("MCP organization Admin tools are not super admin activity", () => {
  beforeEach(() => jest.clearAllMocks());

  const adminTool = (name: string) => scopeToOrganization(tool(organizationUserTools, name), 3);

  it("pass no actor to the shared services", async () => {
    await adminTool("update_user_role").handler(
      { organizationId: 3, userId: 9, role: "Editor" },
      ADMIN,
    );
    expect((service.updateUserDetails as jest.Mock).mock.calls[0][3]).toBeUndefined();

    await adminTool("remove_user").handler({ organizationId: 3, userId: 9 }, ADMIN);
    expect((service.removeUserFromOrganization as jest.Mock).mock.calls[0][3]).toBeUndefined();

    await adminTool("invite_user").handler(
      { organizationId: 3, email: "n@x.com", firstName: "N", role: "Editor" },
      ADMIN,
    );
    expect((inviteUserToOrganization as jest.Mock).mock.calls[0][0]).not.toHaveProperty(
      "activity",
      expect.anything(),
    );
  });
});
