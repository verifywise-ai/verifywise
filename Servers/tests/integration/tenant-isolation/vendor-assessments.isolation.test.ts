/**
 * vendor_assessments, vendor_assessment_responses and vendor_assessment_files (vendor
 * assessments extension), through the staff routes: an assessment of one organization is
 * never listed, read, edited, sent, cancelled or given a new invitation from another, and a
 * draft never takes another organization's vendor, template or AI app. Both organizations
 * have the extension on, so a denial here is the organization filter and not the gate.
 *
 * The rest pins the transitions against the real tables: what sending stores, the
 * conditional updates, the vendor delete refusal and the enable check. Only the email
 * provider is faked.
 */
const mockSendInvitation = jest.fn();
jest.mock("../../../services/vendorAssessments/email.service", () => ({
  ...jest.requireActual("../../../services/vendorAssessments/email.service"),
  sendInvitationEmail: (...args: unknown[]) => mockSendInvitation(...args),
}));

jest.setTimeout(60000);

import { QueryTypes } from "sequelize";
import { sequelize } from "../../../database/db";
import { cleanupDatabase } from "../helpers";
import { enableExtension } from "../jira-incidents/fixtures";
import { createTestVendor } from "../../factories";
import { createTestApp, testRequest } from "../setup";
import { hashInvitationToken } from "../../../services/vendorAssessments/invitation.service";
import { VendorEmailNotSentError } from "../../../services/vendorAssessments/email.service";
import { buildTenantContext, seedTwoTenantContexts } from "./tenantIsolation.harness";
import type { TenantContext } from "./tenantIsolation.harness";

const BASE = "/api/v1/vendor-assessments";
const KEY = "vendor-assessments";
const DUE = "2099-01-15";

const SCHEMA = {
  version: "1",
  sections: [],
  fields: [
    {
      id: "q1",
      type: "text",
      label: "Which product?",
      order: 0,
      validation: { required: true },
      evidence: "none",
    },
  ],
};

const one = async <T>(sql: string, replacements: Record<string, unknown>): Promise<T> =>
  (await sequelize.query<any>(sql, { replacements, type: QueryTypes.SELECT }))[0] as T;

const seedTemplate = async (ctx: TenantContext, schema: unknown = SCHEMA): Promise<number> =>
  (
    await one<{ id: number }>(
      `INSERT INTO vendor_questionnaire_templates (organization_id, name, schema)
       VALUES (:orgId, 'Security review', CAST(:schema AS JSONB)) RETURNING id`,
      { orgId: ctx.orgId, schema: JSON.stringify(schema) },
    )
  ).id;

const seedAiApp = async (
  ctx: TenantContext,
  vendorId: number | null,
  name = "Chat assistant",
): Promise<number> =>
  (
    await one<{ id: number }>(
      `INSERT INTO ai_apps (organization_id, name, vendor_id) VALUES (:orgId, :name, :vendorId)
       RETURNING id`,
      { orgId: ctx.orgId, vendorId, name },
    )
  ).id;

interface Seeded {
  vendorId: number;
  templateId: number;
  assessmentId: number;
}

/** A vendor, a template and a draft made through the API by `ctx`. */
const seedDraft = async (ctx: TenantContext): Promise<Seeded> => {
  const vendorId = await createTestVendor(ctx.orgId, { vendor_name: "Acme Corp" });
  const templateId = await seedTemplate(ctx);
  const res = await ctx.request.post(BASE).send({
    vendor_id: vendorId,
    template_id: templateId,
    contact_name: "Jo Doe",
    contact_email: "jo@acme.test",
    due_date: DUE,
  });
  expect(res.status).toBe(201);
  return { vendorId, templateId, assessmentId: res.body.data.id };
};

const rowOf = (id: number) =>
  one<Record<string, any>>(`SELECT * FROM vendor_assessments WHERE id = :id`, { id });

const roundsOf = (id: number) =>
  sequelize.query<Record<string, any>>(
    `SELECT round, status, answers FROM vendor_assessment_responses WHERE assessment_id = :id ORDER BY round`,
    { replacements: { id }, type: QueryTypes.SELECT },
  );

beforeEach(() => {
  mockSendInvitation.mockReset();
  mockSendInvitation.mockResolvedValue(undefined);
});

afterEach(async () => {
  await cleanupDatabase();
});

describe("vendor assessments tenant isolation", () => {
  let owner: TenantContext;
  let attacker: TenantContext;

  beforeEach(async () => {
    ({ owner, attacker } = await seedTwoTenantContexts(1));
    await enableExtension(owner.orgId, owner.userId, KEY);
    await enableExtension(attacker.orgId, attacker.userId, KEY);
  });

  it("never lists or reads another organization's assessment", async () => {
    const { assessmentId } = await seedDraft(owner);

    const attackerList = await attacker.request.get(BASE);
    expect(attackerList.status).toBe(200);
    expect(attackerList.body.data).toEqual([]);
    expect((await attacker.request.get(`${BASE}/${assessmentId}`)).status).toBe(404);

    // Positive controls.
    const ownerList = await owner.request.get(BASE);
    expect(ownerList.body.data.map((a: any) => a.id)).toEqual([assessmentId]);
    expect((await owner.request.get(`${BASE}/${assessmentId}`)).status).toBe(200);
  });

  it("denies every write on another organization's assessment and leaves it unchanged", async () => {
    const { assessmentId } = await seedDraft(owner);
    const before = await rowOf(assessmentId);

    const attempts = [
      attacker.request.patch(`${BASE}/${assessmentId}`).send({ contact_name: "Mallory" }),
      attacker.request.post(`${BASE}/${assessmentId}/send`),
      attacker.request.post(`${BASE}/${assessmentId}/invitation/resend`),
      attacker.request.post(`${BASE}/${assessmentId}/invitation/revoke`),
      attacker.request.post(`${BASE}/${assessmentId}/cancel`),
    ];
    for (const attempt of attempts) expect((await attempt).status).toBe(404);
    expect(await rowOf(assessmentId)).toEqual(before);
    expect(mockSendInvitation).not.toHaveBeenCalled();

    // Positive controls: the owner can do each of them.
    expect(
      (await owner.request.patch(`${BASE}/${assessmentId}`).send({ contact_name: "Sam" })).status,
    ).toBe(200);
    expect((await owner.request.post(`${BASE}/${assessmentId}/send`)).status).toBe(200);
    expect((await owner.request.post(`${BASE}/${assessmentId}/invitation/resend`)).status).toBe(
      200,
    );
    expect((await owner.request.post(`${BASE}/${assessmentId}/invitation/revoke`)).status).toBe(
      200,
    );
    expect((await owner.request.post(`${BASE}/${assessmentId}/cancel`)).status).toBe(200);
  });

  it("refuses a draft that names another organization's vendor, template or AI app", async () => {
    const theirs = await seedDraft(owner);
    const theirApp = await seedAiApp(owner, theirs.vendorId);
    const vendorId = await createTestVendor(attacker.orgId, { vendor_name: "Own vendor" });
    const templateId = await seedTemplate(attacker);
    const body = {
      vendor_id: vendorId,
      template_id: templateId,
      contact_name: "Jo Doe",
      contact_email: "jo@acme.test",
      due_date: DUE,
    };

    for (const change of [
      { vendor_id: theirs.vendorId },
      { template_id: theirs.templateId },
      { ai_app_id: theirApp },
    ]) {
      expect((await attacker.request.post(BASE).send({ ...body, ...change })).status).toBe(400);
    }
    const count = await one<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM vendor_assessments WHERE organization_id = :orgId`,
      { orgId: attacker.orgId },
    );
    expect(count.count).toBe(0);

    // Positive control, with a foreign organization_id in the body that must be ignored.
    const created = await attacker.request
      .post(BASE)
      .send({ ...body, organization_id: owner.orgId });
    expect(created.status).toBe(201);
    expect((await rowOf(created.body.data.id)).organization_id).toBe(attacker.orgId);
  });

  it("keeps rounds and files inside their assessment's organization (composite keys)", async () => {
    const { assessmentId } = await seedDraft(owner);
    await expect(
      sequelize.query(
        `INSERT INTO vendor_assessment_responses (organization_id, assessment_id, round)
         VALUES (:orgId, :assessmentId, 1)`,
        { replacements: { orgId: attacker.orgId, assessmentId } },
      ),
    ).rejects.toThrow(/vendor_assessment_responses_assessment_fk/);
  });
});

describe("vendor assessment routes", () => {
  let admin: TenantContext;
  let seeded: Seeded;

  beforeEach(async () => {
    admin = await buildTenantContext(1);
    await enableExtension(admin.orgId, admin.userId, KEY);
    seeded = await seedDraft(admin);
  });

  it("saves a draft with the contact and the due date open, and sends it only once they are set", async () => {
    const res = await admin.request.post(BASE).send({
      vendor_id: seeded.vendorId,
      template_id: seeded.templateId,
      contact_name: null,
      contact_email: null,
      due_date: null,
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: "draft",
      contact_name: null,
      contact_email: null,
      due_date: null,
    });
    const path = `${BASE}/${res.body.data.id}`;
    expect((await admin.request.post(`${path}/send`)).status).toBe(400);
    const filled = await admin.request
      .patch(path)
      .send({ contact_name: "Jo Doe", contact_email: "jo@acme.test", due_date: DUE });
    expect(filled.status).toBe(200);
    expect((await admin.request.post(`${path}/send`)).status).toBe(200);
  });

  it("creates a draft that sends nothing and shows no token", async () => {
    const read = await admin.request.get(`${BASE}/${seeded.assessmentId}`);
    expect(read.status).toBe(200);
    expect(read.body.data).toMatchObject({
      status: "draft",
      vendor_name: "Acme Corp",
      template_name: "Security review",
      contact_email: "jo@acme.test",
      due_date: DUE,
      questions_snapshot: null,
      invitation: { state: "none", expires_at: null },
      rounds: [],
      files: [],
    });
    for (const key of ["organization_id", "token_hash", "code_hash", "has_token"]) {
      expect(read.body.data).not.toHaveProperty(key);
    }
    expect(mockSendInvitation).not.toHaveBeenCalled();
  });

  it("sends: stores the questions, a token hash and an empty round 1, and emails the link", async () => {
    const sent = await admin.request.post(`${BASE}/${seeded.assessmentId}/send`);
    expect(sent.status).toBe(200);
    expect(sent.body.data).toMatchObject({ status: "sent", invitation: { state: "active" } });
    expect(sent.body.data.questions_snapshot.fields).toHaveLength(1);

    expect(mockSendInvitation).toHaveBeenCalledTimes(1);
    const email = mockSendInvitation.mock.calls[0][0];
    expect(email).toMatchObject({ to: "jo@acme.test", vendorName: "Acme Corp", dueDate: DUE });
    const token = email.portalUrl.split("#")[1];

    const row = await rowOf(seeded.assessmentId);
    expect(row.token_hash).toBe(hashInvitationToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(JSON.stringify(sent.body)).not.toContain(token);
    const days = (new Date(row.token_expires_at).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    expect(await roundsOf(seeded.assessmentId)).toEqual([
      { round: 1, status: "draft", answers: {} },
    ]);
  });

  it("keeps the questions it sent when the template changes afterwards", async () => {
    await admin.request.post(`${BASE}/${seeded.assessmentId}/send`);
    await sequelize.query(
      `UPDATE vendor_questionnaire_templates SET schema = '{"version":"1","sections":[],"fields":[]}'
        WHERE id = :id`,
      { replacements: { id: seeded.templateId } },
    );
    const read = await admin.request.get(`${BASE}/${seeded.assessmentId}`);
    expect(read.body.data.questions_snapshot.fields.map((f: any) => f.id)).toEqual(["q1"]);
  });

  it("takes the send back when the invitation email cannot be sent", async () => {
    mockSendInvitation.mockRejectedValue(new VendorEmailNotSentError());
    const sent = await admin.request.post(`${BASE}/${seeded.assessmentId}/send`);
    expect(sent.status).toBe(502);

    const row = await rowOf(seeded.assessmentId);
    expect(row).toMatchObject({ status: "draft", token_hash: null, questions_snapshot: null });
    expect(await roundsOf(seeded.assessmentId)).toEqual([]);

    // It can be sent again once email works.
    mockSendInvitation.mockResolvedValue(undefined);
    expect((await admin.request.post(`${BASE}/${seeded.assessmentId}/send`)).status).toBe(200);
  });

  it("sends once when two sends race, and refuses edits afterwards", async () => {
    const results = await Promise.all([
      admin.request.post(`${BASE}/${seeded.assessmentId}/send`),
      admin.request.post(`${BASE}/${seeded.assessmentId}/send`),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(mockSendInvitation).toHaveBeenCalledTimes(1);
    expect(await roundsOf(seeded.assessmentId)).toHaveLength(1);

    const edit = await admin.request
      .patch(`${BASE}/${seeded.assessmentId}`)
      .send({ contact_name: "Sam" });
    expect(edit.status).toBe(409);
  });

  it("refuses to send an empty questionnaire or a past due date", async () => {
    await sequelize.query(
      `UPDATE vendor_assessments SET due_date = CURRENT_DATE - 3 WHERE id = :id`,
      { replacements: { id: seeded.assessmentId } },
    );
    expect((await admin.request.post(`${BASE}/${seeded.assessmentId}/send`)).status).toBe(400);

    await sequelize.query(
      `UPDATE vendor_assessments SET due_date = CURRENT_DATE + 30 WHERE id = :id;
       UPDATE vendor_questionnaire_templates SET schema = '{"version":"1","sections":[],"fields":[]}'`,
      { replacements: { id: seeded.assessmentId } },
    );
    expect((await admin.request.post(`${BASE}/${seeded.assessmentId}/send`)).status).toBe(400);
    expect((await rowOf(seeded.assessmentId)).status).toBe("draft");
    expect(mockSendInvitation).not.toHaveBeenCalled();
  });

  it("resends with a new token, revokes, and cancels", async () => {
    const path = `${BASE}/${seeded.assessmentId}`;
    // Nothing to resend or revoke on a draft.
    expect((await admin.request.post(`${path}/invitation/resend`)).status).toBe(409);
    expect((await admin.request.post(`${path}/invitation/revoke`)).status).toBe(409);

    await admin.request.post(`${path}/send`);
    const firstHash = (await rowOf(seeded.assessmentId)).token_hash;

    expect((await admin.request.post(`${path}/invitation/resend`)).status).toBe(200);
    const secondHash = (await rowOf(seeded.assessmentId)).token_hash;
    expect(secondHash).not.toBe(firstHash);
    expect(mockSendInvitation).toHaveBeenCalledTimes(2);

    const revoked = await admin.request.post(`${path}/invitation/revoke`);
    expect(revoked.body.data.invitation.state).toBe("revoked");
    expect((await admin.request.post(`${path}/invitation/revoke`)).status).toBe(409);

    // A resend after a revoke gives a working invitation again.
    const again = await admin.request.post(`${path}/invitation/resend`);
    expect(again.body.data.invitation.state).toBe("active");

    const cancelled = await admin.request.post(`${path}/cancel`);
    expect(cancelled.body.data).toMatchObject({
      status: "cancelled",
      invitation: { state: "revoked" },
    });
    for (const action of ["cancel", "send", "invitation/resend", "invitation/revoke"]) {
      expect((await admin.request.post(`${path}/${action}`)).status).toBe(409);
    }
  });

  it("filters the list by vendor, status and overdue", async () => {
    const otherVendor = await createTestVendor(admin.orgId, { vendor_name: "Other vendor" });
    const other = await admin.request.post(BASE).send({
      vendor_id: otherVendor,
      template_id: seeded.templateId,
      contact_name: "Al",
      contact_email: "al@other.test",
      due_date: DUE,
    });
    await admin.request.post(`${BASE}/${other.body.data.id}/send`);
    await sequelize.query(
      `UPDATE vendor_assessments SET due_date = CURRENT_DATE - 2 WHERE id = :id`,
      { replacements: { id: other.body.data.id } },
    );

    const ids = async (query: string) =>
      (await admin.request.get(`${BASE}${query}`)).body.data.map((a: any) => a.id).sort();
    expect(await ids("")).toEqual([seeded.assessmentId, other.body.data.id].sort());
    expect(await ids(`?vendorId=${otherVendor}`)).toEqual([other.body.data.id]);
    expect(await ids("?status=draft")).toEqual([seeded.assessmentId]);
    expect(await ids("?due=overdue")).toEqual([other.body.data.id]);
    expect((await admin.request.get(`${BASE}?status=done`)).status).toBe(400);

    const [listed] = (await admin.request.get(`${BASE}?status=sent`)).body.data;
    expect(listed).not.toHaveProperty("questions_snapshot");
    expect(listed.vendor_name).toBe("Other vendor");
  });

  it("takes an AI app of the vendor only", async () => {
    const own = await seedAiApp(admin, seeded.vendorId);
    const unrelated = await seedAiApp(admin, null, "Unrelated app");
    const path = `${BASE}/${seeded.assessmentId}`;
    expect((await admin.request.patch(path).send({ ai_app_id: unrelated })).status).toBe(400);
    const ok = await admin.request.patch(path).send({ ai_app_id: own });
    expect(ok.body.data).toMatchObject({ ai_app_id: own, ai_app_name: "Chat assistant" });
    expect((await admin.request.patch(path).send({ ai_app_id: null })).body.data.ai_app_id).toBe(
      null,
    );
  });

  it("refuses to delete a vendor that has assessments, and keeps both", async () => {
    const res = await admin.request.delete(`/api/vendors/${seeded.vendorId}`);
    expect(res.status).toBe(409);
    expect(await rowOf(seeded.assessmentId)).toBeDefined();
    const vendor = await one<{ id: number }>(`SELECT id FROM vendors WHERE id = :id`, {
      id: seeded.vendorId,
    });
    expect(vendor.id).toBe(seeded.vendorId);

    // A vendor without assessments is deleted as before.
    const free = await createTestVendor(admin.orgId, { vendor_name: "No assessments" });
    expect((await admin.request.delete(`/api/vendors/${free}`)).status).toBe(202);
  });

  it("lets a vendor and its assessments go in one statement, as an organization delete does", async () => {
    // vendor_assessments.vendor_id has no ON DELETE action: the check runs at the end of the
    // statement, when the assessment is gone too. RESTRICT would refuse this, and with it the
    // cascade of an organization delete.
    await admin.request.post(`${BASE}/${seeded.assessmentId}/send`);
    await sequelize.query(
      `WITH gone AS (DELETE FROM vendor_assessments WHERE id = :assessmentId)
       DELETE FROM vendors WHERE id = :vendorId`,
      { replacements: { assessmentId: seeded.assessmentId, vendorId: seeded.vendorId } },
    );
    expect(await rowOf(seeded.assessmentId)).toBeUndefined();
    expect(await roundsOf(seeded.assessmentId)).toEqual([]);
  });

  it("lets every role read and only vendor editors write, and answers 403 when off", async () => {
    const path = `${BASE}/${seeded.assessmentId}`;
    const as = async (role: string) =>
      testRequest(
        await createTestApp({
          bypassAuth: true,
          mockUser: { userId: admin.userId, organizationId: admin.orgId, role },
        }),
      );

    for (const role of ["Reviewer", "Auditor"]) {
      const request = await as(role);
      expect((await request.get(BASE)).status).toBe(200);
      expect((await request.get(path)).status).toBe(200);
      expect((await request.post(BASE).send({})).status).toBe(403);
      expect((await request.patch(path).send({ contact_name: "No" })).status).toBe(403);
      for (const action of ["send", "invitation/resend", "invitation/revoke", "cancel"]) {
        expect((await request.post(`${path}/${action}`)).status).toBe(403);
      }
    }
    expect((await (await as("Editor")).post(`${path}/send`)).status).toBe(200);

    await sequelize.query(
      `UPDATE extension_enablements SET enabled = FALSE WHERE organization_id = :orgId`,
      { replacements: { orgId: admin.orgId } },
    );
    expect((await admin.request.get(BASE)).status).toBe(403);
    expect((await admin.request.post(`${path}/cancel`)).status).toBe(403);
  });
});

describe("enabling vendor assessments", () => {
  const KEYS = ["FRONTEND_URL", "EMAIL_ID", "EMAIL_PROVIDER", "RESEND_API_KEY"] as const;
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of KEYS) saved[key] = process.env[key];
  });
  afterEach(() => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it("answers 409 until the app address and email are set, then enables", async () => {
    const admin = await buildTenantContext(1);
    delete process.env.FRONTEND_URL;
    delete process.env.EMAIL_ID;

    const blocked = await admin.request.post(`/api/extensions/${KEY}/enable`).send({});
    expect(blocked.status).toBe(409);
    expect(blocked.body.data).toMatchObject({
      code: "enable_blocked",
      missing: ["app_address", "email"],
    });
    expect((await admin.request.get("/api/v1/vendor-questionnaire-templates")).status).toBe(403);

    process.env.FRONTEND_URL = "https://app.example.com";
    const halfway = await admin.request.post(`/api/extensions/${KEY}/enable`).send({});
    expect(halfway.body.data.missing).toEqual(["email"]);

    process.env.EMAIL_ID = "noreply@example.com";
    process.env.EMAIL_PROVIDER = "resend";
    process.env.RESEND_API_KEY = "re_test_key";
    expect((await admin.request.post(`/api/extensions/${KEY}/enable`).send({})).status).toBe(200);
    expect((await admin.request.get("/api/v1/vendor-questionnaire-templates")).status).toBe(200);

    // Other extensions are not held to these settings.
    delete process.env.FRONTEND_URL;
    expect((await admin.request.post(`/api/extensions/risk-import/enable`).send({})).status).toBe(
      200,
    );
  });
});
