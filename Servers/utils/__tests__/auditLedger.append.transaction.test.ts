import { describe, it, expect, jest, beforeEach } from "@jest/globals";

const mockQuery = jest.fn<(...args: any[]) => Promise<unknown>>();
const mockSavepoint = {
  commit: jest.fn(async () => undefined),
  rollback: jest.fn(async () => undefined),
};
const mockBegin = jest.fn<(...args: any[]) => Promise<unknown>>(async () => mockSavepoint);
const mockSettings = jest.fn<(...args: any[]) => Promise<unknown>>();

jest.mock("../../database/db", () => ({
  sequelize: {
    query: (...args: unknown[]) => mockQuery(...args),
    transaction: (...args: unknown[]) => mockBegin(...args),
  },
}));
jest.mock("../featureSettings.utils", () => ({
  getFeatureSettingsQuery: (...args: unknown[]) => mockSettings(...args),
}));
jest.mock("../auditLedgerRetention.utils", () => ({ getLatestLedgerCheckpoint: jest.fn() }));

import { appendToAuditLedger, isAuditLedgerEnabled } from "../auditLedger.utils";

const outer = { id: "outer" } as any;
const entry = (organizationId: number) => ({
  organizationId,
  entryType: "event_log" as const,
  userId: 5,
  description: "Changed something",
});
const inserts = () =>
  mockQuery.mock.calls.filter(([sql]) => String(sql).includes("INSERT INTO audit_ledger"));

// Each test has its own organization: isAuditLedgerEnabled keeps its answer
// for 30 seconds per organization.
describe("appendToAuditLedger in a caller's transaction", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings.mockResolvedValue({ audit_ledger_enabled: true });
    mockQuery.mockImplementation(async (sql: unknown) =>
      String(sql).includes("INSERT INTO audit_ledger")
        ? [[{ id: 11, occurred_at: "2026-10-17T00:00:00.000Z" }], 1]
        : [],
    );
  });

  it("writes in a savepoint of that transaction", async () => {
    expect(await appendToAuditLedger(entry(101), outer)).toBe(true);
    expect(mockBegin).toHaveBeenCalledWith({ transaction: outer });
    expect(inserts()).toHaveLength(1);
    for (const [, options] of mockQuery.mock.calls) {
      expect((options as any).transaction).toBe(mockSavepoint);
    }
  });

  it("reads the setting from the database, not an answer kept from before", async () => {
    mockSettings.mockResolvedValue({ audit_ledger_enabled: false });
    expect(await isAuditLedgerEnabled(102)).toBe(false);
    mockSettings.mockResolvedValue({ audit_ledger_enabled: true });

    expect(await appendToAuditLedger(entry(102))).toBe(false);
    expect(await appendToAuditLedger(entry(102), outer)).toBe(true);
    expect(mockSettings).toHaveBeenLastCalledWith(102, mockSavepoint);
  });

  it("answers false when the ledger is off", async () => {
    mockSettings.mockResolvedValue({ audit_ledger_enabled: false });
    expect(await appendToAuditLedger(entry(103), outer)).toBe(false);
    expect(inserts()).toHaveLength(0);
  });

  it("throws, and undoes only its savepoint, when the setting cannot be read", async () => {
    mockSettings.mockRejectedValue(new Error("no settings"));
    await expect(appendToAuditLedger(entry(104), outer)).rejects.toThrow("no settings");
    expect(mockSavepoint.rollback).toHaveBeenCalledTimes(1);
    expect(inserts()).toHaveLength(0);
  });

  it("throws, and undoes only its savepoint, when the write fails", async () => {
    mockQuery.mockRejectedValue(new Error("ledger down"));
    await expect(appendToAuditLedger(entry(105), outer)).rejects.toThrow("ledger down");
    expect(mockSavepoint.rollback).toHaveBeenCalledTimes(1);
  });
});
