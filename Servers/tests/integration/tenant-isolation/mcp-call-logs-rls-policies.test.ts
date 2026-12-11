/**
 * Row-level security on mcp_call_logs (migration 20261208093500).
 *
 * The isolation pack runs as the table owner, and PostgreSQL does not apply
 * RLS to the owner, so like vendor-research-rls-policies.test.ts these tests
 * SET LOCAL ROLE to the non-owner runtime role so the policy is evaluated.
 */

import { sequelize } from "../../../database/db";
import { QueryTypes, Transaction } from "sequelize";
import { cleanupDatabase, seedTwoOrgsAndUsers, type TwoOrgsSeed } from "../helpers";
import { insertMcpCallLogsQuery, type InsertMcpCallRow } from "../../../utils/mcpCallLog.utils";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const migration = require("../../../database/migrations/20261208093500-rls-policy-mcp-call-logs.js");

jest.setTimeout(60_000);

const APP_ROLE = "verifywise_app";

/** Run `fn` as the runtime role scoped to `orgId`, then roll back. */
async function asAppRole<T>(orgId: number, fn: (t: Transaction) => Promise<T>): Promise<T> {
  const t = await sequelize.transaction();
  try {
    await sequelize.query(`SET LOCAL ROLE ${APP_ROLE}`, { transaction: t });
    await sequelize.query(`SET LOCAL app.current_org = '${orgId}'`, { transaction: t });
    return await fn(t);
  } finally {
    await t.rollback();
  }
}

async function policyInstalled(): Promise<boolean> {
  const [row] = (await sequelize.query(
    `SELECT c.relrowsecurity AS rls, p.polname AS policy
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       LEFT JOIN pg_policy p ON p.polrelid = c.oid AND p.polname = 'tenant_isolation'
      WHERE n.nspname = 'verifywise' AND c.relname = 'mcp_call_logs'`,
    { type: QueryTypes.SELECT },
  )) as Array<{ rls: boolean; policy: string | null }>;
  return row.rls && row.policy !== null;
}

const call = (
  organizationId: number | null,
  userId: number,
  toolName: string,
): InsertMcpCallRow => ({
  organizationId,
  userId,
  authMethod: "api_token",
  oauthGrantId: null,
  apiTokenId: null,
  method: "tools/call",
  toolName,
  arguments: null,
  outcome: "success",
  errorMessage: null,
  httpStatus: 200,
  durationMs: 5,
  ipAddress: null,
  userAgent: null,
});

async function visibleTools(t: Transaction): Promise<string[]> {
  const rows = (await sequelize.query(`SELECT tool_name FROM mcp_call_logs ORDER BY tool_name`, {
    type: QueryTypes.SELECT,
    transaction: t,
  })) as Array<{ tool_name: string }>;
  return rows.map((r) => r.tool_name);
}

describe("row-level security on mcp_call_logs", () => {
  let seed: TwoOrgsSeed;

  beforeAll(async () => {
    await cleanupDatabase();
    seed = await seedTwoOrgsAndUsers();
    await insertMcpCallLogsQuery([
      call(seed.orgA, seed.userA, "a_tool"),
      call(seed.orgB, seed.userB, "b_tool"),
      call(null, seed.userA, "list_organizations"),
    ]);
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  it("enables row-level security and the tenant_isolation policy", async () => {
    expect(await policyInstalled()).toBe(true);
  });

  it("shows the runtime role only its organization's calls, not another's or the deployment's", async () => {
    expect(await asAppRole(seed.orgA, (t) => visibleTools(t))).toEqual(["a_tool"]);
  });

  it("lets the runtime role write its organization's call, with the user's email copied in", async () => {
    const email = await asAppRole(seed.orgA, async (t) => {
      await insertMcpCallLogsQuery([call(seed.orgA, seed.userA, "written_tool")], t);
      const [row] = (await sequelize.query(
        `SELECT user_email FROM mcp_call_logs WHERE tool_name = 'written_tool'`,
        { type: QueryTypes.SELECT, transaction: t },
      )) as Array<{ user_email: string | null }>;
      return row?.user_email;
    });
    expect(email).toBe(seed.emailA);
  });

  it("refuses the runtime role a write into another organization or into none", async () => {
    await expect(
      asAppRole(seed.orgA, (t) =>
        insertMcpCallLogsQuery([call(seed.orgB, seed.userA, "cross_tool")], t),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      asAppRole(seed.orgA, (t) => insertMcpCallLogsQuery([call(null, seed.userA, "no_org")], t)),
    ).rejects.toThrow(/row-level security/);
  });

  it("removes the policy on down and installs it again on up, twice in a row", async () => {
    const queryInterface = sequelize.getQueryInterface();
    try {
      await migration.down(queryInterface);
      expect(await policyInstalled()).toBe(false);
    } finally {
      // Restore it even when an assertion above fails, so later suites in the
      // same database still see it.
      await migration.up(queryInterface);
    }
    await migration.up(queryInterface);
    expect(await policyInstalled()).toBe(true);
  });
});
