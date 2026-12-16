jest.setTimeout(120000);

/**
 * The public AI Trust Centre routes honour the organization's visibility
 * switch: a hidden (or never configured) trust centre is a 404 to anyone but
 * a signed-in member of that organization, who can still preview it.
 *
 * Also covers the governance coverage inventory fallback, which counts only
 * the organization's own mappings.
 */

import { randomBytes } from "node:crypto";
import Jwt from "jsonwebtoken";
import { sequelize } from "../../database/db";
import { createTestApp, testRequest } from "./setup";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { createTestProject, createTestProjectFramework } from "../factories";
import { getTenantHash } from "../../tools/getTenantHash";
import { generateApiToken, generateToken } from "../../utils/jwt.utils";
import { computeProjectCoverage } from "../../utils/governanceCoverage.utils";

async function sessionToken(userId: number, organizationId: number, overrides: object = {}) {
  return generateToken({
    id: userId,
    email: `u${userId}@test.com`,
    organizationId,
    tenantId: getTenantHash(organizationId),
    roleName: "Admin",
    ...overrides,
  }) as string;
}

async function clearTrustCentres() {
  await sequelize.query(`DELETE FROM ai_trust_center`);
}

beforeEach(clearTrustCentres);
afterEach(async () => {
  await clearTrustCentres();
  await cleanupDatabase();
});

describe("public AI Trust Centre visibility", () => {
  async function setup(visible: boolean | null) {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const userA = await createTestUser(orgA, 3, `tca-${Date.now()}@test.com`, "Password123!");
    const userB = await createTestUser(orgB, 1, `tcb-${Date.now()}@test.com`, "Password123!");
    // Organizations get their tenant_id at creation; the test helper leaves it unset.
    for (const org of [orgA, orgB]) {
      await sequelize.query(`UPDATE organizations SET tenant_id = :hash WHERE id = :org`, {
        replacements: { hash: getTenantHash(org), org },
      });
    }
    if (visible !== null) {
      await sequelize.query(
        `INSERT INTO ai_trust_center (organization_id, title, visible) VALUES (:orgA, 'Acme', :visible)`,
        { replacements: { orgA, visible } },
      );
    }
    const app = await createTestApp();
    return { orgA, orgB, userA, userB, hash: getTenantHash(orgA), app };
  }

  const paths = (hash: string) => [`/api/aiTrustCentre/${hash}`, `/api/aiTrustCentre/${hash}/logo`];

  it("serves a visible trust centre to anonymous visitors", async () => {
    const { hash, app } = await setup(true);

    const res = await testRequest(app).get(`/api/aiTrustCentre/${hash}`);

    expect(res.status).toBe(200);
    expect(res.body.data.trustCentre.info.title).toBe("Acme");
  });

  it("hides a hidden trust centre from anonymous visitors", async () => {
    const { hash, app } = await setup(false);

    for (const path of [...paths(hash), `/api/aiTrustCentre/${hash}/resources/1`]) {
      const res = await testRequest(app).get(path);
      expect(res.status).toBe(404);
      expect(res.body.data).toBe("AI Trust Centre not found");
    }
  });

  it("lets a signed-in member of the organization preview a hidden trust centre", async () => {
    const { orgA, userA, hash, app } = await setup(false);
    const token = await sessionToken(userA, orgA, { roleName: "Editor" });

    const res = await testRequest(app)
      .get(`/api/aiTrustCentre/${hash}`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.trustCentre.info.title).toBe("Acme");
  });

  it("hides it from a signed-in user of another organization", async () => {
    const { orgB, userB, hash, app } = await setup(false);
    const token = await sessionToken(userB, orgB);

    for (const path of paths(hash)) {
      const res = await testRequest(app).get(path).set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(404);
    }
  });

  it("hides it from a member of both organizations signed in to the other one", async () => {
    const { orgA, orgB, userB, hash, app } = await setup(false);
    await sequelize.query(
      `INSERT INTO organization_members (organization_id, user_id, role_id) VALUES (:orgA, :userB, 1)
       ON CONFLICT DO NOTHING`,
      { replacements: { orgA, userB } },
    );
    const token = await sessionToken(userB, orgB);

    const res = await testRequest(app)
      .get(`/api/aiTrustCentre/${hash}`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(404);
  });

  it("hides it from a token naming the organization for a user who is not a member", async () => {
    const { orgA, userB, hash, app } = await setup(false);
    const token = await sessionToken(userB, orgA);

    const res = await testRequest(app)
      .get(`/api/aiTrustCentre/${hash}`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(404);
  });

  it("does not accept forged or API tokens as a preview", async () => {
    const { orgA, userA, hash, app } = await setup(false);
    const claims = {
      id: userA,
      email: "a@test.com",
      organizationId: orgA,
      tenantId: hash,
      roleName: "Editor",
    };
    const valid = await sessionToken(userA, orgA, { roleName: "Editor" });
    // Any secret but the server's: random, so no credential is written here.
    const otherSecret = randomBytes(32).toString("hex");
    const tokens = {
      forged: Jwt.sign({ ...claims, expire: Date.now() + 60_000 }, otherSecret, {
        algorithm: "HS256",
      }),
      apiToken: generateApiToken(claims) as string,
    };

    for (const [label, token] of Object.entries(tokens)) {
      const res = await testRequest(app)
        .get(`/api/aiTrustCentre/${hash}`)
        .set("Authorization", `Bearer ${token}`);
      expect({ label, status: res.status }).toEqual({ label, status: 404 });
    }
    // the same claims with a valid session do preview
    const ok = await testRequest(app)
      .get(`/api/aiTrustCentre/${hash}`)
      .set("Authorization", `Bearer ${valid}`);
    expect(ok.status).toBe(200);
  });

  it("answers a member's expired session with 406, and a non-member's with 404", async () => {
    const { orgA, userA, userB, hash, app } = await setup(false);
    const expired = (id: number) =>
      Jwt.sign(
        {
          id,
          email: "a@test.com",
          organizationId: orgA,
          tenantId: hash,
          roleName: "Editor",
          expire: Date.now() - 1000,
        },
        String(process.env.JWT_SECRET),
        { algorithm: "HS256" },
      );

    for (const path of paths(hash)) {
      const member = await testRequest(app)
        .get(path)
        .set("Authorization", `Bearer ${expired(userA)}`);
      const outsider = await testRequest(app)
        .get(path)
        .set("Authorization", `Bearer ${expired(userB)}`);
      expect(member.status).toBe(406);
      expect(outsider.status).toBe(404);
    }
  });

  it("returns 404, not 500, for an organization that never set up a trust centre", async () => {
    const { orgA, userA, hash, app } = await setup(null);
    const token = await sessionToken(userA, orgA);

    const anonymous = await testRequest(app).get(`/api/aiTrustCentre/${hash}`);
    const member = await testRequest(app)
      .get(`/api/aiTrustCentre/${hash}`)
      .set("Authorization", `Bearer ${token}`);

    expect(anonymous.status).toBe(404);
    expect(member.status).toBe(404);
    expect(member.body.data).toBe("AI Trust Centre not found");
  });
});

describe("governance coverage inventory fallback", () => {
  it("counts only the organization's own mappings for a framework without a struct inventory", async () => {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const userA = await createTestUser(orgA, 1, `gca-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(orgA, userA);
    await createTestProjectFramework(orgA, project, 5);
    await createTestProjectFramework(orgA, project, 6);

    const insert = (org: number, identifier: string) =>
      sequelize.query(
        `INSERT INTO governance_control_mappings
           (organization_id, source_framework_id, source_control_type, source_control_identifier,
            target_framework_id, target_control_type, target_control_identifier)
         VALUES (:org, 5, 'control', :identifier, 6, 'control', 'T-1')`,
        { replacements: { org, identifier } },
      );
    await insert(orgA, "A-1");
    await insert(orgA, "A-2");
    for (const id of ["B-1", "B-2", "B-3", "B-4"]) await insert(orgB, id);

    const coverage = await computeProjectCoverage(orgA, project);
    const fw5 = coverage.find((c: any) => c.framework_id === 5) as any;

    expect(fw5).toBeDefined();
    expect(fw5.total_controls).toBe(2);
  });
});
