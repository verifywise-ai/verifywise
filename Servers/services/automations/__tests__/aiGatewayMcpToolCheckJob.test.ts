/** Automation worker dispatch for the regular check of MCP tool definitions. */
const mockGateway = jest.fn();

jest.mock("bullmq", () => ({
  Worker: jest.fn().mockImplementation(() => ({ on: jest.fn() })),
  Queue: jest.fn().mockImplementation(() => ({ add: jest.fn(), on: jest.fn() })),
}));
jest.mock("../../../utils/aiGatewayInternal.utils", () => ({
  aiGatewayRequest: (...args: unknown[]) => mockGateway(...args),
}));
jest.mock("../automationProducer", () => ({
  automationQueue: { add: jest.fn(), obliterate: jest.fn() },
  enqueueAutomationAction: jest.fn(),
}));
jest.mock("../../../utils/organization.utils", () => ({
  getAllOrganizationsQuery: jest.fn().mockResolvedValue([]),
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  logStructured: jest.fn(),
  __esModule: true,
}));

import { Worker, Job } from "bullmq";
import { createAutomationWorker } from "../automationWorker";
import logger from "../../../utils/logger/fileLogger";

const runJob = () => {
  createAutomationWorker();
  const processor = (Worker as unknown as jest.Mock).mock.calls[0][1] as (
    job: Job,
  ) => Promise<unknown>;
  return processor({ name: "ai_gateway_mcp_tool_check", data: {} } as Job);
};

describe("automation worker job ai_gateway_mcp_tool_check", () => {
  beforeEach(() => jest.clearAllMocks());

  it("calls the gateway with a limit of 5 minutes and logs the summary", async () => {
    const summary = {
      status: "ok",
      checked: 3,
      failed: 1,
      skipped_example: 2,
      remaining: 0,
      notices: 1,
    };
    mockGateway.mockResolvedValue(summary);

    await runJob();

    expect(mockGateway).toHaveBeenCalledTimes(1);
    expect(mockGateway).toHaveBeenCalledWith("POST", "/internal/mcp/tool-check", {
      timeoutMs: 300_000,
    });
    expect(logger.info).toHaveBeenCalledWith(
      `AI Gateway MCP tool check: ${JSON.stringify(summary)}`,
    );
  });

  const empty = {
    status: "ok",
    checked: 0,
    failed: 0,
    skipped_example: 0,
    remaining: 0,
    notices: 0,
  };

  it("logs nothing when there was nothing to check", async () => {
    mockGateway.mockResolvedValue(empty);

    await runJob();

    expect(logger.info).not.toHaveBeenCalledWith(expect.stringContaining("MCP tool check"));
    expect(logger.error).not.toHaveBeenCalled();
  });

  it.each([{ status: "busy" }, { failed: 1 }, { skipped_example: 1 }, { notices: 1 }])(
    "logs the summary of a run with %j",
    async (over) => {
      mockGateway.mockResolvedValue({ ...empty, ...over });

      await runJob();

      expect(logger.info).toHaveBeenCalledWith(
        `AI Gateway MCP tool check: ${JSON.stringify({ ...empty, ...over })}`,
      );
    },
  );

  it("logs a failure and completes", async () => {
    mockGateway.mockRejectedValue(new Error("gateway down"));

    await runJob();

    expect(logger.error).toHaveBeenCalledWith(
      "AI Gateway MCP tool check failed: Error: gateway down",
    );
  });
});
