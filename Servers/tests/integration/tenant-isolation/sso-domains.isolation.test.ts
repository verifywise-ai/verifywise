jest.setTimeout(60000);

import { QueryTypes } from "sequelize";
import { sequelize } from "../../../database/db";
import { cleanupDatabase } from "../helpers";
import { seedTwoTenantContexts } from "./tenantIsolation.harness";

const insertRow = (orgId: number, domain: string, verified: boolean) =>
  sequelize.query(
    `INSERT INTO sso_domains (organization_id, domain, verification_token, verified_at)
     VALUES (:orgId, :domain, 'tok', ${verified ? "now()" : "NULL"})`,
    { replacements: { orgId, domain }, type: QueryTypes.INSERT },
  );

const countRows = async (orgId: number): Promise<number> => {
  const rows = await sequelize.query<{ count: string }>(
    `SELECT COUNT(*) AS count FROM sso_domains WHERE organization_id = :orgId`,
    { replacements: { orgId }, type: QueryTypes.SELECT },
  );
  return Number(rows[0].count);
};

describe("SSO domains tenant isolation", () => {
  const previous = process.env.SSO_ENABLED;

  beforeAll(() => {
    process.env.SSO_ENABLED = "true";
  });

  afterAll(() => {
    if (previous === undefined) delete process.env.SSO_ENABLED;
    else process.env.SSO_ENABLED = previous;
  });

  afterEach(async () => {
    await cleanupDatabase();
  });

  it("keeps another organization's domain out of list, verify and delete", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const created = await owner.request.post("/api/ssoConfig/domains").send({ domain: "acme.com" });
    expect(created.status).toBe(201);
    const id = created.body.id;

    const ownerList = await owner.request.get("/api/ssoConfig/domains");
    expect(ownerList.status).toBe(200);
    expect(ownerList.body.map((d: { domain: string }) => d.domain)).toEqual(["acme.com"]);

    const attackerList = await attacker.request.get("/api/ssoConfig/domains");
    expect(attackerList.status).toBe(200);
    expect(attackerList.body).toEqual([]);

    const attackerVerify = await attacker.request.post(`/api/ssoConfig/domains/${id}/verify`);
    expect(attackerVerify.status).toBe(404);

    const attackerDelete = await attacker.request.delete(`/api/ssoConfig/domains/${id}`);
    expect(attackerDelete.status).toBe(404);

    const missingDelete = await attacker.request.delete(`/api/ssoConfig/domains/99999999`);
    expect(missingDelete.status).toBe(404);
    expect(missingDelete.body).toEqual(attackerDelete.body);

    const after = await owner.request.get("/api/ssoConfig/domains");
    expect(after.body).toHaveLength(1);
    expect(after.body[0]).toMatchObject({ id, domain: "acme.com", verified: false });
    expect(after.body[0].lastCheckAt).toBeNull();
  });

  it("lets two organizations both hold a pending claim on the same domain", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const a = await owner.request.post("/api/ssoConfig/domains").send({ domain: "acme.com" });
    const b = await attacker.request.post("/api/ssoConfig/domains").send({ domain: "acme.com" });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.recordValue).not.toBe(b.body.recordValue);
  });

  it("rejects a duplicate claim by the same organization with 409", async () => {
    const { owner } = await seedTwoTenantContexts();
    await owner.request.post("/api/ssoConfig/domains").send({ domain: "acme.com" });
    const again = await owner.request.post("/api/ssoConfig/domains").send({ domain: "ACME.com" });
    expect(again.status).toBe(409);
  });

  it("refuses a second verified row for the same domain at the database", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    await insertRow(owner.orgId, "acme.com", true);
    await expect(insertRow(attacker.orgId, "acme.com", true)).rejects.toMatchObject({
      original: { code: "23505", constraint: "sso_domains_verified_domain_uq" },
    });
    await insertRow(attacker.orgId, "acme.com", false);
    expect(await countRows(attacker.orgId)).toBe(1);
  });
});
