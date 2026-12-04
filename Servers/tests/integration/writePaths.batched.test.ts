jest.setTimeout(180000);

jest.mock("../../services/automations/automationProducer", () => ({
  enqueueAutomationAction: jest.fn(),
}));

/**
 * Write paths that ran one statement per item now run a fixed number:
 *  - an AI app import, and an assessment's risk score, no longer read each
 *    app back (the controllers' create and update still return the detail);
 *  - an agent discovery sync upserts its agents in one statement;
 *  - a model's use case and framework links, and the use case access check
 *    on a model save, are one statement each;
 *  - activating a governance scenario creates its tasks, their assignees and
 *    their task_added automations in a fixed number of statements.
 * Stored rows are the same as row by row.
 */

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import {
  createTestModelInventory,
  createTestProject,
  createTestProjectFramework,
} from "../factories";
import { commitAiAppImport } from "../../utils/aiAppImport.utils";
import {
  applyAiAppUpdateQuery,
  createAiAppQuery,
  updateAiAppByIdQuery,
} from "../../utils/aiApp.utils";
import { upsertAgentPrimitivesQuery } from "../../utils/agentDiscovery.utils";
import { useCasesWithoutAccess } from "../../utils/modelReferences.utils";
import {
  insertModelFrameworkLinks,
  insertModelProjectLinks,
} from "../../utils/modelInventory.utils";
import { createScenarioActivationQuery } from "../../utils/governanceOs.utils";
import { enqueueAutomationAction } from "../../services/automations/automationProducer";

let seq = 0;
const email = (tag: string) => `${tag}-${Date.now()}-${++seq}@batched.test`;

/** Statements sent until the first COMMIT or ROLLBACK (post-commit work is not counted). */
function countStatements() {
  const origQuery = sequelize.query.bind(sequelize);
  const state = { count: 0, closed: false };
  (sequelize as any).query = (...args: any[]) => {
    const sql = String(typeof args[0] === "string" ? args[0] : (args[0]?.query ?? ""));
    if (!state.closed) state.count++;
    if (/^\s*(COMMIT|ROLLBACK)\b/i.test(sql)) state.closed = true;
    return origQuery(...(args as [any]));
  };
  return {
    state,
    restore: () => {
      (sequelize as any).query = origQuery;
    },
  };
}

async function measure<T>(fn: () => Promise<T>): Promise<{ result: T; count: number }> {
  const { state, restore } = countStatements();
  try {
    const result = await fn();
    return { result, count: state.count };
  } finally {
    restore();
  }
}

async function q<T = any>(sql: string, replacements: Record<string, unknown> = {}): Promise<T[]> {
  return (await sequelize.query(sql, { replacements, type: QueryTypes.SELECT })) as T[];
}

afterEach(async () => {
  await cleanupDatabase();
  jest.clearAllMocks();
});

describe("AI apps written without reading them back", () => {
  it("imports apps in the same statements per app as before less the detail read", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, email("u"), "Password123!");
    const rows = (n: number, tag: string) =>
      Array.from({ length: n }, (_, i) => ({
        row_number: i + 2,
        name: `${tag} app ${i}`,
        description: `About ${tag} ${i}`,
        departments: "Finance, Legal",
      }));

    const one = await measure(() =>
      sequelize.transaction((t) => commitAiAppImport(rows(1, "one"), org, user, t)),
    );
    const five = await measure(() =>
      sequelize.transaction((t) => commitAiAppImport(rows(5, "five"), org, user, t)),
    );

    expect(five.result.errors).toEqual([]);
    expect(five.result.created).toBe(5);
    const stored = await q<{ name: string; description: string; status: string }>(
      `SELECT name, description, status FROM ai_apps WHERE organization_id = :org AND name LIKE 'five%' ORDER BY name`,
      { org },
    );
    expect(stored.map((a) => a.name)).toEqual([0, 1, 2, 3, 4].map((i) => `five app ${i}`));
    const departments = await q<{ n: string }>(
      `SELECT COUNT(*) AS n FROM ai_apps_departments d JOIN ai_apps a ON a.id = d.ai_app_id
        WHERE a.organization_id = :org AND a.name LIKE 'five%'`,
      { org },
    );
    expect(Number(departments[0].n)).toBe(10);
    // The 7 writes of one app (insert, stage, model, data exposure and
    // department links), without the 7 statements of the detail read.
    const perApp = (five.count - one.count) / 4;
    expect(perApp).toBe(7);
  });

  it("updates without reading back, and only the organization's app", async () => {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const userA = await createTestUser(orgA, 1, email("a"), "Password123!");
    const app = await sequelize.transaction((t) =>
      createAiAppQuery({ name: "Scored app" }, orgA, t, userA),
    );
    expect(app.name).toBe("Scored app");

    const foreign = await sequelize.transaction((t) =>
      applyAiAppUpdateQuery(app.id!, { risk_score: 9 }, orgB, t),
    );
    const own = await measure(() =>
      sequelize.transaction((t) => applyAiAppUpdateQuery(app.id!, { risk_score: 7 }, orgA, t)),
    );
    const detail = await sequelize.transaction((t) =>
      updateAiAppByIdQuery(app.id!, { description: "Scored" }, orgA, t),
    );

    expect(foreign).toBe(false);
    expect(own.result).toBe(true);
    // START, the row read, the UPDATE, COMMIT
    expect(own.count).toBe(4);
    expect(detail).toMatchObject({ id: app.id, risk_score: 7, description: "Scored" });
  });
});

describe("agent discovery sync", () => {
  const agent = (external_id: string, display_name: string, extra: Record<string, any> = {}) => ({
    source_system: "entra",
    primitive_type: "service_principal",
    external_id,
    display_name,
    permissions: [{ scope: "read" }],
    permission_categories: ["data_read"],
    last_activity: "2026-11-01T10:00:00.000Z",
    metadata: { tenant: "t1" },
    ...extra,
  });

  it("upserts all agents in one statement, a repeated agent keeping its last report", async () => {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    await upsertAgentPrimitivesQuery([agent("x", "Other org agent")], orgB);

    const first = await measure(() =>
      upsertAgentPrimitivesQuery(
        [
          agent("x", "First report"),
          agent("y", "Agent Y", { owner_id: "owner@y" }),
          agent("x", "Second report", { metadata: { tenant: "t2" } }),
        ],
        orgA,
      ),
    );
    await q(
      `UPDATE agent_primitives SET is_stale = true WHERE organization_id = :orgA AND external_id = 'y'`,
      { orgA },
    );
    const second = await upsertAgentPrimitivesQuery(
      [agent("y", "Agent Y renamed"), agent("z", "Agent Z"), agent("y", "Agent Y final")],
      orgA,
    );

    expect(first.result).toEqual({ created: 2, updated: 1 });
    expect(first.count).toBe(1);
    expect(second).toEqual({ created: 1, updated: 2 });
    const stored = await q<any>(
      `SELECT organization_id, external_id, display_name, owner_id, metadata, is_stale, last_activity
         FROM agent_primitives ORDER BY organization_id, external_id`,
    );
    expect(stored).toEqual([
      expect.objectContaining({
        organization_id: orgA,
        external_id: "x",
        display_name: "Second report",
        metadata: { tenant: "t2" },
      }),
      expect.objectContaining({
        organization_id: orgA,
        external_id: "y",
        display_name: "Agent Y final",
        owner_id: null,
        is_stale: false,
      }),
      expect.objectContaining({ organization_id: orgA, external_id: "z", display_name: "Agent Z" }),
      expect.objectContaining({
        organization_id: orgB,
        external_id: "x",
        display_name: "Other org agent",
      }),
    ]);
    expect(new Date(stored[0].last_activity).toISOString()).toBe("2026-11-01T10:00:00.000Z");

    const many = await measure(() =>
      upsertAgentPrimitivesQuery(
        Array.from({ length: 50 }, (_, i) => agent(`m${i}`, `Agent ${i}`)),
        orgA,
      ),
    );
    expect(many.result).toEqual({ created: 50, updated: 0 });
    expect(many.count).toBe(1);
    expect(await upsertAgentPrimitivesQuery([], orgA)).toEqual({ created: 0, updated: 0 });
  });
});

describe("model links and use case access", () => {
  it("checks use case access for many use cases in one statement", async () => {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const admin = await createTestUser(orgA, 1, email("admin"), "Password123!");
    const editor = await createTestUser(orgA, 3, email("editor"), "Password123!");
    const userB = await createTestUser(orgB, 1, email("b"), "Password123!");
    const owned = await createTestProject(orgA, editor);
    const member = await createTestProject(orgA, admin);
    const other = await createTestProject(orgA, admin);
    const foreign = await createTestProject(orgB, userB);
    await q(
      `INSERT INTO projects_members (organization_id, project_id, user_id) VALUES (:orgA, :member, :editor)`,
      { orgA, member, editor },
    );
    const ids = [other, owned, foreign, member];

    const asEditor = await measure(() =>
      sequelize.transaction((t) =>
        useCasesWithoutAccess(ids, { userId: editor, role: "Editor" }, orgA, t),
      ),
    );
    const asAdmin = await sequelize.transaction((t) =>
      useCasesWithoutAccess(ids, { userId: admin, role: "Admin" }, orgA, t),
    );

    expect(asEditor.result).toEqual([other, foreign]);
    expect(asEditor.count).toBe(3); // START, the check, COMMIT
    expect(asAdmin).toEqual([foreign]);
    expect(
      await sequelize.transaction((t) =>
        useCasesWithoutAccess([], { userId: editor, role: "Editor" }, orgA, t),
      ),
    ).toEqual([]);
  });

  it("links use cases and frameworks in one statement each, skipping existing links", async () => {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const admin = await createTestUser(orgA, 1, email("admin"), "Password123!");
    const userB = await createTestUser(orgB, 1, email("b"), "Password123!");
    const model = await createTestModelInventory(orgA);
    const [p1, p2, p3] = [
      await createTestProject(orgA, admin),
      await createTestProject(orgA, admin),
      await createTestProject(orgA, admin),
    ];
    const foreign = await createTestProject(orgB, userB);
    await sequelize.transaction((t) => insertModelProjectLinks(model, [p1], orgA, t));
    await sequelize.transaction((t) => insertModelFrameworkLinks(model, [1], orgA, t));

    const projects = await measure(() =>
      sequelize.transaction((t) =>
        insertModelProjectLinks(model, [p3, p1, foreign, p2, p3], orgA, t),
      ),
    );
    const frameworks = await measure(() =>
      sequelize.transaction((t) => insertModelFrameworkLinks(model, [2, 1, 3, 2], orgA, t)),
    );

    expect(projects.count).toBe(3);
    expect(frameworks.count).toBe(3);
    const links = await q<{
      organization_id: number;
      project_id: number | null;
      framework_id: number | null;
    }>(
      `SELECT organization_id, project_id, framework_id FROM model_inventories_projects_frameworks
        WHERE model_inventory_id = :model ORDER BY id`,
      { model },
    );
    expect(links).toEqual([
      { organization_id: orgA, project_id: p1, framework_id: null },
      { organization_id: orgA, project_id: null, framework_id: 1 },
      { organization_id: orgA, project_id: p3, framework_id: null },
      { organization_id: orgA, project_id: p2, framework_id: null },
      { organization_id: orgA, project_id: null, framework_id: 2 },
      { organization_id: orgA, project_id: null, framework_id: 3 },
    ]);
  });
});

describe("governance scenario activation", () => {
  async function setup(projectCount: number) {
    const org = await createTestOrganization();
    const admin = await createTestUser(org, 1, email("admin"), "Password123!");
    const owner = await createTestUser(org, 3, email("owner"), "Password123!");
    const assignee = await createTestUser(org, 3, email("assignee"), "Password123!");
    const projects: number[] = [];
    for (let i = 0; i < projectCount; i++) {
      const project = await createTestProject(org, owner, { project_title: `Use case ${i}` });
      await createTestProjectFramework(org, project, 1);
      projects.push(project);
    }
    const [{ id: scenario }] = await q<{ id: number }>(
      `INSERT INTO governance_scenarios (organization_id, name, priority_order)
       VALUES (:org, 'Scenario', '{"primary":1,"secondary":[2],"supplementary":[3]}'::jsonb) RETURNING id`,
      { org },
    );
    const [{ id: automationId }] = await q<{ id: number }>(
      `INSERT INTO automations (organization_id, name, trigger_id, is_active)
       SELECT :org, 'On task', id, true FROM automation_triggers WHERE key = 'task_added'
       RETURNING id`,
      { org },
    );
    await q(
      `INSERT INTO automation_actions_data (organization_id, automation_id, action_type_id, params, "order")
       SELECT :org, :automationId, id,
              '{"subject":"{{task.title}} by {{task.creator}} for {{task.assignees}}","body":"{{task.priority}}"}'::jsonb, 1
         FROM automation_actions ORDER BY id LIMIT 1`,
      { org, automationId },
    );
    return { org, admin, owner, assignee, projects, scenario };
  }

  const activate = (s: Awaited<ReturnType<typeof setup>>) =>
    createScenarioActivationQuery({
      organizationId: s.org,
      scenarioId: s.scenario,
      activatedBy: s.admin,
      priorityOrder: { primary: 1, secondary: [2], supplementary: [3] },
      ownerAssignments: { 2: s.assignee },
    });

  it("creates every task with its assignee and automation, in order", async () => {
    const s = await setup(2);

    const result = await activate(s);

    expect(result.tasksCreated).toBe(6);
    const tasks = await q<any>(
      `SELECT t.id, t.title, t.priority, t.creator_id, t.categories,
              array_agg(ta.user_id ORDER BY ta.user_id) FILTER (WHERE ta.user_id IS NOT NULL) AS assignees
         FROM tasks t LEFT JOIN task_assignees ta ON ta.task_id = t.id AND ta.organization_id = t.organization_id
        WHERE t.organization_id = :org GROUP BY t.id ORDER BY t.id`,
      { org: s.org },
    );
    // Use cases come in the order the project query returns them (unordered,
    // as before); within one, the primary, secondary, supplementary tasks.
    const useCaseOrder = [tasks[0], tasks[3]].map((t) => t.title.split(" — ")[1]);
    expect([...useCaseOrder].sort()).toEqual(["Use case 0", "Use case 1"]);
    const expected = useCaseOrder.flatMap((title) => [
      { title: `Implement EU AI Act controls — ${title}`, priority: "High", assignees: [s.owner] },
      {
        title: `Implement ISO 42001 controls — ${title}`,
        priority: "Medium",
        assignees: [s.assignee],
      },
      { title: `Implement ISO 27001 controls — ${title}`, priority: "Low", assignees: [s.owner] },
    ]);
    expect(tasks.map(({ title, priority, assignees }) => ({ title, priority, assignees }))).toEqual(
      expected,
    );
    expect(tasks.every((t) => t.creator_id === s.admin)).toBe(true);
    expect(tasks[1].categories).toEqual(["governance", "iso-42001"]);
    const [activation] = await q<any>(
      `SELECT tasks_created, frameworks_assigned FROM governance_scenario_activations WHERE organization_id = :org`,
      { org: s.org },
    );
    expect(activation).toEqual({ tasks_created: 6, frameworks_assigned: 6 });

    // One task_added automation per task, in task order, with the people's names.
    const calls = (enqueueAutomationAction as jest.Mock).mock.calls.map((c) => c[1]);
    const [names] = await q<{ admin: string; owner: string; assignee: string }>(
      `SELECT (SELECT name || ' ' || surname FROM users WHERE id = :admin) AS admin,
              (SELECT name || ' ' || surname FROM users WHERE id = :owner) AS owner,
              (SELECT name || ' ' || surname FROM users WHERE id = :assignee) AS assignee`,
      { admin: s.admin, owner: s.owner, assignee: s.assignee },
    );
    expect(calls.map((p) => p.subject)).toEqual(
      expected.map(
        (t) =>
          `${t.title} by ${names.admin} for ${t.assignees[0] === s.owner ? names.owner : names.assignee}`,
      ),
    );
    expect(calls.map((p) => p.body)).toEqual(expected.map((t) => t.priority));
  });

  it("runs the same number of statements for 1 use case as for 6", async () => {
    const small = await setup(1);
    const one = await measure(() => activate(small));
    const large = await setup(6);
    const six = await measure(() => activate(large));

    expect(six.result.tasksCreated).toBe(18);
    expect(six.count).toBe(one.count);
  });
});
