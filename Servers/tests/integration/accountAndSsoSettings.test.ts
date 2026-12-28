jest.setTimeout(120000);

jest.mock("../../services/oidc.service", () => ({
  ...jest.requireActual("../../services/oidc.service"),
  discoverOidc: jest.fn(async () => ({})),
}));

import { randomUUID } from "node:crypto";
import bcrypt from "bcrypt";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { decryptSecret, encryptSecret } from "../../utils/secretEncryption.utils";
import { storeRefreshToken, findRefreshToken } from "../../utils/refreshToken.utils";
import { BUILTIN_ROLE_PERMISSIONS } from "../../config/rolePermissions.config";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { createTestApp, testRequest } from "./setup";

const PASSWORD = "Pw123456!";
let counter = 0;
const newEmail = () => `account-${Date.now()}-${++counter}@test.com`;

async function signedIn(organizationId: number, roleId: number, role: string) {
  const email = newEmail();
  const userId = await createTestUser(organizationId, roleId, email, PASSWORD);
  const app = await createTestApp({
    bypassAuth: true,
    mockUser: { userId, organizationId, role },
  });
  return { userId, email, agent: testRequest(app) };
}

const rows = async <T>(sql: string, replacements: Record<string, unknown> = {}) =>
  (await sequelize.query(sql, { replacements, type: QueryTypes.SELECT })) as T[];

const previousSso = process.env.SSO_ENABLED;
beforeAll(() => {
  process.env.SSO_ENABLED = "true";
  process.env.SSO_SECRET ??= "test-sso-secret-not-real";
});
afterAll(() => {
  if (previousSso === undefined) delete process.env.SSO_ENABLED;
  else process.env.SSO_ENABLED = previousSso;
});
afterEach(async () => {
  await cleanupDatabase();
});

/** A custom role with the Auditor permissions and SSO administration. */
async function ssoManager(organizationId: number, admin: Awaited<ReturnType<typeof signedIn>>) {
  const roleId = (
    await admin.agent.post("/api/roles").send({ name: "SSO manager", description: "Custom" })
  ).body.data.id as number;
  const keys = [...BUILTIN_ROLE_PERMISSIONS.Auditor, "ssoConfig.admin"];
  expect(
    (
      await admin.agent
        .put(`/api/roles/${roleId}/permissions`)
        .send({ permissions: keys.map((permission_key) => ({ permission_key, allowed: true })) })
    ).status,
  ).toBe(202);
  return signedIn(organizationId, roleId, "SSO manager");
}

const storedConfig = async (organizationId: number, provider: string) =>
  (
    await rows<{ config_data: Record<string, any> }>(
      "SELECT config_data FROM sso_configurations WHERE organization_id = :organizationId AND provider = :provider",
      { organizationId, provider },
    )
  )[0]?.config_data;

describe("Saving the Entra ID settings again", () => {
  const body = (over: Record<string, unknown> = {}) => ({
    tenant_id: "tenant-1",
    client_id: "client-1",
    client_secret: "the-real-secret",
    cloud_environment: "AzurePublic",
    ...over,
  });

  it("keeps the stored secret when the mask is sent back", async () => {
    const organizationId = await createTestOrganization();
    const { agent } = await signedIn(organizationId, 1, "Admin");
    const put = (b: object) => agent.put("/api/ssoConfig?provider=AzureAD").send(b);

    expect((await put(body({ client_secret: "********" }))).status).toBe(400);
    expect((await put(body())).status).toBe(201);
    const read = await agent.get("/api/ssoConfig?provider=AzureAD");
    expect((await put(read.body.data.config_data)).status).toBe(201);

    const stored = await storedConfig(organizationId, "AzureAD");
    expect(decryptSecret(stored.client_secret)).toBe("the-real-secret");

    for (const changed of [
      { tenant_id: "tenant-2" },
      { client_id: "client-2" },
      { cloud_environment: "AzureGovernment" },
    ]) {
      expect((await put(body({ client_secret: "********", ...changed }))).status).toBe(400);
    }
    expect(await storedConfig(organizationId, "AzureAD")).toEqual(stored);
  });

  it("lets only a caller with every Admin permission choose the tenant and app", async () => {
    const organizationId = await createTestOrganization();
    const admin = await signedIn(organizationId, 1, "Admin");
    const manager = await ssoManager(organizationId, admin);
    const put = (who: typeof admin, b: object) =>
      who.agent.put("/api/ssoConfig?provider=AzureAD").send(b);

    expect((await put(manager, body())).status).toBe(403);
    expect(await storedConfig(organizationId, "AzureAD")).toBeUndefined();
    expect((await put(admin, body())).status).toBe(201);
    for (const changed of [
      { tenant_id: "tenant-2" },
      { client_id: "client-2" },
      { cloud_environment: "AzureGovernment" },
    ]) {
      expect((await put(manager, body(changed))).status).toBe(403);
    }
    expect((await storedConfig(organizationId, "AzureAD")).tenant_id).toBe("tenant-1");

    // The same tenant and app: saving again and replacing the secret stay open.
    expect((await put(manager, body({ client_secret: "********" }))).status).toBe(201);
    expect((await put(manager, body({ client_secret: "rotated" }))).status).toBe(201);
    const stored = await storedConfig(organizationId, "AzureAD");
    expect(decryptSecret(stored.client_secret)).toBe("rotated");
  });

  it("asks for the secret when the stored one is only the mask", async () => {
    const organizationId = await createTestOrganization();
    const { agent } = await signedIn(organizationId, 1, "Admin");
    await sequelize.query(
      `INSERT INTO sso_configurations (organization_id, provider, config_data, created_at, updated_at)
       VALUES (:organizationId, 'AzureAD', :config, NOW(), NOW())`,
      {
        replacements: {
          organizationId,
          config: JSON.stringify(body({ client_secret: encryptSecret("********") })),
        },
      },
    );
    const res = await agent
      .put("/api/ssoConfig?provider=AzureAD")
      .send(body({ client_secret: "********" }));
    expect(res.status).toBe(400);
  });
});

describe("Mapping SSO groups to roles", () => {
  const oidc = (over: Record<string, unknown> = {}) => ({
    issuer_url: "https://idp.example.com",
    client_id: "client-1",
    client_secret: "the-real-secret",
    default_role: "Auditor",
    role_mappings: [{ group: "admins", role: "Admin" }],
    ...over,
  });
  const put = (agent: ReturnType<typeof testRequest>, b: object) =>
    agent.put("/api/ssoConfig?provider=OIDC").send(b);

  it("lets a caller map only to roles whose permissions they hold", async () => {
    const organizationId = await createTestOrganization();
    const admin = await signedIn(organizationId, 1, "Admin");
    const manager = await ssoManager(organizationId, admin);

    expect((await put(manager.agent, oidc())).status).toBe(403);
    expect(
      (await put(manager.agent, oidc({ role_mappings: [], default_role: "Admin" }))).status,
    ).toBe(403);
    expect(await storedConfig(organizationId, "OIDC")).toBeUndefined();
    expect((await put(manager.agent, oidc({ role_mappings: [] }))).status).toBe(200);

    // An Admin maps to every built-in role.
    for (const role of ["Admin", "Reviewer", "Editor", "Auditor"]) {
      expect((await put(admin.agent, oidc({ default_role: role }))).status).toBe(200);
    }
    expect((await put(admin.agent, oidc({ default_role: "Editor" }))).status).toBe(200);

    // What is already stored stays, including when the secret is sent as the mask.
    const kept = oidc({ client_secret: "********", default_role: "Editor" });
    expect((await put(manager.agent, kept)).status).toBe(200);
    expect(
      (
        await put(manager.agent, {
          ...kept,
          role_mappings: [...oidc().role_mappings, { group: "me", role: "Admin" }],
        })
      ).status,
    ).toBe(403);
    // Stored mappings belong to the provider they were saved for.
    for (const changed of [
      { issuer_url: "https://other.example.com" },
      { client_id: "client-2" },
      { groups_claim: "name" },
    ]) {
      expect((await put(manager.agent, oidc({ default_role: "Editor", ...changed }))).status).toBe(
        403,
      );
    }
    const stored = await storedConfig(organizationId, "OIDC");
    expect(stored.issuer_url).toBe("https://idp.example.com");
    expect(stored.role_mappings).toEqual(oidc().role_mappings);
  });
});

describe("Changing the own password", () => {
  const session = async (userId: number, organizationId: number) => {
    const token = randomUUID();
    await storeRefreshToken({
      userId,
      organizationId,
      token,
      familyId: randomUUID(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    return token;
  };
  const revoked = async (token: string) => (await findRefreshToken(token))!.revoked_at !== null;

  async function setup() {
    const organizationId = await createTestOrganization();
    const me = await signedIn(organizationId, 3, "Editor");
    const other = await signedIn(organizationId, 3, "Editor");
    await sequelize.query(
      `INSERT INTO oauth_clients (client_id, client_info) VALUES (:id, '{}') ON CONFLICT DO NOTHING`,
      { replacements: { id: `client-${me.userId}` } },
    );
    await sequelize.query(
      `INSERT INTO oauth_grants (client_id, user_id, organization_id) VALUES (:id, :userId, :organizationId)`,
      { replacements: { id: `client-${me.userId}`, userId: me.userId, organizationId } },
    );
    const change = (cookie?: string) => {
      const request = me.agent.patch(`/api/users/chng-pass/${me.userId}`);
      if (cookie) {
        request.set("Cookie", `refresh_token=${cookie}; csrfToken=t`).set("x-csrf-token", "t");
      }
      return request.send({
        id: me.userId,
        currentPassword: PASSWORD,
        newPassword: "Another123!",
      });
    };
    return {
      me,
      change,
      current: await session(me.userId, organizationId),
      elsewhere: await session(me.userId, organizationId),
      theirs: await session(other.userId, organizationId),
    };
  }

  const grantRevoked = async (userId: number) =>
    (
      await rows<{ revoked_at: Date | null }>(
        "SELECT revoked_at FROM oauth_grants WHERE user_id = :userId",
        { userId },
      )
    )[0].revoked_at !== null;

  it("closes the other sessions and keeps the current one", async () => {
    const s = await setup();
    expect((await s.change(s.current)).status).toBe(202);
    expect(await revoked(s.current)).toBe(false);
    expect(await revoked(s.elsewhere)).toBe(true);
    expect(await revoked(s.theirs)).toBe(false);
    expect(await grantRevoked(s.me.userId)).toBe(true);
  });

  it.each([["no cookie"], ["another account's cookie"]])(
    "closes every own session with %s",
    async (kind) => {
      const s = await setup();
      const cookie = kind === "no cookie" ? undefined : s.theirs;
      expect((await s.change(cookie)).status).toBe(202);
      expect(await revoked(s.current)).toBe(true);
      expect(await revoked(s.elsewhere)).toBe(true);
      expect(await revoked(s.theirs)).toBe(false);
    },
  );

  it("closes nothing when the current password is wrong", async () => {
    const s = await setup();
    const res = await s.me.agent
      .patch(`/api/users/chng-pass/${s.me.userId}`)
      .send({ id: s.me.userId, currentPassword: "Wrong1234!", newPassword: "Another123!" });
    expect(res.status).toBe(400);
    expect(await revoked(s.elsewhere)).toBe(false);
    const [{ password_hash }] = await rows<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = :id",
      { id: s.me.userId },
    );
    expect(await bcrypt.compare(PASSWORD, password_hash)).toBe(true);
  });
});

describe("A super admin changing a user's email", () => {
  it("answers 409 for another account's exact address when a case variant exists", async () => {
    const organizationId = await createTestOrganization();
    const caller = await signedIn(organizationId, 1, "Admin");
    const target = await signedIn(organizationId, 3, "Editor");
    const other = await signedIn(organizationId, 3, "Editor");
    // Two accounts that differ only in case, as older data can hold.
    await sequelize.query("UPDATE users SET email = :email WHERE id = :id", {
      replacements: { email: target.email.toUpperCase(), id: other.userId },
    });
    await sequelize.query("INSERT INTO super_admins (user_id) VALUES (:id)", {
      replacements: { id: caller.userId },
    });
    const app = await createTestApp({
      bypassAuth: true,
      mockUser: { userId: caller.userId, organizationId, role: "Admin", isSuperAdmin: true },
    });
    const res = await testRequest(app)
      .patch(`/api/super-admin/users/${target.userId}`)
      .send({ email: target.email.toUpperCase() });
    expect(res.status).toBe(409);
  });

  it("normalizes it, and refuses a taken or invalid address", async () => {
    const organizationId = await createTestOrganization();
    const caller = await signedIn(organizationId, 1, "Admin");
    const taken = await signedIn(organizationId, 3, "Editor");
    const target = await signedIn(organizationId, 3, "Editor");
    await sequelize.query("INSERT INTO super_admins (user_id) VALUES (:id)", {
      replacements: { id: caller.userId },
    });
    const app = await createTestApp({
      bypassAuth: true,
      mockUser: { userId: caller.userId, organizationId, role: "Admin", isSuperAdmin: true },
    });
    const patch = (email: string) =>
      testRequest(app).patch(`/api/super-admin/users/${target.userId}`).send({ email });
    const stored = async () =>
      (
        await rows<{ email: string }>("SELECT email FROM users WHERE id = :id", {
          id: target.userId,
        })
      )[0].email;

    expect((await patch(` ${taken.email.toUpperCase()} `)).status).toBe(409);
    expect((await patch("not-an-address")).status).toBe(400);
    expect((await patch("   ")).status).toBe(400);
    expect(await stored()).toBe(target.email);

    expect((await patch(`  New.${target.email}  `)).status).toBe(200);
    expect(await stored()).toBe(`New.${target.email}`);
    // Their own address in another case is not taken.
    expect((await patch(`new.${target.email}`)).status).toBe(200);
  });
});
