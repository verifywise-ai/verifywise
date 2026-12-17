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
    expect(record).toHaveBeenCalledTimes(2);
  });

  it("records nothing when the transaction never commits", async () => {
    query.mockResolvedValue([row(5)]);
    const tx = fakeTransaction();
    await createNotificationQuery(single, 3, tx as any);
    expect(record).not.toHaveBeenCalled();
  });
});
