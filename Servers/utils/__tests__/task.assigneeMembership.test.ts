/**
 * filterOrganizationMemberIds: every task write (single create, bulk create,
 * update) assigns only the ids it returns, so a task and its assignment email
 * never reach another organization's user.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn() },
}));

import { sequelize } from "../../database/db";
import { filterOrganizationMemberIds } from "../task.utils";

const mockQuery = sequelize.query as unknown as jest.Mock<(...args: any[]) => any>;

beforeEach(() => {
  jest.clearAllMocks();
});

describe("filterOrganizationMemberIds", () => {
  it("keeps only members of the organization, in the order given", async () => {
    mockQuery.mockResolvedValue([{ user_id: 7 }, { user_id: 3 }]);

    const ids = await filterOrganizationMemberIds([3, 9, 7], 42);

    expect(ids).toEqual([3, 7]);
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("FROM organization_members"),
      expect.objectContaining({ replacements: { organizationId: 42, candidates: [3, 9, 7] } }),
    );
  });

  it("drops duplicates and anything that is not a positive integer id", async () => {
    mockQuery.mockResolvedValue([{ user_id: 3 }]);

    const ids = await filterOrganizationMemberIds([3, "3", 0, -1, "x", 2.5, null], 42);

    expect(ids).toEqual([3]);
    expect(mockQuery).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ replacements: { organizationId: 42, candidates: [3] } }),
    );
  });

  it("does not query when no id is left to check", async () => {
    expect(await filterOrganizationMemberIds([], 42)).toEqual([]);
    expect(await filterOrganizationMemberIds([0, "x"], 42)).toEqual([]);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
