jest.setTimeout(60000);

import { sequelize } from "../../database/db";
import { cleanupDatabase, seedFrameworks } from "./helpers";
import { createTestProject } from "../factories";
import { buildTenantContext, TenantContext } from "./tenant-isolation/tenantIsolation.harness";

const BASE = "/api/v1/organization-use-case-templates";
const PICKER = "/api/v1/use-case-templates/organization";

const risk = (name: string, extra: Record<string, unknown> = {}) => ({
  risk_name: name,
  risk_description: `${name} description`,
  risk_category: ["Cybersecurity risk"],
  likelihood: "Possible",
  severity: "Major",
  ai_lifecycle_phase: "Deployment & integration",
  impact: "Customers affected",
  ...extra,
});

const payload = (extra: Record<string, unknown> = {}) => ({
  name: "Credit scoring",
  description: "Scores applicants",
  goal: "Score loans",
  target_industry: "Finance",
  ai_risk_classification: "High risk",
  high_risk_roles: ["Deployer", "Provider"],
  framework_ids: [1],
  risks: [risk("Bias"), risk("Drift")],
  ...extra,
});

describe("Organization use case templates API", () => {
  let admin: TenantContext;

  beforeEach(async () => {
    await cleanupDatabase();
    await seedFrameworks();
    admin = await buildTenantContext(1);
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  it("Admin creates, reads, updates and deletes a template", async () => {
    const created = await admin.request.post(BASE).send(payload());
    expect(created.status).toBe(201);
    const id = created.body.data.id;
    expect(created.body.data.high_risk_roles).toEqual(["Provider", "Deployer"]);

    const read = await admin.request.get(`${BASE}/${id}`);
    expect(read.status).toBe(200);
    expect(read.body.data.frameworks).toEqual([{ id: 1, name: "EU AI Act" }]);
    expect(read.body.data.risks.map((r: any) => r.risk_name)).toEqual(["Bias", "Drift"]);
    expect(read.body.data.used_by_count).toBe(0);

    const list = await admin.request.get(BASE);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);

    const updated = await admin.request.put(`${BASE}/${id}`).send(
      payload({
        name: "Credit scoring v2",
        framework_ids: [],
        risks: [read.body.data.risks[1], risk("Privacy")].map((r: any) => ({
          ...r,
        })),
      }),
    );
    expect(updated.status).toBe(200);
    expect(updated.body.data.name).toBe("Credit scoring v2");
    expect(updated.body.data.frameworks).toEqual([]);

    const del = await admin.request.delete(`${BASE}/${id}`);
    expect(del.status).toBe(200);
    expect((await admin.request.get(`${BASE}/${id}`)).status).toBe(404);
    expect((await admin.request.delete(`${BASE}/${id}`)).status).toBe(404);
  });

  it("PUT keeps ids of risks sent with an id", async () => {
    const created = await admin.request.post(BASE).send(payload());
    const id = created.body.data.id;
    const [a, b] = created.body.data.risks;

    const updated = await admin.request.put(`${BASE}/${id}`).send(
      payload({
        risks: [{ ...a, risk_name: "Bias renamed" }, risk("New one")],
      }),
    );
    expect(updated.status).toBe(200);
    const risks = updated.body.data.risks;
    expect(risks).toHaveLength(2);
    expect(risks[0].id).toBe(a.id);
    expect(risks[0].risk_name).toBe("Bias renamed");
    expect(risks.map((r: any) => r.id)).not.toContain(b.id);
    expect(risks[1].risk_name).toBe("New one");
    expect(risks[1].id).not.toBe(a.id);
    expect(risks[1].id).not.toBe(b.id);
  });

  it("refuses a risk id that belongs to another template", async () => {
    const one = await admin.request.post(BASE).send(payload());
    const two = await admin.request.post(BASE).send(payload({ name: "Other" }));
    const foreign = one.body.data.risks[0];
    const res = await admin.request
      .put(`${BASE}/${two.body.data.id}`)
      .send(payload({ name: "Other", risks: [foreign] }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(
      `Risk ${foreign.id} does not belong to this template`,
    );
  });

  it("refuses an organizational framework", async () => {
    const res = await admin.request.post(BASE).send(payload({ framework_ids: [2] }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(
      "Framework 2 cannot be added to a use case template",
    );
  });

  it("refuses an unknown framework", async () => {
    const res = await admin.request.post(BASE).send(payload({ framework_ids: [9999] }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(
      "Framework 9999 cannot be added to a use case template",
    );
  });

  it("refuses a duplicate name ignoring case", async () => {
    await admin.request.post(BASE).send(payload());
    const res = await admin.request.post(BASE).send(payload({ name: "CREDIT SCORING" }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("A template with this name already exists.");
  });

  it("refuses more than 50 risks", async () => {
    const risks = Array.from({ length: 51 }, (_, i) => risk(`Risk ${i}`));
    const res = await admin.request.post(BASE).send(payload({ risks }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("A template holds at most 50 risks");
  });

  it("refuses a goal over 256 characters", async () => {
    const res = await admin.request.post(BASE).send(payload({ goal: "x".repeat(257) }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("goal must be at most 256 characters");
  });

  it("refuses a risk with an invalid likelihood", async () => {
    const res = await admin.request
      .post(BASE)
      .send(payload({ risks: [risk("Bad", { likelihood: "Sometimes" })] }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("risks[0].likelihood must be one of: ");
  });

  it("refuses a risk category the risk register does not have", async () => {
    const res = await admin.request
      .post(BASE)
      .send(payload({ risks: [risk("Bad", { risk_category: ["Security risk"] })] }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("risks[0].risk_category holds an unknown category");
  });

  it("sends validation messages in the request language", async () => {
    const long = await admin.request
      .post(BASE)
      .set("Accept-Language", "de")
      .send(payload({ name: "x".repeat(129) }));
    expect(long.status).toBe(400);
    expect(JSON.stringify(long.body)).toContain("name darf höchstens 128 Zeichen lang sein");

    const unknown = await admin.request
      .post(BASE)
      .set("Accept-Language", "fr")
      .send(payload({ framework_ids: [9999] }));
    expect(unknown.status).toBe(400);
    expect(JSON.stringify(unknown.body)).toContain(
      "Le référentiel 9999 ne peut pas être ajouté à un modèle de cas d'usage",
    );

    const english = await admin.request.post(BASE).send(payload({ name: "x".repeat(129) }));
    expect(JSON.stringify(english.body)).toContain("name must be at most 128 characters");
  });

  it("refuses a missing name, an invalid classification and an invalid role", async () => {
    expect((await admin.request.post(BASE).send(payload({ name: "  " }))).status).toBe(400);
    expect(
      (await admin.request.post(BASE).send(payload({ ai_risk_classification: "Scary" }))).status,
    ).toBe(400);
    expect(
      (await admin.request.post(BASE).send(payload({ high_risk_roles: ["Boss"] }))).status,
    ).toBe(400);
  });

  it("accepts a template with no frameworks and no risks, and empty strings as null", async () => {
    const res = await admin.request
      .post(BASE)
      .send({ name: "Empty", goal: "", ai_risk_classification: "" });
    expect(res.status).toBe(201);
    expect(res.body.data.goal).toBeNull();
    expect(res.body.data.ai_risk_classification).toBeNull();
    expect(res.body.data.frameworks).toEqual([]);
    expect(res.body.data.risks).toEqual([]);
  });

  it("Editor can list for the picker but cannot manage", async () => {
    await admin.request.post(BASE).send(payload());
    const editor = await buildTenantContext(3);
    expect((await editor.request.get(PICKER)).status).toBe(200);
    expect((await editor.request.post(BASE).send(payload())).status).toBe(403);
    expect((await editor.request.get(BASE)).status).toBe(403);
    const auditor = await buildTenantContext(4);
    expect((await auditor.request.get(PICKER)).status).toBe(403);
  });

  it("the picker returns the organization's templates", async () => {
    await admin.request.post(BASE).send(payload());
    const res = await admin.request.get(PICKER);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toBe("Credit scoring");
  });

  it("used_by_count counts linked use cases", async () => {
    const created = await admin.request.post(BASE).send(payload());
    const id = created.body.data.id;
    const projectId = await createTestProject(admin.orgId, admin.userId);
    await sequelize.query(`UPDATE projects SET use_case_template_id = :id WHERE id = :projectId`, {
      replacements: { id, projectId },
    });
    const read = await admin.request.get(`${BASE}/${id}`);
    expect(read.body.data.used_by_count).toBe(1);
    expect((await admin.request.get(BASE)).body.data[0].used_by_count).toBe(1);
  });
});
