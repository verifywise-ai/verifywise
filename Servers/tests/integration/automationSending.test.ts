// Integration suites share one Postgres instance; see deadline-summary.test.ts.
jest.setTimeout(60000);

/** Report templates and automations against the database. Redis and the queue are faked. */
jest.mock("../../database/redis", () => ({
  __esModule: true,
  REDIS_URL: "redis://127.0.0.1:1/0",
  default: {
    publish: jest.fn().mockResolvedValue(1),
    setex: jest.fn().mockResolvedValue("OK"),
  },
}));

const mockEnqueue = jest.fn().mockResolvedValue(undefined);
jest.mock("../../services/automations/automationProducer", () => ({
  ...jest.requireActual("../../services/automations/automationProducer"),
  enqueueAutomationAction: (...args: unknown[]) => mockEnqueue(...args),
}));

import { sequelize } from "../../database/db";
import {
  sendReportNotification,
  sendReportNotificationEmail,
} from "../../services/automations/automationWorker";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { writeToolExecutors } from "../../advisor/confirmation/createWriteTool";
import { availableAutomationTools } from "../../advisor/functions/automationFunctions";
import { updateAutomation } from "../../controllers/automations.ctrl";
import { createTemplateQuery, updateTemplateQuery } from "../../utils/reportTemplate.utils";

let users = 0;
const user = (orgId: number, role: number) =>
  createTestUser(orgId, role, `automation-${Date.now()}-${(users += 1)}@test.com`, "Pw1!pass");

describe("report templates", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  it("changes the supported scopes of a custom template", async () => {
    const orgId = await createTestOrganization();
    const admin = await user(orgId, 1);
    const tpl = await createTemplateQuery(
      { name: "Scopes", category: "risk", default_scope: "project" },
      orgId,
      admin,
    );

    const updated = await updateTemplateQuery(tpl.id, orgId, {
      supported_scopes: ["project"],
    });

    expect(updated.supported_scopes).toEqual(["project"]);
  });

  it("refuses to create a template whose supported_scopes is not a list", async () => {
    const orgId = await createTestOrganization();

    await expect(
      createTemplateQuery(
        {
          name: "Scopes",
          category: "risk",
          default_scope: "project",
          supported_scopes: "project",
        },
        orgId,
        await user(orgId, 1),
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it.each([["project"], [["team"]], [null]])("refuses supported_scopes %j", async (value) => {
    const orgId = await createTestOrganization();
    const admin = await user(orgId, 1);
    const tpl = await createTemplateQuery(
      { name: "Scopes", category: "risk", default_scope: "project" },
      orgId,
      admin,
    );

    await expect(
      updateTemplateQuery(tpl.id, orgId, { supported_scopes: value }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

/** A daily scheduled report automation with one email action, saved by `userId`. */
const seedReportAutomation = async (orgId: number, userId: number, params: object) => {
  const [[automation]] = (await sequelize.query(
    `INSERT INTO automations (organization_id, name, trigger_id, params, created_by, is_active)
     SELECT :orgId, 'Report', id, :params, :userId, true
       FROM automation_triggers WHERE key = 'scheduled_report' RETURNING id`,
    { replacements: { orgId, userId, params: JSON.stringify(params) } },
  )) as [{ id: number }[], unknown];
  await sequelize.query(
    `INSERT INTO automation_actions_data
       (organization_id, automation_id, action_type_id, params, "order")
     SELECT :orgId, :id, id, :params, 1 FROM automation_actions WHERE key = 'send_email'`,
    {
      replacements: {
        orgId,
        id: automation.id,
        params: JSON.stringify({
          to: ["boss@example.com"],
          subject: "Report of {{organization.name}}",
          body: "{{report.type}}",
        }),
      },
    },
  );
};

const ORGANIZATION_REPORT = {
  reportLevel: "organization",
  projectId: "",
  framework: 1,
  reportType: ["Use case risks report"],
  frequency: "daily",
};

describe("organization-level report automations", () => {
  beforeEach(() => mockEnqueue.mockClear());
  afterEach(async () => {
    await cleanupDatabase();
  });

  /** The tick queues a daily report; this runs that job and returns the email it queues. */
  const emailOf = async () => {
    await sendReportNotification();
    const [name, job] = mockEnqueue.mock.calls[0] ?? [];
    if (!name) return null;
    mockEnqueue.mockClear();
    await sendReportNotificationEmail(job);
    return mockEnqueue.mock.calls[0][1];
  };

  it("sends the report of an Admin's automation that names no use case", async () => {
    const orgId = await createTestOrganization();
    await seedReportAutomation(orgId, await user(orgId, 1), ORGANIZATION_REPORT);

    const email = await emailOf();

    expect(email.to).toEqual(["boss@example.com"]);
    expect(email.body).toBe("Use case risks report");
    expect(email.attachments).toHaveLength(1);
    expect(email.attachments[0].content.length).toBeGreaterThan(1000);
  });

  it("leaves no use case field of the email unfilled", async () => {
    const orgId = await createTestOrganization();
    await seedReportAutomation(orgId, await user(orgId, 1), ORGANIZATION_REPORT);
    await sequelize.query(
      `UPDATE automation_actions_data SET params = :params WHERE organization_id = :orgId`,
      {
        replacements: {
          orgId,
          params: JSON.stringify({
            to: ["boss@example.com"],
            body: "{{project.title}}|{{project.owner}}|{{project.status}}|{{project.goal}}|{{project.start_date}}|{{project.ai_risk_classification}}",
          }),
        },
      },
    );

    const email = await emailOf();

    expect(email.body).toBe(
      "All use cases|Not applicable|Not applicable|Not applicable|Not applicable|Not applicable",
    );
  });

  it("sends nothing when its creator is not an Admin", async () => {
    const orgId = await createTestOrganization();
    await seedReportAutomation(orgId, await user(orgId, 3), ORGANIZATION_REPORT);

    expect(await emailOf()).toBeNull();
  });
});

const triggerId = async (key: string) =>
  (
    (await sequelize.query(`SELECT id FROM automation_triggers WHERE key = :key`, {
      replacements: { key },
    })) as [{ id: number }[], unknown]
  )[0][0].id;

const savedParams = async (orgId: number) =>
  (
    (await sequelize.query(`SELECT params FROM automations WHERE organization_id = :orgId`, {
      replacements: { orgId },
    })) as [{ params: object }[], unknown]
  )[0].map((row) => row.params);

describe("advisor automation tools", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  const SETTINGS = { projectId: "3", reportType: ["Use case risks report"], frequency: "weekly" };

  it("saves the schedule settings it is given, on create and on update", async () => {
    const orgId = await createTestOrganization();
    const admin = await user(orgId, 1);
    const run = (name: string, params: Record<string, unknown>) =>
      writeToolExecutors.get(name)!({ ...params, _userId: admin }, orgId) as Promise<any>;

    const { id } = await run("agent_create_automation", {
      name: "Weekly",
      trigger_id: await triggerId("scheduled_report"),
      params: SETTINGS,
      actions: [],
    });
    expect(await savedParams(orgId)).toEqual([SETTINGS]);

    await run("agent_update_automation", { automation_id: id, name: "Renamed" });
    expect(await savedParams(orgId)).toEqual([SETTINGS]);

    await run("agent_update_automation", {
      automation_id: id,
      params: { ...SETTINGS, frequency: "monthly" },
    });
    expect(await savedParams(orgId)).toEqual([{ ...SETTINGS, frequency: "monthly" }]);
  });

  it("refuses a report schedule that could never send", async () => {
    const orgId = await createTestOrganization();
    const admin = await user(orgId, 1);

    const result = await availableAutomationTools.agent_create_automation(
      {
        name: "Empty",
        trigger_id: await triggerId("scheduled_report"),
        actions: [],
        _userId: admin,
      },
      orgId,
    );

    expect(result).toMatchObject({ success: false });
    expect(result.message).toMatch(/reportType/);
  });

  it("refuses an organization-level report for a requester who is not an Admin", async () => {
    const orgId = await createTestOrganization();
    const editor = await user(orgId, 3);

    const result = await availableAutomationTools.agent_create_automation(
      {
        name: "All",
        trigger_id: await triggerId("scheduled_report"),
        params: ORGANIZATION_REPORT,
        actions: [],
        _userId: editor,
      },
      orgId,
    );

    expect(result).toMatchObject({ success: false });
    expect(result.message).toMatch(/Admin role/);
  });

  it("keeps the saved settings when an update sends empty params", async () => {
    const orgId = await createTestOrganization();
    const admin = await user(orgId, 1);
    await seedReportAutomation(orgId, admin, SETTINGS);
    const [[{ id }]] = (await sequelize.query(
      `SELECT id FROM automations WHERE organization_id = :orgId`,
      { replacements: { orgId } },
    )) as [{ id: number }[], unknown];

    await writeToolExecutors.get("agent_update_automation")!(
      { automation_id: id, name: "Renamed", params: {}, _userId: admin },
      orgId,
    );

    expect(await savedParams(orgId)).toEqual([SETTINGS]);
  });

  it("does not create an organization-level report for an approver who is not an Admin", async () => {
    const orgId = await createTestOrganization();
    const approver = await user(orgId, 3);

    await expect(
      writeToolExecutors.get("agent_create_automation")!(
        {
          name: "All",
          trigger_id: await triggerId("scheduled_report"),
          params: ORGANIZATION_REPORT,
          actions: [],
          _userId: approver,
        },
        orgId,
      ),
    ).rejects.toThrow(/Admin role/);
    expect(await savedParams(orgId)).toEqual([]);
  });
});

describe("saving an organization-level report automation", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  it("is refused for an Editor, who cannot change its recipients either", async () => {
    const orgId = await createTestOrganization();
    await seedReportAutomation(orgId, await user(orgId, 1), ORGANIZATION_REPORT);
    const [[{ id }]] = (await sequelize.query(
      `SELECT id FROM automations WHERE organization_id = :orgId`,
      { replacements: { orgId } },
    )) as [{ id: number }[], unknown];
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    await updateAutomation(
      {
        params: { id: String(id) },
        body: { actions: [{ action_type_id: 1, params: { to: ["me@example.com"] } }] },
        role: "Editor",
        organizationId: orgId,
        t: (text: string) => text,
      } as any,
      res as any,
    );

    expect(res.status).toHaveBeenCalledWith(400);
  });

  /** An Admin's write to an organization-level automation, created by an Editor by default. */
  const adminWrites = async (body: object, creatorRole = 3) => {
    const orgId = await createTestOrganization();
    await seedReportAutomation(orgId, await user(orgId, creatorRole), ORGANIZATION_REPORT);
    const [[{ id }]] = (await sequelize.query(
      `SELECT id FROM automations WHERE organization_id = :orgId`,
      { replacements: { orgId } },
    )) as [{ id: number }[], unknown];
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await updateAutomation(
      {
        params: { id: String(id) },
        body,
        role: "Admin",
        organizationId: orgId,
        t: (text: string) => text,
      } as any,
      res as any,
    );
    return { orgId, id, res };
  };

  it("is refused for an Admin when the report would never be sent", async () => {
    const { orgId, id, res } = await adminWrites({ params: ORGANIZATION_REPORT });

    expect(res.status).toHaveBeenCalledWith(400);
    expect(JSON.stringify(res.json.mock.calls[0][0])).toMatch(/Create a new automation/);

    const advisor = await availableAutomationTools.agent_update_automation(
      { automation_id: id, params: ORGANIZATION_REPORT, _userId: await user(orgId, 1) },
      orgId,
    );
    expect(advisor).toMatchObject({ success: false });
    expect(advisor.message).toMatch(/Create a new automation/);
  });

  it("saves an Admin's change to an Admin's automation", async () => {
    const changed = { ...ORGANIZATION_REPORT, frequency: "weekly" };

    const { orgId, res } = await adminWrites({ params: changed }, 1);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(await savedParams(orgId)).toEqual([changed]);
  });

  it("still lets an Admin switch such an automation off", async () => {
    const { res } = await adminWrites({ is_active: false });

    expect(res.status).toHaveBeenCalledWith(200);
  });
});
