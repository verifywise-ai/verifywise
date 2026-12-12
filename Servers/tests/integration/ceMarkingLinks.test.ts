jest.setTimeout(120000);

/**
 * CE marking updates stay inside the use case and the organization: a
 * conformity step of another use case's CE marking cannot be edited through
 * this one, and linked policies and evidence must be rows of the
 * organization (as linked incidents already were). Links are written in one
 * statement per kind.
 */

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { createTestApp, testRequest } from "./setup";
import { createTestFile, createTestProject } from "../factories";
import { seedPolicy } from "../factories/home-queue.factory";

let seq = 0;
const email = (tag: string) => `${tag}-${Date.now()}-${++seq}@ce.test`;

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

async function q<T = any>(sql: string, replacements: Record<string, unknown> = {}): Promise<T[]> {
  const [rows] = await sequelize.query(sql, { replacements });
  return rows as T[];
}

afterEach(async () => {
  await cleanupDatabase();
});

async function setup() {
  const orgA = await createTestOrganization();
  const orgB = await createTestOrganization();
  const admin = await createTestUser(orgA, 1, email("admin"), "Password123!");
  const editor = await createTestUser(orgA, 3, email("editor"), "Password123!");
  const userB = await createTestUser(orgB, 1, email("b"), "Password123!");
  // the editor owns use case X and has no access to use case Y
  const projectX = await createTestProject(orgA, editor);
  const projectY = await createTestProject(orgA, admin);
  const adminApi = testRequest(
    await createTestApp({
      bypassAuth: true,
      mockUser: { userId: admin, organizationId: orgA, role: "Admin" },
    }),
  );
  const editorApi = testRequest(
    await createTestApp({
      bypassAuth: true,
      mockUser: { userId: editor, organizationId: orgA, role: "Editor" },
    }),
  );
  // reading creates the CE marking record and its conformity steps
  for (const project of [projectX, projectY]) {
    const res = await adminApi.get(`/api/ce-marking/${project}`);
    expect(res.status).toBe(200);
  }
  return { orgA, orgB, admin, editor, userB, projectX, projectY, adminApi, editorApi };
}

const stepsOf = (project: number) =>
  q<{ id: number; description: string | null; status: string }>(
    `SELECT s.id, s.description, s.status FROM ce_marking_conformity_steps s
       JOIN ce_markings c ON c.id = s.ce_marking_id
      WHERE c.project_id = :project ORDER BY s.step_number`,
    { project },
  );

describe("CE marking conformity steps", () => {
  it("edits only the use case's own steps", async () => {
    const s = await setup();
    const [ownStep] = await stepsOf(s.projectX);
    const [otherStep] = await stepsOf(s.projectY);

    const res = await s.editorApi.put(`/api/ce-marking/${s.projectX}`).send({
      conformitySteps: [
        { id: ownStep.id, description: "Own step" },
        { id: otherStep.id, description: "Written through another use case", status: "Completed" },
      ],
    });

    expect(res.status).toBe(200);
    expect((await stepsOf(s.projectX))[0].description).toBe("Own step");
    const [after] = await stepsOf(s.projectY);
    expect(after).toEqual(otherStep);
  });
});

describe("CE marking linked policies and evidence", () => {
  const linked = async (project: number) => {
    const [row] = await q<{ policies_linked: number; evidence_linked: number }>(
      `SELECT policies_linked, evidence_linked FROM ce_markings WHERE project_id = :project`,
      { project },
    );
    const policies = await q<{ policy_id: number }>(
      `SELECT p.policy_id FROM ce_marking_policies p JOIN ce_markings c ON c.id = p.ce_marking_id
        WHERE c.project_id = :project ORDER BY p.policy_id`,
      { project },
    );
    const files = await q<{ file_id: number }>(
      `SELECT e.file_id FROM ce_marking_evidences e JOIN ce_markings c ON c.id = e.ce_marking_id
        WHERE c.project_id = :project ORDER BY e.file_id`,
      { project },
    );
    return {
      ...row,
      policies: policies.map((r) => r.policy_id),
      files: files.map((r) => r.file_id),
    };
  };

  it("links the organization's policies and files, with the server's counts, in one statement each", async () => {
    const s = await setup();
    const policies: number[] = [];
    for (let i = 0; i < 5; i++) {
      policies.push(await seedPolicy(s.orgA, { title: `P${i}`, nextReviewDate: null }));
    }
    const files = [await createTestFile(s.orgA, s.admin), await createTestFile(s.orgA, s.admin)];

    const { counter, restore } = countQueries();
    let res: any;
    try {
      res = await s.adminApi.put(`/api/ce-marking/${s.projectX}`).send({
        linkedPolicies: [...policies, String(policies[0])],
        policiesLinked: 99,
      });
    } finally {
      restore();
    }
    const policyStatements = counter.count;
    const evidence = await s.adminApi.put(`/api/ce-marking/${s.projectX}`).send({
      linkedEvidences: files,
      evidenceLinked: 0,
    });

    expect(res.status).toBe(200);
    expect(evidence.status).toBe(200);
    expect(await linked(s.projectX)).toEqual({
      policies_linked: 5,
      evidence_linked: 2,
      policies: [...policies].sort((a, b) => a - b),
      files: [...files].sort((a, b) => a - b),
    });
    expect(evidence.body.linkedPolicies).toHaveLength(5);
    expect(evidence.body.policiesLinked).toBe(5);

    // Same statements for 1 policy as for 5: links are not written one by one.
    const one = await seedPolicy(s.orgA, { title: "One", nextReviewDate: null });
    const { counter: counterOne, restore: restoreOne } = countQueries();
    try {
      await s.adminApi.put(`/api/ce-marking/${s.projectX}`).send({ linkedPolicies: [one] });
    } finally {
      restoreOne();
    }
    expect(counterOne.count).toBe(policyStatements);
  });

  it("refuses another organization's policy or file, and links nothing", async () => {
    const s = await setup();
    const policyA = await seedPolicy(s.orgA, { title: "A", nextReviewDate: null });
    const policyB = await seedPolicy(s.orgB, { title: "B", nextReviewDate: null });
    const fileA = await createTestFile(s.orgA, s.admin);
    const fileB = await createTestFile(s.orgB, s.userB);

    const policies = await s.adminApi
      .put(`/api/ce-marking/${s.projectX}`)
      .send({ linkedPolicies: [policyA, policyB] });
    const evidence = await s.adminApi
      .put(`/api/ce-marking/${s.projectX}`)
      .send({ linkedEvidences: [fileA, fileB] });
    const notAList = await s.adminApi
      .put(`/api/ce-marking/${s.projectX}`)
      .send({ linkedPolicies: ["abc"] });

    expect(policies.status).toBe(400);
    expect(policies.body.data).toBe("Some linked policies do not exist in your organization.");
    expect(evidence.status).toBe(400);
    expect(evidence.body.data).toBe(
      "Some linked evidence files do not exist in your organization.",
    );
    expect(notAList.status).toBe(400);
    expect(notAList.body.data).toBe("Linked policies must be a list of policy ids.");
    expect(await linked(s.projectX)).toMatchObject({ policies: [], files: [] });
  });

  it("does not return a link to a policy or file that is gone or not the organization's", async () => {
    const s = await setup();
    const policyA = await seedPolicy(s.orgA, { title: "A", nextReviewDate: null });
    const policyB = await seedPolicy(s.orgB, { title: "B", nextReviewDate: null });
    const fileB = await createTestFile(s.orgB, s.userB);
    const [{ id: ceMarkingId }] = await q<{ id: number }>(
      `SELECT id FROM ce_markings WHERE project_id = :project`,
      { project: s.projectX },
    );
    // rows stored before links were checked, and a deleted policy's link
    await q(
      `INSERT INTO ce_marking_policies (ce_marking_id, organization_id, policy_id, linked_by)
       VALUES (:ce, :org, :policyA, :admin), (:ce, :org, :policyB, :admin), (:ce, :org, 999999, :admin)`,
      { ce: ceMarkingId, org: s.orgA, policyA, policyB, admin: s.admin },
    );
    await q(
      `INSERT INTO ce_marking_evidences (ce_marking_id, organization_id, file_id, linked_by)
       VALUES (:ce, :org, :fileB, :admin)`,
      { ce: ceMarkingId, org: s.orgA, fileB, admin: s.admin },
    );

    const res = await s.adminApi.get(`/api/ce-marking/${s.projectX}`);

    expect(res.status).toBe(200);
    expect(res.body.linkedPolicies).toEqual([policyA]);
    expect(res.body.policiesLinked).toBe(1);
    expect(res.body.linkedEvidences).toEqual([]);
  });
});
