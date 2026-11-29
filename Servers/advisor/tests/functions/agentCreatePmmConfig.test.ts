import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../services/postMarketMonitoring/pmmConfigCreate", () => ({
  createPMMConfigWithDefaults: jest.fn(),
}));
jest.mock("../../../utils/postMarketMonitoring.utils", () => ({}));
jest.mock("../../../utils/pmmUseCaseAccess.utils", () => ({
  questionsBelongToPmmCycleQuery: jest.fn(),
}));
jest.mock("../../../database/db", () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn() },
}));

import { createPMMConfigWithDefaults } from "../../../services/postMarketMonitoring/pmmConfigCreate";
import "../../functions/pmmFunctions";
import { writeToolExecutors } from "../../confirmation/createWriteTool";

type AsyncMock = jest.Mock<(...args: any[]) => Promise<any>>;
const create = createPMMConfigWithDefaults as unknown as AsyncMock;

describe("agent_create_pmm_config", () => {
  const execute = writeToolExecutors.get("agent_create_pmm_config")!;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("creates through the API's create path, which seeds the default questions", async () => {
    create.mockResolvedValue({ status: "created", config: { id: 5, questions_count: "7" } });

    const result = (await execute(
      { project_id: 12, frequency: "14 days", stakeholder_id: 3, _userId: 9 },
      4,
    )) as any;

    expect(create).toHaveBeenCalledWith(
      { project_id: 12, frequency_value: 14, frequency_unit: "days", escalation_contact_id: 3 },
      9,
      4,
    );
    expect(result).toMatchObject({ id: 5, project_id: 12, questions_count: 7 });
  });

  it("reports an existing configuration", async () => {
    create.mockResolvedValue({ status: "exists" });
    expect(await execute({ project_id: 12, _userId: 9 }, 4)).toEqual({
      success: false,
      message: "Project #12 already has a PMM configuration",
    });
  });
});
