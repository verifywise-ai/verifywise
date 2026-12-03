/**
 * 20261203062409-llm-keys-provider-text: stores llm_keys.name as text so a key
 * can be saved for any provider in the registry. Checked against a mocked
 * query so the test needs no database.
 */
import { describe, it, expect, jest } from "@jest/globals";

const migration = require("../../database/migrations/20261203062409-llm-keys-provider-text.js");

const fakeQueryInterface = (guardRows: unknown[] = []) => {
  const transaction = { id: "tx" };
  // Variadic, as the migration passes (sql, options): the tests read both.
  const query = jest.fn(async (...args: unknown[]) =>
    /SELECT 1/.test(String(args[0])) ? guardRows : undefined,
  );
  const sequelize = {
    QueryTypes: { SELECT: "SELECT" },
    query,
    transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(transaction)),
  };
  return { queryInterface: { sequelize }, query, transaction };
};

const sqlOf = (query: jest.Mock) => query.mock.calls.map((c) => String(c[0]).replace(/\s+/g, " "));

describe("llm-keys-provider-text migration", () => {
  it("up turns the column into text and drops the enum, in one transaction", async () => {
    const { queryInterface, query, transaction } = fakeQueryInterface();
    await migration.up(queryInterface);

    const sql = sqlOf(query);
    expect(sql[0]).toContain(
      "ALTER TABLE verifywise.llm_keys ALTER COLUMN name TYPE TEXT USING name::text",
    );
    expect(sql[1]).toContain("DROP TYPE IF EXISTS verifywise.enum_llm_keys_provider");
    for (const call of query.mock.calls) {
      expect(call[1]).toEqual(expect.objectContaining({ transaction }));
    }
  });

  it("down refuses while a key for a newer provider is stored", async () => {
    const { queryInterface, query } = fakeQueryInterface([{ "?column?": 1 }]);
    await expect(migration.down(queryInterface)).rejects.toThrow(
      "llm_keys holds keys for providers this version cannot store; delete them before downgrading",
    );
    expect(sqlOf(query).some((s) => s.includes("CREATE TYPE"))).toBe(false);
  });

  it("down recreates the enum and moves the column back when only the old providers are stored", async () => {
    const { queryInterface, query, transaction } = fakeQueryInterface([]);
    await migration.down(queryInterface);

    const sql = sqlOf(query);
    expect(sql[0]).toContain(
      "SELECT 1 FROM verifywise.llm_keys WHERE name NOT IN ('Anthropic','OpenAI','OpenRouter','Custom') LIMIT 1",
    );
    expect(sql[1]).toContain(
      "CREATE TYPE verifywise.enum_llm_keys_provider AS ENUM ('Anthropic', 'OpenAI', 'OpenRouter', 'Custom')",
    );
    expect(sql[2]).toContain(
      "ALTER TABLE verifywise.llm_keys ALTER COLUMN name TYPE verifywise.enum_llm_keys_provider USING name::verifywise.enum_llm_keys_provider",
    );
    for (const call of query.mock.calls) {
      expect(call[1]).toEqual(expect.objectContaining({ transaction }));
    }
  });
});
