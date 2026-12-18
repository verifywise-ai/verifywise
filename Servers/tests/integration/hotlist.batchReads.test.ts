jest.setTimeout(180000);

/**
 * Integration tests for the Step 3 hot-list N+1 batching:
 * projects, tasks, vendors, approval workflows, approval request detail,
 * model inventory, and datasets.
 *
 * Each test verifies the response content/shape and, where relevant, that the
 * query count stays constant as the dataset grows.
 */

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser, seedFrameworks } from "./helpers";
import {
  createTestProject,
  createTestTask,
  createTestVendor,
  createTestModelInventory,
  createTestProjectFramework,
  assignTaskToUser,
  linkVendorToProject,
} from "../factories";
import { getAllProjects } from "../../controllers/project.ctrl";
import { getTasksQuery } from "../../utils/task.utils";
import { getAllVendorsQuery, getVendorByProjectIdQuery } from "../../utils/vendor.utils";
import { getAllApprovalWorkflowsQuery } from "../../utils/approvalWorkflow.utils";
import { getApprovalRequestByIdQuery } from "../../utils/approvalRequest.utils";
import { getAllModelInventoriesQuery } from "../../utils/modelInventory.utils";
import { getAllDatasetsQuery } from "../../utils/dataset.utils";

function mockRes() {
  const res: any = { statusCode: 0, body: null };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body: any) => {
    res.body = JSON.parse(JSON.stringify(body));
    return res;
  };
  return res;
}

function countQueries() {
  const origQuery = sequelize.query.bind(sequelize);
  const counter = { count: 0 };
  (sequelize as any).query = (...args: any[]) => {
    counter.count++;
    return origQuery(...(args as [any]));
  };
  return {
    counter,
    restore: () => {
      (sequelize as any).query = origQuery;
    },
  };
}

async function insertMembers(org: number, projectId: number, userIds: number[]) {
  for (const userId of userIds) {
    await sequelize.query(
      `INSERT INTO projects_members (organization_id, user_id, project_id) VALUES (:org, :userId, :projectId)`,
      { replacements: { org, userId, projectId } },
    );
  }
}

/**
 * Cross-tenant decoys: rows of another organization that point at this
 * organization's parent ids. Only an organization_id filter on the child
 * query keeps them out; a parent-id filter alone does not.
 */
async function decoyOrg() {
  const orgB = await createTestOrganization("Decoy org");
  const userB = await createTestUser(
    orgB,
    1,
    `decoy-${Date.now()}-${Math.random()}@test.com`,
    "Password123!",
  );
  const projectB = await createTestProject(orgB, userB);
  return { orgB, userB, projectB };
}

async function insertApprovalRequest(
  org: number,
  entityId: number,
  status: string,
  requestedBy: number,
  offsetSec: number,
) {
  await sequelize.query(
    `INSERT INTO approval_requests (organization_id, request_name, entity_id, entity_type, status, requested_by, current_step, created_at, updated_at)
     VALUES (:org, :name, :entityId, 'use_case', :status, :requestedBy, 1, NOW() + (:offsetSec || ' seconds')::interval, NOW())`,
    {
      replacements: {
        org,
        name: `Review project ${entityId} (${status})`,
        entityId,
        status,
        requestedBy,
        offsetSec,
      },
    },
  );
}

afterEach(async () => {
  await cleanupDatabase();
});

describe("GET /api/projects (getAllProjects)", () => {
  it("attaches frameworks, members, and batched approval statuses", async () => {
    const org = await createTestOrganization();
    const admin = await createTestUser(org, 1, `pa-${Date.now()}@test.com`, "Password123!");
    const member = await createTestUser(org, 3, `pm-${Date.now()}@test.com`, "Password123!");
    await seedFrameworks();

    const p1 = await createTestProject(org, admin);
    const p2 = await createTestProject(org, admin);
    const p3 = await createTestProject(org, admin);
    const p4 = await createTestProject(org, admin);
    for (const pid of [p1, p2, p3, p4]) {
      await insertMembers(org, pid, [admin, member]);
    }
    await createTestProjectFramework(org, p2, 1);

    const { orgB, userB } = await decoyOrg();
    await insertMembers(orgB, p2, [userB]);
    await createTestProjectFramework(orgB, p4, 2);
    await insertApprovalRequest(orgB, p4, "Pending", userB, 0);

    await insertApprovalRequest(org, p1, "Pending", admin, 0);
    // rejected then withdrawn re-review: stays rejected
    await insertApprovalRequest(org, p2, "Rejected", admin, 0);
    await insertApprovalRequest(org, p2, "Withdrawn", admin, 60);
    // rejected then approved re-review: no longer rejected
    await insertApprovalRequest(org, p3, "Rejected", admin, 0);
    await insertApprovalRequest(org, p3, "Approved", admin, 60);
    // p4: no requests

    const { counter, restore } = countQueries();
    const req: any = { userId: admin, role: "Admin", organizationId: org };
    const res = mockRes();
    await getAllProjects(req, res);
    restore();

    expect(res.statusCode).toBe(200);
    expect(counter.count).toBe(6);

    const byId = new Map(res.body.data.map((p: any) => [p.id, p]));

    const proj1: any = byId.get(p1);
    expect(proj1.has_pending_approval).toBe(true);
    expect(proj1.approval_status).toBe("pending");

    const proj2: any = byId.get(p2);
    expect(proj2.has_pending_approval).toBe(false);
    expect(proj2.approval_status).toBe("rejected");
    expect(proj2.framework).toHaveLength(1);
    expect(proj2.framework[0].framework_id).toBe(1);
    expect(proj2.members.sort()).toEqual([admin, member].sort());

    const proj3: any = byId.get(p3);
    expect(proj3.has_pending_approval).toBe(false);
    expect(proj3.approval_status).toBeNull();

    const proj4: any = byId.get(p4);
    expect(proj4.has_pending_approval).toBe(false);
    expect(proj4.approval_status).toBeNull();
    expect(proj4.framework).toEqual([]);
    expect(proj4.members.sort()).toEqual([admin, member].sort());
    expect(byId.size).toBe(4);
  });

  it("keeps a constant query count as projects grow", async () => {
    const counts: number[] = [];
    for (const N of [3, 12]) {
      const org = await createTestOrganization();
      const admin = await createTestUser(org, 1, `pc-${N}-${Date.now()}@test.com`, "Password123!");
      await seedFrameworks();
      for (let i = 0; i < N; i++) {
        const pid = await createTestProject(org, admin);
        await insertMembers(org, pid, [admin]);
        await createTestProjectFramework(org, pid, 1);
        await insertApprovalRequest(org, pid, "Pending", admin, 0);
      }
      const { counter, restore } = countQueries();
      const req: any = { userId: admin, role: "Admin", organizationId: org };
      const res = mockRes();
      await getAllProjects(req, res);
      restore();
      expect(res.statusCode).toBe(200);
      counts.push(counter.count);
      await cleanupDatabase();
    }
    expect(counts[0]).toBe(counts[1]);
  });
});

describe("GET /api/tasks (getTasksQuery)", () => {
  it("attaches assignees and resolves link names with batched queries", async () => {
    const org = await createTestOrganization();
    const admin = await createTestUser(org, 1, `ta-${Date.now()}@test.com`, "Password123!");
    const member = await createTestUser(org, 3, `tm-${Date.now()}@test.com`, "Password123!");
    const vendor = await createTestVendor(org, { vendor_name: "LinkTarget Vendor" });

    const taskIds: number[] = [];
    for (let i = 0; i < 4; i++) {
      const tid = await createTestTask(org, { title: `Task ${i}`, creator_id: admin });
      taskIds.push(tid);
      await assignTaskToUser(org, tid, admin);
      await assignTaskToUser(org, tid, member);
      await sequelize.query(
        `INSERT INTO task_entity_links (organization_id, task_id, entity_type, entity_id, entity_name, created_at, updated_at)
         VALUES (:org, :tid, 'vendor', :vid, NULL, NOW(), NOW())`,
        { replacements: { org, tid, vid: vendor } },
      );
      await sequelize.query(
        `INSERT INTO task_entity_links (organization_id, task_id, entity_type, entity_id, entity_name, created_at, updated_at)
         VALUES (:org, :tid, 'vendor', :vid, 'Stored name link', NOW(), NOW())`,
        { replacements: { org, tid, vid: 999999 } },
      );
    }

    const { orgB, userB } = await decoyOrg();
    await assignTaskToUser(orgB, taskIds[0], userB);

    const { counter, restore } = countQueries();
    const tasks = await getTasksQuery({ userId: admin, role: "Admin" }, org);
    restore();

    expect(tasks).toHaveLength(4);
    // main select + custom fields + entity links + one name query (vendor
    // type) + assignees, regardless of task count
    expect(counter.count).toBe(5);

    for (const task of tasks as any[]) {
      const dv = task.dataValues;
      expect(dv.assignees.sort()).toEqual([admin, member].sort());
      expect(dv.entity_links).toHaveLength(2);
      const unnamed = dv.entity_links.find((l: any) => l.entity_name !== "Stored name link");
      expect(unnamed.entity_name).toBe("LinkTarget Vendor");
      const named = dv.entity_links.find((l: any) => l.entity_name === "Stored name link");
      expect(named).toBeDefined();
    }
  });

  it("resolves a deleted linked entity to a fallback name", async () => {
    const org = await createTestOrganization();
    const admin = await createTestUser(org, 1, `td-${Date.now()}@test.com`, "Password123!");
    const tid = await createTestTask(org, { title: "T", creator_id: admin });
    await sequelize.query(
      `INSERT INTO task_entity_links (organization_id, task_id, entity_type, entity_id, entity_name, created_at, updated_at)
       VALUES (:org, :tid, 'vendor', :vid, NULL, NOW(), NOW())`,
      { replacements: { org, tid, vid: 424242 } },
    );

    const tasks = await getTasksQuery({ userId: admin, role: "Admin" }, org);
    const links = (tasks[0] as any).dataValues.entity_links;
    expect(links[0].entity_name).toBe("vendor #424242");
  });
});

describe("GET /api/vendors", () => {
  it("attaches projects and reviewer names in batched reads", async () => {
    const org = await createTestOrganization();
    const reviewer = await createTestUser(org, 1, `vr-${Date.now()}@test.com`, "Password123!");
    const outsiderOrg = await createTestOrganization("Other org");
    const outsider = await createTestUser(
      outsiderOrg,
      1,
      `vo-${Date.now()}@test.com`,
      "Password123!",
    );
    const project = await createTestProject(org, reviewer);

    const v1 = await createTestVendor(org, { vendor_name: "With reviewer" });
    await sequelize.query(`UPDATE vendors SET reviewer = :r WHERE id = :vid`, {
      replacements: { r: reviewer, vid: v1 },
    });
    await linkVendorToProject(org, v1, project);

    await createTestVendor(org, { vendor_name: "No reviewer" });

    // reviewer id pointing at a user of another organization
    const v3 = await createTestVendor(org, { vendor_name: "Cross-org reviewer" });
    await sequelize.query(`UPDATE vendors SET reviewer = :r WHERE id = :vid`, {
      replacements: { r: outsider, vid: v3 },
    });

    const { orgB, projectB } = await decoyOrg();
    await linkVendorToProject(orgB, v1, projectB);

    const { counter, restore } = countQueries();
    const vendors = (await getAllVendorsQuery(org)) as any[];
    restore();

    expect(counter.count).toBe(4);
    expect(vendors).toHaveLength(3);

    const byName = new Map(vendors.map((v) => [v.vendor_name, v]));
    expect(byName.get("With reviewer").reviewer_name).toBeTruthy();
    expect(byName.get("With reviewer").reviewer_name).toContain(" ");
    expect(byName.get("With reviewer").projects).toEqual([project]);
    expect(byName.get("No reviewer").reviewer_name).toBe("");
    expect(byName.get("No reviewer").projects).toEqual([]);
    // Names resolve by user id with no membership filter, as on develop: a
    // reviewer who belongs to another organization still shows their name.
    const [outsiderRow] = (await sequelize.query(
      `SELECT name || ' ' || surname AS full_name FROM users WHERE id = :id`,
      { replacements: { id: outsider }, type: QueryTypes.SELECT },
    )) as { full_name: string }[];
    expect(byName.get("Cross-org reviewer").reviewer_name).toBe(outsiderRow.full_name);
  });

  it("shows a non-admin only the use cases they can see on each vendor", async () => {
    const org = await createTestOrganization();
    const admin = await createTestUser(org, 1, `vva-${Date.now()}@test.com`, "Password123!");
    const editor = await createTestUser(org, 3, `vve-${Date.now()}@test.com`, "Password123!");
    const owned = await createTestProject(org, editor);
    const memberOf = await createTestProject(org, admin);
    await insertMembers(org, memberOf, [editor]);
    const restricted = await createTestProject(org, admin);

    const mixed = await createTestVendor(org, { vendor_name: "Mixed" });
    for (const project of [owned, memberOf, restricted]) {
      await linkVendorToProject(org, mixed, project);
    }
    const hidden = await createTestVendor(org, { vendor_name: "Restricted only" });
    await linkVendorToProject(org, hidden, restricted);

    const projectsSeenBy = async (userId: number, role: string) => {
      const vendors = (await getAllVendorsQuery(org, { userId, role })) as any[];
      return Object.fromEntries(vendors.map((v) => [v.vendor_name, v.projects]));
    };

    expect(await projectsSeenBy(editor, "Editor")).toEqual({
      Mixed: [owned, memberOf],
      "Restricted only": [],
    });
    expect(await projectsSeenBy(admin, "Admin")).toEqual({
      Mixed: [owned, memberOf, restricted],
      "Restricted only": [restricted],
    });
  });

  it("getVendorByProjectIdQuery returns vendors in one read", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `vp-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);
    for (let i = 0; i < 3; i++) {
      const vid = await createTestVendor(org, { vendor_name: `VP Vendor ${i}` });
      await linkVendorToProject(org, vid, project);
    }
    // org B vendor linked to org A's project id
    const { orgB } = await decoyOrg();
    const decoy = await createTestVendor(orgB, { vendor_name: "Decoy" });
    await linkVendorToProject(orgB, decoy, project);

    const { counter, restore } = countQueries();
    const vendors = (await getVendorByProjectIdQuery(project, org)) as any[];
    restore();

    expect(counter.count).toBe(3); // project exists + links + vendors
    expect(vendors).toHaveLength(3);
    for (const v of vendors) {
      expect(v.projects).toEqual([project]);
      expect(v.vendor_name).toMatch(/^VP Vendor/);
    }
    expect(await getVendorByProjectIdQuery(999999, org)).toBeNull();
  });
});

describe("approval workflows and request detail", () => {
  async function seedWorkflow(org: number, admin: number, member: number, title: string) {
    const [wfRows] = await sequelize.query(
      `INSERT INTO approval_workflows (organization_id, workflow_title, entity_type, created_by, is_active, created_at, updated_at)
       VALUES (:org, :title, 'use_case', :by, true, NOW(), NOW()) RETURNING id`,
      { replacements: { org, title, by: admin } },
    );
    const wfId = (wfRows as any[])[0].id;
    const stepIds: number[] = [];
    for (let s = 1; s <= 2; s++) {
      const [stepRows] = await sequelize.query(
        `INSERT INTO approval_workflow_steps (organization_id, workflow_id, step_number, step_name, requires_all_approvers, created_at)
         VALUES (:org, :wf, :sn, :name, false, NOW()) RETURNING id`,
        { replacements: { org, wf: wfId, sn: s, name: `${title} step ${s}` } },
      );
      const stepId = (stepRows as any[])[0].id;
      stepIds.push(stepId);
      for (const approver of [admin, member]) {
        await sequelize.query(
          `INSERT INTO approval_step_approvers (organization_id, workflow_step_id, approver_id, created_at)
           VALUES (:org, :step, :approver, NOW())`,
          { replacements: { org, step: stepId, approver } },
        );
      }
    }
    return { wfId, stepIds };
  }

  it("lists workflows with steps and approvers in 3 queries", async () => {
    const org = await createTestOrganization();
    const admin = await createTestUser(org, 1, `wa-${Date.now()}@test.com`, "Password123!");
    const member = await createTestUser(org, 3, `wm-${Date.now()}@test.com`, "Password123!");
    const { stepIds } = await seedWorkflow(org, admin, member, "WF A");
    await seedWorkflow(org, admin, member, "WF B");
    const { orgB, userB } = await decoyOrg();
    await sequelize.query(
      `INSERT INTO approval_step_approvers (organization_id, workflow_step_id, approver_id, created_at)
       VALUES (:orgB, :step, :userB, NOW())`,
      { replacements: { orgB, step: stepIds[0], userB } },
    );

    const { counter, restore } = countQueries();
    const workflows = await getAllApprovalWorkflowsQuery(org);
    restore();

    expect(counter.count).toBe(3);
    expect(workflows).toHaveLength(2);
    for (const wf of workflows) {
      const steps = (wf as any).dataValues.steps;
      expect(steps).toHaveLength(2);
      // ORDER BY step_number ASC
      expect(steps[0].step_number).toBe(1);
      expect(steps[1].step_number).toBe(2);
      for (const step of steps) {
        const approvers = step.dataValues.approvers;
        expect(approvers.map((a: any) => a.approver_id).sort()).toEqual([admin, member].sort());
      }
    }

    // serialized response keeps steps (setDataValue)
    const wire = JSON.parse(JSON.stringify(workflows));
    expect(wire[0].steps).toHaveLength(2);
    expect(wire[0].steps[0].approvers).toHaveLength(2);
  });

  it("returns a workflow's detail with batched step approvals", async () => {
    const org = await createTestOrganization();
    const admin = await createTestUser(org, 1, `ra-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, admin);
    const member = await createTestUser(org, 3, `rm-${Date.now()}@test.com`, "Password123!");
    const { wfId } = await seedWorkflow(org, admin, member, "WF detail");

    const [reqRows] = await sequelize.query(
      `INSERT INTO approval_requests (organization_id, request_name, workflow_id, entity_id, entity_type, status, requested_by, current_step, created_at, updated_at)
       VALUES (:org, 'Detail fixture', :wf, :eid, 'use_case', 'Pending', :by, 1, NOW(), NOW()) RETURNING id`,
      { replacements: { org, wf: wfId, eid: project, by: admin } },
    );
    const requestId = (reqRows as any[])[0].id;
    for (let s = 1; s <= 3; s++) {
      const [stepRows] = await sequelize.query(
        `INSERT INTO approval_request_steps (organization_id, request_id, step_number, step_name, status, date_assigned, created_at)
         VALUES (:org, :rid, :sn, :name, 'Pending', NOW(), NOW()) RETURNING id`,
        { replacements: { org, rid: requestId, sn: s, name: `Req step ${s}` } },
      );
      const stepId = (stepRows as any[])[0].id;
      await sequelize.query(
        `INSERT INTO approval_request_step_approvals (organization_id, request_step_id, approver_id, approval_result, created_at)
         VALUES (:org, :sid, :app, 'Pending', NOW())`,
        { replacements: { org, sid: stepId, app: admin } },
      );
    }

    const [firstStep] = (await sequelize.query(
      `SELECT id FROM approval_request_steps WHERE request_id = :rid ORDER BY step_number LIMIT 1`,
      { replacements: { rid: requestId }, type: QueryTypes.SELECT },
    )) as { id: number }[];
    const { orgB, userB } = await decoyOrg();
    await sequelize.query(
      `INSERT INTO approval_request_step_approvals (organization_id, request_step_id, approver_id, approval_result, created_at)
       VALUES (:orgB, :sid, :userB, 'Pending', NOW())`,
      { replacements: { orgB, sid: firstStep.id, userB } },
    );

    const { counter, restore } = countQueries();
    const detail = await getApprovalRequestByIdQuery(requestId, org);
    restore();

    expect(counter.count).toBe(3); // request + steps + approvals
    expect(detail.steps).toHaveLength(3);
    for (const step of detail.steps) {
      expect(step.dataValues.approvals).toHaveLength(1);
      expect(step.dataValues.approvals[0].approver_id).toBe(admin);
    }
  });
});

describe("model inventory and datasets lists", () => {
  it("attaches model links batched and org-scoped", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `mi-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);

    const m1 = await createTestModelInventory(org, { model: "M1" });
    await createTestModelInventory(org, { model: "M2" });
    await sequelize.query(
      `INSERT INTO model_inventories_projects_frameworks (organization_id, model_inventory_id, project_id, framework_id)
       VALUES (:org, :mid, :pid, NULL)`,
      { replacements: { org, mid: m1, pid: project } },
    );

    const { orgB, projectB } = await decoyOrg();
    await sequelize.query(
      `INSERT INTO model_inventories_projects_frameworks (organization_id, model_inventory_id, project_id, framework_id)
       VALUES (:orgB, :mid, :pid, NULL)`,
      { replacements: { orgB, mid: m1, pid: projectB } },
    );

    const { counter, restore } = countQueries();
    const models = (await getAllModelInventoriesQuery(org)) as any[];
    restore();

    expect(counter.count).toBe(3); // models + custom fields + links
    const byModel = new Map(models.map((m) => [m.dataValues.model, m.dataValues]));
    expect(byModel.get("M1").projects).toEqual([project]);
    expect(byModel.get("M1").frameworks).toEqual([]);
    expect(byModel.get("M2").projects).toEqual([]);
  });

  it("attaches dataset model/project links batched and org-scoped", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `ds-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);
    const model = await createTestModelInventory(org, { model: "DS Model" });

    const [dsRows] = await sequelize.query(
      `INSERT INTO datasets (organization_id, name, created_at, updated_at) VALUES (:org, 'DS1', NOW(), NOW()) RETURNING id`,
      { replacements: { org } },
    );
    const dsId = (dsRows as any[])[0].id;
    await sequelize.query(
      `INSERT INTO dataset_projects (organization_id, dataset_id, project_id, created_at) VALUES (:org, :ds, :pid, NOW())`,
      { replacements: { org, ds: dsId, pid: project } },
    );
    await sequelize.query(
      `INSERT INTO dataset_model_inventories (organization_id, dataset_id, model_inventory_id, relationship_type, created_at)
       VALUES (:org, :ds, :mid, 'training', NOW())`,
      { replacements: { org, ds: dsId, mid: model } },
    );

    const { orgB, userB, projectB } = await decoyOrg();
    const modelB = await createTestModelInventory(orgB, { model: "Decoy model" });
    void userB;
    await sequelize.query(
      `INSERT INTO dataset_projects (organization_id, dataset_id, project_id, created_at) VALUES (:orgB, :ds, :pid, NOW())`,
      { replacements: { orgB, ds: dsId, pid: projectB } },
    );
    await sequelize.query(
      `INSERT INTO dataset_model_inventories (organization_id, dataset_id, model_inventory_id, relationship_type, created_at)
       VALUES (:orgB, :ds, :mid, 'training', NOW())`,
      { replacements: { orgB, ds: dsId, mid: modelB } },
    );

    const { counter, restore } = countQueries();
    const datasets = (await getAllDatasetsQuery(org)) as any[];
    restore();

    expect(counter.count).toBe(3); // datasets + model links + project links
    expect(datasets).toHaveLength(1);
    expect(datasets[0].dataValues.models).toEqual([model]);
    expect(datasets[0].dataValues.projects).toEqual([project]);
  });
});
