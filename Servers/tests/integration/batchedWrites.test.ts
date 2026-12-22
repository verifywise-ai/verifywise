jest.setTimeout(180000);

/**
 * Integration tests for the batched write paths (Step 4b): file-link
 * insert/delete helpers, approval workflow steps and approvers, task
 * assignees, policy reviewers, and policy leftover cleanup.
 *
 * Runs the real SQL. Each case checks the stored rows, that another
 * organization's rows are never touched, and that the statement count no
 * longer grows with the number of child rows.
 */

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { createTestFile } from "../factories";
import { seedPolicy } from "../factories/home-queue.factory";
import {
  createFileEntityLinksBatch,
  deleteFileEntityLinksBatch,
  linkFilesToEntityBatch,
} from "../../utils/files/evidenceFiles.utils";
import {
  createApprovalWorkflowQuery,
  updateApprovalWorkflowQuery,
} from "../../utils/approvalWorkflow.utils";
import { createNewTaskQuery } from "../../utils/task.utils";
import {
  createPolicyQuery,
  deletePolicyLeftoversQuery,
  updatePolicyByIdQuery,
} from "../../utils/policyManager.utils";
import { EntityType } from "../../domain.layer/enums/approval-workflow.enum";
import { TaskPriority } from "../../domain.layer/enums/task-priority.enum";
import { TaskStatus } from "../../domain.layer/enums/task-status.enum";

/** Counts statements matching `pattern` issued through sequelize.query. */
function countStatements(pattern: RegExp) {
  const origQuery = sequelize.query.bind(sequelize);
  const counter = { count: 0 };
  (sequelize as any).query = (...args: any[]) => {
    if (pattern.test(String(args[0]))) counter.count++;
    return origQuery(...(args as [any]));
  };
  return {
    counter,
    restore: () => {
      (sequelize as any).query = origQuery;
    },
  };
}

async function linksOf(org: number, frameworkType: string, entityType: string, entityId: number) {
  const [rows] = await sequelize.query(
    `SELECT file_id, link_type, created_by FROM file_entity_links
     WHERE organization_id = :org AND framework_type = :frameworkType
       AND entity_type = :entityType AND entity_id = :entityId
     ORDER BY file_id`,
    { replacements: { org, frameworkType, entityType, entityId } },
  );
  return rows as { file_id: number; link_type: string; created_by: number | null }[];
}

let seq = 0;
const email = (tag: string) => `${tag}-${Date.now()}-${++seq}@batch.test`;

describe("batched writes (Step 4b)", () => {
  let orgA: number;
  let orgB: number;
  let userA: number;
  let userB: number;

  beforeEach(async () => {
    await cleanupDatabase();
    orgA = await createTestOrganization("Batch Org A");
    orgB = await createTestOrganization("Batch Org B");
    userA = await createTestUser(orgA, 1, email("a"), "Password123!");
    userB = await createTestUser(orgB, 1, email("b"), "Password123!");
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  describe("file entity link helpers", () => {
    const FW = "eu_ai_act";
    const ENTITY = "subcontrol";
    const ENTITY_ID = 777;

    it("insert every file in one statement, skip duplicates and existing links", async () => {
      const files = await Promise.all([1, 2, 3, 4].map(() => createTestFile(orgA, userA)));
      await linkFilesToEntityBatch(orgA, FW, ENTITY, ENTITY_ID, "evidence", [files[0]]);

      const spy = countStatements(/INSERT INTO file_entity_links/);
      try {
        await linkFilesToEntityBatch(orgA, FW, ENTITY, ENTITY_ID, "evidence", [
          files[0],
          files[1],
          files[2],
          files[3],
          files[1],
        ]);
      } finally {
        spy.restore();
      }

      expect(spy.counter.count).toBe(1);
      const links = await linksOf(orgA, FW, ENTITY, ENTITY_ID);
      expect(links.map((l) => l.file_id)).toEqual([...files].sort((a, b) => a - b));
      expect(links.every((l) => l.link_type === "evidence")).toBe(true);
    });

    it("createFileEntityLinksBatch stores created_by per file", async () => {
      // One after the other, so f1 gets the lower id: linksOf orders by file_id.
      const f1 = await createTestFile(orgA, userA);
      const f2 = await createTestFile(orgA, userA);
      await createFileEntityLinksBatch(orgA, "evidence_hub", "evidence", 5, "feedback", [
        { fileId: f1, createdBy: userA },
        { fileId: f2 },
      ]);
      const links = await linksOf(orgA, "evidence_hub", "evidence", 5);
      expect(links).toEqual([
        { file_id: f1, link_type: "feedback", created_by: userA },
        { file_id: f2, link_type: "feedback", created_by: null },
      ]);
    });

    it("createFileEntityLinksBatch never links another organization's file", async () => {
      const own = await createTestFile(orgA, userA);
      const foreign = await createTestFile(orgB, userB);
      const link = (...fileIds: number[]) =>
        sequelize.transaction((transaction) =>
          createFileEntityLinksBatch(
            orgA,
            "evidence_hub",
            "evidence",
            6,
            "evidence",
            fileIds.map((fileId) => ({ fileId })),
            transaction,
          ),
        );

      await expect(link(own, foreign)).rejects.toThrow("File not found");
      expect(await linksOf(orgA, "evidence_hub", "evidence", 6)).toEqual([]);

      await link(own);
      // Linking the same file again, or twice in one call, is not an error.
      await link(own, own);
      expect(await linksOf(orgA, "evidence_hub", "evidence", 6)).toHaveLength(1);
    });

    it("issue no statement for empty input", async () => {
      const spy = countStatements(/file_entity_links/);
      try {
        await linkFilesToEntityBatch(orgA, FW, ENTITY, ENTITY_ID, "evidence", []);
        await createFileEntityLinksBatch(orgA, FW, ENTITY, ENTITY_ID, "evidence", []);
        await deleteFileEntityLinksBatch(orgA, FW, ENTITY, ENTITY_ID, []);
      } finally {
        spy.restore();
      }
      expect(spy.counter.count).toBe(0);
    });

    it("delete only the listed links of this entity in this organization", async () => {
      const [a1, a2, a3] = await Promise.all([1, 2, 3].map(() => createTestFile(orgA, userA)));
      const b1 = await createTestFile(orgB, userB);
      await linkFilesToEntityBatch(orgA, FW, ENTITY, ENTITY_ID, "evidence", [a1, a2, a3]);
      // Same file on another entity of org A: must survive.
      await linkFilesToEntityBatch(orgA, FW, ENTITY, ENTITY_ID + 1, "evidence", [a1]);
      // Org B link on the same framework/entity type/entity id.
      await linkFilesToEntityBatch(orgB, FW, ENTITY, ENTITY_ID, "evidence", [b1]);

      const spy = countStatements(/DELETE FROM file_entity_links/);
      try {
        // Org A also names org B's file id: it must not be removed.
        await deleteFileEntityLinksBatch(orgA, FW, ENTITY, ENTITY_ID, [a1, a2, b1]);
      } finally {
        spy.restore();
      }

      expect(spy.counter.count).toBe(1);
      expect((await linksOf(orgA, FW, ENTITY, ENTITY_ID)).map((l) => l.file_id)).toEqual([a3]);
      expect((await linksOf(orgA, FW, ENTITY, ENTITY_ID + 1)).map((l) => l.file_id)).toEqual([a1]);
      expect((await linksOf(orgB, FW, ENTITY, ENTITY_ID)).map((l) => l.file_id)).toEqual([b1]);
    });

    it("roll back with the surrounding transaction", async () => {
      const f1 = await createTestFile(orgA, userA);
      await expect(
        sequelize.transaction(async (transaction) => {
          await linkFilesToEntityBatch(orgA, FW, ENTITY, ENTITY_ID, "evidence", [f1], transaction);
          throw new Error("abort");
        }),
      ).rejects.toThrow("abort");
      expect(await linksOf(orgA, FW, ENTITY, ENTITY_ID)).toEqual([]);
    });
  });

  describe("approval workflow steps and approvers", () => {
    async function makeApprovers(n: number) {
      const ids: number[] = [];
      for (let i = 0; i < n; i++)
        ids.push(await createTestUser(orgA, 1, email("ap"), "Password123!"));
      return ids;
    }

    const stepsFor = (approvers: number[], stepCount: number) =>
      Array.from({ length: stepCount }, (_, i) => ({
        step_name: `Step ${i + 1}`,
        description: i % 2 ? `desc ${i}` : undefined,
        approver_ids: approvers.slice(0, (i % approvers.length) + 1),
        requires_all_approvers: i % 2 === 0,
        sla_hours: i === 0 ? 24 : null,
      }));

    async function storedSteps(workflowId: number) {
      const [rows] = await sequelize.query(
        `SELECT s.step_number, s.step_name, s.description, s.requires_all_approvers, s.sla_hours,
                COALESCE(array_agg(a.approver_id ORDER BY a.approver_id) FILTER (WHERE a.approver_id IS NOT NULL), '{}') AS approvers,
                bool_and(a.organization_id = s.organization_id OR a.organization_id IS NULL) AS same_org
         FROM approval_workflow_steps s
         LEFT JOIN approval_step_approvers a ON a.workflow_step_id = s.id
         WHERE s.organization_id = :org AND s.workflow_id = :workflowId
         GROUP BY s.id ORDER BY s.step_number`,
        { replacements: { org: orgA, workflowId } },
      );
      return rows as any[];
    }

    it("creates steps in order with each step's approvers, in two inserts", async () => {
      const approvers = await makeApprovers(3);
      const steps = stepsFor(approvers, 4);

      const spy = countStatements(/INSERT INTO approval_(workflow_steps|step_approvers)/);
      let workflow: any;
      try {
        workflow = await sequelize.transaction((transaction) =>
          createApprovalWorkflowQuery(
            { workflow_title: "WF", entity_type: EntityType.USE_CASE, created_by: userA, steps },
            orgA,
            transaction,
          ),
        );
      } finally {
        spy.restore();
      }

      expect(spy.counter.count).toBe(2);
      const stored = await storedSteps(workflow.id);
      expect(stored).toEqual(
        steps.map((s, i) => ({
          step_number: i + 1,
          step_name: s.step_name,
          description: s.description ?? null,
          requires_all_approvers: s.requires_all_approvers,
          sla_hours: s.sla_hours,
          approvers: [...s.approver_ids].sort((a, b) => a - b),
          same_org: true,
        })),
      );
    });

    it("keeps the insert count constant as steps grow (2 vs 8 steps)", async () => {
      const approvers = await makeApprovers(3);
      const counts: number[] = [];
      for (const n of [2, 8]) {
        const spy = countStatements(/INSERT INTO approval_(workflow_steps|step_approvers)/);
        try {
          await sequelize.transaction((transaction) =>
            createApprovalWorkflowQuery(
              {
                workflow_title: `WF ${n}`,
                entity_type: EntityType.USE_CASE,
                created_by: userA,
                steps: stepsFor(approvers, n),
              },
              orgA,
              transaction,
            ),
          );
        } finally {
          spy.restore();
        }
        counts.push(spy.counter.count);
      }
      expect(counts).toEqual([2, 2]);
    });

    it("replaces steps on update, and a step without approvers needs no approver insert", async () => {
      const approvers = await makeApprovers(2);
      const workflow: any = await sequelize.transaction((transaction) =>
        createApprovalWorkflowQuery(
          {
            workflow_title: "WF",
            entity_type: EntityType.USE_CASE,
            created_by: userA,
            steps: stepsFor(approvers, 3),
          },
          orgA,
          transaction,
        ),
      );

      const spy = countStatements(/INSERT INTO approval_step_approvers/);
      try {
        await sequelize.transaction((transaction) =>
          updateApprovalWorkflowQuery(
            workflow.id,
            {
              steps: [{ step_name: "Only", approver_ids: [], requires_all_approvers: false }],
            },
            orgA,
            transaction,
          ),
        );
      } finally {
        spy.restore();
      }

      expect(spy.counter.count).toBe(0);
      const stored = await storedSteps(workflow.id);
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({ step_number: 1, step_name: "Only", approvers: [] });
    });
  });

  describe("task assignees", () => {
    it("inserts every valid assignee in one statement and returns them in input order", async () => {
      const others: number[] = [];
      for (let i = 0; i < 3; i++)
        others.push(await createTestUser(orgA, 3, email("t"), "Password123!"));

      const spy = countStatements(/INSERT INTO task_assignees/);
      let task: any;
      try {
        task = await sequelize.transaction((transaction) =>
          createNewTaskQuery(
            {
              title: "Batched assignees",
              creator_id: userA,
              priority: TaskPriority.HIGH,
              status: TaskStatus.OPEN,
            },
            orgA,
            transaction,
            // Mixed input formats and invalid entries, as the API accepts.
            [
              { user_id: others[2] },
              others[0] as any,
              String(others[1]) as any,
              { user_id: 0 },
              "x" as any,
            ],
          ),
        );
      } finally {
        spy.restore();
      }

      expect(spy.counter.count).toBe(1);
      expect(task.dataValues.assignees).toEqual([others[2], others[0], others[1]]);
      const [rows] = await sequelize.query(
        `SELECT user_id, organization_id FROM task_assignees WHERE task_id = :taskId ORDER BY user_id`,
        { replacements: { taskId: task.id } },
      );
      expect(rows).toEqual(
        [...others].sort((a, b) => a - b).map((user_id) => ({ user_id, organization_id: orgA })),
      );
    });

    it("issues no assignee insert when none are valid", async () => {
      const spy = countStatements(/INSERT INTO task_assignees/);
      let task: any;
      try {
        task = await sequelize.transaction((transaction) =>
          createNewTaskQuery(
            {
              title: "No assignees",
              creator_id: userA,
              priority: TaskPriority.LOW,
              status: TaskStatus.OPEN,
            },
            orgA,
            transaction,
            [{ user_id: -1 }],
          ),
        );
      } finally {
        spy.restore();
      }
      expect(spy.counter.count).toBe(0);
      expect(task.dataValues.assignees).toEqual([]);
    });
  });

  describe("policy reviewers and leftovers", () => {
    async function reviewersOf(policyId: number) {
      const [rows] = await sequelize.query(
        `SELECT user_id FROM policy_manager__assigned_reviewer_ids
         WHERE organization_id = :org AND policy_manager_id = :policyId ORDER BY user_id`,
        { replacements: { org: orgA, policyId } },
      );
      return (rows as any[]).map((r) => r.user_id);
    }

    it("creates and replaces reviewers with one insert each, owner excluded", async () => {
      const r: number[] = [];
      for (let i = 0; i < 4; i++) r.push(await createTestUser(orgA, 2, email("r"), "Password123!"));

      const spy = countStatements(/INSERT INTO policy_manager__assigned_reviewer_ids/);
      let policy: any;
      try {
        policy = await sequelize.transaction((transaction) =>
          createPolicyQuery(
            {
              title: "Batched reviewers",
              content_html: "<p>x</p>",
              policy_owner_id: r[0],
              assigned_reviewer_ids: [r[0], r[1], r[2]],
            } as any,
            orgA,
            userA,
            transaction,
          ),
        );
        await sequelize.transaction((transaction) =>
          updatePolicyByIdQuery(
            policy.id,
            { assigned_reviewer_ids: [r[2], r[3]] } as any,
            orgA,
            userA,
            transaction,
          ),
        );
      } finally {
        spy.restore();
      }

      expect(spy.counter.count).toBe(2);
      expect(await reviewersOf(policy.id)).toEqual([r[2], r[3]].sort((a, b) => a - b));
    });

    it("deletes leftovers of the listed policies only, never another organization's", async () => {
      const p1 = await seedPolicy(orgA, { title: "P1", nextReviewDate: null });
      const p2 = await seedPolicy(orgA, { title: "P2", nextReviewDate: null });
      const p3 = await seedPolicy(orgA, { title: "P3", nextReviewDate: null });
      const pB = await seedPolicy(orgB, { title: "PB", nextReviewDate: null });

      const notify = (org: number, user: number, policyId: number) =>
        sequelize.query(
          `INSERT INTO notifications
             (organization_id, user_id, type, title, message, entity_type, entity_id, entity_name)
           VALUES (:org, :user, 'review_requested', 'Review', 'Review it', 'policy', :policyId, 'Policy')`,
          { replacements: { org, user, policyId } },
        );
      for (const p of [p1, p2, p3]) await notify(orgA, userA, p);
      await notify(orgB, userB, pB);
      // Org B notification pointing at org A's policy id: must survive.
      await notify(orgB, userB, p1);

      await sequelize.transaction((transaction) =>
        deletePolicyLeftoversQuery(orgA, [p1, p2], transaction),
      );

      const [rows] = await sequelize.query(
        `SELECT organization_id, entity_id FROM notifications
         WHERE entity_type = 'policy' ORDER BY organization_id, entity_id`,
      );
      expect(rows).toEqual(
        [
          { organization_id: orgA, entity_id: p3 },
          { organization_id: orgB, entity_id: p1 },
          { organization_id: orgB, entity_id: pB },
        ].sort((a, b) => a.organization_id - b.organization_id || a.entity_id - b.entity_id),
      );
    });
  });
});
