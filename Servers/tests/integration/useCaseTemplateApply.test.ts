jest.setTimeout(180000);

jest.mock("../../services/notificationService", () => ({
  notificationService: { sendEmailWithTemplate: jest.fn().mockResolvedValue(undefined) },
}));

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestUser, seedFrameworks } from "./helpers";
import { buildTenantContext, TenantContext } from "./tenant-isolation/tenantIsolation.harness";
import { createTestApp, testRequest } from "./setup";
import { sendInAppNotification } from "../../services/inAppNotification.service";
import * as useCaseFramework from "../../services/useCaseFramework.service";
import { createTestProject } from "../factories";

// tests/integration/setup.ts mocks the in-app notification service.
const sendInApp = sendInAppNotification as unknown as jest.Mock;

/**
 * A template's missing items and pushing them to the use cases linked to it:
 * what counts as missing, what apply adds, what it skips and why, and that a
 * double push never creates a risk twice.
 */

const TEMPLATES = "/api/v1/organization-use-case-templates";
const PROJECTS = "/api/v1/projects";
const EU = 1;

const templateRisk = (name: string, id?: number) => ({
  ...(id === undefined ? {} : { id }),
  risk_name: name,
  risk_description: `${name} description`,
  risk_category: ["Cybersecurity risk"],
  likelihood: "Possible",
  severity: "Major",
  ai_lifecycle_phase: "Deployment & integration",
  impact: "Customers affected",
});

async function select<T = any>(sql: string, replacements: Record<string, unknown>): Promise<T[]> {
  const [rows] = await sequelize.query(sql, { replacements });
  return rows as T[];
}

let counter = 0;

interface Template {
  id: number;
  name: string;
  /** Ids of Bias and Drift, the risks the template starts with. */
  riskIds: number[];
}

/** A template with no frameworks and two risks, Bias and Drift. */
async function createTemplate(ctx: TenantContext, name?: string): Promise<Template> {
  const templateName = name ?? `Refund agent ${(counter += 1)}`;
  const res = await ctx.request.post(TEMPLATES).send({
    name: templateName,
    framework_ids: [],
    risks: [templateRisk("Bias"), templateRisk("Drift")],
  });
  expect(res.status).toBe(201);
  return {
    id: res.body.data.id,
    name: templateName,
    riskIds: res.body.data.risks.map((r: any) => r.id),
  };
}

/** The template gains EU AI Act and a third risk, Privacy; returns Privacy's id. */
async function growTemplate(ctx: TenantContext, template: Template): Promise<number> {
  const res = await ctx.request.put(`${TEMPLATES}/${template.id}`).send({
    name: template.name,
    framework_ids: [EU],
    risks: [
      templateRisk("Bias", template.riskIds[0]),
      templateRisk("Drift", template.riskIds[1]),
      templateRisk("Privacy"),
    ],
  });
  expect(res.status).toBe(200);
  const privacy = res.body.data.risks.find((r: any) => r.risk_name === "Privacy");
  return privacy.id;
}

/** A use case created from the template (it gets the template's risks, no frameworks). */
async function createUseCase(
  ctx: TenantContext,
  templateId: number,
  extra: Record<string, unknown> = {},
): Promise<{ id: number; title: string }> {
  const title = `Refund bot ${(counter += 1)}`;
  const res = await ctx.request.post(PROJECTS).send({
    project_title: title,
    start_date: "2026-01-01T00:00:00.000Z",
    framework: [],
    owner: ctx.userId,
    use_case_template_id: templateId,
    ...extra,
  });
  expect(res.status).toBe(201);
  return { id: res.body.data.project.id, title };
}

async function linkedTemplateRisks(projectId: number) {
  return select<{ id: number; use_case_template_risk_id: number; is_deleted: boolean }>(
    `SELECT r.id, r.use_case_template_risk_id, r.is_deleted
       FROM risks r JOIN projects_risks pr ON pr.risk_id = r.id
      WHERE pr.project_id = :projectId AND r.use_case_template_risk_id IS NOT NULL
      ORDER BY r.id`,
    { projectId },
  );
}

async function attachedFrameworks(projectId: number): Promise<number[]> {
  const rows = await select<{ framework_id: number }>(
    `SELECT framework_id FROM projects_frameworks WHERE project_id = :projectId ORDER BY framework_id`,
    { projectId },
  );
  return rows.map((r) => Number(r.framework_id));
}

async function addApprovalRequest(
  orgId: number,
  projectId: number,
  status: "Pending" | "Approved" | "Rejected" | "Withdrawn",
  createdAt = "NOW()",
): Promise<void> {
  await sequelize.query(
    `INSERT INTO approval_requests (organization_id, request_name, entity_id, entity_type, status, created_at)
     VALUES (:orgId, 'Use case approval', :projectId, 'use_case', :status, ${createdAt})`,
    { replacements: { orgId, projectId, status } },
  );
}

const missing = (ctx: TenantContext, templateId: number) =>
  ctx.request.get(`${TEMPLATES}/${templateId}/missing`);

const apply = (ctx: TenantContext, templateId: number, items: unknown) =>
  ctx.request.post(`${TEMPLATES}/${templateId}/apply`).send({ items });

describe("a template's missing items and pushing them", () => {
  let admin: TenantContext;

  beforeEach(async () => {
    await cleanupDatabase();
    await seedFrameworks();
    admin = await buildTenantContext(1);
    sendInApp.mockClear();
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  it("lists frameworks and risks a template gained after the use case was created", async () => {
    const template = await createTemplate(admin);
    const useCase = await createUseCase(admin, template.id);
    // A use case of another template is never listed.
    const otherTemplate = await createTemplate(admin);
    await createUseCase(admin, otherTemplate.id);

    const before = await missing(admin, template.id);
    expect(before.status).toBe(200);
    expect(before.body.data).toEqual([]);

    const privacyId = await growTemplate(admin, template);
    const res = await missing(admin, template.id);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      project_id: useCase.id,
      project_title: useCase.title,
      framework_ids: [EU],
      template_risk_ids: [privacyId],
    });
    expect(typeof res.body.data[0].owner_name).toBe("string");
  });

  it("an archived template-made risk is not missing and is not re-added", async () => {
    const template = await createTemplate(admin);
    const useCase = await createUseCase(admin, template.id);
    const [bias, drift] = await linkedTemplateRisks(useCase.id);
    // The owner deletes (archives) the risk through the app's own route.
    const del = await admin.request.delete(`/api/projectRisks/${bias.id}`);
    expect(del.status).toBe(200);
    const [archived] = await select(`SELECT is_deleted FROM risks WHERE id = :id`, { id: bias.id });
    expect(archived.is_deleted).toBe(true);

    const res = await missing(admin, template.id);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);

    const pushed = await apply(admin, template.id, [
      {
        project_id: useCase.id,
        framework_ids: [],
        template_risk_ids: [bias.use_case_template_risk_id],
      },
    ]);
    expect(pushed.status).toBe(200);
    const after = await linkedTemplateRisks(useCase.id);
    expect(after.map((r) => r.id)).toEqual([bias.id, drift.id]);
    expect(
      after.filter((r) => r.use_case_template_risk_id === bias.use_case_template_risk_id),
    ).toHaveLength(1);
  });

  it("a template-made risk only unlinked from the use case still counts as missing", async () => {
    const template = await createTemplate(admin);
    const useCase = await createUseCase(admin, template.id);
    const [bias] = await linkedTemplateRisks(useCase.id);
    await sequelize.query(
      `DELETE FROM projects_risks WHERE risk_id = :id AND project_id = :projectId`,
      {
        replacements: { id: bias.id, projectId: useCase.id },
      },
    );

    const res = await missing(admin, template.id);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].template_risk_ids).toEqual([bias.use_case_template_risk_id]);
    expect(res.body.data[0].framework_ids).toEqual([]);

    // The push agrees with the list: it creates a new linked risk.
    const pushed = await apply(admin, template.id, [
      {
        project_id: useCase.id,
        framework_ids: [],
        template_risk_ids: [bias.use_case_template_risk_id],
      },
    ]);
    expect(pushed.status).toBe(200);
    const relinked = (await linkedTemplateRisks(useCase.id)).filter(
      (r) => r.use_case_template_risk_id === bias.use_case_template_risk_id,
    );
    expect(relinked).toHaveLength(1);
    expect(relinked[0].id).not.toBe(bias.id);
  });

  it("frameworks parked for approval are not missing", async () => {
    const template = await createTemplate(admin);
    const useCase = await createUseCase(admin, template.id);
    await sequelize.query(`UPDATE projects SET pending_frameworks = '[1]'::jsonb WHERE id = :id`, {
      replacements: { id: useCase.id },
    });
    const privacyId = await growTemplate(admin, template);

    const res = await missing(admin, template.id);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].framework_ids).toEqual([]);
    expect(res.body.data[0].template_risk_ids).toEqual([privacyId]);
  });

  it("retired use cases are left out", async () => {
    const template = await createTemplate(admin);
    const useCase = await createUseCase(admin, template.id);
    await sequelize.query(`UPDATE projects SET lifecycle_stage = 'retired' WHERE id = :id`, {
      replacements: { id: useCase.id },
    });
    await growTemplate(admin, template);

    expect((await missing(admin, template.id)).body.data).toEqual([]);
    const res = await apply(admin, template.id, [
      { project_id: useCase.id, framework_ids: [EU], template_risk_ids: [] },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.data.skipped).toEqual([
      expect.objectContaining({ project_id: useCase.id, reason: "retired" }),
    ]);
    expect(await attachedFrameworks(useCase.id)).toEqual([]);
  });

  it("use cases whose latest approval was rejected or withdrawn are left out; pending stays", async () => {
    const template = await createTemplate(admin);
    const rejected = await createUseCase(admin, template.id);
    const withdrawn = await createUseCase(admin, template.id);
    const pending = await createUseCase(admin, template.id);
    const reapproved = await createUseCase(admin, template.id);
    const privacyId = await growTemplate(admin, template);
    await addApprovalRequest(admin.orgId, rejected.id, "Approved", "NOW() - INTERVAL '2 days'");
    await addApprovalRequest(admin.orgId, rejected.id, "Rejected", "NOW() - INTERVAL '1 day'");
    await addApprovalRequest(admin.orgId, withdrawn.id, "Withdrawn");
    await addApprovalRequest(admin.orgId, pending.id, "Rejected", "NOW() - INTERVAL '2 days'");
    await addApprovalRequest(admin.orgId, pending.id, "Pending", "NOW() - INTERVAL '1 day'");
    // An approval after the rejection: the latest one counts, as in apply.
    await addApprovalRequest(admin.orgId, reapproved.id, "Rejected", "NOW() - INTERVAL '2 days'");
    await addApprovalRequest(admin.orgId, reapproved.id, "Approved", "NOW() - INTERVAL '1 day'");

    const res = await missing(admin, template.id);
    expect(res.status).toBe(200);
    const listed = res.body.data.map((row: any) => row.project_id);
    expect(listed).not.toContain(rejected.id);
    expect(listed).not.toContain(withdrawn.id);
    expect(listed).toEqual(expect.arrayContaining([pending.id, reapproved.id]));
    expect(listed).toHaveLength(2);
    const pendingRow = res.body.data.find((row: any) => row.project_id === pending.id);
    expect(pendingRow.template_risk_ids).toEqual([privacyId]);
  });

  it("apply adds the selected frameworks and risks and writes change history", async () => {
    const template = await createTemplate(admin, "Refund agent");
    const ownerId = await createTestUser(
      admin.orgId,
      3,
      `uct-apply-${Date.now()}@test.com`,
      "Pw123456!",
    );
    const useCase = await createUseCase(admin, template.id, { owner: ownerId });
    const privacyId = await growTemplate(admin, template);
    sendInApp.mockClear();

    const res = await apply(admin, template.id, [
      { project_id: useCase.id, framework_ids: [EU], template_risk_ids: [privacyId] },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ updated: 1, skipped: [] });

    expect(await attachedFrameworks(useCase.id)).toContain(EU);
    const risks = await linkedTemplateRisks(useCase.id);
    expect(risks.map((r) => r.use_case_template_risk_id)).toEqual([...template.riskIds, privacyId]);
    const [privacy] = await select(`SELECT risk_owner FROM risks WHERE id = :id`, {
      id: risks[2].id,
    });
    expect(privacy.risk_owner).toBe(ownerId);

    const history = await select(
      `SELECT field_name, old_value, new_value, changed_by_user_id
         FROM use_case_change_history
        WHERE use_case_id = :id AND field_name IN ('Framework', 'Risk')
        ORDER BY field_name`,
      { id: useCase.id },
    );
    expect(history).toEqual([
      {
        field_name: "Framework",
        old_value: null,
        new_value: "Added from template Refund agent: EU AI Act",
        changed_by_user_id: admin.userId,
      },
      {
        field_name: "Risk",
        old_value: null,
        new_value: "Added from template Refund agent: Privacy",
        changed_by_user_id: admin.userId,
      },
    ]);

    // One notification to the owner for both items.
    const notes = sendInApp.mock.calls
      .map((c) => c[1])
      .filter((n) => n.type === "use_case_template_items_added" && n.entity_id === useCase.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ user_id: ownerId, messageVars: { count: "2" } });

    expect((await missing(admin, template.id)).body.data).toEqual([]);
  });

  it("apply adds only the ticked items", async () => {
    const template = await createTemplate(admin);
    const useCase = await createUseCase(admin, template.id);
    const privacyId = await growTemplate(admin, template);

    const res = await apply(admin, template.id, [
      { project_id: useCase.id, framework_ids: [], template_risk_ids: [privacyId] },
    ]);
    expect(res.body.data).toEqual({ updated: 1, skipped: [] });
    expect(await attachedFrameworks(useCase.id)).toEqual([]);
    expect((await missing(admin, template.id)).body.data[0]).toMatchObject({
      framework_ids: [EU],
      template_risk_ids: [],
    });
  });

  it("apply skips frameworks while an approval is pending but adds the risks", async () => {
    const template = await createTemplate(admin);
    const useCase = await createUseCase(admin, template.id);
    const privacyId = await growTemplate(admin, template);
    await addApprovalRequest(admin.orgId, useCase.id, "Pending");

    const res = await apply(admin, template.id, [
      { project_id: useCase.id, framework_ids: [EU], template_risk_ids: [privacyId] },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      updated: 1,
      skipped: [
        {
          project_id: useCase.id,
          project_title: useCase.title,
          reason: "approval_pending",
          frameworks_only: true,
        },
      ],
    });
    expect(await attachedFrameworks(useCase.id)).toEqual([]);
    expect(
      (await linkedTemplateRisks(useCase.id)).map((r) => r.use_case_template_risk_id),
    ).toContain(privacyId);
  });

  it("apply skips a use case whose latest approval was rejected", async () => {
    const template = await createTemplate(admin);
    const rejected = await createUseCase(admin, template.id);
    const reapproved = await createUseCase(admin, template.id);
    const privacyId = await growTemplate(admin, template);
    await addApprovalRequest(admin.orgId, rejected.id, "Approved", "NOW() - INTERVAL '2 days'");
    await addApprovalRequest(admin.orgId, rejected.id, "Rejected", "NOW() - INTERVAL '1 day'");
    // An approval after the rejection: the latest one counts.
    await addApprovalRequest(admin.orgId, reapproved.id, "Rejected", "NOW() - INTERVAL '2 days'");
    await addApprovalRequest(admin.orgId, reapproved.id, "Approved", "NOW() - INTERVAL '1 day'");

    const items = [rejected, reapproved].map((u) => ({
      project_id: u.id,
      framework_ids: [EU],
      template_risk_ids: [privacyId],
    }));
    const res = await apply(admin, template.id, items);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      updated: 1,
      skipped: [
        {
          project_id: rejected.id,
          project_title: rejected.title,
          reason: "approval_rejected",
          frameworks_only: false,
        },
      ],
    });
    expect(await attachedFrameworks(rejected.id)).toEqual([]);
    expect(await linkedTemplateRisks(rejected.id)).toHaveLength(2);
    expect(await attachedFrameworks(reapproved.id)).toContain(EU);
    expect(await linkedTemplateRisks(reapproved.id)).toHaveLength(3);
  });

  it("apply skips a use case whose latest approval was withdrawn", async () => {
    const template = await createTemplate(admin);
    const useCase = await createUseCase(admin, template.id);
    const privacyId = await growTemplate(admin, template);
    await addApprovalRequest(admin.orgId, useCase.id, "Withdrawn");

    const res = await apply(admin, template.id, [
      { project_id: useCase.id, framework_ids: [EU], template_risk_ids: [privacyId] },
    ]);
    expect(res.body.data).toEqual({
      updated: 0,
      skipped: [
        {
          project_id: useCase.id,
          project_title: useCase.title,
          reason: "approval_withdrawn",
          frameworks_only: false,
        },
      ],
    });
    expect(await linkedTemplateRisks(useCase.id)).toHaveLength(2);
  });

  it("apply twice in parallel creates each risk once", async () => {
    const template = await createTemplate(admin);
    const useCase = await createUseCase(admin, template.id);
    const privacyId = await growTemplate(admin, template);
    const items = [{ project_id: useCase.id, framework_ids: [EU], template_risk_ids: [privacyId] }];

    const [first, second] = await Promise.all([
      apply(admin, template.id, items),
      apply(admin, template.id, items),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.body.data.updated + second.body.data.updated).toBe(1);
    expect(first.body.data.skipped).toEqual([]);
    expect(second.body.data.skipped).toEqual([]);

    const risks = await linkedTemplateRisks(useCase.id);
    expect(risks.map((r) => r.use_case_template_risk_id)).toEqual([...template.riskIds, privacyId]);
    expect((await attachedFrameworks(useCase.id)).filter((id) => id === EU)).toHaveLength(1);
  });

  it("apply ignores a template risk id deleted after the review", async () => {
    const template = await createTemplate(admin);
    const useCase = await createUseCase(admin, template.id);
    const privacyId = await growTemplate(admin, template);
    // The Admin reviewed; then Privacy is removed from the template.
    const edit = await admin.request.put(`${TEMPLATES}/${template.id}`).send({
      name: template.name,
      framework_ids: [EU],
      risks: [
        templateRisk("Bias", template.riskIds[0]),
        templateRisk("Drift", template.riskIds[1]),
      ],
    });
    expect(edit.status).toBe(200);

    const res = await apply(admin, template.id, [
      { project_id: useCase.id, framework_ids: [], template_risk_ids: [privacyId] },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ updated: 0, skipped: [] });
    expect(await linkedTemplateRisks(useCase.id)).toHaveLength(2);
  });

  it("apply skips a use case no longer linked", async () => {
    const template = await createTemplate(admin);
    const unlinked = await createUseCase(admin, template.id);
    const privacyId = await growTemplate(admin, template);
    await sequelize.query(`UPDATE projects SET use_case_template_id = NULL WHERE id = :id`, {
      replacements: { id: unlinked.id },
    });

    const res = await apply(admin, template.id, [
      { project_id: unlinked.id, framework_ids: [EU], template_risk_ids: [privacyId] },
      { project_id: 999999, framework_ids: [EU], template_risk_ids: [privacyId] },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      updated: 0,
      skipped: [
        {
          project_id: unlinked.id,
          project_title: unlinked.title,
          reason: "not_linked",
          frameworks_only: false,
        },
        { project_id: 999999, project_title: null, reason: "not_linked", frameworks_only: false },
      ],
    });
    expect(await linkedTemplateRisks(unlinked.id)).toHaveLength(2);
  });

  it("a use case of another organization is not linked", async () => {
    const template = await createTemplate(admin);
    const other = await buildTenantContext(1);
    const otherTemplate = await createTemplate(other);
    const foreign = await createUseCase(other, otherTemplate.id);

    const res = await apply(admin, template.id, [
      { project_id: foreign.id, framework_ids: [], template_risk_ids: template.riskIds },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.data.skipped).toEqual([
      { project_id: foreign.id, project_title: null, reason: "not_linked", frameworks_only: false },
    ]);
    expect(await linkedTemplateRisks(foreign.id)).toHaveLength(2);
  });

  it("a use case that throws mid-push is rolled back and reported; the others commit", async () => {
    const template = await createTemplate(admin);
    const broken = await createUseCase(admin, template.id);
    const fine = await createUseCase(admin, template.id);
    const privacyId = await growTemplate(admin, template);
    const actual = useCaseFramework.addFrameworkToUseCase;
    const spy = jest
      .spyOn(useCaseFramework, "addFrameworkToUseCase")
      .mockImplementation(async (params, tx) => {
        if (params.projectId === broken.id) throw new Error("boom");
        return actual(params, tx);
      });
    try {
      const res = await apply(
        admin,
        template.id,
        [broken, fine].map((u) => ({
          project_id: u.id,
          framework_ids: [EU],
          template_risk_ids: [privacyId],
        })),
      );
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        updated: 1,
        skipped: [
          {
            project_id: broken.id,
            project_title: broken.title,
            reason: "failed",
            frameworks_only: false,
          },
        ],
      });
    } finally {
      spy.mockRestore();
    }
    // The broken use case's risk (added before the throw) was rolled back.
    expect(await linkedTemplateRisks(broken.id)).toHaveLength(2);
    expect(await attachedFrameworks(broken.id)).toEqual([]);
    const history = await select(
      `SELECT 1 FROM use_case_change_history
        WHERE use_case_id = :id AND field_name IN ('Framework', 'Risk')`,
      { id: broken.id },
    );
    expect(history).toHaveLength(0);
    expect(await linkedTemplateRisks(fine.id)).toHaveLength(3);
    expect(await attachedFrameworks(fine.id)).toContain(EU);
  });

  it("a framework the add path refuses is reported; the risks still count", async () => {
    const template = await createTemplate(admin);
    const useCase = await createUseCase(admin, template.id);
    const privacyId = await growTemplate(admin, template);
    const spy = jest
      .spyOn(useCaseFramework, "addFrameworkToUseCase")
      .mockResolvedValue({ added: false, reason: "not_added" });
    try {
      const res = await apply(admin, template.id, [
        { project_id: useCase.id, framework_ids: [EU], template_risk_ids: [privacyId] },
      ]);
      expect(res.body.data).toEqual({
        updated: 1,
        skipped: [
          {
            project_id: useCase.id,
            project_title: useCase.title,
            reason: "failed",
            frameworks_only: true,
            framework_ids: [EU],
          },
        ],
      });
    } finally {
      spy.mockRestore();
    }
    expect(await linkedTemplateRisks(useCase.id)).toHaveLength(3);
    expect(await attachedFrameworks(useCase.id)).toEqual([]);
  });

  it("a framework refused next to one added is reported by id; the added one stays", async () => {
    const template = await createTemplate(admin);
    const useCase = await createUseCase(admin, template.id);
    await growTemplate(admin, template);
    // A second template framework, written directly: the API takes only use case frameworks.
    const SECOND = 2;
    await sequelize.query(
      `INSERT INTO use_case_template_frameworks (template_id, framework_id, organization_id)
       VALUES (:templateId, :frameworkId, :orgId)`,
      { replacements: { templateId: template.id, frameworkId: SECOND, orgId: admin.orgId } },
    );
    const realAdd = useCaseFramework.addFrameworkToUseCase;
    const spy = jest
      .spyOn(useCaseFramework, "addFrameworkToUseCase")
      .mockImplementation(async (params, tx) =>
        params.frameworkId === SECOND ? { added: false, reason: "not_added" } : realAdd(params, tx),
      );
    try {
      const res = await apply(admin, template.id, [
        { project_id: useCase.id, framework_ids: [EU, SECOND], template_risk_ids: [] },
      ]);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        updated: 1,
        skipped: [
          {
            project_id: useCase.id,
            project_title: useCase.title,
            reason: "failed",
            frameworks_only: true,
            framework_ids: [SECOND],
          },
        ],
      });
    } finally {
      spy.mockRestore();
    }
    const attached = await attachedFrameworks(useCase.id);
    expect(attached).toContain(EU);
    expect(attached).not.toContain(SECOND);
  });

  it("an organizational project sent to apply is not linked", async () => {
    const template = await createTemplate(admin);
    const projectId = await createTestProject(admin.orgId, admin.userId, {
      project_title: "Organization",
    });
    await sequelize.query(
      `UPDATE projects SET is_organizational = true, use_case_template_id = :templateId
        WHERE id = :projectId`,
      { replacements: { templateId: template.id, projectId } },
    );
    expect((await missing(admin, template.id)).body.data).toEqual([]);

    const res = await apply(admin, template.id, [
      { project_id: projectId, framework_ids: [], template_risk_ids: template.riskIds },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      updated: 0,
      skipped: [
        {
          project_id: projectId,
          project_title: "Organization",
          reason: "not_linked",
          frameworks_only: false,
        },
      ],
    });
    expect(await linkedTemplateRisks(projectId)).toHaveLength(0);
  });

  it("missing and apply answer 404 for another organization's template", async () => {
    const other = await buildTenantContext(1);
    const foreign = await createTemplate(other);
    expect((await missing(admin, foreign.id)).status).toBe(404);
    expect((await apply(admin, foreign.id, [])).status).toBe(404);
  });

  it("apply refuses a malformed body", async () => {
    const template = await createTemplate(admin);
    const bad = [
      undefined,
      "nope",
      [{ project_id: "x", framework_ids: [], template_risk_ids: [] }],
      [{ project_id: 1, framework_ids: [0], template_risk_ids: [] }],
      [{ project_id: 1, framework_ids: [], template_risk_ids: "1" }],
      Array.from({ length: 501 }, (_, i) => ({
        project_id: i + 1,
        framework_ids: [],
        template_risk_ids: [],
      })),
    ];
    for (const items of bad) {
      const res = await apply(admin, template.id, items);
      expect(res.status).toBe(400);
    }
  });

  it("the manual add-framework route still answers 403 on a pending approval and 200 otherwise", async () => {
    const template = await createTemplate(admin);
    const pending = await createUseCase(admin, template.id);
    const open = await createUseCase(admin, template.id);
    await addApprovalRequest(admin.orgId, pending.id, "Pending");

    const refused = await admin.request.post(
      `/api/frameworks/toProject?frameworkId=${EU}&projectId=${pending.id}`,
    );
    expect(refused.status).toBe(403);
    expect(await attachedFrameworks(pending.id)).toEqual([]);

    const added = await admin.request.post(
      `/api/frameworks/toProject?frameworkId=${EU}&projectId=${open.id}`,
    );
    expect(added.status).toBe(200);
    expect(await attachedFrameworks(open.id)).toContain(EU);

    const again = await admin.request.post(
      `/api/frameworks/toProject?frameworkId=${EU}&projectId=${open.id}`,
    );
    expect(again.status).toBe(404);
  });

  it("Editor gets 403 on missing and apply", async () => {
    const template = await createTemplate(admin);
    const editorId = await createTestUser(
      admin.orgId,
      3,
      `uct-editor-${Date.now()}@test.com`,
      "Pw123456!",
    );
    const editorApp = await createTestApp({
      bypassAuth: true,
      mockUser: { userId: editorId, organizationId: admin.orgId, role: "Editor" },
    });
    const editor = testRequest(editorApp);
    expect((await editor.get(`${TEMPLATES}/${template.id}/missing`)).status).toBe(403);
    expect(
      (await editor.post(`${TEMPLATES}/${template.id}/apply`).send({ items: [] })).status,
    ).toBe(403);
  });
});
