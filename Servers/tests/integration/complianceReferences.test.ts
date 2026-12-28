/**
 * Compliance features against a real database:
 * - a FRIA links only its organization's models and risks
 * - MRM roles and PMM contacts are members of the organization, and alerts go
 *   only to members
 * - removing ISO 27001 keeps files that belong to something else
 * - the risk portfolio keeps one snapshot per day
 * - the advisor's PMM summary counts overdue cycles
 */
jest.setTimeout(60000);

jest.mock("../../database/redis", () => ({
  __esModule: true,
  default: {
    publish: jest.fn().mockResolvedValue(1),
    setex: jest.fn().mockResolvedValue("OK"),
  },
}));

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestUser, seedFrameworks } from "./helpers";
import { seedTwoTenantContexts } from "./tenant-isolation/tenantIsolation.harness";
import { createTestApp, testRequest } from "./setup";
import {
  createTestFile,
  createTestFileEntityLink,
  createTestModelInventory,
  createTestMrmModelRole,
  createTestProject,
  createTestProjectFramework,
  createTestRisk,
} from "../factories";
import { getBreachNotificationRecipientsQuery } from "../../utils/mrmMonitoring.utils";
import { getAlertExtraRecipientsQuery } from "../../utils/mrmAlerts.utils";
import { getModelValidatorIdQuery } from "../../utils/mrmRevalidation.utils";
import {
  getPendingCyclesForProcessingQuery,
  getAssignedStakeholderQuery,
} from "../../utils/postMarketMonitoring.utils";
import { deleteFrameworkFromProjectQuery } from "../../utils/framework.utils";
import { recordPortfolioSnapshot } from "../../utils/quantitativeRisk.utils";
import { availablePmmTools } from "../../advisor/functions/pmmFunctions";

afterEach(async () => {
  await cleanupDatabase();
});

const select = <T extends object>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });

const insert = async (sql: string, replacements: Record<string, unknown>): Promise<number> =>
  (await select<{ id: number }>(`${sql} RETURNING id`, replacements))[0].id;

const count = async (table: string): Promise<number> =>
  Number((await select<{ n: string }>(`SELECT COUNT(*) AS n FROM ${table}`))[0].n);

describe("FRIA references", () => {
  it("refuses another organization's model and risk, and never shows their names", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const foreignModel = await createTestModelInventory(attacker.orgId, { model: "Foreign" });
    const foreignRisk = await createTestRisk(attacker.orgId, { risk_name: "Foreign risk" });
    const ownModel = await createTestModelInventory(owner.orgId);
    const ownRisk = await createTestRisk(owner.orgId, { risk_name: "Own risk" });

    const friaId = (await owner.request.get(`/api/fria/${projectId}`)).body.data.assessment.id;
    const url = `/api/fria/${friaId}`;

    expect((await owner.request.post(`${url}/models/${foreignModel}`)).status).toBe(400);
    expect(
      (
        await owner.request
          .post(`${url}/risk-items`)
          .send({ risk_description: "x", linked_project_risk_id: foreignRisk })
      ).status,
    ).toBe(400);
    expect((await owner.request.post(`${url}/models/${ownModel}`)).status).toBe(201);
    const item = await owner.request
      .post(`${url}/risk-items`)
      .send({ risk_description: "x", linked_project_risk_id: ownRisk });
    expect(item.status).toBe(201);
    expect(
      (
        await owner.request
          .patch(`${url}/risk-items/${item.body.data.id}`)
          .send({ linked_project_risk_id: foreignRisk })
      ).status,
    ).toBe(400);

    // Rows stored before the check keep their ids but show nothing of the other organization.
    await sequelize.query(
      `INSERT INTO fria_model_links (organization_id, fria_id, model_id) VALUES (:o, :f, :m)`,
      { replacements: { o: owner.orgId, f: friaId, m: foreignModel } },
    );
    await sequelize.query(
      `UPDATE fria_risk_items SET linked_project_risk_id = :r WHERE fria_id = :f`,
      { replacements: { r: foreignRisk, f: friaId } },
    );
    const { data } = (await owner.request.get(`/api/fria/${projectId}`)).body;
    expect(data.riskItems[0].linked_risk_name).toBeNull();
    expect(data.modelLinks.find((l: any) => l.model_id === foreignModel).model).toBeNull();
    expect(data.modelLinks.find((l: any) => l.model_id === ownModel).model).not.toBeNull();
  });
});

describe("FRIA risk links of a member", () => {
  it("links only risks the caller can see", async () => {
    const { owner } = await seedTwoTenantContexts();
    const editorId = await createTestUser(owner.orgId, 3, `editor-${Date.now()}@test.com`, "x");
    const app = await createTestApp({
      bypassAuth: true,
      mockUser: { userId: editorId, organizationId: owner.orgId, role: "Editor" },
    });
    const editor = testRequest(app);
    const projectId = await createTestProject(owner.orgId, editorId);
    const otherProject = await createTestProject(owner.orgId, owner.userId);
    const hidden = await createTestRisk(owner.orgId, { risk_name: "Hidden risk" });
    const visible = await createTestRisk(owner.orgId, { risk_name: "Visible risk" });
    await sequelize.query(
      `INSERT INTO projects_risks (organization_id, project_id, risk_id)
       VALUES (:o, :other, :hidden), (:o, :own, :visible)`,
      { replacements: { o: owner.orgId, other: otherProject, own: projectId, hidden, visible } },
    );

    const friaId = (await editor.get(`/api/fria/${projectId}`)).body.data.assessment.id;
    const url = `/api/fria/${friaId}/risk-items`;
    const body = (risk: number) => ({ risk_description: "x", linked_project_risk_id: risk });

    expect((await editor.post(url).send(body(hidden))).status).toBe(400);
    const item = await editor.post(url).send(body(visible));
    expect(item.status).toBe(201);
    expect((await editor.patch(`${url}/${item.body.data.id}`).send(body(hidden))).status).toBe(400);
  });
});

describe("MRM people", () => {
  it("assigns only members, and alerts only members", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const modelId = await createTestModelInventory(owner.orgId);
    const roles = (list: { role: string; user_id: number }[]) =>
      owner.request.put(`/api/mrm/models/${modelId}/roles`).send({ assignments: list });

    expect((await roles([{ role: "owner", user_id: attacker.userId }])).status).toBe(400);
    expect((await roles([{ role: "owner", user_id: owner.userId }])).status).toBe(200);

    const validations = `/api/mrm/models/${modelId}/validations`;
    expect(
      (await owner.request.post(validations).send({ validator_id: attacker.userId })).status,
    ).toBe(400);
    const validation = await owner.request.post(validations).send({ validator_id: owner.userId });
    expect(validation.status).toBe(201);
    const validationUrl = `/api/mrm/validations/${validation.body.data.id}`;
    expect(
      (await owner.request.patch(validationUrl).send({ validator_id: attacker.userId })).status,
    ).toBe(400);
    expect(
      (
        await owner.request
          .post(`${validationUrl}/findings`)
          .send({ title: "t", owner_id: attacker.userId })
      ).status,
    ).toBe(400);
    const finding = await owner.request.post(`${validationUrl}/findings`).send({ title: "t" });
    expect(
      (
        await owner.request
          .patch(`/api/mrm/findings/${finding.body.data.id}`)
          .send({ owner_id: attacker.userId })
      ).status,
    ).toBe(400);

    // A row stored before the check: it is not alerted, and it does not block a save.
    await createTestMrmModelRole(owner.orgId, modelId, attacker.userId, { role: "approver" });
    expect(await getBreachNotificationRecipientsQuery(owner.orgId, modelId)).toEqual([
      owner.userId,
    ]);
    await createTestMrmModelRole(owner.orgId, modelId, attacker.userId, { role: "validator" });
    expect(await getModelValidatorIdQuery(owner.orgId, modelId)).toBeNull();
    await sequelize.query(
      `INSERT INTO mrm_alert_recipients (organization_id, user_id) VALUES (:o, :u)`,
      { replacements: { o: owner.orgId, u: attacker.userId } },
    );
    expect(await getAlertExtraRecipientsQuery(owner.orgId)).toEqual([]);
    expect(
      (
        await roles([
          { role: "owner", user_id: owner.userId },
          { role: "approver", user_id: attacker.userId },
        ])
      ).status,
    ).toBe(200);
  });
});

describe("PMM people", () => {
  it("refuses an outsider as contact or stakeholder and never emails a stored one", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);

    const create = (contact: number) =>
      owner.request
        .post("/api/pmm/config")
        .send({ project_id: projectId, escalation_contact_id: contact });
    expect((await create(attacker.userId)).status).toBe(400);
    const config = await create(owner.userId);
    expect(config.status).toBe(201);
    const configUrl = `/api/pmm/config/${config.body.data.id}`;
    expect(
      (await owner.request.put(configUrl).send({ escalation_contact_id: attacker.userId })).status,
    ).toBe(400);

    const cycleId = await insert(
      `INSERT INTO post_market_monitoring_cycles (organization_id, config_id, cycle_number, due_at)
       VALUES (:o, :c, 1, NOW())`,
      { o: owner.orgId, c: config.body.data.id },
    );
    expect(
      (
        await owner.request
          .post(`/api/pmm/cycles/${cycleId}/reassign`)
          .send({ stakeholder_id: attacker.userId })
      ).status,
    ).toBe(400);

    // Rows stored before the check.
    await sequelize.query(
      `UPDATE post_market_monitoring_cycles SET assigned_stakeholder_id = :u WHERE id = :id`,
      { replacements: { u: attacker.userId, id: cycleId } },
    );
    await sequelize.query(
      `UPDATE post_market_monitoring_configs SET escalation_contact_id = :u WHERE id = :id`,
      { replacements: { u: attacker.userId, id: config.body.data.id } },
    );
    await sequelize.query(`UPDATE projects SET owner = :u WHERE id = :id`, {
      replacements: { u: attacker.userId, id: projectId },
    });

    const [cycle] = (await getPendingCyclesForProcessingQuery(owner.orgId)) as any[];
    expect(cycle.stakeholder_email).toBeNull();
    expect(cycle.escalation_contact_email).toBeNull();
    expect(await getAssignedStakeholderQuery(projectId, owner.orgId)).toBeNull();
    const shown = (await owner.request.get(`/api/pmm/config/${projectId}`)).body.data;
    expect(shown.escalation_contact_email).toBeNull();
    // A stored outsider on the team is skipped too.
    await sequelize.query(
      `INSERT INTO projects_members (organization_id, user_id, project_id) VALUES (:o, :u, :p)`,
      { replacements: { o: owner.orgId, u: attacker.userId, p: projectId } },
    );
    expect(await getAssignedStakeholderQuery(projectId, owner.orgId)).toBeNull();
    await sequelize.query(
      `INSERT INTO projects_members (organization_id, user_id, project_id) VALUES (:o, :u, :p)`,
      { replacements: { o: owner.orgId, u: owner.userId, p: projectId } },
    );
    expect((await getAssignedStakeholderQuery(projectId, owner.orgId))?.id).toBe(owner.userId);
    // The unchanged stored contact does not block other edits.
    expect(
      (
        await owner.request
          .put(configUrl)
          .send({ escalation_contact_id: attacker.userId, reminder_days: 2 })
      ).status,
    ).toBe(200);
  });
});

describe("removing ISO 27001", () => {
  it("deletes only its own evidence files", async () => {
    const { owner } = await seedTwoTenantContexts();
    await seedFrameworks();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    await createTestProjectFramework(owner.orgId, projectId, 3);
    await createTestProjectFramework(owner.orgId, projectId, 4);

    const file = async (source: string, ...frameworks: string[]) => {
      const id = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
      await sequelize.query(`UPDATE files SET source = :source WHERE id = :id`, {
        replacements: { source, id },
      });
      for (const framework_type of frameworks) {
        await createTestFileEntityLink(owner.orgId, {
          file_id: id,
          framework_type,
          entity_type: framework_type === "nist_ai_rmf" ? "subcategory" : "subclause",
          entity_id: 1,
        });
      }
      return id;
    };
    const iso = await file("Main clauses group", "iso_27001");
    const annex = await file("Annex controls group");
    const nist = await file("Main clauses group", "nist_ai_rmf");
    const shared = await file("Main clauses group", "iso_27001", "nist_ai_rmf");
    const unlinked = await file("Main clauses group");

    await sequelize.transaction(async (transaction) => {
      await deleteFrameworkFromProjectQuery(3, projectId, owner.orgId, transaction, owner.userId);
    });

    const left = (
      await select<{ id: number }>(`SELECT id FROM files WHERE project_id = :projectId`, {
        projectId,
      })
    ).map((f) => f.id);
    expect(left.sort()).toEqual([nist, shared, unlinked].sort());
    expect(left).not.toContain(iso);
    expect(left).not.toContain(annex);
  });
});

describe("risk portfolio snapshots", () => {
  it("keeps one row per day for the organization and one per use case", async () => {
    const { owner } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const riskId = await createTestRisk(owner.orgId);
    await sequelize.query(`UPDATE risks SET ale_estimate = 100 WHERE id = :riskId`, {
      replacements: { riskId },
    });
    await sequelize.query(
      `INSERT INTO projects_risks (organization_id, project_id, risk_id) VALUES (:o, :p, :r)`,
      { replacements: { o: owner.orgId, p: projectId, r: riskId } },
    );

    await recordPortfolioSnapshot(owner.orgId);
    await recordPortfolioSnapshot(owner.orgId, projectId);
    await sequelize.query(`UPDATE risks SET ale_estimate = 250 WHERE id = :riskId`, {
      replacements: { riskId },
    });
    await recordPortfolioSnapshot(owner.orgId);
    await recordPortfolioSnapshot(owner.orgId, projectId);

    const rows = await select<{ project_id: number | null; total_ale: string }>(
      `SELECT project_id, total_ale FROM risk_portfolio_snapshots ORDER BY project_id NULLS FIRST`,
    );
    expect(rows.map((r) => [r.project_id, Number(r.total_ale)])).toEqual([
      [null, 250],
      [projectId, 250],
    ]);
    expect(await count("risk_portfolio_snapshots")).toBe(2);
  });
});

describe("advisor PMM executive summary", () => {
  it("counts cycles past their due date as overdue", async () => {
    const { owner } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const configId = await insert(
      `INSERT INTO post_market_monitoring_configs (organization_id, project_id, is_active)
       VALUES (:o, :p, true)`,
      { o: owner.orgId, p: projectId },
    );
    for (const [n, status, due] of [
      [1, "pending", "-2 days"],
      [2, "completed", "-2 days"],
      [3, "pending", "2 days"],
    ] as const) {
      await sequelize.query(
        `INSERT INTO post_market_monitoring_cycles
           (organization_id, config_id, cycle_number, status, due_at)
         VALUES (:o, :c, :n, :status, NOW() + CAST(:due AS INTERVAL))`,
        { replacements: { o: owner.orgId, c: configId, n, status, due } },
      );
    }

    const tool = (availablePmmTools as any).get_pmm_executive_summary;
    const summary = await tool({}, owner.orgId);

    expect(summary.overdue_cycles).toBe(1);
    expect(summary.overdue_cycle_details.map((c: any) => c.cycle_number)).toEqual([1]);
    expect(summary.recent_cycles).toHaveLength(3);
    const analytics = await (availablePmmTools as any).get_pmm_analytics({}, owner.orgId);
    expect(analytics.cycles.overdue_cycles).toBe(1);
  });
});
