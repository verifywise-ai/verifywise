import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../database/db", () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn() },
}));

import { sequelize } from "../../../database/db";
import "../../functions/taskFunctions";
import { writeToolExecutors } from "../../confirmation/createWriteTool";

const mockQuery = sequelize.query as unknown as jest.Mock<any>;
const mockTransaction = sequelize.transaction as unknown as jest.Mock<any>;
const execute = writeToolExecutors.get("agent_update_task_status")!;

describe("agent_update_task_status", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue([{ id: 7 }]);
    mockTransaction.mockImplementation(async (work: any) => work({ afterCommit: jest.fn() }));
  });

  it.each([["Deleted"], [["Deleted"]]])(
    "refuses %j: this tool has no creator or admin check",
    async (status) => {
      await expect(execute({ task_id: 7, status }, 4)).rejects.toThrow(
        "Only task creator or admin can delete tasks",
      );
      expect(mockQuery).not.toHaveBeenCalled();
    },
  );

  it("still changes to another status", async () => {
    await execute({ task_id: 7, status: "Completed" }, 4);
    const updates = mockQuery.mock.calls.filter(([sql]) => String(sql).startsWith("UPDATE tasks"));
    expect(updates).toHaveLength(1);
    expect(updates[0][1]).toMatchObject({ replacements: { id: 7, status: "Completed" } });
  });
});
