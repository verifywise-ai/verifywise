jest.setTimeout(120000);

jest.mock("../../services/notificationService", () => ({
  notificationService: { sendEmailWithTemplate: jest.fn().mockResolvedValue(undefined) },
}));

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestUser, seedFrameworks } from "./helpers";
import { buildTenantContext, TenantContext } from "./tenant-isolation/tenantIsolation.harness";
import { sendInAppNotification } from "../../services/inAppNotification.service";

// tests/integration/setup.ts mocks the in-app notification service.
const sendInApp = sendInAppNotification as unknown as jest.Mock;

/**
 * Creating a use case from an organization use case template: the template's
 * risks land in the register linked to the new use case, the use case keeps
 * the template link, the change history says so, and the owner gets one
 * notification instead of one per risk.
 */

const TEMPLATES = "/api/v1/organization-use-case-templates";
const PROJECTS = "/api/v1/projects";

const templateRisk = (name: string) => ({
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
async function userIn(orgId: number, roleId: number): Promise<number> {
  counter += 1;
  return createTestUser(orgId, roleId, `uct-${Date.now()}-${counter}@test.com`, "Pw123456!");
}

async function createTemplate(
  ctx: TenantContext,
  extra: Record<string, unknown> = {},
): Promise<{ id: number; name: string; riskIds: number[] }> {
  const res = await ctx.request.post(TEMPLATES).send({
    name: `Refund agent ${(counter += 1)}`,
    framework_ids: [1],
    risks: [templateRisk("Bias"), templateRisk("Drift")],
    ...extra,
  });
  expect(res.status).toBe(201);
  return {
    id: res.body.data.id,
    name: res.body.data.name,
    riskIds: res.body.data.risks.map((r: any) => r.id),
  };
}

const useCaseBody = (extra: Record<string, unknown> = {}) => ({
  project_title: `Refund bot ${(counter += 1)}`,
  start_date: "2026-01-01T00:00:00.000Z",
  framework: [],
  ...extra,
});

async function linkedRisks(projectId: number) {
  return select(
    `SELECT r.id, r.risk_name, r.risk_category, r.risk_owner, r.use_case_template_risk_id,
            r.mitigation_plan, r.likelihood, r.severity
       FROM risks r JOIN projects_risks pr ON pr.risk_id = r.id
      WHERE pr.project_id = :projectId
      ORDER BY r.use_case_template_risk_id`,
    { projectId },
  );
}

/** The in-app notifications of the template type sent about this use case. */
function templateNotifications(projectId: number): Record<string, any>[] {
  return sendInApp.mock.calls
    .map((call) => call[1] as Record<string, any>)
    .filter((n) => n.type === "use_case_template_items_added" && n.entity_id === projectId);
}

describe("creating a use case from an organization template", () => {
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

  it("creates the template's risks linked to the use case and stores the link", async () => {
    const template = await createTemplate(admin);
    const res = await admin.request
      .post(PROJECTS)
      .send(useCaseBody({ owner: admin.userId, use_case_template_id: template.id }));
    expect(res.status).toBe(201);
    const projectId = res.body.data.project.id;
    expect(res.body.data.project.use_case_template_id).toBe(template.id);
    // The client caches the created row as is; the Template column reads the name.
    expect(res.body.data.project.use_case_template_name).toBe(template.name);

    const [stored] = await select(
      `SELECT use_case_template_id FROM projects WHERE id = :projectId`,
      {
        projectId,
      },
    );
    expect(stored.use_case_template_id).toBe(template.id);

    const risks = await linkedRisks(projectId);
    expect(risks).toHaveLength(2);
    expect(risks.map((r) => r.use_case_template_risk_id)).toEqual(template.riskIds);
    expect(risks.map((r) => r.risk_name)).toEqual(["Bias", "Drift"]);
    for (const r of risks) {
      expect(r.risk_owner).toBe(admin.userId);
      expect(r.risk_category).toEqual(["Cybersecurity risk"]);
      expect(r.likelihood).toBe("Possible");
      expect(r.severity).toBe("Major");
      expect(r.mitigation_plan).toBeNull();
    }
  });

  it("the externally owned use case's risks are owned by the creator", async () => {
    const template = await createTemplate(admin);
    const res = await admin.request.post(PROJECTS).send(
      useCaseBody({
        external_owner_name: "Ada Lovelace",
        external_owner_email: "ada@example.com",
        use_case_template_id: template.id,
      }),
    );
    expect(res.status).toBe(201);
    const risks = await linkedRisks(res.body.data.project.id);
    expect(risks).toHaveLength(2);
    expect(risks.every((r) => r.risk_owner === admin.userId)).toBe(true);
    expect(templateNotifications(res.body.data.project.id)).toHaveLength(0);
  });

  it("refuses another organization's template", async () => {
    const other = await buildTenantContext(1);
    const foreign = await createTemplate(other);
    const body = useCaseBody({ owner: admin.userId, use_case_template_id: foreign.id });
    const res = await admin.request.post(PROJECTS).send(body);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("Use case template not found");

    const projects = await select(`SELECT id FROM projects WHERE project_title = :title`, {
      title: body.project_title,
    });
    expect(projects).toHaveLength(0);
    const risks = await select(
      `SELECT id FROM risks WHERE organization_id = :orgId AND use_case_template_risk_id IS NOT NULL`,
      { orgId: admin.orgId },
    );
    expect(risks).toHaveLength(0);
  });

  it("refuses an unknown template id", async () => {
    const res = await admin.request
      .post(PROJECTS)
      .send(useCaseBody({ owner: admin.userId, use_case_template_id: 999999 }));
    expect(res.status).toBe(400);
  });

  it("refuses a use_case_template_id that is not a positive integer", async () => {
    const res = await admin.request
      .post(PROJECTS)
      .send(useCaseBody({ owner: admin.userId, use_case_template_id: "abc" }));
    expect(res.status).toBe(400);
  });

  it("creates risks under an approval workflow", async () => {
    const [wf] = await select<{ id: number }>(
      `INSERT INTO approval_workflows (organization_id, workflow_title, entity_type, is_active)
       VALUES (:orgId, 'Review', 'use_case', true) RETURNING id`,
      { orgId: admin.orgId },
    );
    const [step] = await select<{ id: number }>(
      `INSERT INTO approval_workflow_steps
         (organization_id, workflow_id, step_number, step_name, requires_all_approvers)
       VALUES (:orgId, :workflowId, 1, 'Step 1', false) RETURNING id`,
      { orgId: admin.orgId, workflowId: wf.id },
    );
    await sequelize.query(
      `INSERT INTO approval_step_approvers (organization_id, workflow_step_id, approver_id)
       VALUES (:orgId, :stepId, :approverId)`,
      { replacements: { orgId: admin.orgId, stepId: step.id, approverId: admin.userId } },
    );

    const template = await createTemplate(admin);
    const res = await admin.request.post(PROJECTS).send(
      useCaseBody({
        owner: admin.userId,
        framework: [1],
        approval_workflow_id: wf.id,
        use_case_template_id: template.id,
      }),
    );
    expect(res.status).toBe(201);
    const projectId = res.body.data.project.id;
    expect(await linkedRisks(projectId)).toHaveLength(2);
    const [row] = await select(
      `SELECT pending_frameworks, use_case_template_id FROM projects WHERE id = :projectId`,
      { projectId },
    );
    expect(row.pending_frameworks).toEqual([1]);
    expect(row.use_case_template_id).toBe(template.id);
    const attached = await select(
      `SELECT 1 FROM projects_frameworks WHERE project_id = :projectId`,
      {
        projectId,
      },
    );
    expect(attached).toHaveLength(0);
  });

  it('records "Created from template" in the use case change history', async () => {
    const template = await createTemplate(admin, { name: "Refund agent" });
    const res = await admin.request
      .post(PROJECTS)
      .send(useCaseBody({ owner: admin.userId, use_case_template_id: template.id }));
    expect(res.status).toBe(201);
    const rows = await select(
      `SELECT action, field_name, old_value, new_value, changed_by_user_id
         FROM use_case_change_history
        WHERE use_case_id = :id AND field_name = 'Template'`,
      { id: res.body.data.project.id },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "updated",
      old_value: null,
      new_value: "Refund agent",
      changed_by_user_id: admin.userId,
    });
  });

  it("a template with no risks creates the link and no risks", async () => {
    const template = await createTemplate(admin, { framework_ids: [], risks: [] });
    const res = await admin.request
      .post(PROJECTS)
      .send(useCaseBody({ owner: admin.userId, use_case_template_id: template.id }));
    expect(res.status).toBe(201);
    expect(res.body.data.project.use_case_template_id).toBe(template.id);
    expect(await linkedRisks(res.body.data.project.id)).toHaveLength(0);
  });

  it("notifies the owner once when the creator is not the owner, and not at all when they are", async () => {
    const template = await createTemplate(admin, { name: "Refund agent" });
    const ownerId = await userIn(admin.orgId, 3);

    const forOther = await admin.request
      .post(PROJECTS)
      .send(useCaseBody({ owner: ownerId, use_case_template_id: template.id }));
    expect(forOther.status).toBe(201);
    const otherId = forOther.body.data.project.id;
    const notes = templateNotifications(otherId);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      user_id: ownerId,
      entity_type: "use_case",
      titleKey: "Items added from a use case template",
      messageKey: 'The "{template}" template added {count} items to "{useCase}".',
      messageVars: {
        template: "Refund agent",
        count: "2",
        useCase: forOther.body.data.project.project_title,
      },
    });
    // In-app only: no email.
    const call = sendInApp.mock.calls.find((c) => c[1] === notes[0]);
    expect(call![2]).toBe(false);

    // The per-risk owner assignment notice is not sent for template risks.
    const riskIds = (await linkedRisks(otherId)).map((r) => r.id);
    expect(riskIds).toHaveLength(2);
    const riskInApp = sendInApp.mock.calls.filter(
      (c) => c[1].entity_type === "risk" && riskIds.includes(c[1].entity_id),
    );
    expect(riskInApp).toHaveLength(0);

    const forSelf = await admin.request
      .post(PROJECTS)
      .send(useCaseBody({ owner: admin.userId, use_case_template_id: template.id }));
    expect(forSelf.status).toBe(201);
    expect(templateNotifications(forSelf.body.data.project.id)).toHaveLength(0);
  });

  it("organization-wide projects ignore use_case_template_id", async () => {
    const template = await createTemplate(admin);
    const res = await admin.request.post(PROJECTS).send(
      useCaseBody({
        owner: admin.userId,
        is_organizational: true,
        use_case_template_id: template.id,
      }),
    );
    expect(res.status).toBe(201);
    const projectId = res.body.data.project.id;
    const [row] = await select(`SELECT use_case_template_id FROM projects WHERE id = :projectId`, {
      projectId,
    });
    expect(row.use_case_template_id).toBeNull();
    expect(await linkedRisks(projectId)).toHaveLength(0);
  });

  it('treats is_organizational "false" as a use case and applies the template', async () => {
    const template = await createTemplate(admin);
    const res = await admin.request.post(PROJECTS).send(
      useCaseBody({
        owner: admin.userId,
        is_organizational: "false",
        use_case_template_id: template.id,
      }),
    );
    expect(res.status).toBe(201);
    const projectId = res.body.data.project.id;
    const [row] = await select(
      `SELECT is_organizational, use_case_template_id FROM projects WHERE id = :projectId`,
      { projectId },
    );
    expect(row).toEqual({ is_organizational: false, use_case_template_id: template.id });
    expect(await linkedRisks(projectId)).toHaveLength(2);
  });

  it("the legacy create endpoint ignores use_case_template_id", async () => {
    const template = await createTemplate(admin);
    const res = await admin.request
      .post("/api/projects")
      .send(useCaseBody({ owner: admin.userId, use_case_template_id: template.id }));
    expect(res.status).toBe(201);
    const projectId = res.body.data.project.id;
    const [row] = await select(`SELECT use_case_template_id FROM projects WHERE id = :projectId`, {
      projectId,
    });
    expect(row.use_case_template_id).toBeNull();
    expect(await linkedRisks(projectId)).toHaveLength(0);
  });
  it("the use case list carries the template name", async () => {
    const template = await createTemplate(admin, { name: "Refund agent list" });
    const withTemplate = await admin.request
      .post(PROJECTS)
      .send(useCaseBody({ owner: admin.userId, use_case_template_id: template.id }));
    const without = await admin.request.post(PROJECTS).send(useCaseBody({ owner: admin.userId }));
    expect(withTemplate.status).toBe(201);
    expect(without.status).toBe(201);

    const list = await admin.request.get("/api/projects");
    expect(list.status).toBe(200);
    const byId = new Map<number, any>(list.body.data.map((p: any) => [p.id, p]));
    const linked = byId.get(withTemplate.body.data.project.id);
    const plain = byId.get(without.body.data.project.id);
    expect(linked.use_case_template_id).toBe(template.id);
    expect(linked.use_case_template_name).toBe("Refund agent list");
    expect(plain.use_case_template_id).toBeNull();
    expect(plain.use_case_template_name).toBeNull();
  });
});
