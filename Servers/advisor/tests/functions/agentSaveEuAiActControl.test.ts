import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../utils/eu.utils", () => ({
  ...(jest.requireActual("../../../utils/eu.utils") as object),
  updateSubcontrolEUByIdQuery: jest.fn(),
  updateControlEUByIdQuery: jest.fn(),
}));
jest.mock("../../../utils/project.utils", () => ({ updateProjectUpdatedByIdQuery: jest.fn() }));
jest.mock("../../../utils/userPermission.utils", () => ({
  userHasPermission: jest.fn(async () => true),
}));
jest.mock("../../../utils/useCaseOfChild.utils", () => ({
  ...(jest.requireActual("../../../utils/useCaseOfChild.utils") as object),
  useCaseOfEuSubcontrol: jest.fn(async () => 7),
}));
jest.mock("../../../utils/approvalRequest.utils", () => ({
  hasPendingApprovalQuery: jest.fn(async () => false),
}));
jest.mock("../../../database/db", () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn() },
}));

import * as euUtils from "../../../utils/eu.utils";
import * as projectUtils from "../../../utils/project.utils";
import { sequelize } from "../../../database/db";
import "../../functions/euAiActFunctions";
import { writeToolExecutors } from "../../confirmation/createWriteTool";

type AnyMock = jest.Mock<any>;
const updateSub = euUtils.updateSubcontrolEUByIdQuery as unknown as AnyMock;
const updateControl = euUtils.updateControlEUByIdQuery as unknown as AnyMock;
const touchProject = projectUtils.updateProjectUpdatedByIdQuery as unknown as AnyMock;
const query = sequelize.query as unknown as AnyMock;
const startTransaction = sequelize.transaction as unknown as AnyMock;

describe("agent_save_eu_ai_act_control executor", () => {
  const tx = { commit: jest.fn<any>(), rollback: jest.fn<any>() };
  const execute = writeToolExecutors.get("agent_save_eu_ai_act_control")!;

  beforeEach(() => {
    jest.clearAllMocks();
    startTransaction.mockResolvedValue(tx);
    query.mockResolvedValue([
      { control_id: 3, status: "Done" },
      { control_id: 3, status: "Waiting" },
    ]);
  });

  it("writes the subcontrol, derives the control's status and records the requester", async () => {
    const result = await execute(
      {
        subcontrol_id: 11,
        status: "Done",
        notes: "<p>Logged</p><script>x()</script>",
        _userId: 9,
        _requesterId: 5,
      },
      4,
    );

    expect(updateSub).toHaveBeenCalledWith(
      11,
      { status: "Done", implementation_details: "<p>Logged</p>" },
      [],
      [],
      [],
      4,
      tx,
      5,
    );
    expect(updateControl).toHaveBeenCalledWith(3, { status: "In progress" }, 4, tx, 5);
    expect(touchProject).toHaveBeenCalledWith(3, "controls", 4, tx);
    expect(tx.commit).toHaveBeenCalled();
    expect(result).toMatchObject({ id: 11, updated: true });
  });

  it.each([undefined, null])("leaves the stored text alone when notes is %s", async (notes) => {
    await execute({ subcontrol_id: 11, status: "Done", notes, _userId: 9 }, 4);
    expect((updateSub.mock.calls[0][1] as any).implementation_details).toBeUndefined();
  });

  it.each([{ subcontrol_id: 99 }, { control_id: 11 }])(
    "fails and writes nothing for %j when there is no such subcontrol",
    async (params) => {
      query.mockResolvedValue([]);
      await expect(execute({ ...params, status: "Done", _userId: 9 }, 4)).rejects.toThrow(
        /Subcontrol #\d+ not found/,
      );
      expect(updateSub).not.toHaveBeenCalled();
      expect(updateControl).not.toHaveBeenCalled();
      expect(tx.rollback).toHaveBeenCalled();
      expect(tx.commit).not.toHaveBeenCalled();
    },
  );
});
