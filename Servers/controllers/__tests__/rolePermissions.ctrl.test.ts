import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { Request, Response } from "express";

const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
jest.mock("../../database/db", () => ({
  sequelize: { transaction: jest.fn(async () => mockTransaction) },
}));
jest.mock("../../utils/role.utils", () => ({ getRoleByIdQuery: jest.fn() }));
// The built-in matrix is the real one; only the database reads and writes are stubbed.
jest.mock("../../utils/rolePermissions.utils", () => {
  const { BUILTIN_ROLE_PERMISSIONS } = jest.requireActual<
    typeof import("../../config/rolePermissions.config")
  >("../../config/rolePermissions.config");
  return {
    requestEffectivePermissions: jest.fn(async (req: { role: string }) =>
      req.role === "Admin" ? BUILTIN_ROLE_PERMISSIONS.Admin : new Set(["roles.manage"]),
    ),
    getRolePermissionsQuery: jest.fn(),
    replaceRolePermissionsQuery: jest.fn(async () => ({ granted: [], removed: [] })),
    getEffectivePermissions: jest.fn(),
    listPermissionCatalog: jest.fn(),
    invalidateRolePermissionsCache: jest.fn(),
  };
});
jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn(),
  logFailure: jest.fn(),
}));
jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: unknown, error: Error) => error.message),
}));

import { replaceRolePermissions } from "../rolePermissions.ctrl";
import { getRoleByIdQuery } from "../../utils/role.utils";
import {
  getRolePermissionsQuery,
  replaceRolePermissionsQuery,
} from "../../utils/rolePermissions.utils";
import { ALL_PERMISSION_KEYS } from "../../config/rolePermissions.config";

const put = async (role: string, permissions: unknown) => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  await replaceRolePermissions(
    {
      params: { id: "10" },
      body: { permissions },
      role,
      userId: 5,
      organizationId: 1,
      t: (s: string) => s,
    } as unknown as Request,
    res as unknown as Response,
  );
  return res;
};
const on = (permission_key: string) => ({ permission_key, allowed: true });

describe("replaceRolePermissions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getRoleByIdQuery as jest.Mock).mockResolvedValue({
      id: 10,
      name: "Validator",
      organization_id: 1,
    } as never);
    (getRolePermissionsQuery as jest.Mock).mockResolvedValue([
      { permission_key: "risks.edit", allowed: true },
      { permission_key: "task.edit", allowed: false },
    ] as never);
  });

  it.each([
    ["absent from the role", "vendor.edit"],
    ["switched off in the role", "task.edit"],
  ])("refuses turning on a permission the caller lacks, %s", async (_name, key) => {
    const res = await put("Manager", [on("roles.manage"), on(key)]);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(replaceRolePermissionsQuery).not.toHaveBeenCalled();
    expect(mockTransaction.rollback).toHaveBeenCalledTimes(1);
  });

  it("saves what the caller holds, what was already on, and any switch off", async () => {
    const res = await put("Manager", [
      on("roles.manage"),
      on("risks.edit"),
      { permission_key: "vendor.edit", allowed: false },
    ]);
    expect(res.status).toHaveBeenCalledWith(202);
    expect(replaceRolePermissionsQuery).toHaveBeenCalled();
  });

  it("lets an Admin turn on every permission", async () => {
    const res = await put("Admin", ALL_PERMISSION_KEYS.map(on));
    expect(res.status).toHaveBeenCalledWith(202);
  });

  it("refuses a role manager who is not an Admin a permission no built-in role holds", async () => {
    const res = await put("Manager", [on("gatewayRawPrompts.read")]);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(replaceRolePermissionsQuery).not.toHaveBeenCalled();
  });

  it.each([["true"], [1], [undefined]])("rejects allowed: %p", async (allowed) => {
    const res = await put("Admin", [{ permission_key: "risks.edit", allowed }]);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(replaceRolePermissionsQuery).not.toHaveBeenCalled();
  });
});
