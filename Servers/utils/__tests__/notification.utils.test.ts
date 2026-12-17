import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn() },
}));
jest.mock("../notificationAudit.utils", () => ({
  recordNotificationSent: jest.fn(),
}));

import { sequelize } from "../../database/db";
import { recordNotificationSent } from "../notificationAudit.utils";
import { createNotificationQuery, createBulkNotificationsQuery } from "../notification.utils";

const query = sequelize.query as unknown as jest.Mock<(...a: any[]) => Promise<any>>;
const record = recordNotificationSent as unknown as jest.Mock;

const row = (user_id: number) => ({
  id: user_id,
  user_id,
  type: "task_assigned",
  title: "Task assigned",
  message: "secret body",
  entity_type: "task",
  entity_id: 12,
  is_read: false,
});

// Lets a detached recording chain run to the end.
const flush = () => new Promise((resolve) => setImmediate(resolve));

const fakeTransaction = () => {
  const callbacks: Array<() => void> = [];
  return {
    afterCommit: jest.fn((cb: () => void) => {
      callbacks.push(cb);
    }),
    commit: () => callbacks.forEach((cb) => cb()),
  };
};

describe("notification audit entries", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const single = {
    user_id: 5,
    type: "task_assigned",
    title: "Task assigned",
    message: "secret body",
    entity_type: "task",
    entity_id: 12,
  } as any;

  it("createNotificationQuery records one in_app entry", async () => {
    query.mockResolvedValue([row(5)]);
    await createNotificationQuery(single, 3);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({
      organizationId: 3,
      channel: "in_app",
      recipient: "user 5",
      subject: "Task assigned",
      entityType: "task",
      entityId: 12,
      ok: true,
    });
    expect(JSON.stringify(record.mock.calls)).not.toContain("secret body");
  });

  it("createBulkNotificationsQuery records one entry per recipient", async () => {
    query.mockResolvedValue([row(1), row(2), row(3)]);
    await createBulkNotificationsQuery({ ...single, user_ids: [1, 2, 3] } as any, 3);
    await flush();
    expect(record).toHaveBeenCalledTimes(3);
    expect(record.mock.calls.map((c: any[]) => c[0].recipient)).toEqual([
      "user 1",
      "user 2",
      "user 3",
    ]);
  });

  it("records only after commit when a transaction is passed", async () => {
    query.mockResolvedValue([row(5)]);
    const tx = fakeTransaction();
    await createNotificationQuery(single, 3, tx as any);
    expect(record).not.toHaveBeenCalled();
    tx.commit();
    expect(record).toHaveBeenCalledTimes(1);

    record.mockClear();
    query.mockResolvedValue([row(1), row(2)]);
    const tx2 = fakeTransaction();
    await createBulkNotificationsQuery({ ...single, user_ids: [1, 2] } as any, 3, tx2 as any);
    expect(record).not.toHaveBeenCalled();
    tx2.commit();
    await flush();
    expect(record).toHaveBeenCalledTimes(2);
  });

  it("records nothing when the transaction never commits", async () => {
    query.mockResolvedValue([row(5)]);
    const tx = fakeTransaction();
    await createNotificationQuery(single, 3, tx as any);
    expect(record).not.toHaveBeenCalled();
  });

  it("records a bulk send one row at a time, so it cannot starve the pool", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    record.mockImplementation(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setImmediate(resolve));
      inFlight -= 1;
    });
    const ids = Array.from({ length: 20 }, (_, i) => i + 1);
    query.mockResolvedValue(ids.map(row));
    await createBulkNotificationsQuery({ ...single, user_ids: ids } as any, 3);
    for (let i = 0; i < 25; i += 1) await flush();
    expect(maxInFlight).toBe(1);
    expect(record).toHaveBeenCalledTimes(20);
    expect(record.mock.calls.map((c: any[]) => c[0].recipient)).toEqual(
      ids.map((id) => `user ${id}`),
    );
    record.mockReset();
  });
});
