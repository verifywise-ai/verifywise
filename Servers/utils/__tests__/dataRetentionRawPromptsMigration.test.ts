import { describe, expect, it } from "@jest/globals";

import { RETENTION_RECORD_TYPES } from "../dataRetention.utils";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration = require("../../database/migrations/20261224175946-data-retention-raw-prompts.js");

async function run(direction: "up" | "down") {
  const statements: string[] = [];
  await migration[direction]({
    sequelize: {
      query: async (sql: string) => statements.push(sql.replace(/\s+/g, " ").trim()),
      transaction: async (work: (t: unknown) => Promise<unknown>) => work({}),
    },
  });
  return statements;
}

/** The record types the CHECK written by these statements accepts. */
function checked(statements: string[]): string[] {
  const list = /CHECK \(record_type IN \(([^)]*)\)\)/.exec(statements.join(" "))?.[1] ?? "";
  return list.split(", ").map((value) => value.replace(/'/g, ""));
}

/** What the backend recorded when this migration was written. */
const TYPES = RETENTION_RECORD_TYPES.filter((type) => type !== "webhook_events");

describe("data-retention-raw-prompts migration", () => {
  it("accepts every record type the backend recorded then", async () => {
    expect(checked(await run("up")).sort()).toEqual([...TYPES].sort());
  });

  it("restores the old list on rollback, deleting only rows of the new type", async () => {
    const statements = await run("down");
    expect(statements.filter((sql) => sql.startsWith("DELETE"))).toEqual([
      "DELETE FROM verifywise.data_retention_runs WHERE record_type = 'ai_gateway_raw_prompts';",
    ]);
    expect(statements[0]).toMatch(/^DELETE/);
    expect(checked(statements).sort()).toEqual(
      TYPES.filter((type) => type !== "ai_gateway_raw_prompts").sort(),
    );
  });
});
