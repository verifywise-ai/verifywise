const mockRun = jest.fn();
const mockNotify = jest.fn();
jest.mock("../sync", () => ({
  runCopilotUsageSync: (...args: unknown[]) => mockRun(...args),
  copilotUsageReadiness: jest.fn(),
}));
jest.mock("../findingNotifications.service", () => ({
  notifyNewFindings: (...args: unknown[]) => mockNotify(...args),
}));
jest.mock("../access.service", () => ({ mayOpenResults: jest.fn() }));
jest.mock("../../../utils/rolePermissions.utils", () => ({ requestHasPermission: jest.fn() }));

import type { RunContext } from "../../sync-engine/types";
import { copilotUsageSyncProvider } from "../copilotUsage.syncProvider";

const ctx = { orgId: 42 } as RunContext;

describe("the run of the sync provider", () => {
  beforeEach(() => jest.resetAllMocks());

  it("notifies after the check and answers its result", async () => {
    mockRun.mockImplementation(async () => {
      expect(mockNotify).not.toHaveBeenCalled();
      return { counts: {} };
    });
    expect(await copilotUsageSyncProvider.run(ctx)).toEqual({ counts: {} });
    expect(mockNotify.mock.calls).toEqual([[42]]);
  });

  it("notifies after a check that failed too, and keeps the error", async () => {
    mockRun.mockRejectedValue(new Error("model down"));
    await expect(copilotUsageSyncProvider.run(ctx)).rejects.toThrow("model down");
    expect(mockNotify.mock.calls).toEqual([[42]]);
  });
});
