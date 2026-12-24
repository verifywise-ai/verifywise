/**
 * PUT /tasks/:id with status "Deleted" is a delete, so it follows the DELETE
 * rule: the creator or an admin. The real controller and update query.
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
}));

import { sequelize } from "../../database/db";
import { logFailure } from "../../utils/logger/logHelper";
import { updateTask } from "../task.ctrl";

const CREATOR = 1;
const ASSIGNEE = 5;
const ADMIN = 9;

let writes: number;
const transaction = { commit: jest.fn(async () => {}), rollback: jest.fn(async () => {}) };

const taskRow = () => {
  const data = { id: 7, title: "T", creator_id: CREATOR, organization_id: 1 };
  return { ...data, dataValues: { ...data }, toJSON: () => data };
};

const runQuery = async (sql: string, options: any = {}): Promise<any> => {
  if (sql.includes("SELECT 1 FROM task_assignees")) {
    return options.replacements.userId === ASSIGNEE ? [{}] : [];
  }
  if (sql.includes("SELECT user_id FROM task_assignees")) return [{ user_id: ASSIGNEE }];
  if (sql.startsWith("UPDATE tasks")) {
    writes += 1;
    return [taskRow()];
  }
  if (sql.includes("full_name")) return [[], 0];
  if (/FROM tasks t/.test(sql)) return [taskRow()];
  return [];
};

beforeEach(() => {
  jest.clearAllMocks();
  writes = 0;
  (sequelize.query as any).mockImplementation(runQuery);
  (sequelize.transaction as any).mockResolvedValue(transaction);
});

const put = async (userId: number, role: string, status: unknown) => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  await updateTask(
    {
      params: { id: "7" },
      body: { status },
      userId,
      role,
      organizationId: 1,
      t: (k: string) => `t:${k}`,
    } as any,
    res,
  );
  return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
};

describe("PUT /tasks/:id with status Deleted", () => {
  it.each(["Auditor", "Editor"])("refuses an assigned %s with 403", async (role) => {
    const result = await put(ASSIGNEE, role, "Deleted");

    expect(result.status).toBe(403);
    expect(result.body.data).toBe("t:Only task creator or admin can delete tasks");
    expect(writes).toBe(0);
    expect(transaction.rollback).toHaveBeenCalledTimes(1);
    expect(logFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Permission denied: Only task creator or admin can delete tasks",
      }),
    );
  });

  it.each([
    ["the creator", CREATOR, "Editor"],
    ["an Admin", ADMIN, "Admin"],
  ])("lets %s set it", async (_label, userId, role) => {
    expect((await put(userId, role, "Deleted")).status).toBe(200);
    expect(writes).toBe(1);
  });

  // Sequelize writes a one-element array as its element.
  it.each([[["Deleted"]], ["Gone"], [null]])("refuses the status %j with 400", async (status) => {
    const result = await put(ASSIGNEE, "Auditor", status);

    expect(result).toEqual({
      status: 400,
      body: { message: "Bad Request", data: "t:Invalid status" },
    });
    expect(writes).toBe(0);
  });

  it("still lets an assignee change the status to Completed", async () => {
    expect((await put(ASSIGNEE, "Auditor", "Completed")).status).toBe(200);
    expect(writes).toBe(1);
  });
});
