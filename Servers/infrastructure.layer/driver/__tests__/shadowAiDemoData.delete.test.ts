import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../database/db", () => ({
  __esModule: true,
  sequelize: { query: jest.fn() },
}));

import { deleteShadowAiDemoData } from "../shadowAiDemoData";
import { sequelize } from "../../../database/db";

const mockQuery = sequelize.query as unknown as jest.Mock<(...args: any[]) => Promise<any>>;

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockImplementation(async (sql: string) =>
    sql.includes("to_regclass") ? [{ tbl: "shadow_ai_tools" }] : [[], 0],
  );
});

describe("deleteShadowAiDemoData", () => {
  it("deletes only seeded rows, never a whole table of the organization", async () => {
    await deleteShadowAiDemoData(7, {} as any);

    const statements = mockQuery.mock.calls
      .map((call) => String(call[0]))
      .filter((sql) => !sql.includes("to_regclass"));
    const deletes = statements.filter((sql) => sql.startsWith("DELETE FROM"));
    expect(deletes.length).toBeGreaterThan(0);
    for (const sql of statements) expect(sql).toContain("organization_id = :organizationId");
    // Never written by the seeder, so never deleted
    for (const table of ["settings", "api_keys", "syslog_config", "rule_notifications"]) {
      expect(deletes.some((sql) => sql.startsWith(`DELETE FROM shadow_ai_${table}`))).toBe(false);
    }
    // No table is emptied for the whole organization
    for (const sql of deletes) {
      expect(sql).not.toMatch(/WHERE organization_id = :organizationId\s*$/);
    }
  });

  it("does nothing when the Shadow AI tables do not exist", async () => {
    mockQuery.mockImplementation(async () => [{ tbl: null }]);
    await deleteShadowAiDemoData(7, {} as any);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});
