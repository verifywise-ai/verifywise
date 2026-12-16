jest.setTimeout(60000);

import { sequelize } from "../../../database/db";
import { cleanupDatabase } from "../helpers";
import { seedTwoTenantContexts } from "./tenantIsolation.harness";

const base = (policyId: number) => `/api/v1/policies/${policyId}/clauses`;

async function createTraining(orgId: number): Promise<number> {
  const [rows] = await sequelize.query(
    `INSERT INTO trainingregistar (organization_id, training_name)
     VALUES (:orgId, 'Isolation training') RETURNING id`,
    { replacements: { orgId } },
  );
  return (rows as Array<{ id: number }>)[0].id;
}

async function snapshot(policyId: number) {
  const [rows] = await sequelize.query(
    `SELECT id, organization_id, text, link_type, link_id
       FROM policy_clauses WHERE policy_id = :policyId ORDER BY id`,
    { replacements: { policyId } },
  );
  return rows as Array<Record<string, unknown>>;
}

describe("Policy clauses tenant isolation", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  async function seedClause() {
    const tenants = await seedTwoTenantContexts();
    const { owner } = tenants;
    const policy = await owner.request.post("/api/policies").send({
      title: "Isolation policy",
      content_html: "<p>Body</p>",
      tags: ["Privacy"],
    });
    expect(policy.status).toBe(201);
    const policyId = policy.body.data.id as number;
    const trainingId = await createTraining(owner.orgId);
    const created = await owner.request
      .post(base(policyId))
      .send({ text: "Staff are trained.", link_type: "training", link_id: trainingId });
    expect(created.status).toBe(201);
    return { ...tenants, policyId, trainingId, clauseId: created.body.data.id as number };
  }

  it("stamps the clause with the owner's organization, ignoring a foreign id in the body", async () => {
    const { owner, attacker, policyId } = await seedClause();
    const res = await owner.request
      .post(base(policyId))
      .send({ text: "Second.", organization_id: attacker.orgId });
    expect(res.status).toBe(201);
    const rows = await snapshot(policyId);
    expect(rows.map((r) => r.organization_id)).toEqual([owner.orgId, owner.orgId]);
  });

  it("keeps lists, counts and link options away from another organization", async () => {
    const { owner, attacker, policyId, trainingId } = await seedClause();

    expect((await owner.request.get(base(policyId))).body.data.total).toBe(1);
    expect((await attacker.request.get(base(policyId))).status).toBe(404);

    const ownerCounts = await owner.request.get("/api/v1/policies/clause-counts");
    expect(ownerCounts.body.data[policyId]).toEqual({ total: 1, linked: 1 });
    const attackerCounts = await attacker.request.get("/api/v1/policies/clause-counts");
    expect(attackerCounts.body.data).toEqual({});

    const options = await attacker.request.get("/api/v1/policies/clause-link-options");
    const training = options.body.data.find((g: any) => g.type === "training");
    expect(training.options.map((o: any) => o.id)).not.toContain(trainingId);
  });

  it("denies every write on another organization's clause and changes nothing", async () => {
    const { owner, attacker, policyId, clauseId } = await seedClause();
    const before = await snapshot(policyId);

    const attempts = [
      await attacker.request.post(base(policyId)).send({ text: "Injected." }),
      await attacker.request.put(`${base(policyId)}/${clauseId}`).send({ text: "Changed." }),
      await attacker.request.delete(`${base(policyId)}/${clauseId}`),
    ];
    attempts.forEach((res) => expect(res.status).toBe(404));
    expect(await snapshot(policyId)).toEqual(before);

    // Positive controls: the same requests work for the owner.
    expect(
      (await owner.request.put(`${base(policyId)}/${clauseId}`).send({ text: "Changed." })).status,
    ).toBe(200);
    expect((await owner.request.delete(`${base(policyId)}/${clauseId}`)).status).toBe(200);
  });

  it("cannot link a clause to another organization's item", async () => {
    const { owner, attacker, trainingId } = await seedClause();
    const policy = await attacker.request.post("/api/policies").send({
      title: "Attacker policy",
      content_html: "<p>Body</p>",
      tags: ["Privacy"],
    });
    const attackerPolicyId = policy.body.data.id as number;

    const res = await attacker.request
      .post(base(attackerPolicyId))
      .send({ text: "Borrowed.", link_type: "training", link_id: trainingId });
    expect(res.status).toBe(400);
    expect(await snapshot(attackerPolicyId)).toEqual([]);
    expect(owner.orgId).not.toBe(attacker.orgId);
  });
});
