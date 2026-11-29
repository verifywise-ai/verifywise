jest.mock("../../../database/db", () => ({ sequelize: { transaction: jest.fn() } }));
jest.mock("../../../utils/postMarketMonitoring.utils", () => ({
  addPMMQuestionQuery: jest.fn(),
  createPMMConfigQuery: jest.fn(),
  getPMMConfigByProjectIdQuery: jest.fn(),
}));

import { sequelize } from "../../../database/db";
import {
  addPMMQuestionQuery,
  createPMMConfigQuery,
  getPMMConfigByProjectIdQuery,
} from "../../../utils/postMarketMonitoring.utils";
import { createPMMConfigWithDefaults } from "../pmmConfigCreate";

const mockTransaction = sequelize.transaction as jest.Mock;
const mockAdd = addPMMQuestionQuery as jest.Mock;
const mockCreate = createPMMConfigQuery as jest.Mock;
const mockGet = getPMMConfigByProjectIdQuery as jest.Mock;

describe("createPMMConfigWithDefaults", () => {
  let tx: { commit: jest.Mock; rollback: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    tx = { commit: jest.fn(), rollback: jest.fn() };
    mockTransaction.mockResolvedValue(tx);
    mockCreate.mockResolvedValue({ id: 5 });
    mockAdd.mockResolvedValue({});
  });

  it("creates the config and its seven default questions, as system defaults, in one transaction", async () => {
    mockGet.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 5, questions_count: 7 });

    const result = await createPMMConfigWithDefaults({ project_id: 12 }, 9, 4);

    expect(mockCreate).toHaveBeenCalledWith({ project_id: 12 }, 9, 4, tx);
    expect(mockAdd).toHaveBeenCalledTimes(7);
    for (const call of mockAdd.mock.calls) {
      expect(call[1]).toBe(4);
      expect(call[2]).toBe(tx);
      expect(call[3]).toBe(true);
    }
    expect(tx.commit).toHaveBeenCalled();
    expect(result).toEqual({ status: "created", config: { id: 5, questions_count: 7 } });
  });

  it("rolls back the config when seeding fails", async () => {
    mockGet.mockResolvedValue(null);
    mockAdd.mockRejectedValueOnce(new Error("DB error"));
    await expect(createPMMConfigWithDefaults({ project_id: 12 }, 9, 4)).rejects.toThrow("DB error");
    expect(tx.rollback).toHaveBeenCalled();
    expect(tx.commit).not.toHaveBeenCalled();
  });

  it("refuses an existing configuration and an invalid schedule without writing", async () => {
    mockGet.mockResolvedValue({ id: 1 });
    expect(await createPMMConfigWithDefaults({ project_id: 12 }, 9, 4)).toEqual({
      status: "exists",
    });
    expect(
      await createPMMConfigWithDefaults({ project_id: 12, notification_hour: 30 }, 9, 4),
    ).toEqual({
      status: "invalid",
      message: "Notification hour must be a whole number from 0 to 23",
    });
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
