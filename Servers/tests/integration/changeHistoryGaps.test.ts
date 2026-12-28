jest.setTimeout(60000);
// Saving a Jira Assets connection encrypts the API token, and
// tools/createSecureValue reads the algorithm when it loads.
process.env.ENCRYPTION_ALGORITHM ??= "aes-256-cbc";

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser, seedFrameworks } from "./helpers";
import { createTestApp, testRequest } from "./setup";
import {
  createTestProject,
  createTestProjectFramework,
  createTestRisk,
  createTestTask,
  createTestVendor,
  createTestVendorRisk,
  linkRiskToProject,
} from "../factories";
import { approveAction } from "../../advisor/approval/approvalGateway";
import { writeToolExecutors } from "../../advisor/confirmation/createWriteTool";
// Importing the modules registers their write tools with the executor map.
import { availableTaskTools } from "../../advisor/functions/taskFunctions";
import "../../advisor/functions/riskFunctions";
import "../../advisor/functions/datasetFunctions";
import "../../advisor/functions/modelRiskFunctions";
import "../../advisor/functions/policyFunctions";
import "../../advisor/functions/incidentFunctions";
import { executeCreateTask } from "../../advisor/aiActions/createTask/execute";
import { executeUpdateTask } from "../../advisor/aiActions/updateTask/execute";
import { executeDeleteTask } from "../../advisor/aiActions/deleteTask/execute";
import { executeCreateRisk } from "../../advisor/aiActions/createRisk/execute";
import { executeUpdateRisk } from "../../advisor/aiActions/updateRisk/execute";
import type { AiActionExecuteContext } from "../../advisor/aiActions/types";
import {
  getFieldLabel,
  recordEntityCreation,
  recordMultipleFieldChanges,
} from "../../utils/changeHistory.base.utils";
import { runInSavepoint } from "../../config/changeHistory.config";
import { MODEL_WRITE_REFUSED } from "../../advisor/functions/modelWriteScope";
import { archiveRiskQuery, archiveRisksInBulkQuery } from "../../utils/risk.utils";
import { SYSTEM_RISK_VIEWER } from "../../utils/riskVisibility.utils";
import { recordDatasetCreation } from "../../utils/datasetChangeHistory.utils";
import { JiraAssetsClient } from "../../extensions/jira-assets/jira.client";
import {
  importObjects,
  runJiraSync,
  saveConfig,
} from "../../extensions/jira-assets/jiraAssets.service";
import { jiraAssetsSyncProvider } from "../../extensions/jira-assets/jiraAssets.syncProvider";
import { claimRun, createRunContext } from "../../extensions/sync-engine/claim";
import { RunSupersededError } from "../../extensions/sync-engine/errors";
import { registerSyncProvider } from "../../extensions/sync-engine/registry";
import { insertClassificationRunQuery } from "../../utils/euAiActClassification.utils";
import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import { ensureEuAiActOrganizationFrameworkQuery } from "../../utils/euAiActOrganization.utils";
import {
  addFrameworkToProjectQuery,
  deleteFrameworkFromProjectQuery,
} from "../../utils/framework.utils";
import {
  createPendingFrameworksForApprovedUseCase,
  tryAutoApproveRequestQuery,
} from "../../utils/approvalRequest.utils";
import { addFrameworkToUseCase } from "../../services/useCaseFramework.service";
import { createOrgUseCaseTemplate } from "../../services/orgUseCaseTemplate.service";
import { applyMissingItems } from "../../services/useCaseTemplateApply.service";
import { lockUseCaseForTemplate } from "../../utils/orgUseCaseTemplate.utils";
import { updateControlEUByIdQuery } from "../../utils/eu.utils";
import { updateProjectUpdatedByIdQuery } from "../../utils/project.utils";
import { deletePolicyByIdQuery } from "../../utils/policyManager.utils";
import { deleteProjectWithSideEffects } from "../../utils/projectDeletion.utils";
import { deleteUserAccountQuery, removeUserFromOrganizationQuery } from "../../utils/user.utils";

/** Writes that used to leave no change history: each one names who asked for it. */

const ADMIN_ROLE = 1;
const REVIEWER_ROLE = 2;
const EDITOR_ROLE = 3;
const AUDITOR_ROLE = 4;

interface HistoryRow {
  action: string;
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  changed_by_user_id: number | null;
  changed_by_system: boolean;
}

const historyOf = (table: string, fk: string, id: number) =>
  sequelize.query<HistoryRow>(
    `SELECT action, field_name, old_value, new_value, changed_by_user_id, changed_by_system
       FROM ${table} WHERE ${fk} = :id ORDER BY id`,
    { replacements: { id }, type: QueryTypes.SELECT },
  );

const append = appendToAuditLedger as jest.Mock;

/** tests/integration/setup.ts mocks the ledger append; the enclosing describe gets the real one. */
const useRealLedger = () => {
  const { appendToAuditLedger: realAppend } = jest.requireActual("../../utils/auditLedger.utils");
  beforeEach(() => {
    append.mockReset();
    append.mockImplementation(realAppend);
  });
  afterEach(() => {
    append.mockReset();
    append.mockResolvedValue(undefined);
  });
};

/** One record's ledger entries, once the appends, which nothing awaits, are done. */
const ledgerOf = async (organizationId: number, entityType: string, id: number) => {
  await Promise.all(append.mock.results.map((result) => result.value));
  return sequelize.query<{ action: string; field_name: string }>(
    `SELECT action, field_name FROM audit_ledger
      WHERE organization_id = :organizationId AND entity_type = :entityType AND entity_id = :id
      ORDER BY id`,
    { replacements: { organizationId, entityType, id }, type: QueryTypes.SELECT },
  );
};

/** Waits until `count` appends have started: a bulk write starts each after the one before. */
const waitForAppends = async (count: number) => {
  for (let i = 0; i < 200 && append.mock.calls.length < count; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  expect(append).toHaveBeenCalledTimes(count);
};

/** Makes every INSERT into a history table a real database error, until restored. */
const failHistoryInsert = (table: string): (() => void) => {
  const query = sequelize.query.bind(sequelize) as (...args: any[]) => Promise<any>;
  const spy = jest
    .spyOn(sequelize, "query")
    .mockImplementation(((sql: any, options: any) =>
      new RegExp(`INSERT INTO "?${table}"?`).test(String(sql))
        ? query("SELECT 1 / 0", { transaction: options.transaction })
        : query(sql, options)) as any);
  return () => spy.mockRestore();
};

let seeded = 0;
/** One organization with two Admins: the one who asks and the one who approves. */
const seed = async () => {
  seeded += 1;
  const tag = `history-${Date.now()}-${seeded}`;
  const orgId = await createTestOrganization(tag);
  const requester = await createTestUser(orgId, ADMIN_ROLE, `${tag}-req@test.com`, "Pw1!x");
  const approver = await createTestUser(orgId, ADMIN_ROLE, `${tag}-app@test.com`, "Pw1!x");
  return { orgId, requester, approver };
};

let orgId: number;
let requester: number;
let approver: number;

/** Runs an Advisor write tool as the approval gateway does once approved. */
const run = (name: string, params: Record<string, unknown>): Promise<any> =>
  writeToolExecutors.get(name)!(params, orgId);

/** The context an approved AI action executes with. */
const approved = <T>(inputParams: T, transaction: Transaction): AiActionExecuteContext<T> => ({
  requesterId: requester,
  organizationId: orgId,
  transaction,
  inputParams,
  approvalRequestId: 1,
});

// The hooks sit in a describe because a file-level afterAll would run after
// the shared test setup has closed the database connection.
describe("change history gaps", () => {
  beforeAll(async () => {
    await cleanupDatabase();
    await seedFrameworks();
    ({ orgId, requester, approver } = await seed());
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  describe("who may change a task through the Advisor", () => {
    const CHANGE_TASKS = "Not done: your role does not allow changing tasks.";
    const CREATE_TASKS = "Not done: your role does not allow creating tasks.";
    const SCHEDULE = "Only admin and creator can update due_date and priority";
    const DELETE = "Only task creator or admin can delete tasks";
    const USE_DELETE = "To delete a task, use the delete task tool.";
    const CREATED_DELETED = "A new task cannot be created as deleted.";
    // Each is stored as Deleted: an array value is written as its elements.
    const DELETED_FORMS = ["Deleted", ["Deleted"], [["Deleted"]]];
    const RESTORE = "Only task creator or admin can restore tasks";
    const ASSIGNEES =
      "Only task creator, admin, or a user with task edit permission can change assignees";

    type Person =
      | "creator"
      | "assignedEditor"
      | "assignedReviewer"
      | "assignedAuditor"
      | "outsideEditor"
      | "admin"
      | "nonMember";
    let people: Record<Person, number>;
    let candidate: number;
    let otherOrgId: number;
    let made = 0;

    const user = (org: number, role: number) =>
      createTestUser(org, role, `task-rights-${Date.now()}-${(made += 1)}@test.com`, "Pw1!x");

    beforeAll(async () => {
      const other = await seed();
      otherOrgId = other.orgId;
      people = {
        // An Auditor: creating the task is enough, whatever the role.
        creator: await user(orgId, AUDITOR_ROLE),
        assignedEditor: await user(orgId, EDITOR_ROLE),
        assignedReviewer: await user(orgId, REVIEWER_ROLE),
        assignedAuditor: await user(orgId, AUDITOR_ROLE),
        outsideEditor: await user(orgId, EDITOR_ROLE),
        admin: requester,
        nonMember: other.requester,
      };
      candidate = await user(orgId, EDITOR_ROLE);
    });

    const assign = (taskId: number, userId: number) =>
      sequelize.query(
        `INSERT INTO task_assignees (organization_id, task_id, user_id)
         VALUES (:orgId, :taskId, :userId)`,
        { replacements: { orgId, taskId, userId } },
      );

    const taskFor = async (status = "Open"): Promise<number> => {
      const id = await createTestTask(orgId, { creator_id: people.creator, status });
      await assign(id, people.assignedEditor);
      await assign(id, people.assignedReviewer);
      await assign(id, people.assignedAuditor);
      return id;
    };

    const stateOf = async (id: number) => ({
      task: await sequelize.query(`SELECT * FROM tasks WHERE id = :id`, {
        replacements: { id },
        type: QueryTypes.SELECT,
      }),
      assignees: await sequelize.query(
        `SELECT * FROM task_assignees WHERE task_id = :id ORDER BY id`,
        { replacements: { id }, type: QueryTypes.SELECT },
      ),
      history: await historyOf("task_change_history", "task_id", id),
    });

    const approvalCount = async () =>
      (
        await sequelize.query<{ count: number }>(
          `SELECT COUNT(*)::int AS count FROM ai_action_approvals WHERE organization_id = :orgId`,
          { replacements: { orgId }, type: QueryTypes.SELECT },
        )
      )[0].count;

    /** Approved by an Admin, asked for by `person`. */
    const approvedFor = (name: string, person: Person, params: Record<string, unknown>) =>
      run(name, { ...params, _userId: approver, _requesterId: people[person] });

    const ask = (name: string, person: Person, params: Record<string, unknown>) =>
      availableTaskTools[name]({ ...params, _userId: people[person] }, orgId);

    type Case = {
      tool: string;
      extra: () => Record<string, unknown>;
      status?: string;
      allowed: Person[];
      refused: Array<[Person, string]>;
    };
    const involved: Person[] = [
      "creator",
      "assignedEditor",
      "assignedReviewer",
      "assignedAuditor",
      "admin",
    ];
    const creatorAndAdmin = (message: string): Pick<Case, "allowed" | "refused"> => ({
      allowed: ["creator", "admin"],
      refused: [
        ["assignedEditor", message],
        ["assignedReviewer", message],
        ["assignedAuditor", message],
      ],
    });
    const CASES: Array<[string, Case]> = [
      ...["title", "description", "category"].map((field): [string, Case] => [
        `update ${field}`,
        {
          tool: "agent_update_task",
          extra: () => ({ [field]: "Changed" }),
          allowed: involved,
          refused: [],
        },
      ]),
      [
        "update status",
        {
          tool: "agent_update_task",
          extra: () => ({ status: "Completed" }),
          allowed: involved,
          refused: [],
        },
      ],
      [
        "status tool",
        {
          tool: "agent_update_task_status",
          extra: () => ({ status: "Completed" }),
          allowed: involved,
          refused: [],
        },
      ],
      [
        "update due date",
        {
          tool: "agent_update_task",
          extra: () => ({ due_date: "2027-03-01" }),
          ...creatorAndAdmin(SCHEDULE),
        },
      ],
      [
        "update title and priority together",
        {
          tool: "agent_update_task",
          extra: () => ({ title: "Changed", priority: "High" }),
          ...creatorAndAdmin(SCHEDULE),
        },
      ],
      [
        "priority tool",
        {
          tool: "agent_set_task_priority",
          extra: () => ({ priority: "High" }),
          ...creatorAndAdmin(SCHEDULE),
        },
      ],
      [
        "update status to Deleted",
        {
          tool: "agent_update_task",
          extra: () => ({ status: "Deleted" }),
          allowed: [],
          refused: involved.map((person) => [person, USE_DELETE]),
        },
      ],
      [
        "status tool to Deleted",
        {
          tool: "agent_update_task_status",
          extra: () => ({ status: "Deleted" }),
          allowed: [],
          refused: involved.map((person) => [person, USE_DELETE]),
        },
      ],
      ["delete", { tool: "agent_delete_task", extra: () => ({}), ...creatorAndAdmin(DELETE) }],
      [
        "restore",
        {
          tool: "agent_restore_task",
          extra: () => ({}),
          status: "Deleted",
          ...creatorAndAdmin(RESTORE),
        },
      ],
      [
        "assign",
        {
          tool: "agent_assign_task",
          extra: () => ({ assigned_to: candidate }),
          allowed: ["creator", "assignedEditor", "admin"],
          refused: [
            ["assignedReviewer", ASSIGNEES],
            ["assignedAuditor", ASSIGNEES],
          ],
        },
      ],
    ];

    it.each(CASES)("%s: follows the task screen", async (_label, testCase) => {
      const { tool, extra, status, allowed, refused } = testCase;
      for (const person of allowed) {
        const id = await taskFor(status);
        const before = await stateOf(id);
        const result = await approvedFor(tool, person, { task_id: id, ...extra() });
        expect(result?.success).not.toBe(false);
        const after = await stateOf(id);
        expect({ person, after }).not.toEqual({ person, after: before });
        const written = after.history.slice(before.history.length);
        expect(written.every((row) => row.changed_by_user_id === people[person])).toBe(true);
      }

      const id = await taskFor(status);
      const before = await stateOf(id);
      const approvals = await approvalCount();
      const params = { task_id: id, ...extra() };
      for (const [person, message] of [...refused, ["nonMember", CHANGE_TASKS] as const]) {
        const refusal = { success: false, message };
        // Before anyone is asked to approve it, and again when an Admin did.
        expect({ person, result: await ask(tool, person, params) }).toEqual({
          person,
          result: refusal,
        });
        expect({ person, result: await approvedFor(tool, person, params) }).toEqual({
          person,
          result: refusal,
        });
      }
      expect(await run(tool, params)).toEqual({ success: false, message: CHANGE_TASKS });
      expect(await availableTaskTools[tool](params, orgId)).toEqual({
        success: false,
        message: CHANGE_TASKS,
      });
      expect(await stateOf(id)).toEqual(before);
      expect(await approvalCount()).toBe(approvals);
    });

    it.each(CASES)(
      "%s: a task the person cannot see reads as missing",
      async (_label, testCase) => {
        const { tool, extra, status } = testCase;
        const hidden = await taskFor(status);
        const missing = 2147483000;
        const before = await stateOf(hidden);
        const answer = async (task_id: number) => {
          const params = { task_id, ...extra() };
          const asked = await ask(tool, "outsideEditor", params);
          const ran = await approvedFor(tool, "outsideEditor", params).catch(
            (error: Error) => error.message,
          );
          return JSON.parse(JSON.stringify({ asked, ran }).split(String(task_id)).join("ID"));
        };

        const forHidden = await answer(hidden);
        expect(forHidden).toEqual(await answer(missing));
        expect(forHidden.asked).toEqual({
          success: false,
          message: expect.stringContaining("Task #ID not found"),
        });
        expect(forHidden.ran).toContain("Task #ID not found");
        expect(await stateOf(hidden)).toEqual(before);
      },
    );

    it.each(["agent_update_task", "agent_update_task_status"])(
      "%s refuses a status that is not one of the task statuses, also from an Admin",
      async (tool) => {
        const id = await taskFor();
        const before = await stateOf(id);
        for (const [status, message] of [
          ["Archived", "Invalid status"],
          [["Completed"], "Invalid status"],
          ...DELETED_FORMS.map((form) => [form, USE_DELETE]),
        ]) {
          const refusal = { success: false, message };
          const params = { task_id: id, status };
          expect(await ask(tool, "admin", params)).toEqual(refusal);
          expect(await approvedFor(tool, "admin", params)).toEqual(refusal);
        }
        expect(await stateOf(id)).toEqual(before);
      },
    );

    it("a rule that approves updates by itself does not let one delete a task", async () => {
      const id = await taskFor();
      const before = await stateOf(id);
      const [rule] = await sequelize.query<{ id: number }>(
        `INSERT INTO ai_approval_rules
           (organization_id, name, conditions, event_type, priority, created_by)
         VALUES (:orgId, 'approve-updates', :conditions, 'auto-approve', 900, :requester)
         RETURNING id`,
        {
          replacements: {
            orgId,
            requester,
            conditions: JSON.stringify({
              all: [{ fact: "operation_type", operator: "equal", value: "update" }],
            }),
          },
          type: QueryTypes.SELECT,
        },
      );
      try {
        const approvals = await approvalCount();
        for (const tool of ["agent_update_task", "agent_update_task_status"]) {
          for (const status of DELETED_FORMS) {
            for (const person of ["admin", "creator"] as const) {
              expect(await ask(tool, person, { task_id: id, status })).toEqual({
                success: false,
                message: USE_DELETE,
              });
            }
          }
        }
        expect(await stateOf(id)).toEqual(before);
        expect(await approvalCount()).toBe(approvals);

        // The rule is in force: another status is set at once, a deletion still waits.
        const params = { task_id: id, status: "Completed" };
        expect(await ask("agent_update_task_status", "admin", params)).toMatchObject({
          id,
          status: "Completed",
        });
        expect(await ask("agent_delete_task", "admin", { task_id: id })).toMatchObject({
          confirmation_required: true,
        });
      } finally {
        await sequelize.query(`DELETE FROM ai_approval_rules WHERE id = :id`, {
          replacements: { id: rule.id },
        });
      }
    });

    it("only the restore tool takes a task out of Deleted", async () => {
      const id = await taskFor("Deleted");
      const before = await stateOf(id);
      const approvals = await approvalCount();
      const message = `Task #${id} not found`;
      for (const [tool, extra] of [
        ["agent_update_task", { status: "Open" }],
        ["agent_update_task", { title: "Changed" }],
        ["agent_update_task", { status: "Deleted" }],
        ["agent_update_task_status", { status: "Open" }],
        ["agent_update_task_status", { status: "Deleted" }],
        ["agent_set_task_priority", { priority: "High" }],
        ["agent_assign_task", { assigned_to: candidate }],
      ] as const) {
        const params = { task_id: id, ...extra };
        expect(await ask(tool, "admin", params)).toEqual({ success: false, message });
        await expect(approvedFor(tool, "admin", params)).rejects.toThrow(message);
      }
      expect(await stateOf(id)).toEqual(before);
      expect(await approvalCount()).toBe(approvals);
    });

    it("an unchanged assignee is accepted from anyone who sees the task, and not rewritten", async () => {
      const id = await taskFor();
      const before = await stateOf(id);
      expect(
        await approvedFor("agent_assign_task", "assignedAuditor", {
          task_id: id,
          assigned_to: people.assignedEditor,
        }),
      ).toEqual({ task_id: id, assigned_to: people.assignedEditor, success: true });
      expect(await stateOf(id)).toEqual(before);
    });

    it("an assignee who is not a member is refused before anyone is asked to approve", async () => {
      const id = await taskFor();
      const before = await stateOf(id);
      const approvals = await approvalCount();
      for (const assigned_to of [people.nonMember, "abc"]) {
        const message = `User #${assigned_to} is not a member of this organization`;
        for (const [tool, params, denied] of [
          ["agent_assign_task", { task_id: id, assigned_to }, ASSIGNEES],
          ["agent_create_task", { title: "Not created", assigned_to }, CREATE_TASKS],
        ] as const) {
          expect(await ask(tool, "admin", params)).toEqual({ success: false, message });
          await expect(approvedFor(tool, "admin", params)).rejects.toThrow(message);
          // Permission first: someone who may not do this learns nothing about the assignee.
          expect(await ask(tool, "assignedAuditor", params)).toEqual({
            success: false,
            message: denied,
          });
        }
      }
      expect(await stateOf(id)).toEqual(before);
      expect(await approvalCount()).toBe(approvals);

      const asked = { task_id: id, assigned_to: candidate };
      expect(await ask("agent_assign_task", "admin", asked)).toEqual(
        expect.objectContaining({ confirmation_required: true }),
      );
    });

    it("a requester demoted or removed while the approval waited is refused", async () => {
      const asker = await user(orgId, ADMIN_ROLE);
      const id = await createTestTask(orgId, { creator_id: people.creator });
      await assign(id, asker);
      const before = await stateOf(id);
      const askForPriority = async (): Promise<string> => {
        const asked = (await availableTaskTools.agent_set_task_priority(
          { task_id: id, priority: "High", _userId: asker },
          orgId,
        )) as { confirmation_required: boolean; confirmation_id: string };
        expect(asked.confirmation_required).toBe(true);
        return asked.confirmation_id;
      };
      const [first, second] = [await askForPriority(), await askForPriority()];

      await sequelize.query(
        `UPDATE organization_members SET role_id = :role
          WHERE organization_id = :orgId AND user_id = :asker`,
        { replacements: { role: EDITOR_ROLE, orgId, asker } },
      );
      expect(await approveAction(orgId, first, approver)).toEqual({
        success: false,
        error: SCHEDULE,
      });

      // An account must belong to some organization, so they stay in another one.
      await sequelize.query(
        `INSERT INTO organization_members (organization_id, user_id, role_id)
         VALUES (:otherOrgId, :asker, :role)`,
        { replacements: { otherOrgId, asker, role: ADMIN_ROLE } },
      );
      await sequelize.query(
        `DELETE FROM organization_members WHERE organization_id = :orgId AND user_id = :asker`,
        { replacements: { orgId, asker } },
      );
      expect(await approveAction(orgId, second, approver)).toEqual({
        success: false,
        error: CHANGE_TASKS,
      });
      expect(await stateOf(id)).toEqual(before);
    });

    it("creating a task needs task.edit, and the requester becomes its creator", async () => {
      const count = async () =>
        (
          await sequelize.query<{ count: number }>(
            `SELECT COUNT(*)::int AS count FROM tasks WHERE organization_id = :orgId`,
            { replacements: { orgId }, type: QueryTypes.SELECT },
          )
        )[0].count;
      const before = await count();
      const approvals = await approvalCount();
      const params = { title: "Asked for", assigned_to: candidate };
      const refusal = { success: false, message: CREATE_TASKS };
      for (const person of ["assignedReviewer", "assignedAuditor", "nonMember"] as const) {
        expect(await ask("agent_create_task", person, params)).toEqual(refusal);
        expect(await approvedFor("agent_create_task", person, params)).toEqual(refusal);
      }
      expect(await run("agent_create_task", params)).toEqual(refusal);
      for (const status of DELETED_FORMS) {
        const asDeleted = { ...params, status };
        const refused = { success: false, message: CREATED_DELETED };
        expect(await ask("agent_create_task", "admin", asDeleted)).toEqual(refused);
        expect(await approvedFor("agent_create_task", "admin", asDeleted)).toEqual(refused);
        expect(await ask("agent_create_task", "assignedAuditor", asDeleted)).toEqual(refusal);
      }
      expect(await count()).toBe(before);
      expect(await approvalCount()).toBe(approvals);

      for (const person of ["outsideEditor", "admin"] as const) {
        const created = await approvedFor("agent_create_task", person, params);
        expect(created.creator_id).toBe(people[person]);
        const { assignees, history } = await stateOf(created.id);
        expect(assignees).toEqual([expect.objectContaining({ user_id: candidate })]);
        expect(history.length).toBeGreaterThan(0);
        expect(history.every((row) => row.changed_by_user_id === people[person])).toBe(true);
      }
    });
  });

  describe("tasks changed by the Advisor", () => {
    const tasks = (id: number) => historyOf("task_change_history", "task_id", id);
    let asked: { _userId: number; _requesterId: number };

    beforeAll(() => {
      asked = { _userId: approver, _requesterId: requester };
    });

    const newTask = async (): Promise<number> =>
      (await run("agent_create_task", { title: "Review", priority: "High", ...asked })).id;

    const approvedTask = async (): Promise<number> => {
      const { entityId } = await sequelize.transaction((transaction) =>
        executeCreateTask(
          approved(
            {
              title: "Approved",
              priority: "High",
              status: "Open",
              due_date: "2027-03-01",
              assignees: [approver],
              categories: ["audit"],
            },
            transaction,
          ),
        ),
      );
      return entityId;
    };

    it("records an Advisor task from creation to restore under the person who asked", async () => {
      const id = await newTask();
      await run("agent_update_task", { task_id: id, title: "Review again", ...asked });
      await run("agent_update_task_status", { task_id: id, status: "In Progress", ...asked });
      await run("agent_set_task_priority", { task_id: id, priority: "Low", ...asked });
      await run("agent_delete_task", { task_id: id, ...asked });
      await run("agent_restore_task", { task_id: id, ...asked });

      const rows = await tasks(id);
      expect(rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ action: "created", field_name: "Title", new_value: "Review" }),
          expect.objectContaining({
            action: "updated",
            field_name: "Title",
            old_value: "Review",
            new_value: "Review again",
          }),
          expect.objectContaining({
            action: "updated",
            field_name: "Status",
            old_value: "Open",
            new_value: "In Progress",
          }),
          expect.objectContaining({
            action: "updated",
            field_name: "Priority",
            old_value: "High",
            new_value: "Low",
          }),
          expect.objectContaining({ action: "deleted", field_name: "Task" }),
          expect.objectContaining({
            action: "updated",
            field_name: "Task",
            old_value: "Deleted",
            new_value: "Active",
          }),
        ]),
      );
      expect(rows.every((r) => r.changed_by_user_id === requester && !r.changed_by_system)).toBe(
        true,
      );
    });

    it("writes no row when the value is unchanged", async () => {
      const id = await newTask();
      const values = { task_id: id, category: "audit", due_date: "2027-03-01", ...asked };
      await run("agent_update_task", values);
      const before = await tasks(id);
      expect(before.map((r) => r.field_name)).toEqual(
        expect.arrayContaining(["Categories", "Due date"]),
      );

      await run("agent_set_task_priority", { task_id: id, priority: "High", ...asked });
      await run("agent_update_task", values);
      expect(await tasks(id)).toEqual(before);
    });

    it("refuses a change with no acting user, which records nothing", async () => {
      const id = await newTask();
      const before = await tasks(id);
      const refused = {
        success: false,
        message: "Not done: your role does not allow changing tasks.",
      };
      expect(await run("agent_set_task_priority", { task_id: id, priority: "Low" })).toEqual(
        refused,
      );
      expect(await run("agent_delete_task", { task_id: id })).toEqual(refused);
      expect(await tasks(id)).toEqual(before);
    });

    it("writes no row for a task of another organization", async () => {
      const other = await seed();
      const otherOrgTask = await createTestTask(other.orgId, { creator_id: other.requester });
      await expect(run("agent_delete_task", { task_id: otherOrgTask, ...asked })).rejects.toThrow(
        "not found",
      );
      await expect(
        run("agent_update_task", { task_id: otherOrgTask, title: "Taken", ...asked }),
      ).rejects.toThrow("not found");
      expect(await tasks(otherOrgTask)).toEqual([]);
    });

    it("records approved create, update and delete actions under the requester", async () => {
      const id = await approvedTask();
      // The unchanged priority and due date must not show as changes.
      await sequelize.transaction((transaction) =>
        executeUpdateTask(
          approved(
            { task_id: id, title: "Renamed", priority: "High", due_date: "2027-03-01" },
            transaction,
          ),
        ),
      );
      await sequelize.transaction((transaction) =>
        executeDeleteTask(approved({ task_id: id }, transaction)),
      );

      const rows = await tasks(id);
      expect(rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            action: "created",
            field_name: "Title",
            new_value: "Approved",
          }),
        ]),
      );
      expect(rows.filter((r) => r.action !== "created")).toEqual([
        expect.objectContaining({
          action: "updated",
          field_name: "Title",
          old_value: "Approved",
          new_value: "Renamed",
        }),
        expect.objectContaining({ action: "deleted", field_name: "Task" }),
      ]);
      expect(rows.every((r) => r.changed_by_user_id === requester)).toBe(true);
    });

    it("records one deletion when an already deleted task is deleted again", async () => {
      const id = await approvedTask();
      for (let i = 0; i < 2; i += 1) {
        await expect(
          sequelize.transaction((transaction) =>
            executeDeleteTask(approved({ task_id: id }, transaction)),
          ),
        ).resolves.toEqual({ entityId: id });
      }
      expect((await tasks(id)).filter((r) => r.action === "deleted")).toHaveLength(1);
    });

    it("leaves no history when the approval's transaction rolls back", async () => {
      const id = await approvedTask();
      const transaction = await sequelize.transaction();
      try {
        await executeDeleteTask(approved({ task_id: id }, transaction));
      } finally {
        await transaction.rollback();
      }
      const rows = await tasks(id);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.filter((r) => r.action === "deleted")).toEqual([]);
    });

    it("records the review task that an approved risk creates", async () => {
      await sequelize.transaction((transaction) =>
        executeCreateRisk(
          approved(
            {
              risk_name: "Biased ranking",
              risk_description: "Ranks some groups lower",
              ai_lifecycle_phase: "Deployment & integration",
              risk_category: ["Data privacy risk"],
              impact: "Unfair outcomes",
            },
            transaction,
          ),
        ),
      );
      const [reviewTask] = await sequelize.query<{ id: number }>(
        `SELECT id FROM tasks WHERE organization_id = :orgId AND title = 'Review: Biased ranking'`,
        { replacements: { orgId }, type: QueryTypes.SELECT },
      );
      expect((await tasks(reviewTask.id))[0]).toMatchObject({
        action: "created",
        field_name: "Title",
        changed_by_user_id: requester,
      });
    });
  });

  describe("risks changed by the Advisor", () => {
    const risks = (id: number) => historyOf("project_risk_change_history", "project_risk_id", id);
    const updates = async (id: number) =>
      (await risks(id)).filter((row) => row.action === "updated");
    const label = (field: string) => getFieldLabel("risk", field);
    let asked: { _userId: number; _requesterId: number };
    let projectId: number;

    beforeAll(async () => {
      asked = { _userId: approver, _requesterId: requester };
      projectId = await createTestProject(orgId, requester);
    });

    const newRisk = async (): Promise<number> =>
      (
        await run("agent_create_risk", {
          risk_name: "Bias",
          project_id: projectId,
          category: "Legal risk",
          deadline: "2027-03-01",
          ...asked,
        })
      ).id;

    it("records Advisor risk create, update, owner, status and delete under the person who asked", async () => {
      const id = await newRisk();
      // The unchanged severity and category must not show as changes.
      await run("agent_update_risk", {
        risk_id: id,
        risk_name: "Bias in ranking",
        severity: "Moderate",
        category: "Legal risk",
        ...asked,
      });
      await run("agent_assign_risk_owner", { risk_id: id, owner_user_id: approver, ...asked });
      await run("agent_change_risk_status", { risk_id: id, status: "In Progress", ...asked });
      await run("agent_delete_risk", { risk_id: id, ...asked });

      const rows = await risks(id);
      const created = rows.filter((r) => r.action === "created");
      expect(created).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field_name: label("risk_name"), new_value: "Bias" }),
          expect.objectContaining({ field_name: label("severity"), new_value: "Moderate" }),
        ]),
      );
      // Once per field: neither query records on its own as well.
      expect(new Set(created.map((r) => r.field_name)).size).toBe(created.length);
      expect(rows.filter((r) => r.action !== "created")).toEqual([
        expect.objectContaining({
          action: "updated",
          field_name: label("risk_name"),
          old_value: "Bias",
          new_value: "Bias in ranking",
        }),
        expect.objectContaining({ action: "updated", field_name: label("risk_owner") }),
        expect.objectContaining({
          action: "updated",
          field_name: label("mitigation_status"),
          new_value: "In Progress",
        }),
        expect.objectContaining({ action: "deleted", field_name: "Risk" }),
      ]);
      expect(rows.every((r) => r.changed_by_user_id === requester && !r.changed_by_system)).toBe(
        true,
      );
    });

    it("bulk status: only risks that changed get a row", async () => {
      // An Editor asks, since Admins see every risk.
      const editor = await createTestUser(
        orgId,
        EDITOR_ROLE,
        `history-editor-${Date.now()}@test.com`,
        "Pw1!x",
      );
      const changing = await createTestRisk(orgId);
      const same = await createTestRisk(orgId);
      const hidden = await createTestRisk(orgId);
      await linkRiskToProject(orgId, hidden, await createTestProject(orgId, approver));
      await sequelize.query(
        `UPDATE risks SET mitigation_status = CASE WHEN id = :same THEN 'Completed' ELSE 'Not Started' END::enum_projectrisks_mitigation_status
          WHERE id IN (:ids)`,
        { replacements: { same, ids: [changing, same, hidden] } },
      );

      const result = await run("agent_bulk_update_risk_status", {
        risk_ids: [changing, same, hidden],
        status: "Completed",
        _userId: approver,
        _requesterId: editor,
      });

      expect(result).toEqual({
        updated_ids: [changing, same],
        not_found_ids: [hidden],
        mitigation_status: "Completed",
        message: `2 risk(s) updated successfully. Not found: #${hidden}`,
      });
      expect(await risks(changing)).toEqual([
        expect.objectContaining({
          action: "updated",
          field_name: label("mitigation_status"),
          old_value: "Not Started",
          new_value: "Completed",
          changed_by_user_id: editor,
        }),
      ]);
      expect(await risks(same)).toEqual([]);
      expect(await risks(hidden)).toEqual([]);
    });

    it("bulk status with no acting user is recorded as the system's", async () => {
      const ids = [await createTestRisk(orgId), await createTestRisk(orgId)];
      await run("agent_bulk_update_risk_status", { risk_ids: ids, status: "Completed" });
      for (const id of ids) {
        expect(await risks(id)).toEqual([
          expect.objectContaining({
            action: "updated",
            field_name: label("mitigation_status"),
            changed_by_user_id: null,
            changed_by_system: true,
          }),
        ]);
      }
    });

    it("bulk status changes nothing when its history cannot be written", async () => {
      const ids = [await createTestRisk(orgId), await createTestRisk(orgId)];
      const statuses = () =>
        sequelize.query(`SELECT id, mitigation_status FROM risks WHERE id IN (:ids) ORDER BY id`, {
          replacements: { ids },
          type: QueryTypes.SELECT,
        });
      const before = await statuses();
      const restore = failHistoryInsert("project_risk_change_history");
      try {
        await expect(
          run("agent_bulk_update_risk_status", { risk_ids: ids, status: "Completed", ...asked }),
        ).rejects.toThrow("division by zero");
      } finally {
        restore();
      }
      expect(await statuses()).toEqual(before);
    });

    describe("bulk status in the audit ledger", () => {
      useRealLedger();

      it("adds one entry per changed risk, none for one that already had the value", async () => {
        const changing = [];
        for (let i = 0; i < 5; i += 1) changing.push(await createTestRisk(orgId));
        const same = await createTestRisk(orgId);
        await sequelize.query(
          `UPDATE risks SET mitigation_status = CASE WHEN id = :same THEN 'Completed' ELSE 'Not Started' END::enum_projectrisks_mitigation_status
            WHERE id IN (:ids)`,
          { replacements: { same, ids: [...changing, same] } },
        );
        await run("agent_bulk_update_risk_status", {
          risk_ids: [...changing, same],
          status: "Completed",
          ...asked,
        });

        await waitForAppends(changing.length);
        for (const id of changing) {
          expect(await risks(id)).toEqual([
            expect.objectContaining({ new_value: "Completed", changed_by_user_id: requester }),
          ]);
          expect(await ledgerOf(orgId, "risk", id)).toEqual([
            { action: "updated", field_name: label("mitigation_status") },
          ]);
        }
        expect(await risks(same)).toEqual([]);
        expect(await ledgerOf(orgId, "risk", same)).toEqual([]);
      });
    });

    it("records a risk change with no acting user as the system's", async () => {
      const id = await createTestRisk(orgId);
      await run("agent_change_risk_status", { risk_id: id, status: "Completed" });
      await run("agent_delete_risk", { risk_id: id });
      const system = { changed_by_user_id: null, changed_by_system: true };
      expect(await risks(id)).toEqual([
        expect.objectContaining({ action: "updated", ...system }),
        expect.objectContaining({ action: "deleted", ...system }),
      ]);
    });

    it("writes no row when the risk is of another organization", async () => {
      const other = await seed();
      const id = await createTestRisk(other.orgId);
      for (const [tool, params] of [
        ["agent_update_risk", { risk_name: "Taken" }],
        ["agent_assign_risk_owner", { owner_user_id: requester }],
        ["agent_change_risk_status", { status: "Completed" }],
        ["agent_delete_risk", {}],
      ] as const) {
        await expect(run(tool, { risk_id: id, ...params, ...asked })).rejects.toThrow(
          "Risk not found",
        );
      }
      expect(await risks(id)).toEqual([]);
    });

    it("records an approved risk update under the requester", async () => {
      const id = await newRisk();
      // The unchanged category and deadline must not show as changes.
      await sequelize.transaction((transaction) =>
        executeUpdateRisk(
          approved(
            {
              risk_id: id,
              risk_name: "Renamed",
              risk_category: ["Legal risk" as const],
              deadline: "2027-03-01",
            },
            transaction,
          ),
        ),
      );
      expect(await updates(id)).toEqual([
        expect.objectContaining({
          field_name: label("risk_name"),
          old_value: "Bias",
          new_value: "Renamed",
          changed_by_user_id: requester,
        }),
      ]);
    });

    it("updates an approved risk from the values a concurrent edit just committed", async () => {
      const rescored = await newRisk();
      const resent = await newRisk();
      const concurrent = await sequelize.transaction();
      let executions: Promise<unknown>;
      try {
        await sequelize.query(`UPDATE risks SET severity = 'Catastrophic' WHERE id IN (:ids)`, {
          replacements: { ids: [rescored, resent] },
          transaction: concurrent,
        });
        const execute = (input: Parameters<typeof executeUpdateRisk>[0]["inputParams"]) =>
          sequelize.transaction((transaction) => executeUpdateRisk(approved(input, transaction)));
        executions = Promise.all([
          execute({ risk_id: rescored, likelihood: "Likely" }),
          execute({ risk_id: resent, severity: "Minor" }),
        ]);
        // Both wait for the edit's row locks before it commits.
        for (let waiting = 0, tries = 0; waiting < 2; tries += 1) {
          if (tries === 200) throw new Error("The executions never waited for the concurrent edit");
          await new Promise((resolve) => setTimeout(resolve, 25));
          const [row] = await sequelize.query<{ waiting: number }>(
            `SELECT COUNT(DISTINCT pid)::int AS waiting FROM pg_locks
              WHERE NOT granted
                AND pid IN (SELECT pid FROM pg_stat_activity WHERE datname = current_database())`,
            { type: QueryTypes.SELECT },
          );
          waiting = row.waiting;
        }
      } finally {
        await concurrent.commit();
      }
      await executions;

      const levels = await sequelize.query(
        `SELECT id, risk_level_autocalculated AS level FROM risks WHERE id IN (:ids) ORDER BY id`,
        { replacements: { ids: [rescored, resent] }, type: QueryTypes.SELECT },
      );
      expect(levels).toEqual([
        { id: rescored, level: "Very high risk" },
        { id: resent, level: "Medium risk" },
      ]);
      expect(await updates(resent)).toContainEqual(
        expect.objectContaining({
          field_name: label("severity"),
          old_value: "Catastrophic",
          new_value: "Minor",
        }),
      );
    });

    it("records a system deletion when a risk is archived without a user", async () => {
      const single = await createTestRisk(orgId);
      const bulk = await createTestRisk(orgId);
      await sequelize.transaction((transaction) =>
        archiveRiskQuery(single, orgId, undefined, transaction, { viewer: SYSTEM_RISK_VIEWER }),
      );
      await sequelize.transaction((transaction) =>
        archiveRisksInBulkQuery([bulk], orgId, undefined, transaction),
      );
      for (const id of [single, bulk]) {
        expect(await risks(id)).toEqual([
          expect.objectContaining({
            action: "deleted",
            changed_by_user_id: null,
            changed_by_system: true,
          }),
        ]);
      }
    });

    it("keeps an approved risk when its review task cannot be stored", async () => {
      // Fits risks.risk_name; "Review: " makes it too long for tasks.title.
      const riskName = "R".repeat(250);
      const { entityId } = await sequelize.transaction((transaction) =>
        executeCreateRisk(
          approved(
            {
              risk_name: riskName,
              risk_description: "Ranks some groups lower",
              ai_lifecycle_phase: "Deployment & integration",
              risk_category: ["Data privacy risk"],
              impact: "Unfair outcomes",
            },
            transaction,
          ),
        ),
      );
      const stored = await sequelize.query(`SELECT risk_name FROM risks WHERE id = :entityId`, {
        replacements: { entityId },
        type: QueryTypes.SELECT,
      });
      expect(stored).toEqual([{ risk_name: riskName }]);
    });

    it("keeps an approved risk and its review task when the task's history cannot be written", async () => {
      const restore = failHistoryInsert("task_change_history");
      let entityId: number;
      try {
        ({ entityId } = await sequelize.transaction((transaction) =>
          executeCreateRisk(
            approved(
              {
                risk_name: "Unrecorded review",
                risk_description: "Ranks some groups lower",
                ai_lifecycle_phase: "Deployment & integration",
                risk_category: ["Data privacy risk"],
                impact: "Unfair outcomes",
              },
              transaction,
            ),
          ),
        ));
      } finally {
        restore();
      }
      const stored = await sequelize.query(
        `SELECT t.id AS task_id, r.id AS risk_id
           FROM risks r LEFT JOIN tasks t
             ON t.organization_id = r.organization_id AND t.title = 'Review: Unrecorded review'
          WHERE r.id = :entityId`,
        { replacements: { entityId }, type: QueryTypes.SELECT },
      );
      expect(stored).toEqual([{ risk_id: entityId, task_id: expect.any(Number) }]);
      expect(await historyOf("task_change_history", "task_id", (stored[0] as any).task_id)).toEqual(
        [],
      );
    });
  });

  describe("datasets changed by the Advisor", () => {
    const datasets = (id: number) => historyOf("dataset_change_histories", "dataset_id", id);
    let asked: { _userId: number; _requesterId: number };

    beforeAll(() => {
      asked = { _userId: approver, _requesterId: requester };
    });

    const newDataset = async (): Promise<number> =>
      (await run("agent_register_dataset", { name: "Claims", pii_flag: true, ...asked })).dataset
        .id;

    it("records Advisor dataset register, update and delete under the person who asked", async () => {
      const id = await newDataset();
      // The unchanged contains_pii and status must not show as changes.
      await run("agent_update_dataset", {
        dataset_id: id,
        name: "Claims 2026",
        pii_flag: true,
        status: "Active",
        ...asked,
      });
      await run("agent_delete_dataset", { dataset_id: id, ...asked });

      const rows = await datasets(id);
      expect(rows.map((r) => [r.action, r.field_name, r.old_value, r.new_value])).toEqual([
        ["created", null, null, null],
        ["updated", "name", "Claims", "Claims 2026"],
        ["deleted", null, null, null],
      ]);
      expect(rows.every((r) => r.changed_by_user_id === requester && !r.changed_by_system)).toBe(
        true,
      );
    });

    it("writes no row when an update changes nothing", async () => {
      const id = await newDataset();
      await run("agent_update_dataset", { dataset_id: id, name: "Claims", ...asked });
      expect((await datasets(id)).map((r) => r.action)).toEqual(["created"]);
    });

    it("records nothing when the dataset does not exist", async () => {
      await expect(
        run("agent_update_dataset", { dataset_id: 999999, name: "Taken", ...asked }),
      ).resolves.toEqual({ success: true, dataset: [] });
      await expect(run("agent_delete_dataset", { dataset_id: 999999, ...asked })).resolves.toEqual({
        success: true,
        deleted_dataset: [],
      });
      expect(await datasets(999999)).toEqual([]);
    });

    it("leaves a dataset of another organization and its history alone", async () => {
      const id = await newDataset();
      const other = await seed();
      for (const [tool, params] of [
        ["agent_update_dataset", { name: "Taken" }],
        ["agent_delete_dataset", {}],
      ] as const) {
        await writeToolExecutors.get(tool)!(
          { dataset_id: id, ...params, _userId: other.requester },
          other.orgId,
        );
      }
      expect((await datasets(id)).map((r) => r.action)).toEqual(["created"]);
    });

    it("records a dataset change without a user as the system's", async () => {
      const id = await newDataset();
      await recordDatasetCreation(id, undefined, orgId);
      expect((await datasets(id)).slice(-1)[0]).toMatchObject({
        changed_by_user_id: null,
        changed_by_system: true,
      });
    });
  });

  describe("model risks restored by the Advisor", () => {
    const modelRisks = (id: number) => historyOf("model_risk_change_history", "model_risk_id", id);

    const newModelRisk = async (organizationId: number, deleted: boolean): Promise<number> => {
      const [row] = await sequelize.query<{ id: number }>(
        `INSERT INTO model_risks (organization_id, risk_name, risk_category, risk_level, owner,
           target_date, is_deleted)
         VALUES (:organizationId, 'Drift', 'Performance', 'High', :requester, '2027-03-01', :deleted)
         RETURNING id`,
        { replacements: { organizationId, requester, deleted }, type: QueryTypes.SELECT },
      );
      return row.id;
    };

    const restoration = {
      action: "updated",
      field_name: "Model Risk",
      old_value: "Deleted",
      new_value: "Active",
    };

    it("records an Advisor model risk restore under the person who asked", async () => {
      const id = await newModelRisk(orgId, true);
      await run("agent_restore_model_risk", {
        model_risk_id: id,
        _userId: approver,
        _requesterId: requester,
      });
      expect(await modelRisks(id)).toEqual([
        { ...restoration, changed_by_user_id: requester, changed_by_system: false },
      ]);
    });

    const isDeleted = async (id: number) => {
      const [row] = await sequelize.query<{ is_deleted: boolean }>(
        `SELECT is_deleted FROM model_risks WHERE id = :id`,
        { replacements: { id }, type: QueryTypes.SELECT },
      );
      return row.is_deleted;
    };

    it("refuses a restore with no acting user, or by a role that cannot edit models", async () => {
      const auditor = await createTestUser(
        orgId,
        AUDITOR_ROLE,
        `history-auditor-${Date.now()}@test.com`,
        "Pw1!x",
      );
      const id = await newModelRisk(orgId, true);
      for (const acting of [{}, { _userId: approver, _requesterId: auditor }]) {
        await expect(
          run("agent_restore_model_risk", { model_risk_id: id, ...acting }),
        ).resolves.toEqual({ success: false, message: MODEL_WRITE_REFUSED });
        expect(await isDeleted(id)).toBe(true);
        expect(await modelRisks(id)).toEqual([]);
      }
    });

    it("answers with an error and writes no row when nothing was restored", async () => {
      const live = await newModelRisk(orgId, false);
      const foreign = await newModelRisk((await seed()).orgId, true);
      for (const id of [live, foreign, 999999]) {
        await expect(
          run("agent_restore_model_risk", { model_risk_id: id, _userId: requester }),
        ).rejects.toThrow(
          `Model risk #${id} not found, not deleted, or does not belong to this organization`,
        );
        expect(await modelRisks(id)).toEqual([]);
      }
      expect(await isDeleted(foreign)).toBe(true);
    });
  });

  describe("policies and incidents changed by the Advisor", () => {
    const policies = (id: number) => historyOf("policy_change_history", "policy_id", id);
    const incidents = (id: number) => historyOf("incident_change_history", "incident_id", id);
    let asked: { _userId: number; _requesterId: number };

    beforeAll(() => {
      asked = { _userId: approver, _requesterId: requester };
    });

    it("records a policy from creation to delete under the person who asked", async () => {
      const { id } = await run("agent_create_policy", { policy_name: "Acceptable use", ...asked });
      await run("agent_update_policy", { policy_id: id, policy_name: "AI use", ...asked });
      // Only the history names the requester: the policy keeps the approver.
      const [policy] = await sequelize.query(
        `SELECT author_id, last_updated_by FROM policy_manager WHERE id = :id`,
        { replacements: { id }, type: QueryTypes.SELECT },
      );
      expect(policy).toEqual({ author_id: approver, last_updated_by: approver });
      await run("agent_delete_policy", { policy_id: id, ...asked });

      const rows = await policies(id);
      expect(rows).toContainEqual(
        expect.objectContaining({
          action: "created",
          field_name: "Title",
          new_value: "Acceptable use",
        }),
      );
      expect(rows.filter((r) => r.action !== "created")).toEqual([
        expect.objectContaining({
          action: "updated",
          field_name: "Title",
          old_value: "Acceptable use",
          new_value: "AI use",
        }),
        expect.objectContaining({ action: "deleted", field_name: "Policy" }),
      ]);
      expect(rows.every((r) => r.changed_by_user_id === requester && !r.changed_by_system)).toBe(
        true,
      );
    });

    it("records an incident from creation to delete under the person who asked", async () => {
      const { id } = await run("agent_create_incident", {
        title: "Chatbot",
        description: "Gave unsafe advice to a customer",
        ...asked,
      });
      await run("agent_update_incident", { incident_id: id, title: "Support chatbot", ...asked });
      await run("agent_update_incident_status", {
        incident_id: id,
        status: "Investigating",
        ...asked,
      });
      await run("agent_archive_incident", { incident_id: id, ...asked });
      await run("agent_delete_incident", { incident_id: id, ...asked });

      const rows = await incidents(id);
      const label = (field: string) => getFieldLabel("incident", field);
      expect(rows.some((r) => r.action === "created")).toBe(true);
      expect(rows.filter((r) => r.action !== "created")).toEqual([
        expect.objectContaining({ field_name: label("ai_project"), new_value: "Support chatbot" }),
        expect.objectContaining({ field_name: label("status"), new_value: "Investigating" }),
        expect.objectContaining({ field_name: label("archived"), new_value: "Yes" }),
        expect.objectContaining({ action: "deleted", field_name: "Incident" }),
      ]);
      expect(rows.every((r) => r.changed_by_user_id === requester && !r.changed_by_system)).toBe(
        true,
      );
    });
  });

  describe("the audit ledger entries of several fields written in a savepoint", () => {
    useRealLedger();

    const writers: Array<[string, (id: number, transaction: Transaction) => Promise<void>]> = [
      [
        "recordEntityCreation",
        (id, transaction) =>
          recordEntityCreation(
            "task",
            id,
            requester,
            orgId,
            { title: "Review", priority: "High" },
            transaction,
          ),
      ],
      [
        "recordMultipleFieldChanges",
        (id, transaction) =>
          recordMultipleFieldChanges(
            "task",
            id,
            requester,
            orgId,
            [
              { fieldName: "Title", oldValue: "Draft", newValue: "Review" },
              { fieldName: "Priority", oldValue: "Low", newValue: "High" },
            ],
            transaction,
          ),
      ],
    ];

    it.each(writers)("%s: none when a later field fails", async (_name, write) => {
      const id = await createTestTask(orgId, { creator_id: requester });
      const query = sequelize.query.bind(sequelize) as (...args: any[]) => Promise<any>;
      const spy = jest.spyOn(sequelize, "query").mockImplementation(((sql: any, options: any) =>
        // A real database error, so only the savepoint can save the transaction.
        options?.replacements?.field_name === "Priority"
          ? query("SELECT 1 / 0", { transaction: options.transaction })
          : query(sql, options)) as any);
      try {
        await sequelize.transaction(async (transaction) => {
          await expect(runInSavepoint(() => write(id, transaction), transaction)).rejects.toThrow(
            "division by zero",
          );
        });
      } finally {
        spy.mockRestore();
      }
      expect(await historyOf("task_change_history", "task_id", id)).toEqual([]);
      expect(await ledgerOf(orgId, "task", id)).toEqual([]);
    });

    it.each(writers)("%s: one per field after the commit", async (_name, write) => {
      const id = await createTestTask(orgId, { creator_id: requester });
      await sequelize.transaction(async (transaction) => {
        await runInSavepoint(() => write(id, transaction), transaction);
        expect(append).not.toHaveBeenCalled();
      });
      expect((await ledgerOf(orgId, "task", id)).map((entry) => entry.field_name).sort()).toEqual([
        "Priority",
        "Title",
      ]);
    });
  });

  describe("tasks changed on the screen", () => {
    const tasks = (id: number) => historyOf("task_change_history", "task_id", id);
    const updates = async (id: number) =>
      (await tasks(id)).filter((row) => row.action === "updated");
    const newTask = (status = "Open", organizationId = orgId) =>
      createTestTask(organizationId, { creator_id: requester, status });
    let api: ReturnType<typeof testRequest>;

    beforeAll(async () => {
      api = testRequest(
        await createTestApp({
          bypassAuth: true,
          mockUser: { userId: requester, organizationId: orgId, role: "Admin" },
        }),
      );
    });

    it("records a task restore", async () => {
      const id = await newTask("Deleted");
      expect((await api.put(`/api/tasks/${id}/restore`)).status).toBe(200);
      const restored = {
        action: "updated",
        field_name: "Task",
        old_value: "Deleted",
        new_value: "Active",
        changed_by_user_id: requester,
        changed_by_system: false,
      };
      expect(await tasks(id)).toEqual([restored]);

      // Not deleted any more: refused, and nothing more to record.
      expect((await api.put(`/api/tasks/${id}/restore`)).status).toBe(400);
      expect(await tasks(id)).toEqual([restored]);
    });

    it("records a permanent delete, told apart from the earlier archive", async () => {
      const id = await newTask();
      expect((await api.delete(`/api/tasks/${id}`)).status).toBe(200);
      expect((await api.delete(`/api/tasks/${id}/hard`)).status).toBe(200);

      const [row] = await sequelize.query(`SELECT id FROM tasks WHERE id = :id`, {
        replacements: { id },
        type: QueryTypes.SELECT,
      });
      expect(row).toBeUndefined();
      const deletions = [
        expect.objectContaining({
          action: "deleted",
          field_name: "Task",
          old_value: "Active",
          new_value: "Deleted",
        }),
        expect.objectContaining({
          action: "deleted",
          field_name: "Task",
          old_value: null,
          new_value: "Permanently deleted",
          changed_by_user_id: requester,
        }),
      ];
      expect(await tasks(id)).toEqual(deletions);

      expect((await api.delete(`/api/tasks/${id}/hard`)).status).toBe(404);
      expect(await tasks(id)).toEqual(deletions);
    });

    it("records one deletion when a deleted task is deleted again", async () => {
      const id = await newTask();
      const first = await api.delete(`/api/tasks/${id}`);
      const second = await api.delete(`/api/tasks/${id}`);
      expect(first.status).toBe(200);
      expect([second.status, second.body]).toEqual([first.status, first.body]);
      expect(await tasks(id)).toEqual([
        expect.objectContaining({ action: "deleted", changed_by_user_id: requester }),
      ]);
    });

    it("records two simultaneous requests for the same action once", async () => {
      const [restored, removed] = [await newTask("Deleted"), await newTask()];
      const restores = await Promise.all(
        [1, 2].map(() => api.put(`/api/tasks/${restored}/restore`)),
      );
      const removals = await Promise.all(
        [1, 2].map(() => api.delete(`/api/tasks/${removed}/hard`)),
      );
      // Either request may come first.
      expect(restores.map((res) => res.status).sort()).toEqual([200, 400]);
      expect(removals.map((res) => res.status).sort()).toEqual([200, 404]);
      expect(await tasks(restored)).toHaveLength(1);
      expect(await tasks(removed)).toHaveLength(1);
    });

    it("writes no row for a task of another organization", async () => {
      const foreign = await newTask("Deleted", (await seed()).orgId);
      expect((await api.put(`/api/tasks/${foreign}/restore`)).status).toBe(404);
      expect((await api.delete(`/api/tasks/${foreign}`)).status).toBe(404);
      expect((await api.delete(`/api/tasks/${foreign}/hard`)).status).toBe(404);
      const bulk = await api
        .patch("/api/tasks/bulk")
        .send({ ids: [await newTask(), foreign], action: "mark_complete" });
      expect(bulk.status).toBe(403);
      expect(await tasks(foreign)).toEqual([]);
    });

    it("bulk complete: only tasks that changed get a row", async () => {
      const open = await newTask();
      const inProgress = await newTask("In Progress");
      const alreadyCompleted = await newTask("Completed");
      const archived = await newTask("Deleted");
      const ids = [archived, inProgress, alreadyCompleted, open];

      const res = await api.patch("/api/tasks/bulk").send({ ids, action: "mark_complete" });

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ updated: 4, action: "mark_complete" });
      const completed = (oldValue: string) => ({
        action: "updated",
        field_name: "Status",
        old_value: oldValue,
        new_value: "Completed",
        changed_by_user_id: requester,
        changed_by_system: false,
      });
      expect(await tasks(open)).toEqual([completed("Open")]);
      expect(await tasks(inProgress)).toEqual([completed("In Progress")]);
      expect(await tasks(alreadyCompleted)).toEqual([]);
      expect(await tasks(archived)).toEqual([]);
      const stored = await sequelize.query<{ id: number; status: string }>(
        `SELECT id, status FROM tasks WHERE id IN (:ids) ORDER BY id`,
        { replacements: { ids }, type: QueryTypes.SELECT },
      );
      expect(stored.map((row) => row.status)).toEqual([
        "Completed",
        "Completed",
        "Completed",
        "Deleted",
      ]);
    });

    it("bulk categories: records old and new categories", async () => {
      const [id, other] = [await newTask(), await newTask()];
      const setCategories = (ids: number[], categories: string[]) =>
        api.patch("/api/tasks/bulk").send({ ids, action: "set_categories", categories });

      expect((await setCategories([other], ["audit", "GDPR"])).status).toBe(200);
      const before = await updates(other);
      expect((await setCategories([id, other], ["audit", "GDPR"])).status).toBe(200);
      expect((await setCategories([id], ["security"])).status).toBe(200);

      const change = { field_name: "Categories", changed_by_user_id: requester };
      expect(await updates(id)).toEqual([
        expect.objectContaining({ ...change, old_value: "-", new_value: "audit, GDPR" }),
        expect.objectContaining({ ...change, old_value: "audit, GDPR", new_value: "security" }),
      ]);
      // The other task already had these categories the second time.
      expect(before).toHaveLength(1);
      expect(await updates(other)).toEqual(before);
    });

    it("bulk edits run the same number of statements for 2 tasks as for 20", async () => {
      const statements = async (count: number, body: Record<string, unknown>) => {
        const ids: number[] = [];
        for (let i = 0; i < count; i += 1) ids.push(await newTask());
        const spy = jest.spyOn(sequelize, "query");
        try {
          expect((await api.patch("/api/tasks/bulk").send({ ids, ...body })).status).toBe(200);
          const sent = spy.mock.calls.map(([sql]) => String(sql));
          // Work after the commit (the audit ledger) is not counted.
          return sent.findIndex((sql) => /^\s*COMMIT/i.test(sql));
        } finally {
          spy.mockRestore();
        }
      };
      for (const body of [
        { action: "mark_complete" },
        { action: "set_categories", categories: ["audit"] },
      ]) {
        const few = await statements(2, body);
        expect(few).toBeGreaterThan(0);
        expect(await statements(20, body)).toBe(few);
      }
    });

    it("records the tasks that activating a governance scenario creates", async () => {
      const project = await createTestProject(orgId, approver, { project_title: "Claims triage" });
      await createTestProjectFramework(orgId, project, 1);
      const [scenario] = await sequelize.query<{ id: number }>(
        `INSERT INTO governance_scenarios (organization_id, name, priority_order)
         VALUES (:orgId, 'Scenario', '{"primary":1,"secondary":[2]}'::jsonb) RETURNING id`,
        { replacements: { orgId }, type: QueryTypes.SELECT },
      );

      const res = await api
        .post(`/api/governance-os/scenarios/${scenario.id}/activate`)
        .send({ projectIds: [project] });

      expect(res.status).toBe(200);
      const created = await sequelize.query<{ id: number; title: string; priority: string }>(
        `SELECT id, title, priority FROM tasks
          WHERE organization_id = :orgId AND title LIKE 'Implement % Claims triage' ORDER BY id`,
        { replacements: { orgId }, type: QueryTypes.SELECT },
      );
      expect(created).toHaveLength(2);
      for (const task of created) {
        const rows = await tasks(task.id);
        expect(rows[0]).toMatchObject({ field_name: "Title", new_value: task.title });
        expect(rows).toContainEqual(
          expect.objectContaining({ field_name: "Priority", new_value: task.priority }),
        );
        expect(
          rows.every((r) => r.action === "created" && r.changed_by_user_id === requester),
        ).toBe(true);
      }
    });
  });

  describe("use cases from Jira and intake, and deletes without a user", () => {
    const useCase = (id: number) => historyOf("use_case_change_history", "use_case_id", id);
    const updates = async (id: number) =>
      (await useCase(id)).filter((row) => row.action === "updated");
    const titleOf = async (id: number) =>
      (
        await sequelize.query<{ project_title: string }>(
          `SELECT project_title FROM projects WHERE id = :id`,
          { replacements: { id }, type: QueryTypes.SELECT },
        )
      )[0].project_title;

    describe("Jira Assets", () => {
      const TYPE = "42";
      const jiraObject = (id: string, label: string) => ({
        id,
        objectKey: `AI-${id}`,
        label,
        objectType: { id: TYPE, name: "AI System" },
        attributes: [],
        created: "2026-01-01",
        updated: "2026-01-02",
      });
      /** What Jira returns from a walk; `during` runs before it answers. */
      const jiraReturns = (
        objects: ReturnType<typeof jiraObject>[],
        during: () => Promise<unknown> = async () => undefined,
      ) =>
        jest.spyOn(JiraAssetsClient.prototype, "getAllObjects").mockImplementation(async () => {
          await during();
          return { objects, complete: true } as any;
        });
      const startRun = async (kind: "manual" | "scheduled") =>
        createRunContext(
          jiraAssetsSyncProvider,
          await claimRun("jira-assets", orgId, kind, kind === "manual" ? requester : null),
          null,
        );
      const sync = async (kind: "manual" | "scheduled" = "manual") => {
        const ctx = await startRun(kind);
        try {
          const result = await runJiraSync(ctx);
          await ctx.finalize(result);
          return result;
        } finally {
          ctx.dispose();
        }
      };
      const linkedUseCase = async (objectId: string): Promise<number> =>
        (
          await sequelize.query<{ project_id: number }>(
            `SELECT project_id FROM jira_assets_use_cases
              WHERE organization_id = :orgId AND jira_object_id = :objectId`,
            { replacements: { orgId, objectId }, type: QueryTypes.SELECT },
          )
        )[0].project_id;

      beforeAll(async () => {
        registerSyncProvider(jiraAssetsSyncProvider);
        await saveConfig(orgId, requester, {
          jira_base_url: "https://example.atlassian.net",
          workspace_id: "12345678-1234-1234-1234-123456789012",
          email: "jira@example.com",
          api_token: "token",
          deployment_type: "cloud",
          selected_object_type_id: TYPE,
        });
      });

      afterEach(() => {
        jest.restoreAllMocks();
      });

      it("records a use case the sync creates as the system's", async () => {
        jiraReturns([jiraObject("101", "Created by sync")]);
        expect((await sync()).counts).toMatchObject({ created: 1, updated: 0 });

        const rows = await useCase(await linkedUseCase("101"));
        expect(rows[0]).toMatchObject({
          action: "created",
          field_name: getFieldLabel("use_case", "project_title"),
          new_value: "Created by sync",
          changed_by_user_id: null,
          changed_by_system: true,
        });
        expect(rows).toContainEqual(
          expect.objectContaining({ field_name: "Goal", new_value: "Imported from JIRA Assets" }),
        );
        expect(rows.every((r) => r.action === "created" && r.changed_by_system)).toBe(true);
      });

      it("records an imported use case under the person who imported it", async () => {
        jest.spyOn(JiraAssetsClient.prototype, "getAttributes").mockResolvedValue([]);
        jest
          .spyOn(JiraAssetsClient.prototype, "getObjectById")
          .mockResolvedValue(jiraObject("102", "Imported") as any);
        expect(await importObjects(orgId, requester, ["102"])).toMatchObject({ imported: 1 });

        const rows = await useCase(await linkedUseCase("102"));
        expect(rows[0]).toMatchObject({
          action: "created",
          new_value: "Imported",
          changed_by_user_id: requester,
          changed_by_system: false,
        });
        expect(rows.every((r) => r.changed_by_user_id === requester)).toBe(true);
      });

      it.each(["manual", "scheduled"] as const)(
        "records a new Jira title once, and nothing when the object is unchanged (%s)",
        async (kind) => {
          const objectId = kind === "manual" ? "103" : "104";
          jiraReturns([jiraObject(objectId, "A")]);
          await sync();
          const useCaseId = await linkedUseCase(objectId);

          jiraReturns([jiraObject(objectId, "B")]);
          expect((await sync(kind)).counts).toMatchObject({ created: 0, updated: 1 });
          expect((await sync(kind)).counts).toMatchObject({ created: 0, updated: 1 });

          expect(await titleOf(useCaseId)).toBe("B");
          expect(await updates(useCaseId)).toEqual([
            expect.objectContaining({
              field_name: getFieldLabel("use_case", "project_title"),
              old_value: "A",
              new_value: "B",
              changed_by_user_id: null,
              changed_by_system: true,
            }),
          ]);
        },
      );

      it("changes neither the use case nor its history once the run lost its claim", async () => {
        jiraReturns([jiraObject("105", "A")]);
        await sync();
        const useCaseId = await linkedUseCase("105");

        const ctx = await startRun("manual");
        jiraReturns([jiraObject("105", "B")], () =>
          sequelize.query(
            `UPDATE extension_sync_runs SET status = 'abandoned', completed_at = now()
              WHERE id = :runId`,
            { replacements: { runId: ctx.runId } },
          ),
        );
        await expect(runJiraSync(ctx)).rejects.toBeInstanceOf(RunSupersededError);
        ctx.dispose();

        expect(await titleOf(useCaseId)).toBe("A");
        expect(await updates(useCaseId)).toEqual([]);
      });
    });

    describe("intake approval", () => {
      /** Approves a pending use case submission as `approver`; returns the use case id. */
      const approveSubmission = async (
        classified: boolean,
        confirmedEntityData?: Record<string, unknown>,
      ): Promise<number> => {
        const [form] = await sequelize.query<{ id: number }>(
          `INSERT INTO intake_forms
             (organization_id, name, description, slug, entity_type, schema, created_by, status)
           VALUES (:orgId, 'Form', 'd', :slug, 'use_case', :schema, :requester, 'active')
           RETURNING id`,
          {
            replacements: {
              orgId,
              requester,
              slug: `history-${classified}-${Date.now()}`,
              schema: JSON.stringify({
                version: "1.0",
                fields: [
                  { id: "f_title", type: "text", label: "T", entityFieldMapping: "project_title" },
                  { id: "f_goal", type: "text", label: "G", entityFieldMapping: "goal" },
                ],
              }),
            },
            type: QueryTypes.SELECT,
          },
        );
        const [submission] = await sequelize.query<{ id: number }>(
          `INSERT INTO intake_submissions
             (organization_id, form_id, submitter_name, data, entity_type, status)
           VALUES (:orgId, :formId, 'Sam', :data, 'use_case', 'pending') RETURNING id`,
          {
            replacements: {
              orgId,
              formId: form.id,
              data: JSON.stringify({ f_title: "From intake", f_goal: "Triage claims" }),
            },
            type: QueryTypes.SELECT,
          },
        );
        if (classified) {
          await insertClassificationRunQuery(
            {
              useCaseId: null,
              intakeSubmissionId: submission.id,
              questionnaireVersion: 2,
              roles: [],
              answers: { scope: "research_only" },
              result: {
                questionnaireVersion: 2,
                level: "Out of scope",
                role: null,
                roles: [],
                reasons: [],
                obligations: [],
              },
              reviewerLevel: null,
              reviewerJustification: null,
              reviewedBy: null,
              source: "intake",
              createdBy: null,
            },
            orgId,
          );
        }
        const api = testRequest(
          await createTestApp({
            bypassAuth: true,
            mockUser: { userId: approver, organizationId: orgId, role: "Admin" },
          }),
        );
        const res = await api
          .post(`/api/intake/submissions/${submission.id}/approve`)
          .send({ confirmedEntityData });
        expect(res.status).toBe(200);
        const [{ entity_id }] = await sequelize.query<{ entity_id: number }>(
          `SELECT entity_id FROM intake_submissions WHERE id = :id`,
          { replacements: { id: submission.id }, type: QueryTypes.SELECT },
        );
        return entity_id;
      };
      const classifications = (rows: HistoryRow[]) =>
        rows.filter((r) => /risk classification/i.test(r.field_name));

      it("records a use case created by approving an intake submission, its classification once", async () => {
        const rows = await useCase(await approveSubmission(true));
        expect(rows[0]).toMatchObject({
          action: "created",
          field_name: getFieldLabel("use_case", "project_title"),
          new_value: "From intake",
          changed_by_user_id: approver,
          changed_by_system: false,
        });
        expect(rows).toContainEqual(
          expect.objectContaining({ field_name: "Goal", new_value: "Triage claims" }),
        );
        expect(classifications(rows)).toEqual([
          expect.objectContaining({
            action: "updated",
            new_value: "Out of scope (from the intake EU AI Act classification)",
          }),
        ]);
      });

      it("records the organization's default frameworks under the approver", async () => {
        await sequelize.query(
          `INSERT INTO use_case_org_settings (organization_id, default_framework_ids)
           VALUES (:orgId, '{1}')`,
          { replacements: { orgId } },
        );
        try {
          const rows = await useCase(await approveSubmission(false));
          expect(rows.filter((row) => row.field_name === "Frameworks")).toEqual([
            expect.objectContaining({
              action: "updated",
              old_value: "-",
              new_value: "EU AI Act",
              changed_by_user_id: approver,
              changed_by_system: false,
            }),
          ]);
        } finally {
          await sequelize.query(
            `DELETE FROM use_case_org_settings WHERE organization_id = :orgId`,
            {
              replacements: { orgId },
            },
          );
        }
      });

      it("records the level the approver confirmed when no classification ran", async () => {
        const rows = await useCase(
          await approveSubmission(false, {
            project_title: "Confirmed",
            goal: "Triage claims",
            ai_risk_classification: "High risk",
          }),
        );
        expect(classifications(rows)).toEqual([
          expect.objectContaining({
            action: "created",
            new_value: "High risk",
            changed_by_user_id: approver,
          }),
        ]);
      });
    });

    it.each([
      [true, false],
      [false, true],
    ])(
      "records the organizational project created for EU AI Act (user: %s, system: %s)",
      async (withUser, system) => {
        const org = await seed();
        const useCaseId = await createTestProject(org.orgId, org.requester);
        const actor = withUser ? org.requester : null;
        await sequelize.transaction((transaction) =>
          ensureEuAiActOrganizationFrameworkQuery(useCaseId, org.orgId, actor, transaction),
        );
        const [organizational] = await sequelize.query<{ id: number; project_title: string }>(
          `SELECT id, project_title FROM projects
            WHERE organization_id = :orgId AND is_organizational = true`,
          { replacements: { orgId: org.orgId }, type: QueryTypes.SELECT },
        );
        expect((await useCase(organizational.id))[0]).toMatchObject({
          action: "created",
          field_name: getFieldLabel("use_case", "project_title"),
          new_value: organizational.project_title,
          changed_by_user_id: actor,
          changed_by_system: system,
        });
      },
    );

    describe("the audit ledger entries of an organizational project added in a savepoint", () => {
      useRealLedger();

      /** Adds the project as an intake approval does, then ends the outer transaction. */
      const addInSavepoint = async (end: "commit" | "rollback") => {
        const org = await seed();
        const useCaseId = await createTestProject(org.orgId, org.requester);
        const outer = await sequelize.transaction();
        const savepoint = await sequelize.transaction({ transaction: outer });
        await ensureEuAiActOrganizationFrameworkQuery(
          useCaseId,
          org.orgId,
          org.requester,
          savepoint,
        );
        const [{ id }] = await sequelize.query<{ id: number }>(
          `SELECT id FROM projects WHERE organization_id = :orgId AND is_organizational = true`,
          { replacements: { orgId: org.orgId }, type: QueryTypes.SELECT, transaction: outer },
        );
        await savepoint.commit();
        await outer[end]();
        return {
          ledger: await ledgerOf(org.orgId, "use_case", id),
          history: await useCase(id),
        };
      };

      it("are not written when the outer transaction rolls back", async () => {
        expect(await addInSavepoint("rollback")).toEqual({ ledger: [], history: [] });
      });

      it("are written once the outer transaction commits", async () => {
        const { ledger, history } = await addInSavepoint("commit");
        expect(ledger).toContainEqual({ action: "created", field_name: "Name" });
        expect(ledger).toHaveLength(history.length);
      });
    });

    it("records a use case and a policy deleted without a user as the system's", async () => {
      const useCaseId = await createTestProject(orgId, requester);
      const [policy] = await sequelize.query<{ id: number }>(
        `INSERT INTO policy_manager
           (organization_id, title, content_html, status, author_id, last_updated_by)
         VALUES (:orgId, 'Policy', '', 'Draft', :requester, :requester) RETURNING id`,
        { replacements: { orgId, requester }, type: QueryTypes.SELECT },
      );
      await sequelize.transaction(async (transaction) => {
        await deleteProjectWithSideEffects(useCaseId, orgId, transaction);
        await deletePolicyByIdQuery(orgId, policy.id, null, transaction);
      });

      const deletion = { action: "deleted", changed_by_user_id: null, changed_by_system: true };
      expect(await useCase(useCaseId)).toEqual([expect.objectContaining(deletion)]);
      expect(await historyOf("policy_change_history", "policy_id", policy.id)).toEqual([
        expect.objectContaining(deletion),
      ]);
    });
  });

  describe("frameworks added to and removed from a use case", () => {
    const EU = 1;
    const ISO_42001 = 2;
    const ISO_27001 = 3;
    const NIST = 4;
    const EU_ORGANIZATION = 29;
    let org: Awaited<ReturnType<typeof seed>>;
    let names: Map<number, string>;

    beforeAll(async () => {
      const rows = await sequelize.query<{ id: number; name: string }>(
        `SELECT id, name FROM frameworks`,
        { type: QueryTypes.SELECT },
      );
      names = new Map(rows.map((row) => [row.id, row.name]));
    });

    beforeEach(async () => {
      org = await seed();
    });

    const list = (...ids: number[]) => ids.map((id) => names.get(id)).join(", ") || "-";
    const frameworkRows = async (id: number) =>
      (await historyOf("use_case_change_history", "use_case_id", id)).filter(
        (row) => row.field_name === "Frameworks",
      );
    const change = (before: string, after: string, actor: number | null) => ({
      action: "updated",
      field_name: "Frameworks",
      old_value: before,
      new_value: after,
      changed_by_user_id: actor,
      changed_by_system: actor === null,
    });
    const attached = async (id: number) =>
      (
        await sequelize.query<{ framework_id: number }>(
          `SELECT framework_id FROM projects_frameworks WHERE project_id = :id ORDER BY framework_id`,
          { replacements: { id }, type: QueryTypes.SELECT },
        )
      ).map((row) => row.framework_id);
    /** ISO 42001, ISO 27001 and NIST AI RMF go only on an organizational project. */
    const newProject = async (organizational = false): Promise<number> => {
      const id = await createTestProject(org.orgId, org.requester);
      if (organizational) {
        await sequelize.query(`UPDATE projects SET is_organizational = true WHERE id = :id`, {
          replacements: { id },
        });
      }
      return id;
    };
    /** The id of a second framework a use case can take, after the EU AI Act. */
    const secondUseCaseFramework = async (): Promise<number> => {
      const [{ id }] = await sequelize.query<{ id: number }>(
        `SELECT id FROM frameworks WHERE is_organizational = false AND id > 4 ORDER BY id LIMIT 1`,
        { type: QueryTypes.SELECT },
      );
      return id;
    };
    const add = (frameworkId: number, projectId: number) =>
      sequelize.transaction((transaction) =>
        addFrameworkToUseCase(
          { frameworkId, projectId, organizationId: org.orgId, userId: org.requester },
          transaction,
        ),
      );
    const remove = (frameworkId: number, projectId: number, actor: number | null) =>
      sequelize.transaction((transaction) =>
        deleteFrameworkFromProjectQuery(frameworkId, projectId, org.orgId, transaction, actor),
      );
    const setPending = (projectId: number, frameworkIds: number[]) =>
      sequelize.query(
        `UPDATE projects SET pending_frameworks = CAST(:pending AS jsonb),
                ai_risk_classification = 'Minimal risk'
          WHERE id = :projectId`,
        { replacements: { projectId, pending: JSON.stringify(frameworkIds) } },
      );

    it("records each framework added on the screen under the user, and none added twice", async () => {
      const id = await newProject();
      const second = await secondUseCaseFramework();
      expect(await add(EU, id)).toMatchObject({ added: true });
      expect(await add(second, id)).toMatchObject({ added: true });
      expect(await add(second, id)).toMatchObject({ added: false });
      expect(await frameworkRows(id)).toEqual([
        change("-", list(EU), org.requester),
        change(list(EU), list(EU, second), org.requester),
      ]);
    });

    it("records each framework a template push adds once, with the template's name", async () => {
      const id = await newProject();
      const frameworkIds = [EU, await secondUseCaseFramework()];
      const template = await createOrgUseCaseTemplate(
        { name: "Refund agent", framework_ids: frameworkIds },
        { organizationId: org.orgId, userId: org.requester },
      );
      await sequelize.query(`UPDATE projects SET use_case_template_id = :template WHERE id = :id`, {
        replacements: { template: template.id, id },
      });

      const pushed = await applyMissingItems(
        template.id,
        [{ project_id: id, framework_ids: frameworkIds, template_risk_ids: [] }],
        { organizationId: org.orgId, userId: org.requester, role: "Admin" },
      );
      expect(pushed).toEqual({ updated: 1, skipped: [] });
      expect(await attached(id)).toEqual(frameworkIds);
      const rows = await historyOf("use_case_change_history", "use_case_id", id);
      expect(rows.filter((row) => /^frameworks?$/i.test(row.field_name))).toEqual(
        frameworkIds.map((frameworkId) =>
          expect.objectContaining({
            field_name: "Framework",
            new_value: `Added from template Refund agent: ${names.get(frameworkId)}`,
            changed_by_user_id: org.requester,
          }),
        ),
      );
    });

    it("records a removed framework under the user, and as the system's without one", async () => {
      const id = await newProject(true);
      await add(ISO_27001, id);
      await add(NIST, id);
      expect(await remove(ISO_27001, id, org.requester)).toBe(true);
      expect(await remove(NIST, id, null)).toBe(true);
      expect(await remove(NIST, id, null)).toBe(false);
      expect((await frameworkRows(id)).slice(2)).toEqual([
        change(list(ISO_27001, NIST), list(NIST), org.requester),
        change(list(NIST), "-", null),
      ]);
    });

    describe("while another transaction is open", () => {
      /** A transaction whose lock waits fail after 5 s, so a regression cannot hang. */
      const inTransaction = <T>(work: (transaction: Transaction) => Promise<T>): Promise<T> =>
        sequelize.transaction(async (transaction) => {
          await sequelize.query(`SET LOCAL lock_timeout = '5s'`, { transaction });
          return work(transaction);
        });

      /** Waits until another session is blocked by a lock `transaction` holds. */
      const waitUntilBlocking = async (transaction: Transaction) => {
        const [{ pid }] = await sequelize.query<{ pid: number }>(`SELECT pg_backend_pid() AS pid`, {
          type: QueryTypes.SELECT,
          transaction,
        });
        for (let i = 0; i < 200; i += 1) {
          const blocked = await sequelize.query(
            `SELECT pid FROM pg_stat_activity
              WHERE datname = current_database() AND :pid = ANY(pg_blocking_pids(pid))`,
            { replacements: { pid }, type: QueryTypes.SELECT },
          );
          if (blocked.length > 0) return;
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        throw new Error("no session waited for the open transaction");
      };

      /**
       * Runs `first`, starts `second` in a transaction of its own, and once
       * that waits for the first one runs `rest` and commits.
       */
      const overlap = async <A, B>(
        first: (transaction: Transaction) => Promise<A>,
        second: (transaction: Transaction) => Promise<B>,
        rest: (transaction: Transaction) => Promise<unknown> = async () => undefined,
      ): Promise<[A, B]> => {
        let pending: Promise<B> | undefined;
        try {
          const result = await inTransaction(async (transaction) => {
            const value = await first(transaction);
            pending = inTransaction(second);
            await Promise.race([
              waitUntilBlocking(transaction),
              pending.then(() => {
                throw new Error("the second transaction did not wait for the first");
              }),
            ]);
            await rest(transaction);
            return value;
          });
          return [result, await pending!];
        } finally {
          await Promise.allSettled([pending]);
        }
      };

      const addIn = (
        frameworkId: number,
        projectId: number,
        transaction: Transaction,
        { orgId, requester } = org,
      ) =>
        addFrameworkToUseCase(
          { frameworkId, projectId, organizationId: orgId, userId: requester },
          transaction,
        );
      const removeIn = (frameworkId: number, projectId: number, transaction: Transaction) =>
        deleteFrameworkFromProjectQuery(
          frameworkId,
          projectId,
          org.orgId,
          transaction,
          org.requester,
        );

      it("adds two frameworks at once, with a history entry for each", async () => {
        const id = await newProject(true);
        await inTransaction(async (transaction) => {
          await addIn(ISO_42001, id, transaction);
          await inTransaction((other) => addIn(ISO_27001, id, other));
        });
        expect(await attached(id)).toEqual([ISO_42001, ISO_27001]);
        // Each list may miss the other add, so only the framework added is checked.
        const rows = await frameworkRows(id);
        expect(rows).toHaveLength(2);
        for (const framework of [ISO_42001, ISO_27001]) {
          expect(rows.some((row) => row.new_value?.includes(list(framework)))).toBe(true);
        }
      });

      describe("with the audit ledger", () => {
        useRealLedger();

        // With an evidence file the second removal waits on the file, before it
        // looks the framework up; without one, on the framework's own rows.
        it.each<[string, number | null, string | null]>([
          ["EU AI Act", EU, null],
          ["EU AI Act with evidence", EU, "Compliance tracker group"],
          ["EU AI Act (organization) with evidence", EU_ORGANIZATION, "Compliance tracker group"],
          ["ISO 42001", ISO_42001, null],
          ["ISO 42001 with evidence", ISO_42001, "Reference controls group"],
          ["ISO 27001", ISO_27001, null],
          ["ISO 27001 with evidence", ISO_27001, "Annex controls group"],
          ["NIST AI RMF", NIST, null],
          ["NIST AI RMF with evidence", NIST, "Subcategories group"],
          ["a bundled framework", null, null],
        ])("removes %s once when it is removed twice at once", async (_name, framework, source) => {
          const frameworkId = framework ?? (await secondUseCaseFramework());
          const id = await newProject(framework !== null && framework !== EU);
          if (frameworkId === EU_ORGANIZATION) {
            const useCase = await newProject();
            await add(EU, useCase);
            await remove(EU, useCase, org.requester);
          } else {
            await add(frameworkId, id);
          }
          if (source) {
            await sequelize.query(
              `INSERT INTO files
                 (organization_id, project_id, filename, content, type, source, uploaded_by, uploaded_time)
               VALUES (:orgId, :id, 'a.txt', '', 'text/plain', :source, :userId, NOW())`,
              { replacements: { orgId: org.orgId, id, source, userId: org.requester } },
            );
          }

          const removed = await overlap(
            (transaction) => removeIn(frameworkId, id, transaction),
            (transaction) => removeIn(frameworkId, id, transaction),
          );

          expect(removed).toEqual([true, false]);
          expect(await attached(id)).toEqual([]);
          expect((await frameworkRows(id)).slice(1)).toEqual([
            change(list(frameworkId), "-", org.requester),
          ]);
          const entries = await ledgerOf(org.orgId, "use_case", id);
          // The add and the one removal.
          expect(entries.filter((entry) => entry.field_name === "Frameworks")).toHaveLength(2);
        });
      });

      it("removes a framework while one of its controls is being saved", async () => {
        const id = await newProject();
        await add(EU, id);
        const [control] = await sequelize.query<{ id: number }>(
          `SELECT c.id FROM controls_eu c
             JOIN projects_frameworks pf ON pf.id = c.projects_frameworks_id
            WHERE pf.project_id = :id ORDER BY c.id LIMIT 1`,
          { replacements: { id }, type: QueryTypes.SELECT },
        );
        // What a save does: the control first, then the use case's last update.
        const [, removed] = await overlap(
          (transaction) =>
            updateControlEUByIdQuery(
              control.id,
              { status: "In progress" },
              org.orgId,
              transaction,
              org.requester,
            ),
          (transaction) => removeIn(EU, id, transaction),
          (transaction) =>
            updateProjectUpdatedByIdQuery(control.id, "controls", org.orgId, transaction),
        );
        expect(removed).toBe(true);
        expect(await attached(id)).toEqual([]);
        expect((await frameworkRows(id)).slice(1)).toEqual([change(list(EU), "-", org.requester)]);
      });

      it("adds on the screen during a template push on the same use case", async () => {
        const id = await newProject();
        const second = await secondUseCaseFramework();
        // What a push does: the use case's row first, then the frameworks.
        const [, onScreen] = await overlap(
          (transaction) => lockUseCaseForTemplate(id, org.orgId, transaction),
          (transaction) => addIn(second, id, transaction),
          (transaction) => addIn(EU, id, transaction),
        );
        expect(onScreen).toMatchObject({ added: true });
        expect(await frameworkRows(id)).toEqual([
          change("-", list(EU), org.requester),
          change(list(EU), list(EU, second), org.requester),
        ]);
      });

      // Each writer updates both projects' rows in one statement, in no fixed
      // order, so neither side may wait for the other, whichever starts first.
      it.each([
        ["removing a user who owns both projects", "the add"],
        ["removing a user who owns both projects", "the other"],
        ["saving a vendor linked to both projects", "the add"],
        ["saving a vendor linked to both projects", "the other"],
      ])("adds EU AI Act to a use case during %s, %s started first", async (writer, first) => {
        const organizational = await newProject(true);
        const id = await newProject();
        const vendor = await createTestVendor(org.orgId);
        await sequelize.query(
          `INSERT INTO vendors_projects (organization_id, vendor_id, project_id)
           VALUES (:orgId, :vendor, :organizational), (:orgId, :vendor, :id)`,
          { replacements: { orgId: org.orgId, vendor, organizational, id } },
        );
        const write = (transaction: Transaction): Promise<unknown> =>
          writer.startsWith("saving")
            ? updateProjectUpdatedByIdQuery(vendor, "vendors", org.orgId, transaction)
            : removeUserFromOrganizationQuery(org.requester, org.orgId, transaction);
        const addEu = (transaction: Transaction): Promise<unknown> =>
          addIn(EU, id, transaction, { ...org, requester: org.approver });
        const [outer, inner] = first === "the add" ? [addEu, write] : [write, addEu];
        await inTransaction(async (transaction) => {
          await outer(transaction);
          await inTransaction(inner);
        });
        expect(await attached(id)).toEqual([EU]);
        expect(await attached(organizational)).toEqual([EU_ORGANIZATION]);
      });

      it.each<[string, (id: number, transaction: Transaction) => Promise<unknown>]>([
        ["an add", (id, transaction) => addIn(EU, id, transaction)],
        [
          "a removal",
          async (id, transaction) => {
            await addIn(EU, id, transaction);
            await removeIn(EU, id, transaction);
          },
        ],
        [
          "an approval",
          (id, transaction) =>
            createPendingFrameworksForApprovedUseCase(id, org.orgId, transaction, org.approver),
        ],
        [
          "a template push",
          async (id, transaction) => {
            await lockUseCaseForTemplate(id, org.orgId, transaction);
            await addIn(EU, id, transaction);
          },
        ],
      ])("does not make %s wait for an update of another project", async (_name, write) => {
        const organizational = await newProject(true);
        const id = await newProject();
        await setPending(id, [EU]);
        await inTransaction(async (transaction) => {
          await sequelize.query(
            `UPDATE projects SET last_updated = NOW()
              WHERE organization_id = :orgId AND id <> :id`,
            { replacements: { orgId: org.orgId, id }, transaction },
          );
          await inTransaction((other) => write(id, other));
        });
        expect(await attached(organizational)).toEqual([EU_ORGANIZATION]);
      });
    });

    it("records the frameworks one approval adds in one entry under the approver", async () => {
      const id = await newProject();
      const second = await secondUseCaseFramework();
      await setPending(id, [second, EU]);
      const approve = () =>
        sequelize.transaction((transaction) =>
          createPendingFrameworksForApprovedUseCase(id, org.orgId, transaction, org.approver),
        );
      await approve();
      await approve();
      expect(await frameworkRows(id)).toEqual([change("-", list(EU, second), org.approver)]);

      // One already there is not named as added, and alone it records nothing.
      await setPending(id, [EU]);
      await approve();
      expect(await frameworkRows(id)).toHaveLength(1);
    });

    it("records the frameworks an automatic approval adds as the system's", async () => {
      const id = await newProject();
      await setPending(id, [EU]);
      const [workflow] = await sequelize.query<{ id: number }>(
        `INSERT INTO approval_workflows (organization_id, workflow_title, entity_type, created_by)
         VALUES (:orgId, 'Sign-off', 'use_case', :userId) RETURNING id`,
        {
          replacements: { orgId: org.orgId, userId: org.requester },
          type: QueryTypes.SELECT,
        },
      );
      const [request] = await sequelize.query<{ id: number }>(
        `INSERT INTO approval_requests
           (organization_id, request_name, workflow_id, entity_id, entity_type, status, requested_by)
         VALUES (:orgId, 'Request', :workflowId, :id, 'use_case', 'Pending', :userId) RETURNING id`,
        {
          replacements: {
            orgId: org.orgId,
            workflowId: workflow.id,
            id,
            userId: org.requester,
          },
          type: QueryTypes.SELECT,
        },
      );
      const result = await sequelize.transaction((transaction) =>
        tryAutoApproveRequestQuery(
          request.id,
          { auto_approve_max_risk: "Minimal risk" } as any,
          "use_case",
          id,
          org.orgId,
          transaction,
        ),
      );
      expect(result.autoApproved).toBe(true);
      expect(await frameworkRows(id)).toEqual([change("-", list(EU), null)]);
    });

    it("records EU AI Act (organization) on an organizational project that exists", async () => {
      const organizational = await newProject(true);
      await createTestProjectFramework(org.orgId, organizational, NIST);
      await add(EU, await newProject());
      await add(EU, await newProject());
      expect(await frameworkRows(organizational)).toEqual([
        change(list(NIST), list(NIST, EU_ORGANIZATION), org.requester),
      ]);
    });

    it("records only the creation of an organizational project the add creates", async () => {
      await add(EU, await newProject());
      const [{ id }] = await sequelize.query<{ id: number }>(
        `SELECT id FROM projects WHERE organization_id = :orgId AND is_organizational = true`,
        { replacements: { orgId: org.orgId }, type: QueryTypes.SELECT },
      );
      expect(await attached(id)).toEqual([EU_ORGANIZATION]);
      const rows = await historyOf("use_case_change_history", "use_case_id", id);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((row) => row.action === "created")).toBe(true);
    });

    it("keeps the framework off when its history cannot be written", async () => {
      const id = await newProject();
      const restore = failHistoryInsert("use_case_change_history");
      try {
        await expect(add(EU, id)).rejects.toThrow();
      } finally {
        restore();
      }
      expect(await attached(id)).toEqual([]);
    });

    describe("in the audit ledger", () => {
      useRealLedger();

      const ledger = async (id: number) =>
        (await ledgerOf(org.orgId, "use_case", id)).filter((e) => e.field_name === "Frameworks");

      /** Adds default frameworks as an intake approval does, each in its own savepoint. */
      const addDefaults = async (id: number, end: "commit" | "rollback", ids: number[]) => {
        const outer = await sequelize.transaction();
        for (const frameworkId of ids) {
          const savepoint = await sequelize.transaction({ transaction: outer });
          await addFrameworkToProjectQuery(frameworkId, id, org.orgId, savepoint, org.approver);
          await savepoint.commit();
        }
        await outer[end]();
      };

      it("records default frameworks once each, once the outer transaction commits", async () => {
        const id = await newProject();
        const second = await secondUseCaseFramework();
        await addDefaults(id, "commit", [EU, second]);
        expect(await frameworkRows(id)).toEqual([
          change("-", list(EU), org.approver),
          change(list(EU), list(EU, second), org.approver),
        ]);
        expect(await ledger(id)).toHaveLength(2);
      });

      it("records nothing when the outer transaction rolls back", async () => {
        const id = await newProject();
        await addDefaults(id, "rollback", [EU]);
        expect(await frameworkRows(id)).toEqual([]);
        expect(append).not.toHaveBeenCalled();
      });

      it.each([1, 2])(
        "records nothing when history write %i fails and only the savepoint rolls back",
        async (failing) => {
          const organizational = await newProject(true);
          const id = await newProject();
          const query = sequelize.query.bind(sequelize) as (...args: any[]) => Promise<any>;
          let writes = 0;
          const spy = jest
            .spyOn(sequelize, "query")
            .mockImplementation(((sql: any, options: any) =>
              /INSERT INTO "?use_case_change_history/.test(String(sql)) && ++writes === failing
                ? query("SELECT 1 / 0", { transaction: options.transaction })
                : query(sql, options)) as any);
          const outer = await sequelize.transaction();
          try {
            const savepoint = await sequelize.transaction({ transaction: outer });
            await expect(
              addFrameworkToProjectQuery(EU, id, org.orgId, savepoint, org.approver),
            ).rejects.toThrow();
            await savepoint.rollback();
          } finally {
            spy.mockRestore();
            await outer.commit();
          }
          expect(await attached(id)).toEqual([]);
          expect(await attached(organizational)).toEqual([]);
          expect(await frameworkRows(id)).toEqual([]);
          expect(await frameworkRows(organizational)).toEqual([]);
          expect(append).not.toHaveBeenCalled();
        },
      );

      it("records nothing when a removal fails partway or is refused", async () => {
        const organizational = await newProject(true);
        const id = await newProject();
        await add(EU, id);
        const before = append.mock.calls.length;
        const rowsBefore = await frameworkRows(organizational);

        // Refused: a use case still has the EU AI Act.
        await expect(remove(EU_ORGANIZATION, organizational, org.requester)).rejects.toThrow();

        // Fails after the assessments and controls are deleted.
        const query = sequelize.query.bind(sequelize) as (...args: any[]) => Promise<any>;
        const spy = jest
          .spyOn(sequelize, "query")
          .mockImplementation(((sql: any, options: any) =>
            /DELETE FROM projects_frameworks/.test(String(sql))
              ? query("SELECT 1 / 0", { transaction: options.transaction })
              : query(sql, options)) as any);
        try {
          await expect(remove(EU, id, org.requester)).rejects.toThrow();
        } finally {
          spy.mockRestore();
        }

        expect(await attached(id)).toEqual([EU]);
        expect(await frameworkRows(id)).toEqual([change("-", list(EU), org.requester)]);
        expect(await frameworkRows(organizational)).toEqual(rowsBefore);
        expect(append).toHaveBeenCalledTimes(before);
      });
    });
  });

  describe("what removing a user clears", () => {
    interface Records {
      useCase: number;
      vendor: number;
      risk: number;
      vendorRisk: number;
      skill: number;
    }

    /** Runs one INSERT or UPDATE that returns an id. */
    const idOf = async (sql: string, replacements: Record<string, unknown>): Promise<number> => {
      const [row] = await sequelize.query<{ id: number }>(sql, {
        replacements,
        type: QueryTypes.SELECT,
      });
      return row.id;
    };

    const named = async (org: number, name: string): Promise<number> => {
      seeded += 1;
      const id = await createTestUser(
        org,
        EDITOR_ROLE,
        `removal-${Date.now()}-${seeded}@test.com`,
        "Pw1!x",
      );
      return idOf(`UPDATE users SET name = :name, surname = 'Doe' WHERE id = :id RETURNING id`, {
        id,
        name,
      });
    };

    const join = (org: number, userId: number) =>
      sequelize.query(
        `INSERT INTO organization_members (organization_id, user_id, role_id)
         VALUES (:org, :userId, ${EDITOR_ROLE})`,
        { replacements: { org, userId } },
      );

    const addMembers = async (org: number, useCaseId: number, ...userIds: number[]) => {
      for (const userId of userIds) {
        await sequelize.query(
          `INSERT INTO projects_members (organization_id, project_id, user_id)
           VALUES (:org, :useCaseId, :userId)`,
          { replacements: { org, useCaseId, userId } },
        );
      }
    };

    /** One record of each kind, with the user in every column that is cleared. */
    const recordsOf = async (org: number, userId: number): Promise<Records> => {
      const useCase = await createTestProject(org, userId);
      const vendor = await createTestVendor(org);
      const risk = await createTestRisk(org, { risk_owner: userId });
      await sequelize.query(`UPDATE projects SET last_updated_by = :userId WHERE id = :useCase`, {
        replacements: { userId, useCase },
      });
      await sequelize.query(
        `UPDATE vendors SET assignee = :userId, reviewer = :userId WHERE id = :vendor`,
        { replacements: { userId, vendor } },
      );
      await sequelize.query(`UPDATE risks SET risk_approval = :userId WHERE id = :risk`, {
        replacements: { userId, risk },
      });
      return {
        useCase,
        vendor,
        risk,
        vendorRisk: await createTestVendorRisk(org, { vendor_id: vendor, action_owner: userId }),
        skill: await idOf(
          `INSERT INTO agent_skills (organization_id, name, owner_id, created_by)
           VALUES (:org, 'Skill', :userId, :userId) RETURNING id`,
          { org, userId },
        ),
      };
    };

    const historyOfRecords = async (records: Records) => ({
      useCase: await historyOf("use_case_change_history", "use_case_id", records.useCase),
      vendor: await historyOf("vendor_change_history", "vendor_id", records.vendor),
      risk: await historyOf("project_risk_change_history", "project_risk_id", records.risk),
      vendorRisk: await historyOf(
        "vendor_risk_change_history",
        "vendor_risk_id",
        records.vendorRisk,
      ),
      skill: await historyOf("agent_skill_change_history", "agent_skill_id", records.skill),
    });

    const NOTHING = { useCase: [], vendor: [], risk: [], vendorRisk: [], skill: [] };

    const cleared = (field: string, oldValue: string, newValue = "-"): HistoryRow => ({
      action: "updated",
      field_name: field,
      old_value: oldValue,
      new_value: newValue,
      changed_by_user_id: null,
      changed_by_system: true,
    });

    /** One row per cleared field and none for the audit columns. */
    const allCleared = (name: string) => ({
      useCase: [cleared("Owner", name)],
      vendor: [cleared("Assignee", name), cleared("Reviewer", name)],
      risk: [cleared("Risk owner", name), cleared("Risk approver", name)],
      vendorRisk: [cleared("Action owner", name)],
      skill: [cleared("Owner", name)],
    });

    const remove = (userId: number, org: number, options = {}) =>
      sequelize.transaction((transaction) =>
        removeUserFromOrganizationQuery(userId, org, transaction, options),
      );

    const ownerOf = async (useCaseId: number) => {
      const [row] = await sequelize.query<{ owner: number | null }>(
        `SELECT owner FROM projects WHERE id = :useCaseId`,
        { replacements: { useCaseId }, type: QueryTypes.SELECT },
      );
      return row.owner;
    };

    it("records each cleared field as the system's when a member is removed", async () => {
      const org = await seed();
      const user = await named(org.orgId, "Ada");
      const records = await recordsOf(org.orgId, user);

      expect(await remove(user, org.orgId)).toEqual({ removed: true, accountDeleted: true });

      expect(await historyOfRecords(records)).toEqual(allCleared("Ada Doe"));
    });

    it("records nothing for records the user only created, uploaded or last updated", async () => {
      const org = await seed();
      const user = await named(org.orgId, "Ada");
      const useCaseId = await createTestProject(org.orgId, org.requester);
      await sequelize.query(`UPDATE projects SET last_updated_by = :user WHERE id = :useCaseId`, {
        replacements: { user, useCaseId },
      });
      const skillId = await idOf(
        `INSERT INTO agent_skills (organization_id, name, owner_id, created_by)
         VALUES (:org, 'Skill', :owner, :user) RETURNING id`,
        { org: org.orgId, owner: org.requester, user },
      );
      const fileId = await idOf(
        `INSERT INTO files (organization_id, filename, content, type, uploaded_by, uploaded_time)
         VALUES (:org, 'a.txt', '', 'text/plain', :user, NOW()) RETURNING id`,
        { org: org.orgId, user },
      );

      await remove(user, org.orgId);

      expect(await historyOf("use_case_change_history", "use_case_id", useCaseId)).toEqual([]);
      expect(await historyOf("agent_skill_change_history", "agent_skill_id", skillId)).toEqual([]);
      expect(await historyOf("file_change_history", "file_id", fileId)).toEqual([]);
    });

    it("records the team before and after, and the owner too when the user is both", async () => {
      const org = await seed();
      const first = await named(org.orgId, "Bea");
      const user = await named(org.orgId, "Ada");
      const last = await named(org.orgId, "Cem");
      const owned = await createTestProject(org.orgId, user);
      const alone = await createTestProject(org.orgId, org.requester);
      const untouched = await createTestProject(org.orgId, org.requester);
      await addMembers(org.orgId, owned, last, user, first);
      await addMembers(org.orgId, alone, user);
      await addMembers(org.orgId, untouched, first);

      await remove(user, org.orgId);

      const useCase = (id: number) => historyOf("use_case_change_history", "use_case_id", id);
      expect(await useCase(owned)).toEqual([
        cleared("Owner", "Ada Doe"),
        cleared("Team members", "Bea Doe, Ada Doe, Cem Doe", "Bea Doe, Cem Doe"),
      ]);
      expect(await useCase(alone)).toEqual([cleared("Team members", "Ada Doe")]);
      expect(await useCase(untouched)).toEqual([]);
    });

    it("changes and records nothing in another organization the user belongs to", async () => {
      const org = await seed();
      const other = await seed();
      const user = await named(org.orgId, "Ada");
      await join(other.orgId, user);
      const here = await recordsOf(org.orgId, user);
      const there = await recordsOf(other.orgId, user);
      await addMembers(other.orgId, there.useCase, user);

      expect(await remove(user, org.orgId)).toEqual({ removed: true, accountDeleted: false });

      expect(await historyOfRecords(here)).toEqual(allCleared("Ada Doe"));
      expect(await historyOfRecords(there)).toEqual(NOTHING);
      expect(await ownerOf(there.useCase)).toBe(user);
      const members = await sequelize.query(
        `SELECT user_id FROM projects_members WHERE project_id = :id`,
        { replacements: { id: there.useCase }, type: QueryTypes.SELECT },
      );
      expect(members).toEqual([{ user_id: user }]);
    });

    it("records every organization's cleared fields when the account is deleted", async () => {
      const org = await seed();
      const other = await seed();
      const user = await named(org.orgId, "Ada");
      await join(other.orgId, user);
      const here = await recordsOf(org.orgId, user);
      const there = await recordsOf(other.orgId, user);
      await addMembers(other.orgId, there.useCase, user, other.requester);
      await idOf(`UPDATE users SET name = 'Eva', surname = 'Doe' WHERE id = :id RETURNING id`, {
        id: other.requester,
      });

      expect(
        await sequelize.transaction((transaction) => deleteUserAccountQuery(user, transaction)),
      ).toBe(true);

      expect(await historyOfRecords(here)).toEqual(allCleared("Ada Doe"));
      const expected = allCleared("Ada Doe");
      expected.useCase.push(cleared("Team members", "Eva Doe, Ada Doe", "Eva Doe"));
      expect(await historyOfRecords(there)).toEqual(expected);
    });

    it("records nothing when the whole organization is deleted", async () => {
      const org = await seed();
      const user = await named(org.orgId, "Ada");
      const records = await recordsOf(org.orgId, user);
      await addMembers(org.orgId, records.useCase, user);

      await remove(user, org.orgId, { organizationDeleted: true });

      expect(await ownerOf(records.useCase)).toBeNull();
      expect(await historyOfRecords(records)).toEqual(NOTHING);
    });

    it("removes the user, and records the rest, when one history cannot be written", async () => {
      const org = await seed();
      const user = await named(org.orgId, "Ada");
      const records = await recordsOf(org.orgId, user);
      await addMembers(org.orgId, records.useCase, user);

      const restore = failHistoryInsert("use_case_change_history");
      try {
        expect(await remove(user, org.orgId)).toEqual({ removed: true, accountDeleted: true });
      } finally {
        restore();
      }

      expect(await ownerOf(records.useCase)).toBeNull();
      expect(await historyOfRecords(records)).toEqual({ ...allCleared("Ada Doe"), useCase: [] });
    });

    it("runs the same number of statements for 2 records of each kind as for 12", async () => {
      const statements = async (count: number) => {
        const org = await seed();
        const user = await named(org.orgId, "Ada");
        for (let i = 0; i < count; i += 1) {
          const { useCase } = await recordsOf(org.orgId, user);
          // A different team on each use case.
          await addMembers(org.orgId, useCase, user, await named(org.orgId, `Member${i}`));
        }
        const spy = jest.spyOn(sequelize, "query");
        try {
          // Counted before the commit, so without the audit ledger's work.
          return await sequelize.transaction(async (transaction) => {
            spy.mockClear();
            await removeUserFromOrganizationQuery(user, org.orgId, transaction);
            return spy.mock.calls.length;
          });
        } finally {
          spy.mockRestore();
        }
      };
      const few = await statements(2);
      expect(few).toBeGreaterThan(0);
      expect(await statements(12)).toBe(few);
    });
  });
});
