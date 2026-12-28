import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn() },
}));
jest.mock("../notificationAudit.utils", () => ({
  recordNotificationSent: jest.fn(),
}));

import { sequelize } from "../../database/db";
import { recordNotificationSent } from "../notificationAudit.utils";
import { asyncLocalStorage } from "../context/context";
import {
  createNotificationQuery,
  createBulkNotificationsQuery,
  getNotificationsQuery,
} from "../notification.utils";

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

  it("hands every bulk row to the ledger queue at once, in order", async () => {
    const ids = Array.from({ length: 20 }, (_, i) => i + 1);
    query.mockResolvedValue(ids.map(row));
    await createBulkNotificationsQuery({ ...single, user_ids: ids } as any, 3);
    expect(record).toHaveBeenCalledTimes(20);
    expect(record.mock.calls.map((c: any[]) => c[0].recipient)).toEqual(
      ids.map((id) => `user ${id}`),
    );
  });

  it("records after the request's RLS transaction commits when none is passed", async () => {
    query.mockResolvedValue([row(5)]);
    const tx = fakeTransaction();
    await asyncLocalStorage.run({ organizationId: 3, transaction: tx as any }, () =>
      createNotificationQuery(single, 3),
    );
    expect(tx.afterCommit).toHaveBeenCalledTimes(1);
    expect(record).not.toHaveBeenCalled();
    tx.commit();
    expect(record).toHaveBeenCalledTimes(1);

    record.mockClear();
    query.mockResolvedValue([row(1), row(2)]);
    const tx2 = fakeTransaction();
    await asyncLocalStorage.run({ organizationId: 3, transaction: tx2 as any }, () =>
      createBulkNotificationsQuery({ ...single, user_ids: [1, 2] } as any, 3),
    );
    expect(record).not.toHaveBeenCalled();
    tx2.commit();
    expect(record).toHaveBeenCalledTimes(2);
  });

  it("records nothing when the request's RLS transaction never commits", async () => {
    query.mockResolvedValue([row(5)]);
    const tx = fakeTransaction();
    await asyncLocalStorage.run({ organizationId: 3, transaction: tx as any }, () =>
      createNotificationQuery(single, 3),
    );
    expect(record).not.toHaveBeenCalled();
  });

  it("prefers an explicit transaction over the request's", async () => {
    query.mockResolvedValue([row(5)]);
    const requestTx = fakeTransaction();
    const explicitTx = fakeTransaction();
    await asyncLocalStorage.run({ organizationId: 3, transaction: requestTx as any }, () =>
      createNotificationQuery(single, 3, explicitTx as any),
    );
    expect(requestTx.afterCommit).not.toHaveBeenCalled();
    expect(explicitTx.afterCommit).toHaveBeenCalledTimes(1);
  });
});

describe("getNotificationsQuery", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns one bounded page with the total of the whole list", async () => {
    query.mockResolvedValueOnce([
      { id: 2, title: "b", total_count: "7" },
      { id: 1, title: "a", total_count: "7" },
    ]);

    const page = await getNotificationsQuery(5, 2, { limit: 5000, offset: 0 });

    const [sql, opts] = query.mock.calls[0] as [string, any];
    expect(sql).toContain("organization_id = :organizationId AND user_id = :userId");
    expect(sql).toContain("ORDER BY created_at DESC, id DESC");
    expect(opts.replacements).toMatchObject({ organizationId: 2, userId: 5, limit: 1000 });
    expect(page).toMatchObject({ total: 7, limit: 1000, offset: 0, hasMore: true });
    expect(page.notifications).toHaveLength(2);
    expect(page.notifications[0]).not.toHaveProperty("total_count");
  });

  it("still reports the real total for a page past the end", async () => {
    query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ count: "7" }]);

    const page = await getNotificationsQuery(5, 2, { is_read: false, limit: 10, offset: 20 });

    const [countSql, opts] = query.mock.calls[1] as [string, any];
    expect(countSql).toContain("organization_id = :organizationId AND user_id = :userId");
    expect(countSql).toContain("is_read = :is_read");
    expect(opts.replacements).toMatchObject({ organizationId: 2, userId: 5, is_read: false });
    expect(page).toMatchObject({ notifications: [], total: 7, hasMore: false });
  });

  it("does not count again when the first page is empty", async () => {
    query.mockResolvedValueOnce([]);

    const page = await getNotificationsQuery(5, 2);

    expect(query).toHaveBeenCalledTimes(1);
    expect(page.total).toBe(0);
  });
});
