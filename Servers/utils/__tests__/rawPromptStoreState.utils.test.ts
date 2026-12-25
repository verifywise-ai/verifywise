import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockQuery = jest.fn<(...args: any[]) => Promise<any>>();
jest.mock("../../database/db", () => ({
  sequelize: { query: (...args: any[]) => mockQuery(...args) },
}));

import { isRawPromptStoreOn } from "../rawPromptStoreState.utils";

beforeEach(() => {
  mockQuery.mockReset();
});

describe("isRawPromptStoreOn", () => {
  it.each([
    [[{ on: true }], true],
    [[{ on: false }], false],
    [[], false],
  ])("reads this organization's setting: %j", async (rows, expected) => {
    mockQuery.mockResolvedValueOnce([{ present: true }]).mockResolvedValueOnce(rows);
    const transaction = { id: "t" } as any;

    expect(await isRawPromptStoreOn(7, transaction)).toBe(expected);

    const [sql, options] = mockQuery.mock.calls[1];
    expect(sql).toContain("WHERE organization_id = :organizationId");
    expect(options.replacements).toEqual({ organizationId: 7 });
    expect(mockQuery.mock.calls.every(([, o]) => o.transaction === transaction)).toBe(true);
  });

  it("is false without the gateway's table or column, and does not query it", async () => {
    mockQuery.mockResolvedValueOnce([{ present: false }]);
    expect(await isRawPromptStoreOn(7)).toBe(false);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("throws on any other error, at either query", async () => {
    mockQuery.mockRejectedValueOnce(new Error("connection lost"));
    await expect(isRawPromptStoreOn(7)).rejects.toThrow("connection lost");
    mockQuery
      .mockResolvedValueOnce([{ present: true }])
      .mockRejectedValueOnce(new Error("permission denied"));
    await expect(isRawPromptStoreOn(7)).rejects.toThrow("permission denied");
  });
});
