import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../database/db", () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn() },
}));
jest.mock("../../../utils/userPermission.utils", () => ({
  ...(jest.requireActual("../../../utils/userPermission.utils") as object),
  getUserRoleInOrganization: jest.fn(),
}));
jest.mock("../../approval/approvalGateway", () => ({ submitForApproval: jest.fn() }));

import { sequelize } from "../../../database/db";
import { getUserRoleInOrganization } from "../../../utils/userPermission.utils";
import { submitForApproval } from "../../approval/approvalGateway";
import { availableTaskTools } from "../../functions/taskFunctions";
import { writeToolExecutors } from "../../confirmation/createWriteTool";

const mockQuery = sequelize.query as unknown as jest.Mock<any>;
const mockTransaction = sequelize.transaction as unknown as jest.Mock<any>;
const mockRole = getUserRoleInOrganization as unknown as jest.Mock<any>;
const mockSubmit = submitForApproval as unknown as jest.Mock<any>;
const execute = writeToolExecutors.get("agent_update_task_status")!;

const CREATOR = 5;
const ASSIGNEE = 6;
const ADMIN = 9;
const transaction = { afterCommit: jest.fn() };

const updates = () =>
  mockQuery.mock.calls.filter(([sql]) => String(sql).startsWith("UPDATE tasks"));

describe("agent_update_task_status", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRole.mockImplementation(async (_organizationId: number, userId: number) =>
      userId === ADMIN
        ? { id: 1, name: "Admin", organizationId: null }
        : { id: 3, name: "Editor", organizationId: null },
    );
    mockQuery.mockImplementation(async (sql: string, options: any) => {
      if (sql.includes("SELECT 1 FROM task_assignees")) {
        return options.replacements.userId === ASSIGNEE ? [{}] : [];
      }
      return [{ id: 7, creator_id: CREATOR, status: "Open" }];
    });
    mockTransaction.mockImplementation(async (work: any) => work(transaction));
    mockSubmit.mockResolvedValue({ outcome: "completed", executionResult: "submitted" });
  });

  // An array would be stored as its element, so it is no status at all.
  it.each([
    ["Deleted", "Only task creator or admin can delete tasks"],
    [["Deleted"], "Invalid status"],
  ])("refuses %j for an assignee, also when an Admin approved it", async (status, message) => {
    const params = { task_id: 7, status };
    const refusal = { success: false, message };

    expect(
      await availableTaskTools.agent_update_task_status({ ...params, _userId: ASSIGNEE }, 4),
    ).toEqual(refusal);
    expect(mockSubmit).not.toHaveBeenCalled();
    expect(await execute({ ...params, _userId: ADMIN, _requesterId: ASSIGNEE }, 4)).toEqual(
      refusal,
    );
    expect(updates()).toHaveLength(0);
  });

  it.each([
    ["the creator", CREATOR],
    ["an Admin", ADMIN],
  ])("sets Deleted for %s", async (_label, userId) => {
    await execute({ task_id: 7, status: "Deleted", _userId: userId }, 4);
    expect(updates()).toHaveLength(1);
  });

  it("still changes to another status", async () => {
    await execute({ task_id: 7, status: "Completed", _userId: ASSIGNEE }, 4);
    expect(updates()).toHaveLength(1);
    expect(updates()[0][1]).toMatchObject({ replacements: { id: 7, status: "Completed" } });
  });

  it("checks the requester in the change's transaction, after locking the task", async () => {
    await execute({ task_id: 7, status: "Completed", _userId: ADMIN, _requesterId: ASSIGNEE }, 4);
    expect(String(mockQuery.mock.calls[0][0])).toContain("FOR UPDATE");
    expect(mockRole).toHaveBeenCalledWith(4, ASSIGNEE, transaction);
    expect(mockQuery.mock.invocationCallOrder[0]).toBeLessThan(
      mockRole.mock.invocationCallOrder[0],
    );
    const reads = mockQuery.mock.calls.slice(0, 3);
    expect(reads.every(([, options]: any) => options.transaction === transaction)).toBe(true);
  });
});
