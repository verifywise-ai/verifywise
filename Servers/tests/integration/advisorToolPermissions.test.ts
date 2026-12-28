jest.setTimeout(60000);

/** Advisor tools apply the rights of the matching REST routes. Only Redis is faked. */
jest.mock("../../database/redis", () => ({
  __esModule: true,
  default: {
    publish: jest.fn().mockResolvedValue(1),
    setex: jest.fn().mockResolvedValue("OK"),
  },
}));

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import {
  createTestAssessment,
  createTestProject,
  createTestProjectFramework,
  createTestTask,
} from "../factories";
import { writeToolExecutors } from "../../advisor/confirmation/createWriteTool";
import { availableTaskTools } from "../../advisor/functions/taskFunctions";
import { availableAdminTools } from "../../advisor/functions/adminFunctions";
import { availableEuAiActTools } from "../../advisor/functions/euAiActFunctions";
import { availableIso42001Tools } from "../../advisor/functions/iso42001Functions";
import { availableIso27001Tools } from "../../advisor/functions/iso27001Functions";
import { availableNistAiRmfTools } from "../../advisor/functions/nistAiRmfFunctions";
import { availableShadowAiTools } from "../../advisor/functions/shadowAiFunctions";
import { toolsDefinition as iso42001Defs } from "../../advisor/tools/iso42001Tools";
import { toolsDefinition as iso27001Defs } from "../../advisor/tools/iso27001Tools";
import { toolsDefinition as nistDefs } from "../../advisor/tools/nistAiRmfTools";
import { toolsDefinition as shadowDefs } from "../../advisor/tools/shadowAiTools";

const ROLE = { Admin: 1, Reviewer: 2, Editor: 3, Auditor: 4 } as const;
let users = 0;
const user = (orgId: number, role: keyof typeof ROLE) =>
  createTestUser(orgId, ROLE[role], `perm-${Date.now()}-${(users += 1)}@test.com`, "Pw1!x");

const rows = <T = any>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query(sql, { replacements, type: QueryTypes.SELECT }) as Promise<T[]>;

const insert = async (sql: string, replacements: Record<string, unknown>): Promise<number> =>
  ((await sequelize.query(sql, { replacements })) as any)[0][0].id;

describe("advisor tools check the requester's rights", () => {
  let orgId: number;
  let admin: number;
  let editor: number;
  let reviewer: number;
  let project: number;

  beforeAll(async () => {
    await cleanupDatabase();
    orgId = await createTestOrganization();
    admin = await user(orgId, "Admin");
    editor = await user(orgId, "Editor");
    reviewer = await user(orgId, "Reviewer");
    project = await createTestProject(orgId, editor);
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  /** An approved action: run by an Admin for the requester. */
  const approved = (name: string, requester: number, params: Record<string, unknown>) =>
    writeToolExecutors.get(name)!(
      { ...params, _userId: admin, _requesterId: requester },
      orgId,
    ) as Promise<any>;

  it.each([
    ["agent_assign_task", () => ({ assigned_to: reviewer }), "Open"],
    ["agent_set_task_priority", () => ({ priority: "High" }), "Open"],
    ["agent_restore_task", () => ({}), "Deleted"],
  ])("%s waits for approval", async (name, extra, status) => {
    // The requester created the task, so may make each of these changes.
    const task = await createTestTask(orgId, { creator_id: reviewer, status });
    const stored = () =>
      rows(
        `SELECT status, priority,
                (SELECT COUNT(*)::int FROM task_assignees a WHERE a.task_id = t.id) AS assignees
           FROM tasks t WHERE id = :task`,
        { task },
      );
    const before = await stored();

    const result = await availableTaskTools[name](
      { task_id: task, ...extra(), _userId: reviewer },
      orgId,
    );

    expect(result).toMatchObject({ confirmation_required: true });
    expect(await stored()).toEqual(before);
  });

  it("fetch_invitations is only for a role that may see invitations", async () => {
    await sequelize.query(
      `INSERT INTO invitations (organization_id, email, role_id, invited_by, expires_at)
       VALUES (:orgId, 'invitee@test.com', 3, :admin, NOW() + INTERVAL '1 day')`,
      { replacements: { orgId, admin } },
    );

    expect(await availableAdminTools.fetch_invitations({ _userId: editor }, orgId)).toEqual({
      message: "Your role does not allow viewing invitations",
    });
    expect(await availableAdminTools.fetch_invitations({}, orgId)).toEqual({
      message: "Your role does not allow viewing invitations",
    });
    expect(await availableAdminTools.fetch_invitations({ _userId: admin }, orgId)).toMatchObject({
      count: 1,
    });
  });

  it("the Slack tools see only this organization's connections", async () => {
    const other = await createTestOrganization();
    await sequelize.query(
      `INSERT INTO organization_members (organization_id, user_id, role_id)
       VALUES (:other, :admin, 1)`,
      { replacements: { other, admin } },
    );
    const webhook = (organizationId: number, channel: string) =>
      insert(
        `INSERT INTO slack_webhooks
           (organization_id, user_id, access_token, access_token_iv, scope, team_name, team_id,
            channel, channel_id, configuration_url, url, url_iv)
         VALUES (:organizationId, :admin, 'x', 'x', 'x', 'team', 'T1',
            :channel, 'C1', 'x', 'x', 'x') RETURNING id`,
        { organizationId, admin, channel },
      );
    await webhook(orgId, "#mine");
    const foreign = await webhook(other, "#theirs");

    const list = (requester: number) =>
      availableAdminTools.fetch_slack_webhooks({ _userId: requester }, orgId);
    const off = { success: false, message: "The Slack extension is not enabled" };
    expect(await list(admin)).toEqual(off);
    expect(await approved("agent_send_slack_test_message", admin, { webhook_id: foreign })).toEqual(
      off,
    );

    await sequelize.query(
      `INSERT INTO extension_enablements (organization_id, extension_id, enabled, enabled_at)
       SELECT :orgId, id, TRUE, NOW() FROM extensions WHERE key = 'slack'`,
      { replacements: { orgId } },
    );
    const notAdmin = { success: false, message: "Your role does not allow managing Slack" };
    expect(await list(editor)).toEqual(notAdmin);
    expect(
      await availableAdminTools.agent_send_slack_test_message(
        { webhook_id: foreign, _userId: editor },
        orgId,
      ),
    ).toEqual(notAdmin);

    const listed = await list(admin);
    expect(listed.slack_webhooks.map((w: any) => w.channel)).toEqual(["#mine"]);
    await expect(
      approved("agent_send_slack_test_message", admin, { webhook_id: foreign }),
    ).rejects.toThrow("Slack webhook not found or not accessible");
  });

  describe("framework answer and control tools", () => {
    const euAnswer = async (projectId: number): Promise<number> => {
      const assessment = await createTestAssessment(orgId, {
        project_id: projectId,
        projects_frameworks_id: await createTestProjectFramework(orgId, projectId, 1),
      });
      return insert(
        `INSERT INTO answers_eu (organization_id, assessment_id, answer, status)
         VALUES (:orgId, :assessment, 'kept text', 'Not started') RETURNING id`,
        { orgId, assessment },
      );
    };
    const storedAnswer = (id: number) =>
      rows(`SELECT answer, status FROM answers_eu WHERE id = :id`, { id });

    it("an answer cannot be saved while the use case waits for approval", async () => {
      const waiting = await createTestProject(orgId, editor);
      const id = await euAnswer(waiting);
      await sequelize.query(
        `INSERT INTO approval_requests (organization_id, request_name, entity_id, entity_type, status)
         VALUES (:orgId, 'Review', :waiting, 'use_case', 'Pending')`,
        { replacements: { orgId, waiting } },
      );
      const params = { project_id: waiting, question_id: id, answer: "new" };
      const refusal = {
        success: false,
        message:
          "This use case has a pending approval request. Assessments cannot be modified until the approval process is complete.",
      };

      expect(
        await availableEuAiActTools.agent_save_eu_ai_act_assessment_answer(
          { ...params, _userId: editor },
          orgId,
        ),
      ).toEqual(refusal);
      expect(await approved("agent_save_eu_ai_act_assessment_answer", editor, params)).toEqual(
        refusal,
      );
      expect(await storedAnswer(id)).toEqual([{ answer: "kept text", status: "Not started" }]);
    });

    it("an answer's text needs framework.edit, its status does not", async () => {
      const id = await euAnswer(project);
      const refusal = {
        success: false,
        message: "Your role does not allow changing framework controls",
      };

      expect(
        await approved("agent_save_eu_ai_act_assessment_answer", reviewer, {
          question_id: id,
          answer: "new",
        }),
      ).toEqual(refusal);
      expect(await storedAnswer(id)).toEqual([{ answer: "kept text", status: "Not started" }]);

      await approved("agent_save_eu_ai_act_assessment_answer", reviewer, { question_id: id });
      expect(await storedAnswer(id)).toEqual([{ answer: "kept text", status: "Done" }]);
    });

    const TOOLS = [
      ["agent_save_iso42001_clauses", availableIso42001Tools, "clause_id", "subclauses_iso", 2],
      ["agent_save_iso42001_annexes", availableIso42001Tools, "annex_id", "annexcategories_iso", 2],
      [
        "agent_save_iso27001_clauses",
        availableIso27001Tools,
        "clause_id",
        "subclauses_iso27001",
        3,
      ],
      [
        "agent_save_iso27001_annexes",
        availableIso27001Tools,
        "annex_id",
        "annexcontrols_iso27001",
        3,
      ],
      [
        "agent_update_nist_subcategory",
        availableNistAiRmfTools,
        "subcategory_id",
        "nist_ai_rmf_subcategories",
        4,
      ],
    ] as const;

    it.each(TOOLS)("%s needs the permission of the field it changes", async (...tool) => {
      const [name, fns, param, table, framework] = tool;
      const own = await createTestProject(orgId, editor);
      const projectFramework = await createTestProjectFramework(orgId, own, framework);
      const id = await insert(
        `INSERT INTO ${table} (organization_id, projects_frameworks_id, status)
         VALUES (:orgId, :projectFramework, 'Not started') RETURNING id`,
        { orgId, projectFramework },
      );
      const stored = () =>
        rows(
          `SELECT status, implementation_description AS notes, auditor_feedback AS feedback
             FROM ${table} WHERE id = :id`,
          { id },
        );
      const edit = "Your role does not allow changing framework controls";
      const audit = "Your role does not allow recording audit results";

      for (const [change, message] of [
        [{ status: "Draft" }, edit],
        [{ notes: "n" }, edit],
        [{ evidence: "e" }, audit],
      ] as const) {
        const params = { [param]: id, ...change };
        // Refused before anyone is asked to approve it, and again if it was approved earlier.
        expect(await (fns as any)[name]({ ...params, _userId: reviewer }, orgId)).toEqual({
          success: false,
          message,
        });
        expect(await approved(name, reviewer, params)).toEqual({ success: false, message });
      }
      expect(await stored()).toEqual([{ status: "Not started", notes: null, feedback: null }]);

      await approved(name, editor, { [param]: id, status: "Draft", notes: "n", evidence: "e" });
      expect(await stored()).toEqual([{ status: "Draft", notes: "n", feedback: "e" }]);
    });

    it.each([
      ["agent_save_iso42001_clauses", iso42001Defs, "enum_subclauses_iso_status"],
      ["agent_save_iso42001_annexes", iso42001Defs, "enum_annexcategories_iso_status"],
      ["agent_save_iso27001_clauses", iso27001Defs, "enum_subclauses_iso_status"],
      ["agent_save_iso27001_annexes", iso27001Defs, "enum_subclauses_iso_status"],
      ["agent_update_nist_subcategory", nistDefs, "enum_nist_ai_rmf_subcategories_status"],
    ] as const)("%s offers the statuses the column takes", async (name, defs, type) => {
      const [{ taken }] = await rows(`SELECT enum_range(NULL::${type})::text[] AS taken`);
      const def = (defs as any[]).find((d) => d.function.name === name);
      expect(def.function.parameters.properties.status.enum).toEqual(taken);
    });
  });

  describe("Shadow AI", () => {
    const tool = () =>
      insert(
        `INSERT INTO shadow_ai_tools (organization_id, name, domains)
         VALUES (:orgId, :name, ARRAY['x.example']) RETURNING id`,
        { orgId, name: `Tool ${(users += 1)}` },
      );
    const statusOf = async (id: number) =>
      (await rows(`SELECT status FROM shadow_ai_tools WHERE id = :id`, { id }))[0].status;

    it("write tools are for the roles that may write over REST", async () => {
      const id = await tool();
      const refusal = { success: false, message: "Your role does not allow changing Shadow AI" };
      const calls: Array<[string, Record<string, unknown>]> = [
        ["agent_update_shadow_ai_tool_status", { tool_id: id, status: "blocked" }],
        ["agent_start_shadow_ai_governance", { tool_id: id }],
        ["agent_create_shadow_ai_alert_rule", { name: "r", condition: "new_tool_detected" }],
      ];

      for (const [name, params] of calls) {
        expect(await availableShadowAiTools[name]({ ...params, _userId: reviewer }, orgId)).toEqual(
          refusal,
        );
        expect(await approved(name, reviewer, params)).toEqual(refusal);
      }
      expect(await statusOf(id)).toBe("detected");
      expect(
        await rows(`SELECT id FROM shadow_ai_rules WHERE organization_id = :orgId`, { orgId }),
      ).toEqual([]);

      await approved("agent_update_shadow_ai_tool_status", editor, {
        tool_id: id,
        status: "blocked",
      });
      expect(await statusOf(id)).toBe("blocked");
    });

    it("a governance review starts, also from a request filed with a note", async () => {
      const id = await tool();

      await approved("agent_start_shadow_ai_governance", editor, {
        tool_id: id,
        governance_notes: "check the contract",
      });

      expect(await statusOf(id)).toBe("under_review");
      const def = shadowDefs.find((d) => d.function.name === "agent_start_shadow_ai_governance")!;
      expect(Object.keys((def.function.parameters as any).properties)).toEqual(["tool_id"]);
    });

    it("finds a person outside the 20 most active ones", async () => {
      const event = (email: string, times: number) =>
        sequelize.query(
          `INSERT INTO shadow_ai_events
             (organization_id, user_email, http_method, event_timestamp, is_ai_tool)
           SELECT :orgId, :email, 'POST', NOW(), TRUE FROM generate_series(1, :times)`,
          { replacements: { orgId, email, times } },
        );
      for (let i = 0; i < 20; i += 1) await event(`busy${i}@x.test`, 2);
      await event("Quiet@x.test", 1);

      expect(
        await availableShadowAiTools.get_shadow_ai_user_activity(
          { user_id: "quiet@x.test", _userId: admin },
          orgId,
        ),
      ).toMatchObject({ user_email: "Quiet@x.test", total_prompts: 1 });
      // The tool bridge drops an empty value, so the address can be missing.
      expect(
        await availableShadowAiTools.get_shadow_ai_user_activity({ _userId: admin }, orgId),
      ).toEqual({ message: "Give the email address of the user to look up" });
    });
  });
});
