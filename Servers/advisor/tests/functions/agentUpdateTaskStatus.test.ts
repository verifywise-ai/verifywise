import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../database/db", () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn() },
}));

import { sequelize } from "../../../database/db";
import "../../functions/taskFunctions";
import { writeToolExecutors } from "../../confirmation/createWriteTool";

const mockQuery = sequelize.query as unknown as jest.Mock<any>;
const execute = writeToolExecutors.get("agent_update_task_status")!;

describe("agent_update_task_status", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue([{ id: 7 }]);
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
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});
