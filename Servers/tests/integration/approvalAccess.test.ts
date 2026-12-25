/** Who may be an approver, read a request, open one, and what a queue decision does. */
import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { createTestApp, testRequest } from "./setup";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { createTestFile, createTestProject } from "../factories";
import {
  approveAction,
  rejectAction,
  submitForApproval,
} from "../../advisor/approval/approvalGateway";
import { expirePendingApprovals } from "../../advisor/approval/timeoutHandler";
import { notifyStepApprovers } from "../../services/notification.service";
import { sendInAppNotification } from "../../services/inAppNotification.service";
import { writeToolExecutors } from "../../advisor/confirmation/createWriteTool";
import { createApprovalWorkflowQuery } from "../../utils/approvalWorkflow.utils";
import { availableApprovalWorkflowTools } from "../../advisor/functions/approvalWorkflowFunctions";
import { EntityType } from "../../domain.layer/enums/approval-workflow.enum";

const ADMIN = 1;
const EDITOR = 3;
const AUDITOR = 4;
const ROLE_NAMES: Record<number, string> = { 1: "Admin", 3: "Editor", 4: "Auditor" };

let users = 0;
const user = (orgId: number, role: number) =>
  createTestUser(orgId, role, `approval-access-${Date.now()}-${(users += 1)}@test.com`, "Pw1!x");

const appFor = (orgId: number, userId: number, role: number) =>
  createTestApp({
    bypassAuth: true,
    mockUser: { userId, organizationId: orgId, role: ROLE_NAMES[role] },
  });

const select = <T = any>(sql: string, replacements: Record<string, unknown>) =>
  sequelize.query(sql, { replacements, type: QueryTypes.SELECT }) as Promise<T[]>;

const workflow = async (orgId: number, admin: number, type: string, approvers: number[]) =>
  (
    await sequelize.transaction((transaction) =>
      createApprovalWorkflowQuery(
        {
          workflow_title: `wf ${type}`,
          entity_type: type as EntityType,
          created_by: admin,
          steps: [{ step_name: "Review", approver_ids: approvers, requires_all_approvers: false }],
        },
        orgId,
        transaction,
      ),
    )
  ).id!;

describe("approval requests and workflows", () => {
  let orgId: number;
  let otherOrgId: number;
  let admin: number;
  let outsider: number;

  beforeEach(async () => {
    await cleanupDatabase();
    orgId = await createTestOrganization();
    otherOrgId = await createTestOrganization();
    admin = await user(orgId, ADMIN);
    outsider = await user(otherOrgId, ADMIN);
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  describe("approvers", () => {
    const steps = (ids: number[]) => [
      { step_name: "Review", approver_ids: ids, requires_all_approvers: false },
    ];

    it("must be members of the organization on create and update", async () => {
      const app = await appFor(orgId, admin, ADMIN);
      const refused = await testRequest(app)
        .post("/api/approval-workflows")
        .send({ workflow_title: "x", entity_type: "vendor", steps: steps([admin, outsider]) });
      expect(refused.status).toBe(400);
      expect(
        await select("SELECT id FROM approval_workflows WHERE organization_id = :orgId", { orgId }),
      ).toHaveLength(0);

      const id = await workflow(orgId, admin, "vendor", [admin]);
      const update = await testRequest(app)
        .put(`/api/approval-workflows/${id}`)
        .send({ steps: steps([outsider]) });
      expect(update.status).toBe(400);
      const stored = await select(
        "SELECT approver_id FROM approval_step_approvers WHERE organization_id = :orgId",
        { orgId },
      );
      expect(stored).toEqual([{ approver_id: admin }]);
    });

    it("who are not members are not named on a request", async () => {
      const app = await appFor(orgId, admin, ADMIN);
      const id = await workflow(orgId, admin, "vendor", [admin]);
      const created = await testRequest(app)
        .post("/api/approval-requests")
        .send({ request_name: "r", workflow_id: id });
      // An approver row of a non-member.
      await sequelize.query(
        `INSERT INTO approval_request_step_approvals
           (organization_id, request_step_id, approver_id, approval_result, created_at)
         SELECT organization_id, id, :outsider, 'Pending', NOW()
           FROM approval_request_steps WHERE request_id = :requestId`,
        { replacements: { outsider, requestId: created.body.data.id } },
      );

      const res = await testRequest(app).get(`/api/approval-requests/${created.body.data.id}`);

      expect(res.status).toBe(200);
      const approvals = res.body.data.steps[0].approvals;
      expect(approvals).toHaveLength(2);
      const stranger = approvals.find((a: any) => a.approver_id === outsider);
      expect([stranger.name, stranger.surname, stranger.email]).toEqual([null, null, null]);
      expect(approvals.find((a: any) => a.approver_id === admin).email).toBeTruthy();
    });
  });

  it("tells only members that a step is waiting for them", async () => {
    const app = await appFor(orgId, admin, ADMIN);
    const approver = await user(orgId, ADMIN);
    const id = await workflow(orgId, admin, "vendor", [approver]);
    const created = await testRequest(app)
      .post("/api/approval-requests")
      .send({ request_name: "r", workflow_id: id });
    await sequelize.query(
      `INSERT INTO approval_step_approvers (organization_id, workflow_step_id, approver_id, created_at)
       SELECT organization_id, id, :outsider, NOW()
         FROM approval_workflow_steps WHERE workflow_id = :id`,
      { replacements: { outsider, id } },
    );
    jest.mocked(sendInAppNotification).mockClear();

    await notifyStepApprovers(orgId, created.body.data.id, 1, "r");

    const told = jest.mocked(sendInAppNotification).mock.calls.map((c) => c[1].user_id);
    expect(told).toEqual([approver]);
  });

  describe("advisor lists", () => {
    it("show a member only their own requests and approvals", async () => {
      const [requester, approver, other] = [
        await user(orgId, EDITOR),
        await user(orgId, EDITOR),
        await user(orgId, EDITOR),
      ];
      const id = await workflow(orgId, admin, "vendor", [approver]);
      await testRequest(await appFor(orgId, requester, EDITOR))
        .post("/api/approval-requests")
        .send({ request_name: "r", workflow_id: id });
      const tools = availableApprovalWorkflowTools;
      const names = async (tool: string, params: Record<string, unknown>) =>
        (await tools[tool](params, orgId)).map((r: any) => r.request_name);

      expect(await names("fetch_my_approval_requests", { _userId: requester })).toEqual(["r"]);
      expect(await names("fetch_my_approval_requests", { _userId: other })).toEqual([]);
      expect(await names("fetch_my_approval_requests", {})).toEqual([]);
      expect(await names("fetch_pending_approvals", { _userId: approver })).toEqual(["r"]);
      expect(await names("fetch_pending_approvals", { _userId: other })).toEqual([]);
      expect(await names("fetch_pending_approvals", { _userId: other, user_id: approver })).toEqual(
        [],
      );
      expect(await names("fetch_pending_approvals", {})).toEqual([]);
      expect(await names("fetch_pending_approvals", { _userId: admin })).toEqual(["r"]);
      expect(await names("fetch_pending_approvals", { _userId: admin, user_id: approver })).toEqual(
        ["r"],
      );

      const oldest = async (userId: number) =>
        (await tools.get_approval_executive_summary({ _userId: userId }, orgId))
          .oldestPendingRequest;
      expect(await oldest(other)).toBeNull();
      expect(await oldest(admin)).toHaveProperty("request_name", "r");
    });
  });

  describe("reading a request", () => {
    it("is for the requester, its approvers, its escalation user and approval admins", async () => {
      const [requester, approver, escalation, other] = [
        await user(orgId, EDITOR),
        await user(orgId, AUDITOR),
        await user(orgId, EDITOR),
        await user(orgId, EDITOR),
      ];
      const id = await workflow(orgId, admin, "vendor", [approver]);
      await sequelize.query(
        "UPDATE approval_workflow_steps SET escalation_user_id = :escalation WHERE workflow_id = :id",
        { replacements: { escalation, id } },
      );
      const created = await testRequest(await appFor(orgId, requester, EDITOR))
        .post("/api/approval-requests")
        .send({ request_name: "r", workflow_id: id });
      const requestId = created.body.data.id;

      const statusFor = async (userId: number, role: number) =>
        (
          await testRequest(await appFor(orgId, userId, role)).get(
            `/api/approval-requests/${requestId}`,
          )
        ).status;

      expect(await statusFor(requester, EDITOR)).toBe(200);
      expect(await statusFor(approver, AUDITOR)).toBe(200);
      expect(await statusFor(escalation, EDITOR)).toBe(200);
      expect(await statusFor(admin, ADMIN)).toBe(200);
      expect(await statusFor(other, EDITOR)).toBe(404);

      const detail = availableApprovalWorkflowTools.get_approval_request_detail;
      expect(await detail({ request_id: requestId, _userId: other }, orgId)).toHaveProperty(
        "error",
      );
      expect(await detail({ request_id: requestId, _userId: approver }, orgId)).toHaveProperty(
        "request_name",
        "r",
      );
    });
  });

  describe("opening a request", () => {
    const open = async (userId: number, role: number, body: Record<string, unknown>) =>
      testRequest(await appFor(orgId, userId, role))
        .post("/api/approval-requests")
        .send({ request_name: "r", ...body });

    it("takes the edit right on the record and a workflow of its type", async () => {
      const editor = await user(orgId, EDITOR);
      const auditor = await user(orgId, AUDITOR);
      const project = await createTestProject(orgId, admin);
      const otherProject = await createTestProject(otherOrgId, outsider);
      const useCaseFlow = await workflow(orgId, admin, "use_case", [admin]);
      const fileFlow = await workflow(orgId, admin, "file", [admin]);
      const body = { workflow_id: useCaseFlow, entity_type: "use_case", entity_id: project };

      // Not on the use case, or without the edit permission.
      expect((await open(editor, EDITOR, body)).status).toBe(403);
      expect((await open(auditor, AUDITOR, body)).status).toBe(403);
      // Another organization's record.
      expect((await open(admin, ADMIN, { ...body, entity_id: otherProject })).status).toBe(403);
      // A workflow for another kind of record.
      expect((await open(admin, ADMIN, { ...body, workflow_id: fileFlow })).status).toBe(400);
      expect(await select("SELECT id FROM approval_requests", {})).toHaveLength(0);

      await sequelize.query(
        `INSERT INTO projects_members (organization_id, project_id, user_id, is_demo)
         VALUES (:orgId, :project, :editor, false)`,
        { replacements: { orgId, project, editor } },
      );
      expect((await open(editor, EDITOR, body)).status).toBe(201);

      const file = await createTestFile(orgId, admin, { project_id: project });
      const stranger = await user(orgId, EDITOR);
      const fileBody = { workflow_id: fileFlow, entity_type: "file", entity_id: file };
      expect((await open(stranger, EDITOR, fileBody)).status).toBe(403);
      expect((await open(editor, EDITOR, fileBody)).status).toBe(201);
    });

    it("looks up the record of every type it accepts in the organization", async () => {
      const types = Object.values(EntityType).filter((t) => t !== "policy" && t !== "ai_action");
      for (const type of types) {
        const id = await workflow(orgId, admin, type, [admin]);
        const res = await open(admin, ADMIN, {
          workflow_id: id,
          entity_type: type,
          entity_id: 999999,
        });
        expect([type, res.status]).toEqual([type, 403]);
      }
    });

    it("refuses a deleted workflow", async () => {
      const id = await workflow(orgId, admin, "vendor", [admin]);
      await sequelize.query("UPDATE approval_workflows SET is_active = false WHERE id = :id", {
        replacements: { id },
      });
      expect((await open(admin, ADMIN, { workflow_id: id })).status).toBe(404);
    });

    it("takes only the workflow assigned to the record", async () => {
      const project = await createTestProject(orgId, admin);
      const file = await createTestFile(orgId, admin, { project_id: project });
      for (const [type, table, record] of [
        ["use_case", "projects", project],
        ["file", "files", file],
      ] as const) {
        const assigned = await workflow(orgId, admin, type, [admin]);
        const another = await workflow(orgId, admin, type, [admin]);
        await sequelize.query(
          `UPDATE ${table} SET approval_workflow_id = :assigned WHERE id = :record`,
          { replacements: { assigned, record } },
        );
        const body = { entity_type: type, entity_id: record };

        expect((await open(admin, ADMIN, { ...body, workflow_id: another })).status).toBe(400);
        expect((await open(admin, ADMIN, { ...body, workflow_id: assigned })).status).toBe(201);
      }
    });

    it("refuses an upload that names a deleted workflow", async () => {
      const id = await workflow(orgId, admin, "file", [admin]);
      await sequelize.query("UPDATE approval_workflows SET is_active = false WHERE id = :id", {
        replacements: { id },
      });

      const res = await testRequest(await appFor(orgId, admin, ADMIN))
        .post("/api/file-manager")
        .field("approval_workflow_id", String(id))
        .attach("file", Buffer.from("%PDF-1.4\n%%EOF"), "a.pdf");

      expect(res.status).toBe(400);
      expect(await select("SELECT id FROM approval_requests", {})).toHaveLength(0);
    });

    it("takes only a whole number as the record id", async () => {
      const id = await workflow(orgId, admin, "vendor", [admin]);
      const run = writeToolExecutors.get("agent_create_approval_request")!;

      await expect(
        run({ workflow_id: id, entity_type: "vendor", entity_id: "5_0", _userId: admin }, orgId),
      ).rejects.toThrow(/Invalid entity ID/);
    });

    it("applies the same rule to the advisor tool", async () => {
      const editor = await user(orgId, EDITOR);
      const project = await createTestProject(orgId, admin);
      const id = await workflow(orgId, admin, "use_case", [admin]);
      const run = writeToolExecutors.get("agent_create_approval_request")!;

      await expect(
        run(
          {
            workflow_id: id,
            entity_type: "use_case",
            entity_id: project,
            _userId: admin,
            _requesterId: editor,
          },
          orgId,
        ),
      ).rejects.toThrow(/cannot request approval/);

      await sequelize.query(
        `INSERT INTO projects_members (organization_id, project_id, user_id, is_demo)
         VALUES (:orgId, :project, :editor, false)`,
        { replacements: { orgId, project, editor } },
      );
      const { id: requestId } = (await run(
        {
          workflow_id: id,
          entity_type: "use_case",
          entity_id: project,
          _userId: admin,
          _requesterId: editor,
        },
        orgId,
      )) as { id: number };
      // The request belongs to the person who asked, not to the admin who approved the call.
      expect(
        await select("SELECT requested_by FROM approval_requests WHERE id = :requestId", {
          requestId,
        }),
      ).toEqual([{ requested_by: editor }]);
    });
  });

  describe("an AI action copied to the approval queue", () => {
    const TOOL = "test_bridged_action";
    let executed: number;
    let asker: number;

    beforeEach(async () => {
      executed = 0;
      writeToolExecutors.set(TOOL, async () => {
        executed += 1;
        return { success: true };
      });
      await workflow(orgId, admin, "ai_action", [admin]);
      asker = await user(orgId, EDITOR);
    });

    const submit = async () => {
      const { approvalId } = await submitForApproval({
        organizationId: orgId,
        userId: asker,
        toolName: TOOL,
        actionType: "update",
        riskLevel: "warning",
        description: "do it",
        inputParams: {},
      });
      const [copy] = await select<{ id: number }>(
        `SELECT id FROM approval_requests
          WHERE organization_id = :orgId AND entity_data->>'ai_approval_id' = :approvalId`,
        { orgId, approvalId },
      );
      return { approvalId, requestId: copy.id };
    };
    const actionState = async (approvalId: string) =>
      (
        await select<{ state: string }>("SELECT state FROM ai_action_approvals WHERE id = :id", {
          id: approvalId,
        })
      )[0].state;
    const copyState = async (requestId: number) =>
      (
        await select<{ status: string }>("SELECT status FROM approval_requests WHERE id = :id", {
          id: requestId,
        })
      )[0].status;
    const rejectInQueue = async (requestId: number) =>
      testRequest(await appFor(orgId, admin, ADMIN))
        .post(`/api/approval-requests/${requestId}/reject`)
        .send({ override: true, step_number: 1, comments: "no" });

    it("is rejected everywhere when the copy is rejected", async () => {
      const { approvalId, requestId } = await submit();

      expect((await rejectInQueue(requestId)).status).toBe(200);

      expect(await actionState(approvalId)).toBe("rejected");
      expect((await approveAction(orgId, approvalId, admin)).success).toBe(false);
      expect(executed).toBe(0);
    });

    it("is rejected when the requester withdraws the copy", async () => {
      const { approvalId, requestId } = await submit();

      const res = await testRequest(await appFor(orgId, asker, EDITOR)).post(
        `/api/approval-requests/${requestId}/withdraw`,
      );

      expect(res.status).toBe(200);
      expect(await actionState(approvalId)).toBe("rejected");
    });

    it("closes the copy when decided on the chat card, once", async () => {
      const { approvalId, requestId } = await submit();

      const both = await Promise.all([
        approveAction(orgId, approvalId, admin),
        approveAction(orgId, approvalId, admin),
      ]);

      expect(both.filter((r) => r.success)).toHaveLength(1);
      expect(executed).toBe(1);
      expect(await copyState(requestId)).toBe("Approved");
      expect((await rejectInQueue(requestId)).status).toBe(409);
      expect(await actionState(approvalId)).toBe("completed");
    });

    it("closes the copy when the chat card is rejected", async () => {
      const { approvalId, requestId } = await submit();

      await rejectAction(orgId, approvalId, admin, "no");

      expect(await copyState(requestId)).toBe("Rejected");
    });

    it("closes the copy when the action times out", async () => {
      const { approvalId, requestId } = await submit();
      await sequelize.query(
        "UPDATE ai_action_approvals SET created_at = NOW() - INTERVAL '1 hour' WHERE id = :id",
        { replacements: { id: approvalId } },
      );

      await expirePendingApprovals();

      expect(await actionState(approvalId)).toBe("rejected");
      expect(await copyState(requestId)).toBe("Rejected");
    });

    it("cannot be approved in the queue, at any step", async () => {
      await sequelize.query(
        `INSERT INTO approval_workflow_steps
           (organization_id, workflow_id, step_number, step_name, requires_all_approvers, created_at)
         SELECT organization_id, id, 2, 'Second', false, NOW()
           FROM approval_workflows WHERE organization_id = :orgId AND entity_type = 'ai_action'`,
        { replacements: { orgId } },
      );
      const { approvalId, requestId } = await submit();

      const res = await testRequest(await appFor(orgId, admin, ADMIN))
        .post(`/api/approval-requests/${requestId}/approve`)
        .send({ override: true, step_number: 1, comments: "yes" });

      expect(res.status).toBe(409);
      expect(res.body.data).toMatch(/AI action/);
      expect(await copyState(requestId)).toBe("Pending");
      expect(await actionState(approvalId)).toBe("pending_approval");
      expect(executed).toBe(0);
    });

    it("has its copy closed by the migration once decided", async () => {
      const migration = require("../../database/migrations/20261225094000-close-decided-ai-action-copies.js");
      const copies: Record<string, { approvalId: string; requestId: number }> = {};
      for (const state of ["completed", "rejected", "failed", "pending_approval", "executing"]) {
        const copy = await submit();
        await sequelize.query("UPDATE ai_action_approvals SET state = :state WHERE id = :id", {
          replacements: { state, id: copy.approvalId },
        });
        copies[state] = copy;
      }

      await sequelize.query("UPDATE ai_action_approvals SET updated_at = '2026-01-02T03:04:05Z'");

      await migration.up(sequelize.getQueryInterface());
      await migration.up(sequelize.getQueryInterface());

      // Compared in the database: these columns carry no time zone.
      const [dated] = await select(
        `SELECT ar.updated_at = a.updated_at::timestamp AS request,
                s.date_completed = a.updated_at::timestamp AS step
           FROM approval_requests ar
           JOIN approval_request_steps s ON s.request_id = ar.id
           JOIN ai_action_approvals a ON a.approval_request_id = ar.id
          WHERE ar.id = :id`,
        { id: copies.completed.requestId },
      );
      expect(dated).toEqual({ request: true, step: true });

      const result: Record<string, unknown[]> = {};
      for (const [state, { requestId }] of Object.entries(copies)) {
        const [step] = await select(
          "SELECT status FROM approval_request_steps WHERE request_id = :requestId",
          { requestId },
        );
        result[state] = [await copyState(requestId), step.status];
      }
      expect(result).toEqual({
        completed: ["Approved", "Completed"],
        rejected: ["Rejected", "Rejected"],
        failed: ["Rejected", "Rejected"],
        pending_approval: ["Pending", "Pending"],
        executing: ["Pending", "Pending"],
      });
    });

    it("cannot be rejected in the queue once it has run", async () => {
      const { approvalId, requestId } = await submit();
      await approveAction(orgId, approvalId, admin);
      // A pending copy of an action that already ran.
      await sequelize.query("UPDATE approval_requests SET status = 'Pending' WHERE id = :id", {
        replacements: { id: requestId },
      });

      expect((await rejectInQueue(requestId)).status).toBe(409);
      expect(await copyState(requestId)).toBe("Pending");
    });
  });
});
