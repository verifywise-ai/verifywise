jest.mock("../../../database/db", () => ({
  sequelize: { transaction: jest.fn() },
}));
jest.mock("../../../utils/postMarketMonitoring.utils", () => ({
  getCycleByIdQuery: jest.fn(),
  getPMMResponsesQuery: jest.fn(),
  lockCycleForUpdateQuery: jest.fn(),
  markCycleInProgressQuery: jest.fn(),
  savePMMResponsesQuery: jest.fn(),
  MAX_FLAG_REASON_LENGTH: 2000,
}));
jest.mock("../pmmNotifications", () => ({ notifyFlaggedConcerns: jest.fn() }));

import { sequelize } from "../../../database/db";
import {
  getCycleByIdQuery,
  getPMMResponsesQuery,
  lockCycleForUpdateQuery,
  markCycleInProgressQuery,
  savePMMResponsesQuery,
} from "../../../utils/postMarketMonitoring.utils";
import { notifyFlaggedConcerns } from "../pmmNotifications";
import { flagPMMConcern } from "../pmmFlagConcern";

const mockTransaction = sequelize.transaction as jest.Mock;
const mockCycle = getCycleByIdQuery as jest.Mock;
const mockResponses = getPMMResponsesQuery as jest.Mock;
const mockLock = lockCycleForUpdateQuery as jest.Mock;
const mockInProgress = markCycleInProgressQuery as jest.Mock;
const mockSave = savePMMResponsesQuery as jest.Mock;
const mockNotify = notifyFlaggedConcerns as jest.Mock;

const cycle = { id: 7, config_id: 2, status: "pending", cycle_number: 1 };
let tx: { commit: jest.Mock; rollback: jest.Mock };

const flag = (extra: Record<string, unknown> = {}) =>
  flagPMMConcern({ cycleId: 7, questionId: 40, userId: 9, organizationId: 3, ...extra });

describe("flagPMMConcern", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    tx = { commit: jest.fn(), rollback: jest.fn() };
    mockTransaction.mockResolvedValue(tx);
    mockLock.mockResolvedValue({ id: 7, status: "pending" });
    mockCycle.mockResolvedValue(cycle);
    mockResponses.mockResolvedValue([]);
    mockSave.mockResolvedValue([]);
    mockNotify.mockResolvedValue("queued");
  });

  it("saves the flag and its reason in one locked transaction, then emails", async () => {
    const result = await flag({ responseValue: false, concernText: "  Drift  " });

    expect(mockLock).toHaveBeenCalledWith(7, 3, tx);
    expect(mockResponses).toHaveBeenCalledWith(7, 3, tx);
    const saved = {
      question_id: 40,
      response_value: false,
      is_flagged: true,
      flag_reason: "Drift",
    };
    expect(mockSave).toHaveBeenCalledWith(7, [saved], 3, tx);
    expect(mockInProgress).toHaveBeenCalledWith(7, 3, tx);
    expect(tx.commit).toHaveBeenCalled();
    // The email goes out after the commit.
    expect(tx.commit.mock.invocationCallOrder[0]).toBeLessThan(
      mockNotify.mock.invocationCallOrder[0],
    );
    expect(mockNotify).toHaveBeenCalledWith({
      cycle,
      flagged: [saved],
      flaggedByUserId: 9,
      organizationId: 3,
    });
    expect(result).toEqual({ status: "flagged", newlyFlagged: true, email: "queued" });
  });

  it("keeps the saved answer when no answer is given", async () => {
    mockResponses.mockResolvedValue([{ question_id: 40, response_value: true, is_flagged: false }]);
    await flag();
    expect(mockSave.mock.calls[0][1]).toEqual([
      { question_id: 40, response_value: true, is_flagged: true },
    ]);
  });

  it("saves a new reason on an already flagged question without emailing again", async () => {
    mockResponses.mockResolvedValue([{ question_id: 40, response_value: true, is_flagged: true }]);
    mockNotify.mockResolvedValue("nothing_new");
    const result = await flag({ concernText: "More detail" });
    expect(mockSave.mock.calls[0][1][0]).toMatchObject({ flag_reason: "More detail" });
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ flagged: [] }));
    expect(result).toEqual({ status: "flagged", newlyFlagged: false, email: "nothing_new" });
  });

  it("refuses a missing or completed cycle and writes nothing", async () => {
    mockLock.mockResolvedValueOnce(null);
    expect(await flag()).toEqual({ status: "cycle_not_found" });
    mockLock.mockResolvedValueOnce({ id: 7, status: "completed" });
    expect(await flag()).toEqual({ status: "cycle_completed" });
    expect(tx.rollback).toHaveBeenCalledTimes(2);
    expect(mockSave).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("refuses a reason over 2,000 characters before touching the database", async () => {
    expect(await flag({ concernText: "x".repeat(2001) })).toEqual({ status: "reason_too_long" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("rolls back and rethrows when the save fails", async () => {
    mockSave.mockRejectedValue(new Error("Question not found in this cycle"));
    await expect(flag()).rejects.toThrow("Question not found in this cycle");
    expect(tx.rollback).toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });
});
