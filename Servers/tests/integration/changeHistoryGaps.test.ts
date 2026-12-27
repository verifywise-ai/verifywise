jest.setTimeout(60000);

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser, seedFrameworks } from "./helpers";
import { createTestProject, createTestRisk, createTestTask, linkRiskToProject } from "../factories";
import { writeToolExecutors } from "../../advisor/confirmation/createWriteTool";
// Importing the modules registers their write tools with the executor map.
import "../../advisor/functions/taskFunctions";
import "../../advisor/functions/riskFunctions";
import "../../advisor/functions/datasetFunctions";
import "../../advisor/functions/modelRiskFunctions";
import { executeCreateTask } from "../../advisor/aiActions/createTask/execute";
import { executeUpdateTask } from "../../advisor/aiActions/updateTask/execute";
import { executeDeleteTask } from "../../advisor/aiActions/deleteTask/execute";
import { executeCreateRisk } from "../../advisor/aiActions/createRisk/execute";
import { executeUpdateRisk } from "../../advisor/aiActions/updateRisk/execute";
import type { AiActionExecuteContext } from "../../advisor/aiActions/types";
import { getFieldLabel } from "../../utils/changeHistory.base.utils";
import { archiveRiskQuery, archiveRisksInBulkQuery } from "../../utils/risk.utils";
import { SYSTEM_RISK_VIEWER } from "../../utils/riskVisibility.utils";
import { recordDatasetCreation } from "../../utils/datasetChangeHistory.utils";

/** Writes that used to leave no change history: each one names who asked for it. */

const ADMIN_ROLE = 1;
const EDITOR_ROLE = 3;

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

    it("records a change with no acting user as the system's", async () => {
      const id = await newTask();
      await run("agent_set_task_priority", { task_id: id, priority: "Low" });
      await run("agent_delete_task", { task_id: id });
      expect((await tasks(id)).slice(-2)).toEqual([
        expect.objectContaining({
          action: "updated",
          field_name: "Priority",
          changed_by_user_id: null,
          changed_by_system: true,
        }),
        expect.objectContaining({
          action: "deleted",
          changed_by_user_id: null,
          changed_by_system: true,
        }),
      ]);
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

    it("records a restore with no acting user as the system's", async () => {
      const id = await newModelRisk(orgId, true);
      await run("agent_restore_model_risk", { model_risk_id: id });
      expect(await modelRisks(id)).toEqual([
        { ...restoration, changed_by_user_id: null, changed_by_system: true },
      ]);
    });

    it("writes no row when nothing was restored", async () => {
      const live = await newModelRisk(orgId, false);
      const foreign = await newModelRisk((await seed()).orgId, true);
      for (const id of [live, foreign, 999999]) {
        await expect(
          run("agent_restore_model_risk", { model_risk_id: id, _userId: requester }),
        ).resolves.toMatchObject({ id, restored: true });
        expect(await modelRisks(id)).toEqual([]);
      }
    });
  });
});
