jest.mock("../../database/db", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { sequelize } from "../../database/db";
import {
  getGuardrailActivityQuery,
  getPolicyClauseLinkOptionsQuery,
  getPolicyClauseTargetQuery,
  getPolicyClauseTargetsQuery,
  linkKey,
  selectFromOptionalTable,
} from "../policyClause.utils";

const query = sequelize.query as jest.Mock;

/** Answers to_regclass checks with `exists` and every other query with `rows`. */
function answer(exists: boolean, rows: unknown[] | Error = []) {
  query.mockImplementation(async (sql: string) => {
    if (sql.includes("to_regclass")) return [{ reg: exists ? "t" : null }];
    if (rows instanceof Error) throw rows;
    return rows;
  });
}

describe("policyClause.utils", () => {
  beforeEach(() => jest.clearAllMocks());

  describe("selectFromOptionalTable", () => {
    it("returns null without querying when the table does not exist", async () => {
      answer(false);
      expect(await selectFromOptionalTable("ai_gateway_guardrails", "SELECT 1", {})).toBeNull();
      expect(query).toHaveBeenCalledTimes(1);
    });

    it("returns null when the read fails (an older table, no privilege)", async () => {
      answer(true, new Error('column "enforcement_mode" does not exist'));
      expect(await selectFromOptionalTable("ai_gateway_mcp_agent_keys", "SELECT 1", {})).toBeNull();
    });

    it("returns the rows when the table exists", async () => {
      answer(true, [{ id: 1 }]);
      expect(await selectFromOptionalTable("ai_gateway_guardrails", "SELECT 1", {})).toEqual([
        { id: 1 },
      ]);
    });
  });

  describe("getPolicyClauseTargetQuery with a transaction", () => {
    const transaction = { id: "write-tx" } as never;

    it("runs every read of a gateway item on the given transaction, in a savepoint", async () => {
      answer(true, [{ id: 4, name: "PII mask" }]);
      await getPolicyClauseTargetQuery(5, "ai_gateway_guardrail", 4, transaction);
      expect(query.mock.calls.length).toBeGreaterThan(0);
      for (const [, opts] of query.mock.calls) expect(opts.transaction).toBe(transaction);
      const sqls = query.mock.calls.map(([sql]) => String(sql));
      expect(sqls.some((sql) => sql.startsWith("SAVEPOINT"))).toBe(true);
    });

    it("rolls back to the savepoint when the optional read fails, keeping the transaction usable", async () => {
      answer(true, new Error("permission denied"));
      query.mockImplementation(async (sql: string) => {
        if (sql.includes("to_regclass")) return [{ reg: "t" }];
        if (sql.startsWith("SAVEPOINT") || sql.startsWith("ROLLBACK TO")) return [];
        throw new Error("permission denied");
      });
      expect(await getPolicyClauseTargetQuery(5, "agent_control_key", 2, transaction)).toBeNull();
      const sqls = query.mock.calls.map(([sql]) => String(sql));
      expect(sqls.some((sql) => sql.startsWith("ROLLBACK TO SAVEPOINT"))).toBe(true);
    });

    it("runs the read of a core item on the given transaction", async () => {
      answer(true, [{ id: 9, name: "AI literacy" }]);
      await getPolicyClauseTargetQuery(5, "training", 9, transaction);
      expect(query).toHaveBeenCalledTimes(1);
      expect(query.mock.calls[0][1].transaction).toBe(transaction);
    });
  });

  describe("getPolicyClauseTargetsQuery", () => {
    it("reads each type once, scoped to the organization, and keys the found items", async () => {
      query.mockImplementation(async (sql: string) => {
        if (sql.includes("to_regclass")) return [{ reg: "t" }];
        if (sql.includes("ai_gateway_guardrails")) {
          return [
            {
              id: 4,
              name: "PII mask",
              is_active: true,
              action: "mask",
              guardrail_type: "pii",
            },
          ];
        }
        if (sql.includes("trainingregistar")) return [{ id: 9, name: "AI literacy" }];
        return [];
      });

      const { found, unavailable } = await getPolicyClauseTargetsQuery(5, [
        { link_type: "ai_gateway_guardrail", link_id: 4 },
        { link_type: "ai_gateway_guardrail", link_id: 4 },
        { link_type: "training", link_id: 9 },
        { link_type: "training", link_id: 10 },
        { link_type: null, link_id: null },
      ]);

      expect(found.get(linkKey("ai_gateway_guardrail", 4))).toMatchObject({
        name: "PII mask",
        action: "mask",
        is_active: true,
        guardrail_type: "pii",
      });
      expect(unavailable.size).toBe(0);
      expect(found.get(linkKey("training", 9))?.name).toBe("AI literacy");
      expect(found.has(linkKey("training", 10))).toBe(false);

      const reads = query.mock.calls.filter(([sql]) => !String(sql).includes("to_regclass"));
      expect(reads).toHaveLength(2);
      for (const [sql, opts] of reads) {
        expect(sql).toMatch(/WHERE organization_id = :organizationId/);
        expect(sql).toMatch(/id IN \(:ids\)/);
        expect(opts.replacements.organizationId).toBe(5);
      }
      const guardrailRead = reads.find(([sql]) => String(sql).includes("ai_gateway_guardrails"));
      expect(guardrailRead![1].replacements.ids).toEqual([4]);
    });

    it("finds nothing for a gateway type when its table is absent, and marks it unavailable", async () => {
      answer(false);
      const { found, unavailable } = await getPolicyClauseTargetsQuery(5, [
        { link_type: "agent_control_key", link_id: 2 },
      ]);
      expect(found.size).toBe(0);
      expect([...unavailable]).toEqual(["agent_control_key"]);
    });

    it("tells a missing item from an unreadable table", async () => {
      answer(true, []);
      const { found, unavailable } = await getPolicyClauseTargetsQuery(5, [
        { link_type: "ai_gateway_guardrail", link_id: 4 },
      ]);
      expect(found.size).toBe(0);
      expect(unavailable.size).toBe(0);
    });

    it("counts an Agent Control key as on only while active, not revoked and not expired", async () => {
      answer(true, []);
      await getPolicyClauseTargetsQuery(5, [{ link_type: "agent_control_key", link_id: 2 }]);
      const [sql] = query.mock.calls.find(([s]) =>
        String(s).includes("ai_gateway_mcp_agent_keys"),
      )!;
      expect(sql).toMatch(
        /is_active AND revoked_at IS NULL AND \(expires_at IS NULL OR expires_at > NOW\(\)\)/,
      );
    });
  });

  describe("getPolicyClauseLinkOptionsQuery", () => {
    it("returns null for a gateway type whose table is absent", async () => {
      answer(false);
      expect(await getPolicyClauseLinkOptionsQuery(5, "ai_gateway_guardrail")).toBeNull();
    });

    it("lists the organization's items by name with a limit", async () => {
      query.mockResolvedValueOnce([{ id: 3, name: "Model sign-off", is_active: true }]);
      const options = await getPolicyClauseLinkOptionsQuery(5, "approval_workflow");
      expect(options).toEqual([
        {
          id: 3,
          name: "Model sign-off",
          is_active: true,
          action: undefined,
          enforcement_mode: undefined,
        },
      ]);
      const [sql, opts] = query.mock.calls[0];
      expect(sql).toMatch(/FROM approval_workflows WHERE organization_id = :organizationId/);
      expect(sql).toMatch(/ORDER BY name, id LIMIT 500/);
      expect(opts.replacements).toEqual({ organizationId: 5 });
    });
  });

  describe("getGuardrailActivityQuery", () => {
    it("counts masked and blocked rows of the last 30 days, zero for a quiet guardrail", async () => {
      answer(true, [{ guardrail_id: 4, masked: "212", blocked: "9" }]);
      const activity = await getGuardrailActivityQuery(5, [4, 6]);
      expect(activity?.get(4)).toEqual({ masked: 212, blocked: 9 });
      expect(activity?.get(6)).toEqual({ masked: 0, blocked: 0 });
      const [sql, opts] = query.mock.calls.find(([s]) =>
        String(s).includes("ai_gateway_guardrail_logs"),
      )!;
      expect(sql).toMatch(/action_taken = 'masked'/);
      expect(sql).toMatch(/action_taken = 'blocked'/);
      expect(sql).toMatch(/INTERVAL '30 days'/);
      expect(opts.replacements).toEqual({ organizationId: 5, guardrailIds: [4, 6] });
    });

    it("is null when the logs table is absent", async () => {
      answer(false);
      expect(await getGuardrailActivityQuery(5, [4])).toBeNull();
    });

    it("reads nothing for no guardrails", async () => {
      expect(await getGuardrailActivityQuery(5, [])).toEqual(new Map());
      expect(query).not.toHaveBeenCalled();
    });
  });
});
