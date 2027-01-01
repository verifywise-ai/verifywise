const mockPrune = jest.fn();
jest.mock("../../../../utils/webhookDelivery.utils", () => ({
  pruneWebhookEvents: (...args: unknown[]) => mockPrune(...args),
}));
const mockScope = jest.fn((_org: number, work: () => unknown) => work());
jest.mock("../../../../utils/rlsScope.utils", () => ({
  inOrganizationQueryScope: (org: number, work: () => unknown) => mockScope(org, work),
}));
const mockRecord = jest.fn();
jest.mock("../../../../utils/dataRetention.utils", () => ({
  ...jest.requireActual("../../../../utils/dataRetention.utils"),
  safeRecordRetentionRun: (...args: unknown[]) => mockRecord(...args),
}));
const mockOrganizations = jest.fn();
jest.mock("../../../../utils/organization.utils", () => ({
  getAllOrganizationsQuery: () => mockOrganizations(),
}));
const mockLog = { info: jest.fn(), error: jest.fn() };
jest.mock("../../../../utils/logger/fileLogger", () => ({ __esModule: true, default: mockLog }));

import { runWebhookRetention, runWebhookRetentionAllOrgs } from "../webhookRetention";

const NOW = new Date("2026-04-30T04:45:00Z");
const CUTOFF = new Date("2026-03-31T04:45:00Z");
const FAILED = "The cleanup of webhook events did not finish.";
const deadlock = Object.assign(new Error("deadlock on ids 1, 2"), {
  name: "SequelizeDatabaseError",
  original: { code: "40P01" },
});

const run = (deletedCount: number, status: string, error?: string) => ({
  organizationId: 1,
  recordType: "webhook_events",
  cutoff: CUTOFF.toISOString(),
  deletedCount,
  status,
  ...(error && { error }),
});

beforeEach(() => {
  jest.resetAllMocks();
  mockScope.mockImplementation((_org, work) => work());
});

describe("runWebhookRetention", () => {
  it("deletes in batches until one is not full, and records the run", async () => {
    mockPrune.mockResolvedValueOnce(10_000).mockResolvedValueOnce(3);
    expect(await runWebhookRetention(1, NOW)).toBe(10_003);
    expect(mockPrune.mock.calls).toEqual([
      [1, CUTOFF, 10_000],
      [1, CUTOFF, 10_000],
    ]);
    expect(mockScope).toHaveBeenCalledWith(1, expect.any(Function));
    expect(mockRecord.mock.calls).toEqual([[run(10_003, "success")]]);
  });

  it("goes on after a failed batch", async () => {
    mockPrune
      .mockResolvedValueOnce(10_000)
      .mockRejectedValueOnce(deadlock)
      .mockResolvedValueOnce(5);
    expect(await runWebhookRetention(1, NOW)).toBe(10_005);
    expect(mockRecord.mock.calls).toEqual([[run(10_005, "success")]]);
    expect(mockLog.error).toHaveBeenCalledTimes(1);
    expect(mockLog.error).toHaveBeenCalledWith(
      "Webhook retention: a batch failed (organization 1): SequelizeDatabaseError 40P01",
    );
  });

  it("gives up after three failed batches in a row", async () => {
    mockPrune
      .mockRejectedValueOnce(deadlock)
      .mockRejectedValueOnce(deadlock)
      .mockResolvedValueOnce(10_000)
      .mockRejectedValue(deadlock);
    expect(await runWebhookRetention(1, NOW)).toBe(10_000);
    expect(mockPrune).toHaveBeenCalledTimes(6);
    expect(mockRecord.mock.calls).toEqual([[run(10_000, "failed", FAILED)]]);
  });

  it("stops after 500 batches, failed ones included", async () => {
    mockPrune.mockRejectedValueOnce(deadlock).mockResolvedValue(10_000);
    expect(await runWebhookRetention(1, NOW)).toBe(4_990_000);
    expect(mockPrune).toHaveBeenCalledTimes(500);
    expect(mockRecord.mock.calls).toEqual([[run(4_990_000, "capped")]]);
  });
});

it("cleans every organization, also after one failed", async () => {
  mockOrganizations.mockResolvedValue([{ id: 1 }, { id: undefined }, { id: 2 }]);
  mockScope.mockImplementationOnce(() => {
    throw deadlock;
  });
  mockPrune.mockResolvedValue(0);
  await expect(runWebhookRetentionAllOrgs()).resolves.toBeUndefined();
  expect(mockPrune.mock.calls.map(([org]) => org)).toEqual([2]);
  expect(mockLog.error).toHaveBeenCalledWith(
    "Webhook retention failed (organization 1): SequelizeDatabaseError 40P01",
  );
});
