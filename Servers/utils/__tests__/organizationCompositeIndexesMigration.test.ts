import {
  INDEXES,
  up,
  down,
} from "../../database/migrations/20261229120000-organization-composite-indexes";

describe("20261229120000 organization composite indexes migration", () => {
  const mockQuery = jest.fn().mockResolvedValue([]);
  const queryInterface = { sequelize: { query: mockQuery } };

  beforeEach(() => mockQuery.mockClear());

  it("defines unique organization-leading indexes with safe names and columns", () => {
    expect(INDEXES).toHaveLength(24);
    const names = INDEXES.map((i: { index: string }) => i.index);
    expect(new Set(names).size).toBe(INDEXES.length);
    for (const item of INDEXES as Array<{ table: string; index: string; columns: string[] }>) {
      expect(item.index.length).toBeLessThanOrEqual(63);
      expect(item.index).toMatch(/^idx_[a-z0-9_]+$/);
      expect(item.table).toMatch(/^[a-z0-9_]+$/);
      expect(item.columns[0]).toBe("organization_id");
      expect(item.columns.length).toBeGreaterThanOrEqual(2);
      for (const col of item.columns) expect(col).toMatch(/^[a-z0-9_]+$/);
    }
  });

  it("creates each index in up and drops exactly those indexes in down", async () => {
    await up(queryInterface as never);
    expect(mockQuery).toHaveBeenCalledTimes(INDEXES.length);
    const createSql = mockQuery.mock.calls.map((c) => String(c[0])).join("\n");
    for (const item of INDEXES as Array<{ table: string; index: string; columns: string[] }>) {
      expect(createSql).toContain(`CREATE INDEX IF NOT EXISTS ${item.index}`);
      expect(createSql).toContain(`ON verifywise.${item.table} (${item.columns.join(", ")})`);
    }

    mockQuery.mockClear();
    await down(queryInterface as never);
    expect(mockQuery).toHaveBeenCalledTimes(INDEXES.length);
    for (const item of INDEXES as Array<{ index: string }>) {
      expect(mockQuery).toHaveBeenCalledWith(`DROP INDEX IF EXISTS verifywise.${item.index};`);
    }
  });
});
