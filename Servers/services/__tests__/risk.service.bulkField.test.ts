/**
 * setRisksFieldInBulkService: the bulk owner or category edit writes once for
 * all risks and records the change history updateRiskService would record for
 * each, in one INSERT.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../database/db", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../../utils/risk.utils", () => ({
  createRiskQuery: jest.fn(),
  lockRiskApprovalQuery: jest.fn(),
  updateRiskByIdQuery: jest.fn(),
  setRisksFieldInBulkQuery: jest.fn(),
}));
jest.mock("../../utils/changeHistory.base.utils", () => ({
  ...(jest.requireActual("../../utils/changeHistory.base.utils") as object),
  recordFieldChangesBulk: jest.fn(),
}));

import { setRisksFieldInBulkService } from "../risk.service";
import { setRisksFieldInBulkQuery } from "../../utils/risk.utils";
import { recordFieldChangesBulk } from "../../utils/changeHistory.base.utils";

const mockSet = setRisksFieldInBulkQuery as unknown as jest.Mock<any>;
const mockRecord = recordFieldChangesBulk as unknown as jest.Mock<any>;
const tx = { afterCommit: jest.fn() } as any;
const ctx = { userId: 9, organizationId: 4 };

beforeEach(() => {
  jest.clearAllMocks();
});

describe("setRisksFieldInBulkService", () => {
  it("writes once and records each risk's own old value, in the order of the risks", async () => {
    const risks = [
      { id: 3, risk_category: ["Strategic risk"] },
      { id: 1, risk_category: [] },
      { id: 2, risk_category: ["Financial risk"] },
    ] as any[];
    const categories = ["Compliance risk", "Strategic risk"];
    // RETURNING order is not the input order; risk 2 was archived meanwhile.
    mockSet.mockResolvedValue([
      { id: 1, risk_category: categories },
      { id: 3, risk_category: categories },
    ]);

    const result = await setRisksFieldInBulkService(risks, { risk_category: categories }, ctx, tx);

    expect(mockSet).toHaveBeenCalledTimes(1);
    expect(mockSet).toHaveBeenCalledWith([3, 1, 2], { risk_category: categories }, 4, tx);
    expect(result.map((r) => [r.before.id, r.after.id])).toEqual([
      [3, 3],
      [1, 1],
    ]);
    expect(mockRecord).toHaveBeenCalledTimes(1);
    expect(mockRecord).toHaveBeenCalledWith(
      "risk",
      [
        {
          entityId: 3,
          fieldName: "Risk category",
          oldValue: "Strategic risk",
          newValue: "Compliance risk, Strategic risk",
        },
        {
          entityId: 1,
          fieldName: "Risk category",
          oldValue: "-",
          newValue: "Compliance risk, Strategic risk",
        },
      ],
      9,
      4,
      tx,
    );
  });

  it("does nothing for no risks", async () => {
    await expect(setRisksFieldInBulkService([], { risk_owner: 7 }, ctx, tx)).resolves.toEqual([]);
    expect(mockSet).not.toHaveBeenCalled();
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it("lets a failed write fail the edit", async () => {
    mockSet.mockRejectedValue(new Error("write failed"));
    await expect(
      setRisksFieldInBulkService([{ id: 1 } as any], { risk_owner: 7 }, ctx, tx),
    ).rejects.toThrow("write failed");
    expect(mockRecord).not.toHaveBeenCalled();
  });
});
