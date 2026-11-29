import { describe, it, expect, jest, beforeEach } from "@jest/globals";

const transaction = { commit: jest.fn(), rollback: jest.fn() };
const query = jest.fn<(...args: any[]) => Promise<any>>();

jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: jest.fn(async () => transaction),
    query: (...args: any[]) => query(...args),
  },
}));
jest.mock("../../domain.layer/models/organization/organization.model", () => ({
  OrganizationModel: { createNewOrganization: jest.fn(async (name: string) => ({ name })) },
}));
jest.mock("../../utils/organization.utils", () => ({
  createOrganizationQuery: jest.fn(async () => ({ id: 30, name: "Acme" })),
}));
jest.mock("../../controllers/user.ctrl", () => ({
  createNewUserWrapper: jest.fn(async () => ({ id: 41, toJSON: () => ({ id: 41 }) })),
}));
jest.mock("../../utils/invitation.utils", () => ({ createInvitationQuery: jest.fn() }));
jest.mock("../../utils/inviteRole.utils", () => ({ inviteRoleRefusal: jest.fn(async () => null) }));
jest.mock("../../utils/jwt.utils", () => ({ INVITATION_LIFETIME_MS: 1 }));
jest.mock("../../utils/user.utils", () => ({
  deleteUserAccountQuery: jest.fn(),
  getUserByEmailQuery: jest.fn(async () => null),
  getUserByIdQuery: jest.fn(async () => ({
    id: 9,
    name: "Jane",
    surname: "Doe",
    email: "jane@acme.com",
  })),
  isLastAdminQuery: jest.fn(async () => false),
  removeUserFromOrganizationQuery: jest.fn(async () => ({ removed: true, accountDeleted: true })),
}));
jest.mock("../../utils/organizationMember.utils", () => ({
  addOrganizationMemberQuery: jest.fn(),
  getUserOrganizationsQuery: jest.fn(),
  updateOrganizationMemberRoleQuery: jest.fn(),
}));
jest.mock("../superAdminActivity.service", () => {
  const actual = jest.requireActual<typeof import("../superAdminActivity.service")>(
    "../superAdminActivity.service",
  );
  return {
    ...actual,
    recordSuperAdminActivity: jest.fn(async () => undefined),
    // What the actor's row in users says before the action (it may delete it).
    snapshotActivityActor: jest.fn(async (a: object) => ({
      ...a,
      email: "root@acme.com",
      name: "Root User",
    })),
    activityRoleName: jest.fn(async (id: number) =>
      id === 1 ? "Admin" : id === 3 ? "Editor" : null,
    ),
  };
});

import {
  createOrganizationWithUser,
  createUserInOrganization,
  deleteOrganization,
  removeUserById,
  removeUserFromOrganization,
  updateOrganization,
  updateUserDetails,
} from "../superAdmin.service";
import { recordSuperAdminActivity, snapshotActivityActor } from "../superAdminActivity.service";
import {
  deleteUserAccountQuery,
  getUserByEmailQuery,
  removeUserFromOrganizationQuery,
} from "../../utils/user.utils";
import { getUserOrganizationsQuery } from "../../utils/organizationMember.utils";

const record = recordSuperAdminActivity as jest.MockedFunction<typeof recordSuperAdminActivity>;
const memberships = getUserOrganizationsQuery as jest.MockedFunction<
  typeof getUserOrganizationsQuery
>;
const actor = { userId: 7, channel: "console" as const };
const ACME = { organization_id: 2, organization_name: "Acme", role_id: 3, role_name: "Editor" };
const GLOBEX = { organization_id: 5, organization_name: "Globex", role_id: 1, role_name: "Admin" };

describe("superAdmin.service records each super admin action", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    query.mockResolvedValue([]);
    memberships.mockResolvedValue([ACME, GLOBEX]);
  });

  it("create organization with first user: in the transaction, without the password", async () => {
    await createOrganizationWithUser({
      orgName: " Acme ",
      mode: "direct",
      user: { email: "a@acme.com", name: "Ann", surname: "Lee", roleId: 1, password: "S3cret!pw" },
      invitedBy: 7,
      activity: actor,
    });

    expect(record).toHaveBeenCalledTimes(1);
    const [who, entry, tx] = record.mock.calls[0];
    expect(who).toEqual(actor);
    expect(tx).toBe(transaction);
    expect(entry).toEqual({
      action: "organization.create_with_user",
      target: { type: "organization", id: 30, label: "Acme" },
      organization: { id: 30, name: "Acme" },
      details: {
        mode: "direct",
        user: "Ann Lee <a@acme.com>",
        role: "Admin",
        existing_account: false,
      },
    });
    expect(JSON.stringify(entry)).not.toContain("S3cret");
    expect(transaction.commit).toHaveBeenCalled();
  });

  it("delete organization: keeps the name it had and the number of users removed", async () => {
    query.mockImplementation(async (sql: string) => {
      if (sql.includes("SELECT name FROM organizations")) return [{ name: "Acme" }];
      if (sql.includes("FROM organization_members")) return [{ id: 1 }, { id: 2 }];
      return [];
    });

    await deleteOrganization(2, actor);

    expect(record.mock.calls[0][1]).toEqual({
      action: "organization.delete",
      target: { type: "organization", id: 2, label: "Acme" },
      organization: { id: 2, name: "Acme" },
      details: { users_removed: 2 },
    });
    expect(record.mock.calls[0][2]).toBe(transaction);
  });

  it("delete organization: an unknown id records nothing", async () => {
    await deleteOrganization(404, actor);
    expect(record).not.toHaveBeenCalled();
  });

  it("update organization: records the rename and that the logo changed, not the logo", async () => {
    let reads = 0;
    query.mockImplementation(async (sql: string) => {
      if (sql.startsWith("SELECT * FROM organizations")) {
        reads += 1;
        return reads === 1
          ? [{ id: 2, name: "Acme", logo: "data:old" }]
          : [{ id: 2, name: "Acme Corp", logo: "data:new" }];
      }
      return [];
    });

    await updateOrganization(2, { name: "Acme Corp", logo: "data:new" }, undefined, actor);

    expect(record.mock.calls[0][1]).toEqual({
      action: "organization.update",
      target: { type: "organization", id: 2, label: "Acme Corp" },
      organization: { id: 2, name: "Acme Corp" },
      details: { changes: { name: { from: "Acme", to: "Acme Corp" }, logo: { changed: true } } },
    });
    expect(JSON.stringify(record.mock.calls[0][1])).not.toContain("data:new");
  });

  it("update organization: a save that changed nothing records nothing", async () => {
    query.mockImplementation(async (sql: string) =>
      sql.startsWith("SELECT * FROM organizations") ? [{ id: 2, name: "Acme", logo: null }] : [],
    );
    await updateOrganization(2, { name: "Acme" }, undefined, actor);
    expect(record).not.toHaveBeenCalled();
  });

  it("create user in organization: a new account", async () => {
    await createUserInOrganization({
      organizationId: 2,
      email: "b@acme.com",
      name: "Bo",
      surname: "Ray",
      password: "Pa55word!",
      roleId: 3,
      activity: actor,
    });
    const [, entry, tx] = record.mock.calls[0];
    expect(tx).toBe(transaction);
    expect(entry).toEqual({
      action: "user.create",
      target: { type: "user", id: 41, label: "Bo Ray <b@acme.com>" },
      organization: { id: 2 },
      details: { role: "Editor", existing_account: false },
    });
    expect(JSON.stringify(entry)).not.toContain("Pa55word");
  });

  it("create user in organization: an existing account added to it", async () => {
    (getUserByEmailQuery as jest.Mock<any>).mockResolvedValueOnce({
      id: 12,
      name: "Cy",
      surname: "Fox",
      email: "c@x.com",
    });
    memberships.mockResolvedValueOnce([GLOBEX]);
    await createUserInOrganization({
      organizationId: 2,
      email: "c@x.com",
      name: "ignored",
      surname: "ignored",
      roleId: 3,
      activity: actor,
    });
    expect(record.mock.calls[0][1]).toMatchObject({
      action: "user.create",
      target: { type: "user", id: 12, label: "Cy Fox <c@x.com>" },
      details: { role: "Editor", existing_account: true },
    });
  });

  it("update user: role before and after, in the organization of the role", async () => {
    await updateUserDetails(9, { roleId: 1, organizationId: 2 }, undefined, actor);
    expect(record.mock.calls[0][1]).toEqual({
      action: "user.update",
      target: { type: "user", id: 9, label: "Jane Doe <jane@acme.com>" },
      organization: { id: 2, name: "Acme" },
      details: { changes: { role: { from: "Editor", to: "Admin" } } },
    });
    expect(record.mock.calls[0][2]).toBe(transaction);
  });

  it("update user: only the fields that changed (the form sends them all back)", async () => {
    await updateUserDetails(
      9,
      { name: "Jane", surname: "Smith", email: "jane@acme.com", roleId: 3, organizationId: 2 },
      undefined,
      actor,
    );
    expect(record.mock.calls[0][1]).toMatchObject({
      organization: { id: 2, name: "Acme" },
      details: { changes: { surname: { from: "Doe", to: "Smith" } } },
    });
  });

  it("update user: a save that changed nothing records nothing", async () => {
    await updateUserDetails(9, { name: "Jane", email: "jane@acme.com" }, undefined, actor);
    expect(record).not.toHaveBeenCalled();
  });

  it("remove user from organization: with whether the account went too", async () => {
    await removeUserFromOrganization(2, 9, undefined, actor);
    expect(record.mock.calls[0][1]).toEqual({
      action: "user.remove_from_organization",
      target: { type: "user", id: 9, label: "Jane Doe <jane@acme.com>" },
      organization: { id: 2 },
      details: { account_deleted: true },
    });
    expect(record.mock.calls[0][2]).toBe(transaction);
  });

  it("delete user: with the organizations they left", async () => {
    await removeUserById(9, undefined, actor);
    expect(record.mock.calls[0][1]).toEqual({
      action: "user.delete",
      target: { type: "user", id: 9, label: "Jane Doe <jane@acme.com>" },
      details: { organizations: ["Acme", "Globex"] },
    });
  });

  describe("keeps the actor's name and email when the action deletes the actor's own account", () => {
    const snapshot = snapshotActivityActor as jest.MockedFunction<typeof snapshotActivityActor>;
    const self = { userId: 9, channel: "console" as const };
    const withSnapshot = { ...self, email: "root@acme.com", name: "Root User" };
    const order = (fn: unknown) => (fn as jest.Mock).mock.invocationCallOrder[0];

    it("delete user: read before the account is deleted", async () => {
      await removeUserById(9, undefined, self);
      expect(snapshot).toHaveBeenCalledWith(self, transaction);
      expect(order(snapshot)).toBeLessThan(order(deleteUserAccountQuery));
      expect(record.mock.calls[0][0]).toEqual(withSnapshot);
    });

    it("remove user from organization: read before the removal", async () => {
      await removeUserFromOrganization(2, 9, undefined, self);
      expect(order(snapshot)).toBeLessThan(order(removeUserFromOrganizationQuery));
      expect(record.mock.calls[0][0]).toEqual(withSnapshot);
    });

    it("delete organization: read before the members and the organization go", async () => {
      query.mockImplementation(async (sql: string) => {
        if (sql.includes("SELECT name FROM organizations")) return [{ name: "Acme" }];
        if (sql.includes("FROM organization_members")) return [{ id: 9 }];
        return [];
      });
      await deleteOrganization(2, self);
      expect(order(snapshot)).toBeLessThan(order(removeUserFromOrganizationQuery));
      expect(record.mock.calls[0][0]).toEqual(withSnapshot);
    });
  });

  it("records nothing without an actor: an organization Admin's MCP tools call the same services", async () => {
    await updateUserDetails(9, { roleId: 1, organizationId: 2 });
    await removeUserFromOrganization(2, 9);
    await removeUserById(9);
    await deleteOrganization(2);
    await createUserInOrganization({
      organizationId: 2,
      email: "d@x.com",
      name: "D",
      surname: "E",
      password: "Pa55word!",
      roleId: 3,
    });
    expect(record).not.toHaveBeenCalled();
    expect(snapshotActivityActor).not.toHaveBeenCalled();
  });

  it("records nothing when the action fails", async () => {
    memberships.mockResolvedValue([]);
    await expect(removeUserById(9, undefined, actor)).rejects.toThrow();
    expect(record).not.toHaveBeenCalled();
  });
});
