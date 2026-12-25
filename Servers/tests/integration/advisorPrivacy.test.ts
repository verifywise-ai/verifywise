jest.setTimeout(60000);

/**
 * The advisor reads and writes only what the chatting user may see: their own
 * conversations and entity graph data, and the history of risks and tasks they
 * can open. Only Redis and the language model are faked.
 */
jest.mock("../../database/redis", () => ({
  __esModule: true,
  default: {
    publish: jest.fn().mockResolvedValue(1),
    setex: jest.fn().mockResolvedValue("OK"),
  },
}));
jest.mock("ai", () => ({
  ...jest.requireActual("ai"),
  streamText: jest.fn(() => ({ text: Promise.resolve("") })),
}));

import { streamText } from "ai";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { runAdvisorAiSdk } from "../../advisor/aiSdkAgent";
import { getMessages, saveMessage } from "../../advisor/memory/memoryService";
import { deleteMyMemory } from "../../controllers/advisor.ctrl";
import { availableEntityGraphTools as graph } from "../../advisor/functions/entityGraphFunctions";
import { availableChangeHistoryTools as history } from "../../advisor/functions/changeHistoryFunctions";
import { writeToolExecutors } from "../../advisor/confirmation/createWriteTool";
import { toolsDefinition } from "../../advisor/tools/entityGraphTools";
import { bridgeTools } from "../../advisor/toolBridge";
import { getTaskChangeHistoryById } from "../../controllers/taskChangeHistory.ctrl";

let orgId: number;
let otherOrg: number;
let author: number;
let other: number;
let admin: number;

let users = 0;
const user = (org: number, role: number) =>
  createTestUser(org, role, `advisor-privacy-${Date.now()}-${(users += 1)}@test.com`, "Pw1!x");

const rows = <T>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query(sql, { replacements, type: QueryTypes.SELECT }) as Promise<T[]>;

/** An approved write, run by an admin for the user who asked. */
const write = (name: string, requester: number, params: Record<string, unknown>, org = orgId) =>
  writeToolExecutors.get(name)!(
    { ...params, _userId: admin, _requesterId: requester },
    org,
  ) as Promise<any>;

const rules = [{ entityType: "model", requirement: "has_risk", severity: "info", enabled: false }];

beforeAll(async () => {
  await cleanupDatabase();
  orgId = await createTestOrganization();
  otherOrg = await createTestOrganization();
  author = await user(orgId, 3);
  other = await user(orgId, 3);
  admin = await user(orgId, 1);
  await sequelize.query(
    `INSERT INTO organization_members (organization_id, user_id, role_id)
     VALUES (:otherOrg, :author, 3) ON CONFLICT DO NOTHING`,
    { replacements: { otherOrg, author } },
  );
});

afterAll(async () => {
  await cleanupDatabase();
});

describe("advisor conversation memory", () => {
  const contents = async (userId: number) =>
    (
      await rows<{ content: string }>(
        `SELECT content FROM agent_message_history WHERE user_id = :userId ORDER BY id`,
        { userId },
      )
    ).map((r) => r.content);

  it("answers with the caller's own turns, whoever else used the session id", async () => {
    await saveMessage(orgId, "advisor", author, "shared-id", "user", "author secret");
    await saveMessage(orgId, "advisor", other, "shared-id", "user", "my earlier turn");

    await runAdvisorAiSdk({
      apiKey: "k",
      baseURL: "http://127.0.0.1:1",
      model: "m",
      provider: "OpenAI",
      userPrompt: "now",
      tenant: orgId,
      userId: other,
      sessionId: "shared-id",
      agentName: "advisor",
      availableTools: {},
      toolsDefinition: [],
    });

    const sent = (streamText as jest.Mock).mock.calls[0][0].messages;
    const contents = sent.map((m: any) => m.content);
    expect(contents).toContain("my earlier turn");
    expect(contents).not.toContain("author secret");
  });

  it("keeps another user's messages when the window of a session id is pruned", async () => {
    await saveMessage(orgId, "advisor", author, "full-id", "user", "keep me");
    for (let i = 0; i < 51; i += 1) {
      await saveMessage(orgId, "advisor", other, "full-id", "user", `m${i}`);
    }
    expect(await getMessages(orgId, "advisor", author, "full-id")).toHaveLength(1);
    expect(await getMessages(orgId, "advisor", other, "full-id", 100)).toHaveLength(50);
  });

  it("clears only the caller's rows of a session", async () => {
    await sequelize.query(`DELETE FROM agent_message_history`);
    await saveMessage(orgId, "advisor", author, "s1", "user", "author turn");
    await saveMessage(orgId, "advisor", other, "s1", "user", "other turn");
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    await deleteMyMemory(
      {
        organizationId: orgId,
        userId: other,
        query: { sessionId: "s1" },
        t: (s: string) => s,
      } as any,
      res as any,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(await contents(author)).toEqual(["author turn"]);
    expect(await contents(other)).toEqual([]);
  });
});

describe("advisor entity graph tools", () => {
  const annotations = () =>
    rows<{ user_id: number; organization_id: number; entity_id: string; content: string }>(
      `SELECT user_id, organization_id, entity_id, content
         FROM entity_graph_annotations ORDER BY organization_id, user_id, id`,
    );

  it("saves the requester's note and updates it on the second save", async () => {
    const note = { entity_type: "model", entity_id: "model-1" };
    await write("agent_create_entity_annotation", author, { ...note, content: "first" });
    await write("agent_create_entity_annotation", author, {
      entity_type: "model",
      entity_id: "1",
      content: "second",
    });
    await write("agent_create_entity_annotation", author, { ...note, content: "there" }, otherOrg);

    expect(await annotations()).toEqual([
      { user_id: author, organization_id: orgId, entity_id: "model-1", content: "second" },
      { user_id: author, organization_id: otherOrg, entity_id: "model-1", content: "there" },
    ]);
  });

  it("refuses a bare risk number, which names no single graph node", async () => {
    await expect(
      write("agent_create_entity_annotation", author, {
        entity_type: "risk",
        entity_id: "3",
        content: "which risk",
      }),
    ).rejects.toThrow("Invalid entity ID format");
  });

  it("shows and deletes only the caller's own notes", async () => {
    const asOther = { _userId: other, user_id: author };
    const target = { entity_type: "model", entity_id: "model-1" };
    expect(await graph.fetch_entity_annotations(asOther, orgId)).toEqual([]);
    expect(await graph.fetch_entity_annotations({}, orgId)).toEqual([]);
    expect(await graph.get_entity_annotation({ ...target, _userId: other }, orgId)).toBeNull();
    expect(await graph.get_entity_annotation({ ...target, _userId: admin }, orgId)).toBeNull();

    const mine = await graph.fetch_entity_annotations({ _userId: author }, orgId);
    expect(mine.map((a: any) => a.content)).toEqual(["second"]);
    expect(await graph.get_entity_annotation({ ...target, _userId: author }, orgId)).toMatchObject({
      content: "second",
    });

    await expect(
      write("agent_delete_entity_annotation", other, { annotation_id: mine[0].id }),
    ).rejects.toThrow();
    expect(await annotations()).toHaveLength(2);
    await write("agent_delete_entity_annotation", author, { annotation_id: mine[0].id });
    expect(await annotations()).toHaveLength(1);
  });

  it("saves views and gap rules for the requester, and only they read them", async () => {
    await write("agent_save_entity_graph_view", author, {
      name: "Mine",
      config: { showProblemsOnly: true },
    });
    await write("agent_save_gap_rules", author, { rules });
    await write("agent_save_gap_rules", author, {
      rules: [{ ...rules[0], severity: "warning" }],
    });
    await write("agent_save_gap_rules", author, { rules }, otherOrg);

    expect(await graph.fetch_entity_graph_views({ _userId: other }, orgId)).toEqual([]);
    expect(await graph.get_gap_rules({ _userId: other, user_id: author }, orgId)).toBeNull();
    expect(await graph.fetch_entity_graph_views({ _userId: author }, orgId)).toMatchObject([
      { name: "Mine", user_id: author },
    ]);
    expect((await graph.get_gap_rules({ _userId: author }, orgId)).rules[0].severity).toBe(
      "warning",
    );
  });

  it("receives the gap rules and view filters the model sends", async () => {
    const tools = bridgeTools(
      toolsDefinition,
      { agent_save_gap_rules: async () => null, agent_save_entity_graph_view: async () => null },
      orgId,
      author,
    );
    const parse = (name: string, input: unknown) => (tools[name].inputSchema as any).parse(input);
    expect(parse("agent_save_gap_rules", { rules })).toEqual({ rules });
    const view = { name: "n", config: { showProblemsOnly: true, visibleEntities: ["models"] } };
    expect(parse("agent_save_entity_graph_view", view)).toEqual(view);
  });

  it("keeps one row per user in each organization when saved through the REST queries", async () => {
    await expect(
      sequelize.query(
        `INSERT INTO entity_graph_gap_rules (organization_id, user_id, rules)
         VALUES (:orgId, :author, '[]')`,
        { replacements: { orgId, author } },
      ),
    ).rejects.toThrow();
  });
});

describe("advisor change history tools", () => {
  it("returns no history for a risk the caller cannot see", async () => {
    const [risk] = await rows<{ id: number }>(
      `INSERT INTO risks (organization_id, risk_name, is_deleted, risk_owner)
       VALUES (:orgId, 'Hidden', true, :author) RETURNING id`,
      { orgId, author },
    );
    await sequelize.query(
      `INSERT INTO project_risk_change_history
         (organization_id, project_risk_id, action, field_name, old_value, new_value,
          changed_by_user_id, changed_at)
       VALUES (:orgId, :id, 'updated', 'Risk name', 'a', 'Hidden', :author, NOW())`,
      { replacements: { orgId, id: risk.id, author } },
    );
    const read = (userId?: number) =>
      history.get_risk_change_history({ risk_id: risk.id, _userId: userId }, orgId);

    expect(await read(other)).toEqual({ data: [], hasMore: false, total: 0 });
    expect(await read()).toEqual({ data: [], hasMore: false, total: 0 });
    expect((await read(author)).total).toBe(1);
    expect((await read(admin)).total).toBe(1);
  });

  it("returns the history of a task only to those who can see the task", async () => {
    const [task] = await rows<{ id: number }>(
      `INSERT INTO tasks (organization_id, title, creator_id, status, created_at, updated_at)
       VALUES (:orgId, 'Private', :author, 'Deleted', NOW(), NOW()) RETURNING id`,
      { orgId, author },
    );
    await sequelize.query(
      `INSERT INTO task_change_history
         (organization_id, task_id, action, changed_by_user_id, changed_at)
       VALUES (:orgId, :id, 'created', :author, NOW())`,
      { replacements: { orgId, id: task.id, author } },
    );
    const read = (userId: number) =>
      history.get_task_change_history({ task_id: task.id, _userId: userId }, orgId);

    expect((await read(other)).total).toBe(0);
    expect((await read(author)).total).toBe(1);
    expect((await read(admin)).total).toBe(1);

    const rest = async (userId: number, role: string) => {
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
      await getTaskChangeHistoryById(
        { params: { id: String(task.id) }, query: {}, organizationId: orgId, userId, role } as any,
        res as any,
      );
      return res.json.mock.calls[0][0].data.total;
    };
    expect(await rest(other, "Editor")).toBe(0);
    expect(await rest(author, "Editor")).toBe(1);
    expect(await rest(admin, "Admin")).toBe(1);

    // The history rows outlive a permanently deleted task; Admins still read them.
    await sequelize.query(`DELETE FROM tasks WHERE id = :id`, { replacements: { id: task.id } });
    expect((await read(other)).total).toBe(0);
    expect((await read(admin)).total).toBe(1);
    expect(await rest(other, "Editor")).toBe(0);
    expect(await rest(admin, "Admin")).toBe(1);
  });
});
