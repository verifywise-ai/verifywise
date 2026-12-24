const mockAppend = jest.fn();
const mockLedgerOn = jest.fn();
jest.mock("../../utils/auditLedger.utils", () => ({
  appendToAuditLedger: (...args: unknown[]) => mockAppend(...args),
  isAuditLedgerEnabled: (...args: unknown[]) => mockLedgerOn(...args),
}));

import { readWithLedgerRecord } from "../sensitiveRead.service";

const ledgerOffError = new Error("ledger off");
const read = jest.fn();

const readTwoItems = () =>
  readWithLedgerRecord<string[]>({
    organizationId: 7,
    ledgerOff: () => ledgerOffError,
    read,
    entry: (value) => ({
      entryType: "event_log",
      userId: 9,
      eventType: "Read",
      description: `Read ${value.length} items`,
    }),
  });

beforeEach(() => {
  jest.resetAllMocks();
  mockLedgerOn.mockResolvedValue(true);
  mockAppend.mockResolvedValue(true);
  read.mockResolvedValue(["a", "b"]);
});

it("reads nothing while the ledger is off", async () => {
  mockLedgerOn.mockResolvedValue(false);
  await expect(readTwoItems()).rejects.toBe(ledgerOffError);
  expect(mockLedgerOn).toHaveBeenCalledWith(7);
  expect(read).not.toHaveBeenCalled();
  expect(mockAppend).not.toHaveBeenCalled();
});

it("records before it answers", async () => {
  const calls: string[] = [];
  mockLedgerOn.mockImplementation(async () => {
    calls.push("enabled");
    return true;
  });
  read.mockImplementation(async () => {
    calls.push("read");
    return ["a", "b"];
  });
  mockAppend.mockImplementation(async () => {
    // Settles late, so an answer that does not wait for the entry would come first.
    await new Promise((resolve) => setImmediate(resolve));
    calls.push("append");
    return true;
  });

  const value = await readTwoItems();
  calls.push("answer");

  expect(value).toEqual(["a", "b"]);
  expect(calls).toEqual(["enabled", "read", "append", "answer"]);
  expect(mockAppend).toHaveBeenCalledTimes(1);
  expect(mockAppend).toHaveBeenCalledWith({
    organizationId: 7,
    entryType: "event_log",
    userId: 9,
    eventType: "Read",
    description: "Read 2 items",
  });
});

it("gives no answer when the entry was not written", async () => {
  mockAppend.mockResolvedValue(false);
  await expect(readTwoItems()).rejects.toBe(ledgerOffError);
});

it("gives no answer when writing the entry fails", async () => {
  const failure = new Error("db down");
  mockAppend.mockRejectedValue(failure);
  await expect(readTwoItems()).rejects.toBe(failure);
});

it("records nothing when the read fails", async () => {
  const failure = new Error("read failed");
  read.mockRejectedValue(failure);
  await expect(readTwoItems()).rejects.toBe(failure);
  expect(mockAppend).not.toHaveBeenCalled();
});
