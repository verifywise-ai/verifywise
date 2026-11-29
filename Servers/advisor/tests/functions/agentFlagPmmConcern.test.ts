import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../services/postMarketMonitoring/pmmFlagConcern", () => ({
  flagPMMConcern: jest.fn(),
}));
jest.mock("../../../utils/postMarketMonitoring.utils", () => ({}));
jest.mock("../../../utils/pmmUseCaseAccess.utils", () => ({
  questionsBelongToPmmCycleQuery: jest.fn(),
}));
jest.mock("../../../database/db", () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn() },
}));

import { flagPMMConcern } from "../../../services/postMarketMonitoring/pmmFlagConcern";
import { NotFoundException } from "../../../domain.layer/exceptions/custom.exception";
import { sequelize } from "../../../database/db";
import "../../functions/pmmFunctions";
import { writeToolExecutors } from "../../confirmation/createWriteTool";

type AsyncMock = jest.Mock<(...args: any[]) => Promise<any>>;
const flag = flagPMMConcern as unknown as AsyncMock;

describe("agent_flag_pmm_concern", () => {
  const execute = writeToolExecutors.get("agent_flag_pmm_concern")!;
  const params = { cycle_id: 7, question_id: 40, concern_text: "Drift seen", _userId: 9 };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("flags through the API's flag path, scoped to the organization", async () => {
    flag.mockResolvedValue({ status: "flagged", newlyFlagged: true, email: "queued" });

    const result = (await execute(params, 4)) as any;

    expect(flag).toHaveBeenCalledWith({
      cycleId: 7,
      questionId: 40,
      concernText: "Drift seen",
      userId: 9,
      organizationId: 4,
    });
    expect(result).toMatchObject({
      flagged: true,
      newly_flagged: true,
      email: "queued",
      message:
        "PMM concern flagged. The concern text is saved with the flag. The escalation contact has been emailed.",
    });
    // No direct SQL: the old UPDATE named columns the table does not have.
    expect(sequelize.query).not.toHaveBeenCalled();
  });

  it.each([
    ["nothing_new", "The question was already flagged in this cycle, so no new email was sent."],
    ["no_contact", "No email was sent: the configuration has no escalation contact."],
    ["failed", "The email to the escalation contact could not be queued."],
  ])("says the concern was saved when the email outcome is %s", async (email, note) => {
    flag.mockResolvedValue({ status: "flagged", newlyFlagged: email !== "nothing_new", email });
    const result = (await execute(params, 4)) as any;
    expect(result.message).toBe(
      `PMM concern flagged. The concern text is saved with the flag. ${note}`,
    );
  });

  it("reports a missing or completed cycle", async () => {
    flag.mockResolvedValueOnce({ status: "cycle_not_found" });
    expect(await execute(params, 4)).toEqual({
      success: false,
      message: "PMM cycle 7 not found",
    });
    flag.mockResolvedValueOnce({ status: "cycle_completed" });
    expect(await execute(params, 4)).toEqual({
      success: false,
      message: "PMM cycle 7 is already completed",
    });
  });

  it("reports a question that is not one of the cycle's", async () => {
    flag.mockRejectedValue(
      new NotFoundException("Question not found in this cycle", "PMMResponse", 40),
    );
    expect(await execute(params, 4)).toEqual({
      success: false,
      message: "question_id 40 not found in cycle 7",
    });
  });
});
