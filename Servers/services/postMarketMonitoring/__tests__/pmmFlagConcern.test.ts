jest.mock("../../../utils/postMarketMonitoring.utils", () => ({
  getCycleByIdQuery: jest.fn(),
  getPMMResponsesQuery: jest.fn(),
  markCycleInProgressQuery: jest.fn(),
  savePMMResponsesQuery: jest.fn(),
}));
jest.mock("../pmmNotifications", () => ({ notifyFlaggedConcerns: jest.fn() }));

import {
  getCycleByIdQuery,
  getPMMResponsesQuery,
  markCycleInProgressQuery,
  savePMMResponsesQuery,
} from "../../../utils/postMarketMonitoring.utils";
import { notifyFlaggedConcerns } from "../pmmNotifications";
import { flagPMMConcern } from "../pmmFlagConcern";

const mockCycle = getCycleByIdQuery as jest.Mock;
const mockResponses = getPMMResponsesQuery as jest.Mock;
const mockInProgress = markCycleInProgressQuery as jest.Mock;
const mockSave = savePMMResponsesQuery as jest.Mock;
const mockNotify = notifyFlaggedConcerns as jest.Mock;

const cycle = { id: 7, config_id: 2, status: "pending", cycle_number: 1 };

describe("flagPMMConcern", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCycle.mockResolvedValue(cycle);
    mockResponses.mockResolvedValue([]);
    mockSave.mockResolvedValue([]);
  });

  it("saves the flag, moves the cycle to in progress and emails a new flag", async () => {
    const result = await flagPMMConcern({
      cycleId: 7,
      questionId: 40,
      responseValue: false,
      concernText: "Drift",
      userId: 9,
      organizationId: 3,
    });

    expect(mockCycle).toHaveBeenCalledWith(7, 3);
    expect(mockSave).toHaveBeenCalledWith(
      7,
      [{ question_id: 40, response_value: false, is_flagged: true }],
      3,
    );
    expect(mockInProgress).toHaveBeenCalledWith(7, 3);
    expect(mockNotify).toHaveBeenCalledWith({
      cycle,
      flagged: [{ question_id: 40, response_value: false, is_flagged: true }],
      flaggedByUserId: 9,
      organizationId: 3,
      concernText: "Drift",
    });
    expect(result).toEqual({ status: "flagged", newlyFlagged: true });
  });

  it("keeps the saved answer when no answer is given", async () => {
    mockResponses.mockResolvedValue([{ question_id: 40, response_value: true, is_flagged: false }]);
    await flagPMMConcern({ cycleId: 7, questionId: 40, userId: 9, organizationId: 3 });
    expect(mockSave.mock.calls[0][1]).toEqual([
      { question_id: 40, response_value: true, is_flagged: true },
    ]);
  });

  it("does not email a question that is already flagged", async () => {
    mockResponses.mockResolvedValue([{ question_id: 40, response_value: true, is_flagged: true }]);
    const result = await flagPMMConcern({
      cycleId: 7,
      questionId: 40,
      userId: 9,
      organizationId: 3,
    });
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ flagged: [] }));
    expect(result).toEqual({ status: "flagged", newlyFlagged: false });
  });

  it("refuses a missing or completed cycle and writes nothing", async () => {
    mockCycle.mockResolvedValueOnce(null);
    expect(
      await flagPMMConcern({ cycleId: 7, questionId: 40, userId: 9, organizationId: 3 }),
    ).toEqual({ status: "cycle_not_found" });
    mockCycle.mockResolvedValueOnce({ ...cycle, status: "completed" });
    expect(
      await flagPMMConcern({ cycleId: 7, questionId: 40, userId: 9, organizationId: 3 }),
    ).toEqual({ status: "cycle_completed" });
    expect(mockSave).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });
});
