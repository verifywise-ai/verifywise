const mockQuery = jest.fn();
const mockTransaction = jest.fn();
jest.mock("../../../../database/db", () => ({
  sequelize: {
    query: (...args: unknown[]) => mockQuery(...args),
    transaction: (work: (t: unknown) => unknown) => mockTransaction(work),
  },
}));
const mockScope = jest.fn((_org: number, work: () => unknown) => work());
jest.mock("../../../../utils/rlsScope.utils", () => ({
  inOrganizationQueryScope: (org: number, work: () => unknown) => mockScope(org, work),
}));
const mockLock = jest.fn();
jest.mock("../../../../extensions/copilot-usage/connection.service", () => ({
  lockConnection: (...args: unknown[]) => mockLock(...args),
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

import { RETENTION_BATCH_SIZE, RETENTION_MAX_BATCHES } from "../../../../utils/dataRetention.utils";
import {
  runCopilotUsageRetention,
  runCopilotUsageRetentionAllOrgs,
} from "../copilotUsageRetention";

const NOW = new Date("2026-04-28T02:00:00Z");
const CUTOFF = new Date("2026-01-28T02:00:00Z");
const STEPS = [
  "DELETE copilot_usage_occurrences",
  "DELETE copilot_usage_processed",
  "DELETE copilot_usage_daily_stats",
  "DELETE copilot_usage_approved_daily",
  "DELETE copilot_usage_former_people",
  "DELETE copilot_usage_people",
  "UPDATE copilot_usage_people",
];

/** What happened, in order: "begin", "lock", "read" and the changes; and their row counts. */
let log: string[];
let counts: Record<string, Array<number | Error>>;
let period: Array<Array<{ cutoff: Date }>>;

beforeEach(() => {
  jest.clearAllMocks();
  log = [];
  counts = {};
  period = [];
  mockTransaction.mockImplementation(async (work) => {
    log.push("begin");
    return work("transaction");
  });
  mockLock.mockImplementation(async () => {
    log.push("lock");
    return { id: 1 };
  });
  mockQuery.mockImplementation(async (sql: string, options: { transaction?: unknown }) => {
    expect(options.transaction).toBe("transaction");
    const change = /^\s*(?:WITH gone AS \(\s*)?(DELETE FROM|UPDATE) (\w+)/.exec(sql);
    if (!change) {
      log.push("read");
      return period.shift() ?? [{ cutoff: CUTOFF }];
    }
    const name = `${change[1].slice(0, 6)} ${change[2]}`;
    log.push(name);
    const result = counts[name]?.shift() ?? 0;
    if (result instanceof Error) throw result;
    return [[], { rowCount: result }];
  });
});

const changes = () => log.filter((entry) => !["begin", "lock", "read"].includes(entry));

describe("runCopilotUsageRetention", () => {
  it("runs every batch in its own transaction that locks the connection, then reads the period", async () => {
    counts = {
      [STEPS[0]]: [RETENTION_BATCH_SIZE, 3],
      [STEPS[4]]: [4],
      [STEPS[5]]: [2],
      [STEPS[6]]: [5],
    };
    expect(await runCopilotUsageRetention(1, NOW)).toEqual({
      occurrences: RETENTION_BATCH_SIZE + 3,
      people: 2,
    });
    expect(changes()).toEqual([STEPS[0], ...STEPS]);
    expect(log).toEqual(changes().flatMap((change) => ["begin", "lock", "read", change]));
    expect(mockScope).toHaveBeenCalledWith(1, expect.any(Function));
    expect(mockRecord.mock.calls).toEqual([
      [
        {
          organizationId: 1,
          recordType: "copilot_usage_occurrences",
          cutoff: CUTOFF.toISOString(),
          deletedCount: RETENTION_BATCH_SIZE + 3,
          status: "success",
        },
      ],
    ]);
  });

  it("stops at the cap and records a capped run", async () => {
    counts = { [STEPS[0]]: Array(RETENTION_MAX_BATCHES + 1).fill(RETENTION_BATCH_SIZE) };
    await runCopilotUsageRetention(1, NOW);
    expect(changes()).toEqual(Array(RETENTION_MAX_BATCHES).fill(STEPS[0]));
    expect(mockRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "capped",
        deletedCount: RETENTION_MAX_BATCHES * RETENTION_BATCH_SIZE,
      }),
    );
  });

  it("shares the cap between the steps", async () => {
    counts = {
      [STEPS[0]]: Array(RETENTION_MAX_BATCHES - 2).fill(RETENTION_BATCH_SIZE),
      [STEPS[1]]: Array(5).fill(RETENTION_BATCH_SIZE),
    };
    await runCopilotUsageRetention(1, NOW);
    expect(changes()).toHaveLength(RETENTION_MAX_BATCHES);
    expect(changes().slice(-2)).toEqual([STEPS[0], STEPS[1]]);
    expect(mockRecord).toHaveBeenCalledWith(expect.objectContaining({ status: "capped" }));
  });

  it("deletes and records nothing without a connection row", async () => {
    period = [[]];
    expect(await runCopilotUsageRetention(1, NOW)).toEqual({ occurrences: 0, people: 0 });
    expect(changes()).toEqual([]);
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it("stops when the connection row goes between two batches", async () => {
    counts = { [STEPS[0]]: [RETENTION_BATCH_SIZE] };
    period = [[{ cutoff: CUTOFF }], []];
    await runCopilotUsageRetention(1, NOW);
    expect(changes()).toEqual([STEPS[0]]);
    expect(mockRecord).toHaveBeenCalledWith(
      expect.objectContaining({ status: "success", deletedCount: RETENTION_BATCH_SIZE }),
    );
  });

  it("records a failure with a fixed sentence and what was deleted, and rethrows", async () => {
    const failure = new Error("statement with values");
    counts = { [STEPS[0]]: [4], [STEPS[1]]: [failure] };
    await expect(runCopilotUsageRetention(1, NOW)).rejects.toBe(failure);
    expect(mockRecord.mock.calls).toEqual([
      [
        {
          organizationId: 1,
          recordType: "copilot_usage_occurrences",
          cutoff: CUTOFF.toISOString(),
          deletedCount: 4,
          status: "failed",
          error: "The cleanup of Copilot usage results did not finish.",
        },
      ],
    ]);
  });
});

describe("runCopilotUsageRetentionAllOrgs", () => {
  it("goes on after a failure and logs no database message", async () => {
    mockOrganizations.mockResolvedValue([{ id: undefined }, { id: 1 }, { id: 2 }, { id: 3 }]);
    mockLock.mockImplementation(async (org: number) => {
      if (org === 2) {
        throw Object.assign(new Error("statement with values"), {
          name: "SequelizeDatabaseError",
          original: { code: "57014" },
        });
      }
    });
    await expect(runCopilotUsageRetentionAllOrgs()).resolves.toBeUndefined();
    expect(mockRecord.mock.calls.map(([run]) => [run.organizationId, run.status])).toEqual([
      [1, "success"],
      [2, "failed"],
      [3, "success"],
    ]);
    expect(mockLog.error.mock.calls).toEqual([
      ["Copilot usage retention failed for org 2: SequelizeDatabaseError 57014"],
    ]);
  });
});
