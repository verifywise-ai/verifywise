jest.setTimeout(60000);

import { sequelize } from "../../database/db";
import { getRolePermissionsQuery } from "../../utils/rolePermissions.utils";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { createTestApp, testRequest } from "./setup";

async function signedIn(orgId: number, roleId: number, role: string) {
  const userId = await createTestUser(
    orgId,
    roleId,
    `${roleId}-${Date.now()}@test.com`,
    "Pw123456!",
  );
  const app = await createTestApp({
    bypassAuth: true,
    mockUser: { userId, organizationId: orgId, role },
  });
  return testRequest(app);
}

const matrix = (...keys: string[]) => ({
  permissions: keys.map((permission_key) => ({ permission_key, allowed: true })),
});

describe("Granting permissions to a custom role", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  it("limits a role manager to their own permissions and keeps what is already on", async () => {
    const orgId = await createTestOrganization();
    const admin = await signedIn(orgId, 1, "Admin");
    const createRole = async (name: string) =>
      (await admin.post("/api/roles").send({ name, description: "Custom" })).body.data.id as number;
    const managerRole = await createRole("Role manager");
    const otherRole = await createRole("Validator");
    const put = (agent: typeof admin, id: number, body: object) =>
      agent.put(`/api/roles/${id}/permissions`).send(body);

    expect((await put(admin, managerRole, matrix("roles.manage"))).status).toBe(202);
    expect((await put(admin, otherRole, matrix("risks.edit"))).status).toBe(202);
    const manager = await signedIn(orgId, managerRole, "Role manager");

    // What the screen sends when the role is saved as it was opened.
    const opened = await manager.get(`/api/roles/${otherRole}/permissions`);
    expect((await put(manager, otherRole, matrix(...opened.body.data))).status).toBe(202);

    for (const id of [managerRole, otherRole]) {
      const refused = await put(manager, id, matrix("roles.manage", "vendor.edit"));
      expect(refused.status).toBe(403);
    }
    for (const agent of [admin, manager]) {
      expect((await put(agent, otherRole, matrix("no.such.key"))).status).toBe(400);
    }
    expect(await getRolePermissionsQuery(orgId, otherRole)).toEqual([
      { permission_key: "risks.edit", allowed: true },
    ]);

    // Revoked by another server process, so this one still has it in its cache.
    expect((await put(admin, managerRole, matrix("roles.manage", "vendor.edit"))).status).toBe(202);
    expect((await manager.get("/api/roles/my-permissions")).body.data).toContain("vendor.edit");
    await sequelize.query(
      "DELETE FROM role_permissions WHERE role_id = :managerRole AND permission_key = 'vendor.edit'",
      { replacements: { managerRole } },
    );
    const revoked = await put(manager, managerRole, matrix("roles.manage", "vendor.edit"));
    expect(revoked.status).toBe(403);
  });
});
