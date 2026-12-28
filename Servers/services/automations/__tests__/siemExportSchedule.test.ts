jest.mock("bullmq", () => {
  const upsertJobScheduler = jest.fn().mockResolvedValue({ id: "job-1" });
  const removeJobScheduler = jest.fn().mockResolvedValue(true);
  return {
    Queue: jest.fn().mockImplementation(() => ({
      add: jest.fn(),
      upsertJobScheduler,
      removeJobScheduler,
    })),
  };
});

jest.mock("../../../database/redis", () => ({ REDIS_URL: "redis://localhost:6379" }));

jest.mock("../../../utils/logger/fileLogger", () => ({
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  __esModule: true,
}));

import logger from "../../../utils/logger/fileLogger";
import { automationQueue, scheduleSiemExport } from "../automationProducer";

const ENV_KEYS = ["SIEM_EXPORT_ENABLED", "SIEM_EXPORT_STDOUT", "SIEM_EXPORT_OTLP_ENDPOINT"];

describe("scheduleSiemExport", () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    jest.clearAllMocks();
    for (const k of ENV_KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("upserts a every-minute scheduler when enabled", async () => {
    process.env.SIEM_EXPORT_ENABLED = "true";
    await scheduleSiemExport();
    expect(automationQueue.upsertJobScheduler).toHaveBeenCalledWith(
      "siem_export",
      { pattern: "* * * * *" },
      expect.objectContaining({ name: "siem_export", data: { type: "siem_export" } }),
    );
    expect(automationQueue.removeJobScheduler).not.toHaveBeenCalled();
  });

  it("removes the scheduler and schedules nothing when disabled", async () => {
    await scheduleSiemExport();
    expect(automationQueue.removeJobScheduler).toHaveBeenCalledWith("siem_export");
    expect(automationQueue.upsertJobScheduler).not.toHaveBeenCalled();
  });

  it("logs the config error once and schedules nothing when the config is invalid", async () => {
    process.env.SIEM_EXPORT_ENABLED = "true";
    process.env.SIEM_EXPORT_STDOUT = "false";
    await scheduleSiemExport();
    expect(automationQueue.upsertJobScheduler).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect((logger.error as jest.Mock).mock.calls[0][0]).toContain("SIEM_EXPORT_ENABLED");
  });
});
