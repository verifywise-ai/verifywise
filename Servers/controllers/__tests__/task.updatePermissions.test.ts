/**
 * PUT /tasks/:id permissions (issue #5321): the real controller, update query
 * and built-in permission matrix, over a small in-memory task.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));
jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn(async () => undefined),
  logFailure: jest.fn(async () => undefined),
}));
jest.mock("../../services/inAppNotification.service", () => ({
  notifyTaskAssigned: jest.fn(async () => undefined),
  notifyTaskUpdated: jest.fn(async () => undefined),
}));
jest.mock("../../utils/taskEntityLink.utils", () => ({
  getTaskEntityLinksQuery: jest.fn(async () => []),
  persistTaskEntityLinks: jest.fn(async () => 0),
  isValidEntityType: jest.fn(() => true),
  ArchivedIncidentLinkError: class ArchivedIncidentLinkError extends Error {},
}));
jest.mock("../../utils/changeHistory.base.utils", () => ({
  recordEntityCreation: jest.fn(async () => undefined),
  trackEntityChanges: jest.fn(async () => []),
  recordMultipleFieldChanges: jest.fn(async () => undefined),
  recordEntityDeletion: jest.fn(async () => undefined),
}));
jest.mock("../../utils/automation/automationActions.utils", () => ({
  runEventAutomations: jest.fn(async () => undefined),
  enqueueAutomationActions: jest.fn(async () => undefined),
  getEventAutomationActionsQuery: jest.fn(async () => []),
}));
jest.mock("../../utils/roleMap", () => ({
  // "Task Manager" and "Observer" are custom roles of organization 1.
  getRoleByName: jest.fn(async (_org: number, name: string) => {
    const custom: Record<string, number> = { "Task Manager": 50, Observer: 51 };
    return custom[name]
      ? { id: custom[name], name, organizationId: 1 }
      : { id: 1, name, organizationId: null };
  }),
}));

import { sequelize } from "../../database/db";
import { updateTaskByIdQuery } from "../../utils/task.utils";
import en from "../../locales/en.json";
import de from "../../locales/de.json";
import fr from "../../locales/fr.json";
import { updateTask } from "../task.ctrl";

const CREATOR = 1;
const ASSIGNED = 5;
const OTHER_ASSIGNEE = 6;
const OUTSIDER = 9;

const ASSIGNEES_REFUSED =
  "Only task creator, admin, or a user with task edit permission can change assignees";
const CONTENT_REFUSED =
  "Only task creator, assignee, or admin can update title, description, and categories";

let assignees: number[];
let title: string;
let involvementRows: unknown[] | null;
let writes: string[];
const transaction = { commit: jest.fn(async () => {}), rollback: jest.fn(async () => {}) };

const taskRow = () => {
  const data = { id: 7, title, creator_id: CREATOR, organization_id: 1 };
  return { ...data, dataValues: { ...data }, toJSON: () => data };
};

const runQuery = async (sql: string, options: any = {}): Promise<any> => {
  const r = options.replacements ?? {};
  if (sql.includes("SELECT DISTINCT t.*") || /SELECT .*FROM tasks t/s.test(sql)) {
    // Visibility: only non-admin queries carry :userId.
    const visible =
      r.userId === undefined || r.userId === CREATOR || assignees.includes(Number(r.userId));
    return visible ? [taskRow()] : [];
  }
  if (sql.includes("SELECT 1 FROM task_assignees")) {
    return involvementRows ?? (assignees.includes(r.userId) ? [{ "?column?": 1 }] : []);
  }
  if (sql.includes("SELECT user_id FROM task_assignees")) {
    return assignees.map((user_id) => ({ user_id }));
  }
  if (sql.includes("FROM organization_members")) {
    return r.candidates.map((user_id: number) => ({ user_id }));
  }
  if (sql.includes("FROM role_permissions")) {
    return r.roleId === 50 ? [{ permission_key: "task.edit", allowed: true }] : [];
  }
  if (sql.startsWith("UPDATE tasks")) {
    writes.push("task");
    title = r.title ?? title;
    return [taskRow()];
  }
  if (sql.startsWith("DELETE FROM task_assignees")) {
    writes.push("assignees");
    assignees = [];
    return [];
  }
  if (sql.startsWith("INSERT INTO task_assignees")) {
    assignees = Object.keys(r)
      .filter((key) => /^assignee\d+$/.test(key))
      .map((key) => r[key]);
    return [];
  }
  if (sql.includes("full_name")) return [[], 0];
  if (sql.includes("SELECT name, surname FROM users")) return [];
  throw new Error(`Unexpected query: ${sql}`);
};

beforeEach(() => {
  jest.clearAllMocks();
  assignees = [ASSIGNED, OTHER_ASSIGNEE];
  title = "Old title";
  involvementRows = null;
  writes = [];
  (sequelize.query as any).mockImplementation(runQuery);
  (sequelize.transaction as any).mockResolvedValue(transaction);
});

const put = async (userId: number, role: string, body: Record<string, unknown>) => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  await updateTask(
    { params: { id: "7" }, body, userId, role, organizationId: 1, t: (k: string) => k } as any,
    res,
  );
  return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
};

const expectRefused = (result: { status: number; body: any }, status: number) => {
  expect(result.status).toBe(status);
  expect(writes).toEqual([]);
  expect(transaction.rollback).toHaveBeenCalledTimes(1);
  expect(transaction.commit).not.toHaveBeenCalled();
};

describe("PUT /tasks/:id permissions", () => {
  it.each(["Auditor", "Editor"])("answers 404 to an uninvolved %s", async (role) => {
    expectRefused(await put(OUTSIDER, role, { title: "New", assignees: [OUTSIDER] }), 404);
  });

  describe.each(["Auditor", "Reviewer", "Observer"])("an assigned %s", (role) => {
    it("may change the title, description and categories", async () => {
      const result = await put(ASSIGNED, role, {
        title: "New",
        description: "Text",
        categories: ["a"],
      });
      expect(result.status).toBe(200);
      expect(title).toBe("New");
    });

    it.each([
      ["adds", [ASSIGNED, OTHER_ASSIGNEE, 8]],
      ["removes", [ASSIGNED]],
      ["swaps", [ASSIGNED, 8]],
      ["clears", []],
      ["clears with null", null],
    ])("gets 403 when the list %s assignees", async (_label, list) => {
      const result = await put(ASSIGNED, role, { title: "New", assignees: list });
      expectRefused(result, 403);
      expect(result.body.data).toBe(ASSIGNEES_REFUSED);
    });

    it.each([
      ["same order", [ASSIGNED, OTHER_ASSIGNEE]],
      ["another order", [OTHER_ASSIGNEE, ASSIGNED]],
      ["string ids, as the form sends", [String(OTHER_ASSIGNEE), String(ASSIGNED)]],
    ])("may send the unchanged list (%s), which is not rewritten", async (_label, list) => {
      const result = await put(ASSIGNED, role, { title: "New", assignees: list });
      expect(result.status).toBe(200);
      expect(result.body.data.assignees).toEqual([ASSIGNED, OTHER_ASSIGNEE]);
      expect(writes).toEqual(["task"]);
    });
  });

  it.each([
    ["an assigned Editor", ASSIGNED, "Editor"],
    ["an assigned custom role with task.edit", ASSIGNED, "Task Manager"],
    ["the creator, even in a read-only role", CREATOR, "Auditor"],
    ["an uninvolved Admin", OUTSIDER, "Admin"],
  ])("lets %s change assignees", async (_label, userId, role) => {
    const result = await put(userId, role, { title: "New", assignees: [ASSIGNED, 8] });
    expect(result.status).toBe(200);
    expect(assignees).toEqual([ASSIGNED, 8]);
  });

  it("still limits due date and priority to the creator and admins", async () => {
    expectRefused(await put(ASSIGNED, "Editor", { priority: "High" }), 403);
  });

  it.each([{ title: "New" }, { description: "New" }, { categories: ["a"] }])(
    "answers 403 for %j when the user stops being an assignee mid-request",
    async (body) => {
      involvementRows = [];
      const result = await put(ASSIGNED, "Editor", body);
      expectRefused(result, 403);
      expect(result.body.data).toBe(CONTENT_REFUSED);
    },
  );

  it("lets the approved AI action, which passes role Admin, change assignees", async () => {
    await updateTaskByIdQuery(
      {
        id: 7,
        task: { title: "New" },
        userId: OUTSIDER,
        role: "Admin",
        transaction: transaction as any,
      },
      1,
      [8],
    );
    expect(assignees).toEqual([8]);
  });

  it.each([ASSIGNEES_REFUSED, CONTENT_REFUSED])("has every translation of: %s", (message) => {
    for (const locale of [en, de, fr]) {
      expect((locale as Record<string, string>)[message]).toBeTruthy();
    }
  });
});
