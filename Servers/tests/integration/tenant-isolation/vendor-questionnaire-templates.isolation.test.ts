/**
 * vendor_questionnaire_templates (vendor assessments extension): a template of one
 * organization is never listed, read, changed, archived, copied or deleted from another,
 * and each organization gets its own copy of the system template. Both organizations have
 * the extension on, so a denial here is the organization filter and not the extension gate.
 *
 * The rest pins the rules of the routes: the gate, the permission, the system template and
 * the refusals.
 */
jest.setTimeout(60000);

import { QueryTypes } from "sequelize";
import { sequelize } from "../../../database/db";
import { cleanupDatabase } from "../helpers";
import { enableExtension } from "../jira-incidents/fixtures";
import { createTestVendor } from "../../factories";
import { createTestApp, testRequest } from "../setup";
import {
  assertCreateStampsCallerOrg,
  assertCrossTenantDenial,
  buildTenantContext,
  seedTwoTenantContexts,
} from "./tenantIsolation.harness";
import type { TenantContext } from "./tenantIsolation.harness";

const BASE = "/api/v1/vendor-questionnaire-templates";
const TABLE = "vendor_questionnaire_templates";
const KEY = "vendor-assessments";

const SCHEMA = {
  sections: [{ id: "s1", title: "Company" }],
  fields: [
    {
      id: "q1",
      type: "select",
      label: "Do you hold a certification?",
      sectionId: "s1",
      validation: { required: true },
      options: [
        { value: "yes", label: "Yes" },
        {
          value: "no",
          label: "No",
          risk: {
            description: "No certification",
            impact: "No assurance",
            actionPlan: "Ask for a report",
            likelihood: "Likely",
            severity: "Major",
          },
        },
      ],
      evidence: "required",
      evidenceRequiredFor: ["yes"],
    },
  ],
};

const seedTemplate = async (ctx: TenantContext, name = "Security review"): Promise<number> => {
  const rows = await sequelize.query<{ id: number }>(
    `INSERT INTO vendor_questionnaire_templates (organization_id, name, schema, created_by)
     VALUES (:orgId, :name, CAST(:schema AS JSONB), :userId) RETURNING id`,
    {
      replacements: {
        orgId: ctx.orgId,
        userId: ctx.userId,
        name,
        schema: JSON.stringify({ version: "1", ...SCHEMA }),
      },
      type: QueryTypes.SELECT,
    },
  );
  return rows[0].id;
};

/** An assessment row that references the template, as a sent questionnaire would. */
const seedAssessment = async (ctx: TenantContext, templateId: number): Promise<void> => {
  const vendorId = await createTestVendor(ctx.orgId, { vendor_name: "Acme Corp" });
  await sequelize.query(
    `INSERT INTO vendor_assessments
       (organization_id, vendor_id, template_id, template_name, contact_ref)
     VALUES (:orgId, :vendorId, :templateId, 'Security review', gen_random_uuid())`,
    { replacements: { orgId: ctx.orgId, vendorId, templateId } },
  );
};

const templatesOf = (orgId: number) =>
  sequelize.query<{ id: number; name: string; is_system: boolean }>(
    `SELECT id, name, is_system FROM vendor_questionnaire_templates
      WHERE organization_id = :orgId ORDER BY id`,
    { replacements: { orgId }, type: QueryTypes.SELECT },
  );

describe("vendor_questionnaire_templates tenant isolation", () => {
  let owner: TenantContext;
  let attacker: TenantContext;

  beforeEach(async () => {
    ({ owner, attacker } = await seedTwoTenantContexts(1));
    await enableExtension(owner.orgId, owner.userId, KEY);
    await enableExtension(attacker.orgId, attacker.userId, KEY);
  });

  afterEach(async () => {
    await cleanupDatabase();
  });

  it("denies read, update and delete of another organization's template", async () => {
    await assertCrossTenantDenial({
      owner,
      attacker,
      seedResource: (ctx) => seedTemplate(ctx),
      routes: {
        list: BASE,
        create: BASE,
        get: (id) => `${BASE}/${id}`,
        update: (id) => `${BASE}/${id}`,
        delete: (id) => `${BASE}/${id}`,
      },
      updateVerb: "PATCH",
      updatePayload: { name: "Renamed by isolation test" },
      createPayload: {},
      dbTable: TABLE,
    });
  });

  it("denies archiving and copying another organization's template", async () => {
    const id = await seedTemplate(owner);

    expect((await attacker.request.post(`${BASE}/${id}/archive`)).status).toBe(404);
    expect((await attacker.request.post(`${BASE}/${id}/duplicate`)).status).toBe(404);
    expect(await templatesOf(attacker.orgId)).toEqual([]);
    const [row] = await sequelize.query<{ archived_at: Date | null }>(
      `SELECT archived_at FROM vendor_questionnaire_templates WHERE id = :id`,
      { replacements: { id }, type: QueryTypes.SELECT },
    );
    expect(row.archived_at).toBeNull();

    // Positive controls: the owner can do both.
    expect((await owner.request.post(`${BASE}/${id}/duplicate`)).status).toBe(201);
    expect((await owner.request.post(`${BASE}/${id}/archive`)).status).toBe(200);
  });

  it("lists only the caller's templates, with its own copy of the system template", async () => {
    await seedTemplate(owner, "Owner only");

    const ownerList = await owner.request.get(BASE);
    const attackerList = await attacker.request.get(BASE);
    expect(ownerList.status).toBe(200);
    expect(attackerList.status).toBe(200);

    expect(ownerList.body.data.map((t: any) => t.name).sort()).toEqual([
      "AI vendor due diligence",
      "Owner only",
    ]);
    expect(attackerList.body.data.map((t: any) => t.name)).toEqual(["AI vendor due diligence"]);

    const ownerIds = new Set(ownerList.body.data.map((t: any) => t.id));
    expect(attackerList.body.data.some((t: any) => ownerIds.has(t.id))).toBe(false);
    expect((await templatesOf(attacker.orgId)).map((t) => t.is_system)).toEqual([true]);
  });

  it("stamps a created template with the caller's organization", async () => {
    const id = await assertCreateStampsCallerOrg(
      owner,
      attacker.orgId,
      { create: BASE },
      (foreignOrgId) => ({ name: "Cross-tenant template", organization_id: foreignOrgId }),
      TABLE,
    );
    expect((await attacker.request.get(`${BASE}/${id}`)).status).toBe(404);
  });

  it("allows the same template name in two organizations", async () => {
    expect((await owner.request.post(BASE).send({ name: "Shared name" })).status).toBe(201);
    expect((await attacker.request.post(BASE).send({ name: "Shared name" })).status).toBe(201);
    expect((await owner.request.post(BASE).send({ name: "Shared name" })).status).toBe(409);
  });
});

describe("vendor questionnaire template routes", () => {
  let admin: TenantContext;

  beforeEach(async () => {
    admin = await buildTenantContext(1);
    await enableExtension(admin.orgId, admin.userId, KEY);
  });

  afterEach(async () => {
    await cleanupDatabase();
  });

  it("answers 403 while the extension is off", async () => {
    await sequelize.query(
      `UPDATE extension_enablements SET enabled = FALSE WHERE organization_id = :orgId`,
      { replacements: { orgId: admin.orgId } },
    );
    expect((await admin.request.get(BASE)).status).toBe(403);
    expect((await admin.request.post(BASE).send({ name: "Off" })).status).toBe(403);
    expect(await templatesOf(admin.orgId)).toEqual([]);
  });

  it("copies the system template once, with its 23 questions", async () => {
    const [first, second] = await Promise.all([admin.request.get(BASE), admin.request.get(BASE)]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    await admin.request.get(BASE);

    const rows = await templatesOf(admin.orgId);
    expect(rows).toHaveLength(1);
    expect(first.body.data[0] ?? second.body.data[0]).toMatchObject({
      name: "AI vendor due diligence",
      is_system: true,
      question_count: 23,
      assessment_count: 0,
    });

    const read = await admin.request.get(`${BASE}/${rows[0].id}`);
    expect(read.status).toBe(200);
    expect(read.body.data.schema.sections).toHaveLength(6);
    expect(read.body.data.schema.fields).toHaveLength(23);
    expect(read.body.data).not.toHaveProperty("organization_id");
  });

  it("keeps an edited or archived system template and never copies it again", async () => {
    await admin.request.get(BASE);
    const [{ id }] = await templatesOf(admin.orgId);

    expect((await admin.request.patch(`${BASE}/${id}`).send({ name: "Our own" })).status).toBe(200);
    expect((await admin.request.post(`${BASE}/${id}/archive`)).status).toBe(200);
    expect((await admin.request.delete(`${BASE}/${id}`)).status).toBe(409);

    expect((await admin.request.get(BASE)).body.data).toEqual([]);
    const all = await admin.request.get(`${BASE}?includeArchived=true`);
    expect(all.body.data.map((t: any) => t.name)).toEqual(["Our own"]);
    expect(all.body.data[0].archived_at).not.toBeNull();

    // Restoring brings it back to the default list.
    const restored = await admin.request.post(`${BASE}/${id}/archive`).send({ archived: false });
    expect(restored.body.data.archived_at).toBeNull();
    expect((await admin.request.get(BASE)).body.data).toHaveLength(1);
  });

  it("creates, edits and reads a template, storing only the known schema keys", async () => {
    const created = await admin.request.post(BASE).send({
      name: "  Security review  ",
      description: "For hosting vendors",
      schema: {
        ...SCHEMA,
        fields: [{ ...SCHEMA.fields[0], formula: "{a} * 2", entityFieldMapping: "project_title" }],
      },
    });
    expect(created.status).toBe(201);
    expect(created.body.data.name).toBe("Security review");
    const field = created.body.data.schema.fields[0];
    expect(field).not.toHaveProperty("formula");
    expect(field).not.toHaveProperty("entityFieldMapping");
    expect(field.options[1].risk.severity).toBe("Major");

    const id = created.body.data.id;
    const edited = await admin.request.patch(`${BASE}/${id}`).send({ schema: { fields: [] } });
    expect(edited.status).toBe(200);
    expect(edited.body.data.schema).toEqual({ version: "1", sections: [], fields: [] });
    expect(edited.body.data.name).toBe("Security review");
    expect(edited.body.data.description).toBe("For hosting vendors");
  });

  it("refuses bad input with 400 and lists what is wrong with a schema", async () => {
    expect((await admin.request.post(BASE).send({})).status).toBe(400);
    expect((await admin.request.post(BASE).send({ name: "x".repeat(256) })).status).toBe(400);
    expect((await admin.request.get(`${BASE}/abc`)).status).toBe(400);
    expect((await admin.request.get(`${BASE}/999999`)).status).toBe(404);

    const id = await seedTemplate(admin);
    expect((await admin.request.patch(`${BASE}/${id}`).send({})).status).toBe(400);
    expect(
      (await admin.request.post(`${BASE}/${id}/archive`).send({ archived: "no" })).status,
    ).toBe(400);

    const bad = await admin.request.post(BASE).send({
      name: "Bad schema",
      schema: { fields: [{ id: "q1", type: "calculated", label: "Sum" }] },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.data.errors).toEqual([
      'Question "q1" has a type that vendor questionnaires do not offer',
    ]);
    expect((await templatesOf(admin.orgId)).map((t) => t.name)).toEqual(["Security review"]);
  });

  it("names a copy so that it does not clash", async () => {
    const id = await seedTemplate(admin);
    const first = await admin.request.post(`${BASE}/${id}/duplicate`);
    const second = await admin.request.post(`${BASE}/${id}/duplicate`);
    expect(first.body.data.name).toBe("Copy of Security review");
    expect(second.body.data.name).toBe("Copy of Security review (2)");
    expect(first.body.data.is_system).toBe(false);
    expect(first.body.data.schema.fields).toHaveLength(1);
  });

  it("deletes an unused template and refuses one an assessment references", async () => {
    const unused = await seedTemplate(admin, "Unused");
    const used = await seedTemplate(admin, "Used");
    await seedAssessment(admin, used);

    expect((await admin.request.delete(`${BASE}/${unused}`)).status).toBe(200);

    const refused = await admin.request.delete(`${BASE}/${used}`);
    expect(refused.status).toBe(409);
    expect(refused.body.data.assessments).toBe(1);
    expect((await templatesOf(admin.orgId)).map((t) => t.name)).toEqual(["Used"]);

    const list = await admin.request.get(`${BASE}?includeArchived=true`);
    expect(list.body.data.find((t: any) => t.id === used).assessment_count).toBe(1);
  });

  it("lets every role read and only vendor editors write", async () => {
    const id = await seedTemplate(admin);
    const mockUser = (role: "Reviewer" | "Auditor" | "Editor") => ({
      userId: admin.userId,
      organizationId: admin.orgId,
      role,
    });

    for (const role of ["Reviewer", "Auditor"] as const) {
      const request = testRequest(
        await createTestApp({ bypassAuth: true, mockUser: mockUser(role) }),
      );
      expect((await request.get(BASE)).status).toBe(200);
      expect((await request.get(`${BASE}/${id}`)).status).toBe(200);
      expect((await request.post(BASE).send({ name: "No" })).status).toBe(403);
      expect((await request.patch(`${BASE}/${id}`).send({ name: "No" })).status).toBe(403);
      expect((await request.post(`${BASE}/${id}/archive`)).status).toBe(403);
      expect((await request.post(`${BASE}/${id}/duplicate`)).status).toBe(403);
      expect((await request.delete(`${BASE}/${id}`)).status).toBe(403);
    }

    const editor = testRequest(
      await createTestApp({ bypassAuth: true, mockUser: mockUser("Editor") }),
    );
    expect((await editor.post(BASE).send({ name: "By an editor" })).status).toBe(201);
  });
});
