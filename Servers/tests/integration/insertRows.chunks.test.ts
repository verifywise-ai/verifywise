jest.setTimeout(120000);

/**
 * insertRows against real Postgres with more rows than one chunk: every row
 * is stored, one statement per 1000 rows, the RETURNING rows of all chunks
 * come back, and a failing chunk rolls back with the caller's transaction.
 */

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { INSERT_ROWS_CHUNK, insertRows } from "../../utils/insertRows.utils";

const ROWS = 2 * INSERT_ROWS_CHUNK + 500;

afterEach(async () => {
  await cleanupDatabase();
});

const taskCount = async (org: number) =>
  Number(
    (
      (await sequelize.query(`SELECT COUNT(*) AS n FROM tasks WHERE organization_id = :org`, {
        replacements: { org },
        type: QueryTypes.SELECT,
      })) as { n: string }[]
    )[0].n,
  );

describe("insertRows over the chunk size", () => {
  it("stores every row in one statement per chunk and returns them all", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `chunks-${Date.now()}@rows.test`, "Password123!");
    const rows = Array.from({ length: ROWS }, (_, i) => ({
      organization_id: org,
      title: `Task ${i}`,
      creator_id: user,
      categories: JSON.stringify(["chunk"]),
    }));

    const origQuery = sequelize.query.bind(sequelize);
    let inserts = 0;
    (sequelize as any).query = (...args: any[]) => {
      if (/^INSERT INTO tasks/.test(String(args[0]))) inserts++;
      return origQuery(...(args as [any]));
    };
    let returned: { id: number; title: string }[];
    try {
      returned = await sequelize.transaction((transaction) =>
        insertRows("tasks", rows, { transaction, returning: ["id", "title"] }),
      );
    } finally {
      (sequelize as any).query = origQuery;
    }

    expect(inserts).toBe(3);
    expect(await taskCount(org)).toBe(ROWS);
    expect(returned).toHaveLength(ROWS);
    expect(new Set(returned.map((r) => r.id)).size).toBe(ROWS);
    expect(new Set(returned.map((r) => r.title))).toEqual(new Set(rows.map((r) => r.title)));
  });

  it("stores nothing when a later chunk fails inside the transaction", async () => {
    const org = await createTestOrganization();
    const rows = Array.from({ length: ROWS }, (_, i) => ({
      organization_id: org,
      // the title of a row in the last chunk is missing (NOT NULL)
      title: i === ROWS - 1 ? null : `Task ${i}`,
    }));

    await expect(
      sequelize.transaction((transaction) => insertRows("tasks", rows, { transaction })),
    ).rejects.toThrow();

    expect(await taskCount(org)).toBe(0);
  });
});
