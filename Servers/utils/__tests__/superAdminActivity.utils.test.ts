import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../database/db", () => ({ sequelize: { query: jest.fn() } }));

import { sequelize } from "../../database/db";
import {
  insertSuperAdminActivityQuery,
  listSuperAdminActivityActorsQuery,
  listSuperAdminActivityQuery,
} from "../superAdminActivity.utils";

const query = sequelize.query as unknown as jest.Mock<any>;
const sqlOf = (call: number) => String(query.mock.calls[call][0]).replace(/\s+/g, " ");
const optionsOf = (call: number) => query.mock.calls[call][1] as any;

describe("superAdminActivity.utils", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    query.mockImplementation(async (sql: string) =>
      String(sql).includes("COUNT(*)") ? [{ total: "3" }] : [],
    );
  });

  it("lists newest first with id as the tie-break, limited and offset", async () => {
    const result = await listSuperAdminActivityQuery({ limit: 25, offset: 50 });
    expect(sqlOf(0)).toContain("FROM super_admin_activity ORDER BY created_at DESC, id DESC");
    expect(sqlOf(0)).toContain("LIMIT :limit OFFSET :offset");
    expect(sqlOf(0)).not.toContain("WHERE");
    expect(optionsOf(0).replacements).toMatchObject({ limit: 25, offset: 50 });
    expect(result.total).toBe(3);
  });

  it("filters by action and actor with bound values, in the list and the count", async () => {
    await listSuperAdminActivityQuery({
      action: "user.update",
      actorUserId: 7,
      limit: 10,
      offset: 0,
    });
    expect(sqlOf(0)).toContain("WHERE action = :action AND actor_user_id = :actorUserId");
    expect(sqlOf(1)).toContain(
      "COUNT(*) AS total FROM super_admin_activity WHERE action = :action AND actor_user_id = :actorUserId",
    );
    expect(optionsOf(0).replacements).toMatchObject({ action: "user.update", actorUserId: 7 });
  });

  it("inserts with an actor snapshot from users and the organization name when missing", async () => {
    const transaction: any = { id: "t" };
    await insertSuperAdminActivityQuery(
      {
        actorUserId: 7,
        action: "user.delete",
        targetType: "user",
        targetId: 9,
        targetLabel: "Jane",
        organizationId: 2,
        organizationName: null,
        details: { a: 1 },
        channel: "console",
      },
      transaction,
    );
    expect(sqlOf(0)).toContain("INSERT INTO super_admin_activity");
    expect(sqlOf(0)).toContain("LEFT JOIN users u ON u.id = :actorUserId");
    expect(sqlOf(0)).toContain("SELECT o.name FROM organizations o WHERE o.id = :organizationId");
    expect(optionsOf(0).transaction).toBe(transaction);
    expect(optionsOf(0).replacements.details).toBe('{"a":1}');
  });

  it("lists each actor once", async () => {
    await listSuperAdminActivityActorsQuery();
    expect(sqlOf(0)).toContain("DISTINCT ON (actor_user_id)");
  });
});
