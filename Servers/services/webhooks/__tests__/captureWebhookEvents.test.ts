import { Transaction } from "sequelize";

const query = jest.fn();
const transactionFn = jest.fn();
jest.mock("../../../database/db", () => ({
  sequelize: {
    query: (...args: unknown[]) => query(...args),
    transaction: (...args: unknown[]) => transactionFn(...args),
  },
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
  logStructured: jest.fn(),
}));
const nudge = jest.fn();
jest.mock("../queue", () => ({
  nudgeWebhookDelivery: (...args: unknown[]) => nudge(...args),
}));

import logger from "../../../utils/logger/fileLogger";
import {
  ApprovalEventInput,
  captureApprovalEvent,
  captureWebhookEvents,
  RecordEventInput,
} from "../captureWebhookEvents";

const ORG = 7;
const tx = (parent?: Transaction) => ({ parent, afterCommit: jest.fn() }) as unknown as Transaction;
/** What the transaction would run after its commit. */
const hooksOf = (transaction: Transaction) =>
  (transaction.afterCommit as jest.Mock).mock.calls.map(([hook]) => hook as () => unknown);

const change = (overrides: Partial<RecordEventInput> = {}): RecordEventInput => ({
  entityType: "vendor",
  action: "updated",
  changes: [{ recordId: 1, fieldNames: ["review_status"] }],
  actor: { userId: 3, system: false },
  organizationId: ORG,
  ...overrides,
});

const approval = (overrides: Partial<ApprovalEventInput> = {}): ApprovalEventInput => ({
  outcome: "requested",
  requestId: 5,
  approvalEntityType: "vendor",
  approvalEntityId: 1,
  actor: { userId: 3, system: false },
  organizationId: ORG,
  ...overrides,
});

const statements = () => query.mock.calls.map(([sql]) => String(sql));
const lookups = () => statements().filter((sql) => sql.includes("webhook_endpoints"));
const inserts = () => statements().filter((sql) => sql.includes("INSERT INTO webhook_events"));

/** Answers the endpoint lookup with these event types; everything else with no rows. */
const endpointsWith = (...eventTypes: string[]) =>
  query.mockImplementation(async (sql: string) =>
    sql.includes("webhook_endpoints") && eventTypes.length > 0 ? [{ event_types: eventTypes }] : [],
  );

beforeEach(() => {
  query.mockReset();
  transactionFn.mockReset();
  nudge.mockReset();
  (logger.error as jest.Mock).mockReset();
  endpointsWith();
});

describe("captureWebhookEvents", () => {
  it("runs no query for a record type without events", async () => {
    await captureWebhookEvents(change({ entityType: "file" }), tx());
    await captureWebhookEvents(change({ entityType: "file" }));
    expect(query).not.toHaveBeenCalled();
    expect(transactionFn).not.toHaveBeenCalled();
  });

  it("runs no query for an empty list", async () => {
    await captureWebhookEvents(change({ changes: [] }), tx());
    await captureWebhookEvents(change({ changes: [] }));
    expect(query).not.toHaveBeenCalled();
    expect(transactionFn).not.toHaveBeenCalled();
  });

  it("without endpoints, looks them up once for 20 calls in one transaction", async () => {
    const outer = tx();
    for (let i = 0; i < 10; i++) {
      await captureWebhookEvents(change({ changes: [{ recordId: i }] }), outer);
      await captureWebhookEvents(change({ entityType: "task" }), tx(tx(outer)));
    }
    expect(lookups()).toHaveLength(1);
    // The lookup and its savepoint, nothing else.
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("looks endpoints up again for another organization and another transaction", async () => {
    const outer = tx();
    await captureWebhookEvents(change(), outer);
    await captureWebhookEvents(change({ organizationId: 8 }), outer);
    await captureWebhookEvents(change(), tx());
    expect(lookups()).toHaveLength(3);
    expect(query.mock.calls.map(([, options]) => options?.replacements?.organizationId)).toEqual(
      expect.arrayContaining([ORG, 8]),
    );
  });

  it("does not keep a lookup that failed", async () => {
    const outer = tx();
    query.mockImplementation(async (sql: string) => {
      if (sql.includes("webhook_endpoints")) throw new Error("lookup failed");
      return [];
    });
    await captureWebhookEvents(change(), outer);
    expect(statements().some((sql) => sql.startsWith("ROLLBACK TO SAVEPOINT"))).toBe(true);
    expect(inserts()).toHaveLength(0);

    endpointsWith("vendor.updated");
    await captureWebhookEvents(change(), outer);
    expect(lookups()).toHaveLength(2);
    expect(inserts()).toHaveLength(1);
  });

  it("does not take a longer event prefix for the record type's own", async () => {
    endpointsWith("vendor_risk.updated");
    await captureWebhookEvents(change(), tx());
    expect(inserts()).toHaveLength(0);
  });

  it("logs a failure without any field name and does not throw", async () => {
    query.mockImplementation(async (sql: string) => {
      if (sql.includes("webhook_endpoints")) return [{ event_types: ["vendor.updated"] }];
      if (sql.includes("INSERT INTO webhook_events")) throw new Error("the insert broke");
      return [];
    });
    const changes = [
      { recordId: 90210, fieldNames: ["review_status", "Jane Doe's field"] },
      { recordId: 90210, fieldNames: ["reviewer"] },
      { recordId: 90211 },
    ];
    await expect(captureWebhookEvents(change({ changes }), tx())).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledTimes(1);
    const line = JSON.stringify((logger.error as jest.Mock).mock.calls[0]);
    for (const part of ["vendor", "updated", String(ORG), "2 record(s)", "the insert broke"]) {
      expect(line).toContain(part);
    }
    expect(line).not.toMatch(/review_status|Review status|Jane Doe|9021/);
  });

  it("does not queue captures without a transaction", async () => {
    let release = () => {};
    transactionFn.mockImplementationOnce(() => new Promise<void>((done) => (release = done)));
    transactionFn.mockResolvedValueOnce(undefined);
    const first = captureWebhookEvents(change());
    await captureWebhookEvents(change());
    expect(transactionFn).toHaveBeenCalledTimes(2);
    release();
    await first;
  });

  it("does not throw when it cannot open its own transaction", async () => {
    transactionFn.mockRejectedValue(new Error("no connection"));
    await expect(captureWebhookEvents(change())).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

describe("the nudge after the commit", () => {
  it("is one per outermost transaction and organization, and nothing to wait for", async () => {
    endpointsWith("vendor.updated", "approval.requested");
    const outer = tx();
    const savepoint = tx(outer);
    await captureWebhookEvents(change(), outer);
    await captureWebhookEvents(change(), savepoint);
    await captureApprovalEvent(approval(), savepoint);
    await captureWebhookEvents(change({ organizationId: 8 }), savepoint);

    expect(hooksOf(savepoint)).toHaveLength(0);
    expect(nudge).not.toHaveBeenCalled();
    expect(hooksOf(outer).map((hook) => hook())).toEqual([undefined, undefined]);
    expect(nudge.mock.calls).toEqual([[ORG], [8]]);
  });

  it("follows the commit of the capture's own transaction", async () => {
    endpointsWith("vendor.updated");
    const own = tx();
    transactionFn.mockImplementation((work: (transaction: Transaction) => unknown) => work(own));
    await captureWebhookEvents(change());
    expect(hooksOf(own)).toHaveLength(1);
  });

  it("is left out when no event is wanted or none could be stored", async () => {
    const outer = tx();
    await captureWebhookEvents(change(), outer);
    query.mockImplementation(async (sql: string) => {
      if (sql.includes("webhook_endpoints")) return [{ event_types: ["vendor.updated"] }];
      if (sql.includes("INSERT INTO webhook_events")) throw new Error("the insert broke");
      return [];
    });
    const failing = tx();
    await captureWebhookEvents(change(), failing);
    expect(hooksOf(outer)).toHaveLength(0);
    expect(hooksOf(failing)).toHaveLength(0);
  });
});

describe("captureApprovalEvent", () => {
  it("runs no query for an AI action approval", async () => {
    await captureApprovalEvent(approval({ approvalEntityType: "ai_action" }), tx());
    expect(query).not.toHaveBeenCalled();
  });

  it("shares the endpoint lookup with record changes", async () => {
    const outer = tx();
    endpointsWith("vendor.updated");
    await captureWebhookEvents(change(), outer);
    await captureApprovalEvent(approval(), outer);
    expect(lookups()).toHaveLength(1);
    expect(inserts()).toHaveLength(1);
  });

  it("logs a failure and does not throw", async () => {
    query.mockRejectedValue(new Error("connection lost"));
    await expect(captureApprovalEvent(approval(), tx())).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
