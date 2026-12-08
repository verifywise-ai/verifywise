jest.setTimeout(60000);

/**
 * Policy clauses (/api/v1/policies/:id/clauses), against a real database and
 * the real middleware chain: add, edit and delete clauses; the live status of
 * a clause linked to a Shadow AI rule, an approval workflow or a training;
 * "Written only" for a clause whose item was deleted; the field checks; a link
 * to another organization's item; the AI Gateway tables absent from this
 * database; the lock while an approval request is pending; the change
 * history; the clause counts; deleting the policy deletes its clauses.
 */

import { Agent } from "supertest";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { createTestApp, testRequest } from "./setup";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";

const ADMIN = 1;
const AUDITOR = 4;
let seedCounter = 0;

async function agentFor(orgId: number, userId: number, role: string): Promise<Agent> {
  const app = await createTestApp({
    bypassAuth: true,
    mockUser: { userId, organizationId: orgId, role },
  });
  return testRequest(app);
}

async function seedOrg() {
  const suffix = `${Date.now()}-${++seedCounter}`;
  const orgId = await createTestOrganization(`Policy clauses ${suffix}`);
  const adminId = await createTestUser(orgId, ADMIN, `pc-admin-${suffix}@test.com`, "Password1!");
  const auditorId = await createTestUser(
    orgId,
    AUDITOR,
    `pc-auditor-${suffix}@test.com`,
    "Password1!",
  );
  return {
    orgId,
    adminId,
    admin: await agentFor(orgId, adminId, "Admin"),
    auditor: await agentFor(orgId, auditorId, "Auditor"),
  };
}

async function createPolicy(agent: Agent): Promise<number> {
  const res = await agent.post("/api/policies").send({
    title: `Clause policy ${Date.now()}`,
    content_html: "<p>Body</p>",
    tags: ["Privacy"],
    next_review_date: "2030-01-15",
  });
  expect(res.status).toBe(201);
  return res.body.data.id;
}

async function insertId(sql: string, replacements: Record<string, unknown>): Promise<number> {
  const [row] = await sequelize.query<{ id: number }>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });
  return row.id;
}

const createTraining = (orgId: number, name = "AI literacy") =>
  insertId(
    `INSERT INTO trainingregistar (organization_id, training_name) VALUES (:orgId, :name) RETURNING id`,
    { orgId, name },
  );

const createShadowRule = (orgId: number, isActive: boolean) =>
  insertId(
    `INSERT INTO shadow_ai_rules
       (organization_id, name, is_active, trigger_type, trigger_config, actions)
     VALUES (:orgId, 'New AI tool', :isActive, 'new_tool_detected', '{}', '[]') RETURNING id`,
    { orgId, isActive },
  );

const createWorkflow = (orgId: number) =>
  insertId(
    `INSERT INTO approval_workflows (organization_id, workflow_title, entity_type, is_active)
     VALUES (:orgId, 'Model sign-off', 'use_case', true) RETURNING id`,
    { orgId },
  );

const base = (policyId: number) => `/api/v1/policies/${policyId}/clauses`;

async function clauseCount(policyId: number): Promise<number> {
  const [row] = await sequelize.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM policy_clauses WHERE policy_id = :policyId`,
    { replacements: { policyId }, type: QueryTypes.SELECT },
  );
  return row.count;
}

describe("Policy clauses", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  it("adds, lists, edits and deletes clauses with their live status", async () => {
    const { orgId, admin } = await seedOrg();
    const policyId = await createPolicy(admin);
    const trainingId = await createTraining(orgId);
    const ruleId = await createShadowRule(orgId, true);
    const workflowId = await createWorkflow(orgId);

    const empty = await admin.get(base(policyId));
    expect(empty.status).toBe(200);
    expect(empty.body.data).toEqual({ clauses: [], total: 0, linked: 0 });

    const written = await admin.post(base(policyId)).send({ text: "  Staff are told.  " });
    expect(written.status).toBe(201);
    expect(written.body.data.text).toBe("Staff are told.");
    expect(written.body.data.status.state).toBe("written_only");

    const rule = await admin
      .post(base(policyId))
      .send({ text: "New AI tools are reviewed.", link_type: "shadow_ai_rule", link_id: ruleId });
    expect(rule.status).toBe(201);
    expect(rule.body.data.status).toEqual({
      state: "shadow_rule_on",
      linked: true,
      reason: null,
      target: { type: "shadow_ai_rule", id: ruleId, name: "New AI tool" },
      last_30_days: null,
    });

    await admin
      .post(base(policyId))
      .send({ text: "Models are signed off.", link_type: "approval_workflow", link_id: workflowId })
      .expect(201);
    await admin
      .post(base(policyId))
      .send({ text: "Staff are trained.", link_type: "training", link_id: trainingId })
      .expect(201);

    const list = await admin.get(base(policyId));
    expect(list.body.data.total).toBe(4);
    expect(list.body.data.linked).toBe(3);
    expect(list.body.data.clauses.map((c: any) => c.status.state)).toEqual([
      "written_only",
      "shadow_rule_on",
      "approval_workflow",
      "training",
    ]);
    expect(list.body.data.clauses.map((c: any) => c.position)).toEqual([0, 1, 2, 3]);

    // The status is read live: turning the rule off shows "(off)".
    await sequelize.query(`UPDATE shadow_ai_rules SET is_active = false WHERE id = :ruleId`, {
      replacements: { ruleId },
    });
    // A deleted item reads as written only.
    await sequelize.query(`DELETE FROM trainingregistar WHERE id = :trainingId`, {
      replacements: { trainingId },
    });
    const live = await admin.get(base(policyId));
    expect(live.body.data.clauses.map((c: any) => c.status.state)).toEqual([
      "written_only",
      "shadow_rule_off",
      "approval_workflow",
      "written_only",
    ]);
    expect(live.body.data.linked).toBe(2);

    const clauseId = written.body.data.id;
    const edited = await admin.put(`${base(policyId)}/${clauseId}`).send({
      text: "Staff are told in writing.",
      link_type: "approval_workflow",
      link_id: workflowId,
    });
    expect(edited.status).toBe(200);
    expect(edited.body.data.status.state).toBe("approval_workflow");

    const removed = await admin.delete(`${base(policyId)}/${clauseId}`);
    expect(removed.status).toBe(200);
    expect((await admin.get(base(policyId))).body.data.total).toBe(3);

    const [history] = await sequelize.query(
      `SELECT field_name, old_value, new_value FROM policy_change_history
        WHERE policy_id = :policyId AND field_name LIKE 'Clause%' ORDER BY id`,
      { replacements: { policyId } },
    );
    expect((history as any[]).map((h) => h.field_name)).toEqual([
      "Clause added",
      "Clause added",
      "Clause added",
      "Clause added",
      "Clause changed",
      "Clause link",
      "Clause removed",
    ]);
    expect((history as any[])[5]).toMatchObject({
      old_value: "-",
      new_value: "Approval workflow: Model sign-off",
    });
  });

  it("refuses invalid fields and a link outside the organization", async () => {
    const { orgId, admin } = await seedOrg();
    const other = await seedOrg();
    const policyId = await createPolicy(admin);
    const foreignTraining = await createTraining(other.orgId);
    await createTraining(orgId);

    const cases: Array<[Record<string, unknown>, string]> = [
      [{ text: "" }, "text"],
      [{ text: "a".repeat(1001) }, "text"],
      [{ text: "x", link_type: "risk", link_id: 1 }, "link_type"],
      [{ text: "x", link_type: "training", link_id: "1" }, "link_id"],
      [{ text: "x", link_type: "training", link_id: foreignTraining }, "link_id"],
    ];
    for (const [body, field] of cases) {
      const res = await admin.post(base(policyId)).send(body);
      expect(res.status).toBe(400);
      expect(res.body.data.errors[0].field).toBe(field);
    }
    expect(await clauseCount(policyId)).toBe(0);

    expect((await admin.get("/api/v1/policies/abc/clauses")).status).toBe(400);
    expect((await admin.put(`${base(policyId)}/abc`).send({ text: "x" })).status).toBe(400);
    expect((await admin.put(`${base(policyId)}/999999`).send({ text: "x" })).status).toBe(404);
    expect((await admin.get(base(999999))).status).toBe(404);
  });

  it("treats the AI Gateway tables as unavailable when this database has none", async () => {
    const { admin } = await seedOrg();
    const policyId = await createPolicy(admin);
    const [{ reg }] = await sequelize.query<{ reg: string | null }>(
      `SELECT to_regclass('ai_gateway_guardrails') AS reg`,
      { type: QueryTypes.SELECT },
    );
    // Only meaningful where the gateway's migrations have not run.
    if (reg) return;

    const options = await admin.get("/api/v1/policies/clause-link-options");
    expect(options.status).toBe(200);
    const byType = Object.fromEntries(options.body.data.map((g: any) => [g.type, g]));
    expect(byType.ai_gateway_guardrail).toEqual({
      type: "ai_gateway_guardrail",
      available: false,
      options: [],
    });
    expect(byType.agent_control_key.available).toBe(false);
    expect(byType.training.available).toBe(true);

    const res = await admin
      .post(base(policyId))
      .send({ text: "PII is masked.", link_type: "ai_gateway_guardrail", link_id: 1 });
    expect(res.status).toBe(400);
    expect(res.body.data.errors[0].field).toBe("link_id");

    // A clause stored with a gateway link (written before the tables went
    // away) still lists, as written only.
    const [org] = await sequelize.query<{ organization_id: number }>(
      `SELECT organization_id FROM policy_manager WHERE id = :policyId`,
      { replacements: { policyId }, type: QueryTypes.SELECT },
    );
    await sequelize.query(
      `INSERT INTO policy_clauses (organization_id, policy_id, text, link_type, link_id)
       VALUES (:orgId, :policyId, 'PII is masked.', 'ai_gateway_guardrail', 1)`,
      { replacements: { orgId: org.organization_id, policyId } },
    );
    const list = await admin.get(base(policyId));
    expect(list.status).toBe(200);
    const stored = list.body.data.clauses[0];
    expect(stored.status.state).toBe("written_only");
    expect(stored.status.reason).toBe("unavailable");
    expect([stored.link_type, stored.link_id]).toEqual(["ai_gateway_guardrail", 1]);
    expect(list.body.data.linked).toBe(0);

    // Editing the text with the stored link kept succeeds and keeps the link.
    const edited = await admin
      .put(`${base(policyId)}/${stored.id}`)
      .send({ text: "PII is always masked.", link_type: "ai_gateway_guardrail", link_id: 1 });
    expect(edited.status).toBe(200);
    expect([edited.body.data.link_type, edited.body.data.link_id]).toEqual([
      "ai_gateway_guardrail",
      1,
    ]);
  });

  it("locks clauses while the policy waits for approval", async () => {
    const { adminId, admin } = await seedOrg();
    const policyId = await createPolicy(admin);
    const added = await admin.post(base(policyId)).send({ text: "Before submit." }).expect(201);

    const workflow = await admin.post("/api/approval-workflows").send({
      workflow_title: "Policy sign-off",
      entity_type: "policy",
      steps: [{ step_name: "Review", approver_ids: [adminId], requires_all_approvers: false }],
    });
    expect(workflow.status).toBe(201);
    const submitted = await admin.post(`/api/v1/policies/${policyId}/submit-for-approval`).send({});
    expect(submitted.status).toBe(201);

    const attempts = [
      await admin.post(base(policyId)).send({ text: "During review." }),
      await admin.put(`${base(policyId)}/${added.body.data.id}`).send({ text: "Changed." }),
      await admin.delete(`${base(policyId)}/${added.body.data.id}`),
    ];
    for (const res of attempts) {
      expect(res.status).toBe(409);
      expect(res.body.data).toBe(
        "This policy is waiting for approval. Withdraw the request to change its clauses.",
      );
    }
    expect((await admin.get(base(policyId))).body.data.clauses.map((c: any) => c.text)).toEqual([
      "Before submit.",
    ]);

    // Withdrawing the request lifts the lock.
    const withdrawn = await admin.post(
      `/api/approval-requests/${submitted.body.data.request_id}/withdraw`,
    );
    expect(withdrawn.status).toBe(200);
    expect((await admin.post(base(policyId)).send({ text: "After withdraw." })).status).toBe(201);
  });

  it("lets any member read clauses but only policy editors change them", async () => {
    const { admin, auditor } = await seedOrg();
    const policyId = await createPolicy(admin);
    const added = await admin.post(base(policyId)).send({ text: "Readable." }).expect(201);

    expect((await auditor.get(base(policyId))).status).toBe(200);
    expect((await auditor.get("/api/v1/policies/clause-counts")).status).toBe(200);
    expect((await auditor.post(base(policyId)).send({ text: "x" })).status).toBe(403);
    expect(
      (await auditor.put(`${base(policyId)}/${added.body.data.id}`).send({ text: "x" })).status,
    ).toBe(403);
    expect((await auditor.delete(`${base(policyId)}/${added.body.data.id}`)).status).toBe(403);
    expect((await auditor.get("/api/v1/policies/clause-link-options")).status).toBe(403);
  });

  it("counts clauses per policy and deletes them with the policy", async () => {
    const { orgId, admin } = await seedOrg();
    const withClauses = await createPolicy(admin);
    const withoutClauses = await createPolicy(admin);
    const trainingId = await createTraining(orgId);
    await admin.post(base(withClauses)).send({ text: "One." }).expect(201);
    await admin
      .post(base(withClauses))
      .send({ text: "Two.", link_type: "training", link_id: trainingId })
      .expect(201);

    const counts = await admin.get("/api/v1/policies/clause-counts");
    expect(counts.status).toBe(200);
    expect(counts.body.data[withClauses]).toEqual({ total: 2, linked: 1 });
    expect(counts.body.data[withoutClauses]).toBeUndefined();

    await admin.delete(`/api/policies/${withClauses}`).expect(202);
    expect(await clauseCount(withClauses)).toBe(0);
  });
});
