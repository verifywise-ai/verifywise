import { describe, it, expect, jest, beforeEach } from "@jest/globals";

/**
 * The real recorder over the real services: when the activity insert fails,
 * the super admin's action still succeeds and commits, and the failure is logged.
 */

const transaction = { commit: jest.fn(), rollback: jest.fn(), afterCommit: jest.fn() };

jest.mock("../../database/db", () => ({
  sequelize: {
    // A plain call opens the action's transaction; a call with a callback is
    // the recorder's savepoint, which runs the callback.
    transaction: jest.fn(async (_options?: unknown, run?: (t: unknown) => Promise<unknown>) =>
      run ? run({ savepoint: true }) : transaction,
    ),
    query: jest.fn(async (sql: string) =>
      sql.startsWith("SELECT * FROM organizations") ? [{ id: 2, name: "Acme", logo: null }] : [],
    ),
  },
}));
jest.mock("../../utils/superAdminActivity.utils", () => ({
  insertSuperAdminActivityQuery: jest.fn(async () => {
    throw new Error('relation "super_admin_activity" does not exist');
  }),
  getActivityActorSnapshotQuery: jest.fn(async () => ({ email: "r@x", name: "Root" })),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  logStructured: jest.fn(),
  logStructuredError: jest.fn(),
}));
jest.mock("../../utils/roleMap", () => ({ getRoleNameById: jest.fn(async () => "Editor") }));
jest.mock("../../domain.layer/models/organization/organization.model", () => ({
  OrganizationModel: {},
}));
jest.mock("../../utils/organization.utils", () => ({ createOrganizationQuery: jest.fn() }));
jest.mock("../../controllers/user.ctrl", () => ({ createNewUserWrapper: jest.fn() }));
jest.mock("../../utils/invitation.utils", () => ({ createInvitationQuery: jest.fn() }));
jest.mock("../../utils/inviteRole.utils", () => ({ inviteRoleRefusal: jest.fn(async () => null) }));
jest.mock("../../utils/jwt.utils", () => ({ INVITATION_LIFETIME_MS: 1 }));
jest.mock("../../utils/user.utils", () => ({
  deleteUserAccountQuery: jest.fn(),
  getUserByEmailQuery: jest.fn(),
  getUserByIdQuery: jest.fn(async () => ({ id: 9, name: "Jane", surname: "Doe", email: "j@x" })),
  isLastAdminQuery: jest.fn(async () => false),
  removeUserFromOrganizationQuery: jest.fn(async () => ({ removed: true, accountDeleted: false })),
}));
jest.mock("../../utils/organizationMember.utils", () => ({
  addOrganizationMemberQuery: jest.fn(),
  getUserOrganizationsQuery: jest.fn(async () => [
    { organization_id: 2, organization_name: "Acme", role_id: 3, role_name: "Editor" },
  ]),
  updateOrganizationMemberRoleQuery: jest.fn(),
}));

import {
  removeUserById,
  removeUserFromOrganization,
  updateOrganization,
} from "../superAdmin.service";
import { insertSuperAdminActivityQuery } from "../../utils/superAdminActivity.utils";
import { logStructuredError } from "../../utils/logger/fileLogger";
import { deleteUserAccountQuery } from "../../utils/user.utils";

const actor = { userId: 7, channel: "console" as const };

describe("a failed activity insert never fails the action", () => {
  beforeEach(() => jest.clearAllMocks());

  it("inside a transaction: the user is still removed and the transaction commits", async () => {
    await expect(removeUserFromOrganization(2, 9, undefined, actor)).resolves.toEqual({
      removed: true,
      userId: 9,
      accountDeleted: false,
    });
    expect(insertSuperAdminActivityQuery).toHaveBeenCalled();
    expect(transaction.commit).toHaveBeenCalled();
    expect(transaction.rollback).not.toHaveBeenCalled();
    expect(logStructuredError).toHaveBeenCalledTimes(1);
  });

  it("inside a transaction: the account is still deleted", async () => {
    await expect(removeUserById(9, undefined, actor)).resolves.toEqual({
      deleted: true,
      userId: 9,
    });
    expect(deleteUserAccountQuery).toHaveBeenCalled();
    expect(transaction.commit).toHaveBeenCalled();
  });

  it("without a transaction: the organization is still renamed", async () => {
    const { sequelize } = jest.requireMock<any>("../../database/db");
    let reads = 0;
    sequelize.query.mockImplementation(async (sql: string) => {
      if (!sql.startsWith("SELECT * FROM organizations")) return [];
      reads += 1;
      return [{ id: 2, name: reads === 1 ? "Acme" : "Acme Corp", logo: null }];
    });

    await expect(
      updateOrganization(2, { name: "Acme Corp" }, undefined, actor),
    ).resolves.toMatchObject({ name: "Acme Corp" });
    expect(insertSuperAdminActivityQuery).toHaveBeenCalled();
    expect(logStructuredError).toHaveBeenCalledTimes(1);
  });
});
