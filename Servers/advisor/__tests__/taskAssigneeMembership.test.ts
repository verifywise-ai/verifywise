/**
 * The advisor's task write tools assign only members of the organization:
 * agent_assign_task and agent_create_task refuse another organization's user
 * before writing anything.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));

jest.mock("../../utils/userPermission.utils", () => ({
  ...(jest.requireActual("../../utils/userPermission.utils") as object),
  getUserRoleInOrganization: jest.fn(async () => ({ id: 1, name: "Admin", organizationId: null })),
}));

import { sequelize } from "../../database/db";
import { writeToolExecutors } from "../confirmation/createWriteTool";
import "../functions/taskFunctions";

const mockQuery = sequelize.query as unknown as jest.Mock<(...args: any[]) => any>;
const mockTransaction = sequelize.transaction as unknown as jest.Mock<(...args: any[]) => any>;

const ORG = 42;
const MEMBER = 5;
const OUTSIDER = 9;

const executor = (name: string) => {
  const fn = writeToolExecutors.get(name);
  if (!fn) throw new Error(`${name} is not registered`);
  return fn;
};

const inserts = () =>
  mockQuery.mock.calls.filter(([sql]) => String(sql).includes("INSERT INTO task_assignees"));

beforeEach(() => {
  jest.clearAllMocks();
  mockQuery.mockImplementation(async (sql: string, options?: any) => {
    if (sql.includes("FROM organization_members")) {
      const candidates: number[] = options?.replacements?.candidates ?? [];
      return candidates.filter((id) => id === MEMBER).map((user_id) => ({ user_id }));
    }
    if (sql.includes("SELECT * FROM tasks")) return [{ id: 12, creator_id: 1, status: "Open" }];
    if (sql.includes("SELECT 1 FROM task_assignees")) return [];
    if (sql.includes("INSERT INTO tasks")) return [{ id: 12 }];
    return [[], 0];
  });
  mockTransaction.mockImplementation(async (fn: any) => fn({ id: "tx" }));
});

describe("agent_assign_task", () => {
  it("refuses a user outside the organization without writing", async () => {
    await expect(
      executor("agent_assign_task")({ task_id: 12, assigned_to: OUTSIDER, _userId: 1 }, ORG),
    ).rejects.toThrow("is not a member of this organization");
    expect(inserts()).toHaveLength(0);
  });

  it.each(["abc", "5.5", 0, -5, null, undefined])(
    "refuses %p, which is not a user id, without looking it up",
    async (assigned_to) => {
      await expect(
        executor("agent_assign_task")({ task_id: 12, assigned_to, _userId: 1 }, ORG),
      ).rejects.toThrow(`User #${assigned_to} is not a member of this organization`);
      const lookups = mockQuery.mock.calls
        .filter(([sql]) => String(sql).includes("SELECT 1 FROM task_assignees"))
        .map(([, options]) => options.replacements.userId);
      expect(lookups.every((userId) => userId === 1)).toBe(true);
      expect(inserts()).toHaveLength(0);
    },
  );

  it("assigns a member of the organization", async () => {
    await expect(
      executor("agent_assign_task")({ task_id: 12, assigned_to: MEMBER, _userId: 1 }, ORG),
    ).resolves.toEqual({ task_id: 12, assigned_to: MEMBER, success: true });
    expect(inserts()).toHaveLength(1);
  });
});

describe("agent_create_task", () => {
  it("refuses an assignee outside the organization before creating the task", async () => {
    await expect(
      executor("agent_create_task")({ title: "T", assigned_to: OUTSIDER, _userId: 1 }, ORG),
    ).rejects.toThrow("is not a member of this organization");
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(inserts()).toHaveLength(0);
  });

  it("creates the task with a member as assignee", async () => {
    await executor("agent_create_task")({ title: "T", assigned_to: MEMBER, _userId: 1 }, ORG);
    expect(inserts()).toHaveLength(1);
    expect(inserts()[0][1]).toEqual(
      expect.objectContaining({
        replacements: expect.objectContaining({ organization_id: ORG, user_id: MEMBER }),
      }),
    );
  });
});
