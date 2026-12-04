jest.setTimeout(120000);

jest.mock("../../services/automations/automationProducer", () => ({
  enqueueAutomationAction: jest.fn(),
}));

/**
 * Tasks created by activating a governance scenario are assigned only to
 * members of the organization: an owner assignment naming a user of another
 * organization is refused (400) and creates nothing, and a use case owner who
 * is no longer a member gets no task.
 */

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { createTestApp, testRequest } from "./setup";
import { createTestProject, createTestProjectFramework } from "../factories";
import { createScenarioActivationQuery } from "../../utils/governanceOs.utils";

let seq = 0;
const email = (tag: string) => `${tag}-${Date.now()}-${++seq}@govassign.test`;

async function q<T = any>(sql: string, replacements: Record<string, unknown> = {}): Promise<T[]> {
  return (await sequelize.query(sql, { replacements, type: QueryTypes.SELECT })) as T[];
}

afterEach(async () => {
  await cleanupDatabase();
});

async function setup() {
  const orgA = await createTestOrganization();
  const orgB = await createTestOrganization();
  const admin = await createTestUser(orgA, 1, email("admin"), "Password123!");
  const owner = await createTestUser(orgA, 3, email("owner"), "Password123!");
  const member = await createTestUser(orgA, 3, email("member"), "Password123!");
  const userB = await createTestUser(orgB, 1, email("b"), "Password123!");
  const project = await createTestProject(orgA, owner, { project_title: "Claims triage" });
  await createTestProjectFramework(orgA, project, 1);
  const [{ id: scenario }] = await q<{ id: number }>(
    `INSERT INTO governance_scenarios (organization_id, name, priority_order)
     VALUES (:orgA, 'Scenario', '{"primary":1,"secondary":[2]}'::jsonb) RETURNING id`,
    { orgA },
  );
  return { orgA, orgB, admin, owner, member, userB, project, scenario };
}

const assigneesByTitle = async (org: number) =>
  q<{ title: string; assignees: number[] | null }>(
    `SELECT t.title,
            (SELECT array_agg(ta.user_id ORDER BY ta.user_id) FROM task_assignees ta
              WHERE ta.task_id = t.id) AS assignees
       FROM tasks t WHERE t.organization_id = :org ORDER BY t.title`,
    { org },
  );

describe("governance scenario activation assignees", () => {
  it("refuses an owner assignment to a user of another organization", async () => {
    const s = await setup();
    const api = testRequest(
      await createTestApp({
        bypassAuth: true,
        mockUser: { userId: s.admin, organizationId: s.orgA, role: "Admin" },
      }),
    );

    const refused = await api
      .post(`/api/governance-os/scenarios/${s.scenario}/activate`)
      .send({ ownerAssignments: { 1: s.userB, 2: s.member } });

    expect(refused.status).toBe(400);
    expect(refused.body.data).toBe("Assigned owners must be members of this organization.");
    expect(await assigneesByTitle(s.orgA)).toEqual([]);

    const accepted = await api
      .post(`/api/governance-os/scenarios/${s.scenario}/activate`)
      .send({ ownerAssignments: { 2: s.member } });

    expect(accepted.status).toBe(200);
    expect(accepted.body.data.tasksCreated).toBe(2);
    expect(await assigneesByTitle(s.orgA)).toEqual([
      { title: "Implement EU AI Act controls — Claims triage", assignees: [s.owner] },
      { title: "Implement ISO 42001 controls — Claims triage", assignees: [s.member] },
    ]);
  });

  it("assigns no one who is not a member, whoever names them", async () => {
    const s = await setup();
    // The use case owner leaves the organization (a user keeps at least one
    // membership, so they move to org B).
    await q(
      `INSERT INTO organization_members (organization_id, user_id, role_id) VALUES (:orgB, :owner, 3)`,
      { orgB: s.orgB, owner: s.owner },
    );
    await q(`DELETE FROM organization_members WHERE organization_id = :orgA AND user_id = :owner`, {
      orgA: s.orgA,
      owner: s.owner,
    });

    const result = await createScenarioActivationQuery({
      organizationId: s.orgA,
      scenarioId: s.scenario,
      activatedBy: s.admin,
      priorityOrder: { primary: 1, secondary: [2] },
      // a caller that skips the controller's check
      ownerAssignments: { 2: s.userB },
    });

    expect(result.tasksCreated).toBe(2);
    expect(await assigneesByTitle(s.orgA)).toEqual([
      { title: "Implement EU AI Act controls — Claims triage", assignees: null },
      { title: "Implement ISO 42001 controls — Claims triage", assignees: null },
    ]);
  });
});
