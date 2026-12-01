jest.mock("../../../../utils/mcpOAuth.utils", () => ({ pruneMcpOAuthDataQuery: jest.fn() }));
jest.mock("../../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn() },
}));

import { pruneMcpOAuthDataQuery } from "../../../../utils/mcpOAuth.utils";
import logger from "../../../../utils/logger/fileLogger";
import { runMcpOAuthCleanup } from "../mcpOAuthCleanup";

const prune = pruneMcpOAuthDataQuery as jest.Mock;

describe("runMcpOAuthCleanup", () => {
  beforeEach(() => jest.clearAllMocks());

  it("logs what it removed", async () => {
    const counts = { authorizationCodes: 1, refreshTokens: 2, grants: 3, clients: 4 };
    prune.mockResolvedValue(counts);
    expect(await runMcpOAuthCleanup()).toEqual(counts);
    expect(logger.info).toHaveBeenCalledWith(expect.stringContaining("4 clients"));
  });

  it("rethrows a failure so the job is marked failed", async () => {
    prune.mockRejectedValue(new Error("db down"));
    await expect(runMcpOAuthCleanup()).rejects.toThrow("db down");
    expect(logger.error).toHaveBeenCalled();
  });
});
