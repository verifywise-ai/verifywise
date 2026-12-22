/**
 * SIEM export run: cursors, start point, lock, budgets and the fixed error
 * messages of ai_gateway_siem_export_progress (real database).
 *
 * LOCAL ONLY, not in the CI integration allowlist: it needs the AI Gateway's
 * tables and functions (alembic head, a0025 or later), which CI's backend
 * database does not have. Run it against a scratch database:
 *
 *   cd AIGateway/src && DB_NAME=<scratch db> alembic upgrade head
 *   cd Servers && DB_NAME=<scratch db> NODE_ENV=test JWT_SECRET=... \
 *     npm run test:integration -- --runTestsByPath tests/integration/siemExport.integration.test.ts
 *
 * The export reads every organization in the database and this file resets the
 * deployment-wide start and progress tables; assertions only look at the
 * organizations it creates.
 */

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import {
  runSiemExport,
  SIEM_EXPORT_LOCK_NS,
} from "../../services/siemExport/runSiemExport.service";
import * as events from "../../services/siemExport/events";
import { NEVER_SENT_COLUMNS, SENT_COLUMNS } from "../../services/siemExport/events";
import type { SiemConfig } from "../../services/siemExport/config";
import type { SiemOutput } from "../../services/siemExport/outputs";
import type { SiemSource, SiemTable } from "../../services/siemExport/types";
import { createTestOrganization } from "./helpers";

jest.setTimeout(120000);

const SENTINEL = "pending".padEnd(64, "0");
const OTLP_MESSAGE = "Could not send to the OTLP collector";
const STDOUT_MESSAGE = "Could not send to the container log output";
const PENDING_MESSAGE = "Stopped at a ledger entry whose hash was not finished";

const orgs: number[] = [];
let orgA: number;
let orgB: number;

async function query<T = any>(sql: string, replacements: Record<string, unknown> = {}) {
  return (await sequelize.query(sql, { replacements, type: QueryTypes.SELECT })) as T[];
}

async function newOrg(label: string): Promise<number> {
  const id = await createTestOrganization(`SIEM export ${label} ${Date.now()}`);
  orgs.push(id);
  return id;
}

function config(over: Partial<SiemConfig> = {}): SiemConfig {
  return {
    enabled: true,
    stdout: true,
    otlpEndpoint: null,
    otlpHeaders: {},
    includePrompts: false,
    lagSeconds: 120,
    maxRowsPerSource: 2000,
    maxRowsPerRun: 20000,
    maxSecondsPerRun: 45,
    startFrom: "newest",
    ...over,
  };
}

/** A clock ten minutes ahead, so every row is past the lag. */
const later = () => new Date(Date.now() + 10 * 60_000);

type Captured = { lines: any[]; output: SiemOutput };

function capture(name: "stdout" | "otlp" = "stdout"): Captured {
  const lines: any[] = [];
  return {
    lines,
    output: {
      name,
      async send(batch) {
        for (const line of batch) lines.push(JSON.parse(line));
      },
      async shutdown() {},
    },
  };
}

function failing(name: "stdout" | "otlp", error: Error): SiemOutput {
  return {
    name,
    send: () => Promise.reject(error),
    async shutdown() {},
  };
}

const of = (lines: any[], org: number, type?: SiemSource) =>
  lines.filter((l) => l.organization_id === org && (!type || l.event_type === type));

async function insertSpend(org: number, age = "1 hour"): Promise<number> {
  const [row] = await query<{ id: string }>(
    `INSERT INTO ai_gateway_spend_logs (organization_id, model, provider, response_text, created_at)
     VALUES (:org, 'gpt-x', 'openai', 'secret answer', now() - (:age)::interval) RETURNING id`,
    { org, age },
  );
  return Number(row.id);
}

async function insertGuardrail(org: number, age = "1 hour"): Promise<number> {
  const [row] = await query<{ id: string }>(
    `INSERT INTO ai_gateway_guardrail_logs
       (organization_id, guardrail_type, action_taken, matched_text, created_at)
     VALUES (:org, 'pii', 'blocked', 'caught text', now() - (:age)::interval) RETURNING id`,
    { org, age },
  );
  return Number(row.id);
}

async function insertAgentAction(org: number, age = "2 hours"): Promise<number> {
  const [row] = await query<{ id: string }>(
    `INSERT INTO ai_gateway_mcp_audit_logs
       (organization_id, tool_name, result_status, result_response, created_at)
     VALUES (:org, 'read_file', 'success', '{"text": "tool output"}', now() - (:age)::interval) RETURNING id`,
    { org, age },
  );
  return Number(row.id);
}

async function sealAgentActions(org: number): Promise<number> {
  const [row] = await query<{ n: number }>(
    `SELECT ai_gateway_seal_logs(:org, 'agent_control', interval '1 hour', 1000) AS n`,
    { org },
  );
  return Number(row.n);
}

async function appendLedger(org: number, description: string): Promise<number> {
  await appendToAuditLedger({
    organizationId: org,
    entryType: "event_log",
    userId: null,
    eventType: "Create",
    description,
  });
  const [row] = await query<{ id: string }>(
    `SELECT max(id) AS id FROM audit_ledger WHERE organization_id = :org`,
    { org },
  );
  return Number(row.id);
}

async function progress(org: number, source: SiemSource) {
  const rows = await query(
    `SELECT exported_through, rows_missing, last_success_at, last_attempt_at, last_error
       FROM ai_gateway_siem_export_progress WHERE organization_id = :org AND source = :source`,
    { org, source },
  );
  return rows[0] as
    | {
        exported_through: string;
        rows_missing: string;
        last_success_at: Date | null;
        last_attempt_at: Date | null;
        last_error: string | null;
      }
    | undefined;
}

async function resetExportState() {
  await sequelize.query(`DELETE FROM ai_gateway_siem_export_progress`);
  await sequelize.query(`DELETE FROM ai_gateway_siem_export_start`);
}

beforeAll(async () => {
  await resetExportState();
  orgA = await newOrg("A");
  orgB = await newOrg("B");
});

afterAll(async () => {
  try {
    // Gateway log rows reference the organization without a cascade.
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(
        `SELECT set_config('verifywise.gateway_log_delete', 'test_cleanup', true)`,
        { transaction },
      );
      for (const table of [
        "ai_gateway_spend_logs",
        "ai_gateway_guardrail_logs",
        "ai_gateway_mcp_audit_logs",
      ]) {
        await sequelize.query(`DELETE FROM ${table} WHERE organization_id IN (:ids)`, {
          replacements: { ids: orgs },
          transaction,
        });
      }
      await sequelize.query(`DELETE FROM organizations WHERE id IN (:ids)`, {
        replacements: { ids: orgs },
        transaction,
      });
    });
  } catch {
    // Scratch database: leftovers are harmless.
  }
  await sequelize.close();
});

describe("runSiemExport", () => {
  it("allowlists cover every column", async () => {
    const tables: SiemTable[] = [
      "audit_ledger",
      "ai_gateway_spend_logs",
      "ai_gateway_guardrail_logs",
      "ai_gateway_mcp_audit_logs",
    ];
    for (const table of tables) {
      const rows = await query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = :table`,
        { table },
      );
      const actual = rows.map((r) => r.column_name).sort();
      const decided = [
        ...SENT_COLUMNS[table],
        ...NEVER_SENT_COLUMNS[table],
        ...(table === "ai_gateway_spend_logs" ? ["request_messages"] : []),
      ].sort();
      expect({ table, columns: actual }).toEqual({ table, columns: decided });
    }
  });

  it("skips a run while another holds the lock", async () => {
    const held = await sequelize.transaction();
    try {
      await sequelize.query(`SELECT pg_advisory_xact_lock(:ns, 0)`, {
        replacements: { ns: SIEM_EXPORT_LOCK_NS },
        transaction: held,
      });
      const { lines, output } = capture();
      const result = await runSiemExport(config(), [output], "test", later);
      expect(result.skipped).toBe(true);
      expect(lines).toHaveLength(0);
    } finally {
      await held.rollback();
    }
    const [start] = await query<{ n: string }>(
      `SELECT count(*) AS n FROM ai_gateway_siem_export_start`,
    );
    expect(Number(start.n)).toBe(0);
  });

  it("starts at the newest rows by default and at 0 with beginning", async () => {
    const spendId = await insertSpend(orgA);
    const ledgerId = await appendLedger(orgA, "before the start");

    const first = capture();
    const newest = await runSiemExport(config(), [first.output], "test", later);
    expect(newest.skipped).toBe(false);
    expect(of(first.lines, orgA)).toHaveLength(0);
    const starts = await query<{ source: string; start_id: string }>(
      `SELECT source, start_id FROM ai_gateway_siem_export_start ORDER BY source`,
    );
    const start = Object.fromEntries(starts.map((s) => [s.source, Number(s.start_id)]));
    expect(Object.keys(start).sort()).toEqual([
      "agent_action",
      "agent_action_final",
      "audit_ledger",
      "gateway_call",
      "guardrail_decision",
    ]);
    expect(start.gateway_call).toBeGreaterThanOrEqual(spendId);
    expect(start.audit_ledger).toBeGreaterThanOrEqual(ledgerId);

    await resetExportState();
    const second = capture();
    await runSiemExport(config({ startFrom: "beginning" }), [second.output], "test", later);
    const zero = await query<{ start_id: string }>(
      `SELECT start_id FROM ai_gateway_siem_export_start`,
    );
    expect(zero.map((s) => Number(s.start_id))).toEqual([0, 0, 0, 0, 0]);
    expect(of(second.lines, orgA, "gateway_call").map((l) => l.source_id)).toEqual([spendId]);
    expect(of(second.lines, orgA, "audit_ledger").map((l) => l.source_id)).toEqual([ledgerId]);
  });

  it("sends new rows of every source once", async () => {
    const seeded: Record<number, Record<string, number>> = {};
    for (const org of [orgA, orgB]) {
      const agentId = await insertAgentAction(org);
      expect(await sealAgentActions(org)).toBe(1);
      seeded[org] = {
        audit_ledger: await appendLedger(org, `entry of ${org}`),
        gateway_call: await insertSpend(org),
        guardrail_decision: await insertGuardrail(org),
        agent_action: agentId,
        agent_action_final: agentId,
      };
    }

    const first = capture();
    const second = capture();
    await runSiemExport(config(), [first.output], "test", later);
    await runSiemExport(config(), [second.output], "test", later);
    const all = [...first.lines, ...second.lines];

    for (const org of [orgA, orgB]) {
      for (const [source, id] of Object.entries(seeded[org])) {
        const events = of(all, org, source as SiemSource);
        expect({ org, source, ids: events.map((e) => e.source_id) }).toEqual({
          org,
          source,
          ids: [id],
        });
        const row = await progress(org, source as SiemSource);
        const expected = source === "agent_action_final" ? 1 : id;
        expect({ source, through: Number(row?.exported_through) }).toEqual({
          source,
          through: expected,
        });
        expect(row?.last_error).toBeNull();
        expect(row?.last_success_at).not.toBeNull();
      }
    }
    expect(of(second.lines, orgA)).toHaveLength(0);
    expect(of(second.lines, orgB)).toHaveLength(0);
    // Never-sent columns stay out.
    const spend = of(all, orgA, "gateway_call")[0];
    expect(spend.response_text).toBeUndefined();
    expect(spend.prompt_included).toBe(false);
    expect(of(all, orgA, "guardrail_decision")[0].matched_text).toBeUndefined();
    expect(of(all, orgA, "agent_action")[0].result_response).toBeUndefined();
  });

  it("waits for the lag", async () => {
    const old = await insertSpend(orgA, "3 minutes");
    const recent = await insertSpend(orgA, "30 seconds");

    const first = capture();
    await runSiemExport(config(), [first.output], "test");
    expect(of(first.lines, orgA, "gateway_call").map((l) => l.source_id)).toEqual([old]);

    const second = capture();
    await runSiemExport(config(), [second.output], "test", () => new Date(Date.now() + 120_000));
    expect(of(second.lines, orgA, "gateway_call").map((l) => l.source_id)).toEqual([recent]);
  });

  it("holds back rows behind a transaction that is still open", async () => {
    const org = await newOrg("xmin");
    const open = await sequelize.transaction();
    let early: number;
    try {
      const [row] = await sequelize.query(
        `INSERT INTO ai_gateway_spend_logs (organization_id, model, provider, created_at)
         VALUES (:org, 'gpt-x', 'openai', now() - interval '1 hour') RETURNING id`,
        { replacements: { org }, type: QueryTypes.SELECT, transaction: open },
      );
      early = Number((row as { id: string }).id);
      // Commits first with the higher id, like an async writer on another replica.
      const late = await insertSpend(org);
      expect(late).toBeGreaterThan(early);

      const held = capture();
      await runSiemExport(config(), [held.output], "test", later);
      expect(of(held.lines, org, "gateway_call")).toEqual([]);
      expect(Number((await progress(org, "gateway_call"))?.exported_through)).toBeLessThan(early);
    } catch (err) {
      await open.rollback();
      throw err;
    }
    await open.commit();

    const { lines, output } = capture();
    await runSiemExport(config(), [output], "test", later);
    const sent = of(lines, org, "gateway_call").map((l) => l.source_id);
    expect(sent[0]).toBe(early);
    expect(sent).toHaveLength(2);
  });

  it("pins a new organization's start without a success time", async () => {
    const org = await newOrg("pin");
    await runSiemExport(config(), [capture().output], "test", later);
    const row = await progress(org, "gateway_call");
    expect(row).toBeDefined();
    expect(row?.last_success_at).toBeNull();
    expect(row?.last_attempt_at).not.toBeNull();

    const id = await insertSpend(org);
    const { lines, output } = capture();
    await runSiemExport(config(), [output], "test", later);
    expect(of(lines, org, "gateway_call").map((l) => l.source_id)).toEqual([id]);
    expect((await progress(org, "gateway_call"))?.last_success_at).not.toBeNull();
  });

  it("clears an old error once the source reads cleanly with nothing new", async () => {
    const org = await newOrg("clear");
    await runSiemExport(config(), [capture().output], "test", later);
    await sequelize.query(
      `UPDATE ai_gateway_siem_export_progress SET last_error = :error
        WHERE organization_id = :org AND source = 'guardrail_decision'`,
      { replacements: { org, error: "Could not read the guardrail_decision records" } },
    );
    await runSiemExport(config(), [capture().output], "test", later);
    expect((await progress(org, "guardrail_decision"))?.last_error).toBeNull();
  });

  it("keeps the cursor when the output fails", async () => {
    const before = Number((await progress(orgA, "gateway_call"))?.exported_through);
    const id = await insertSpend(orgA);

    const failed = await runSiemExport(
      config(),
      [failing("otlp", new Error("collector down"))],
      "test",
      later,
    );
    expect(failed.sent.gateway_call).toBe(0);
    expect(failed.errors).toBeGreaterThan(0);
    const stuck = await progress(orgA, "gateway_call");
    expect(Number(stuck?.exported_through)).toBe(before);
    expect(stuck?.last_error).toBe(OTLP_MESSAGE);

    const { lines, output } = capture();
    await runSiemExport(config(), [output], "test", later);
    expect(of(lines, orgA, "gateway_call").map((l) => l.source_id)).toEqual([id]);
    const recovered = await progress(orgA, "gateway_call");
    expect(Number(recovered?.exported_through)).toBe(id);
    expect(recovered?.last_error).toBeNull();
  });

  it("stores only a fixed message on failure", async () => {
    await insertSpend(orgB);
    await runSiemExport(
      config(),
      [failing("otlp", new Error("connect ECONNREFUSED 10.0.0.5:4318"))],
      "test",
      later,
    );
    const row = await progress(orgB, "gateway_call");
    expect(row?.last_error).toBe(OTLP_MESSAGE);
    expect(row?.last_error).not.toContain("10.0.0.5");

    await runSiemExport(
      config(),
      [failing("stdout", new Error("EPIPE write /dev/stdout"))],
      "test",
      later,
    );
    expect((await progress(orgB, "gateway_call"))?.last_error).toBe(STDOUT_MESSAGE);

    // Recover so later cases start from a clean cursor.
    await runSiemExport(config(), [capture().output], "test", later);
    expect((await progress(orgB, "gateway_call"))?.last_error).toBeNull();
  });

  it("counts a send that outlives the run's time budget as failed", async () => {
    const before = Number((await progress(orgB, "gateway_call"))?.exported_through);
    await insertSpend(orgB);
    const hung: SiemOutput = {
      name: "stdout",
      send: () => new Promise<void>(() => undefined),
      async shutdown() {},
    };
    const started = Date.now();
    const result = await runSiemExport(config({ maxSecondsPerRun: 1 }), [hung], "test", later);
    expect(Date.now() - started).toBeLessThan(5000);
    expect(result.errors).toBeGreaterThan(0);
    const row = await progress(orgB, "gateway_call");
    expect(Number(row?.exported_through)).toBe(before);
    expect(row?.last_error).toBe(STDOUT_MESSAGE);

    await runSiemExport(config(), [capture().output], "test", later);
    expect((await progress(orgB, "gateway_call"))?.last_error).toBeNull();
  });

  it("sends events of an organization created after the start", async () => {
    const orgC = await newOrg("C");
    const agentId = await insertAgentAction(orgC);
    expect(await sealAgentActions(orgC)).toBe(1);
    const ids = {
      audit_ledger: await appendLedger(orgC, "first entry of a new organization"),
      gateway_call: await insertSpend(orgC),
      guardrail_decision: await insertGuardrail(orgC),
      agent_action: agentId,
      agent_action_final: agentId,
    };

    const { lines, output } = capture();
    await runSiemExport(config(), [output], "test", later);
    for (const [source, id] of Object.entries(ids)) {
      expect({
        source,
        ids: of(lines, orgC, source as SiemSource).map((l) => l.source_id),
      }).toEqual({ source, ids: [id] });
    }
  });

  it("stops the ledger before a pending hash", async () => {
    const orgD = await newOrg("D");
    const done = await appendLedger(orgD, "finished entry");
    const [prev] = await query<{ entry_hash: string }>(
      `SELECT entry_hash FROM audit_ledger WHERE id = :id`,
      { id: done },
    );
    const inserted: number[] = [];
    for (const hash of [SENTINEL, "f".repeat(64)]) {
      const [row] = await query<{ id: string }>(
        `INSERT INTO audit_ledger
           (organization_id, entry_type, user_id, occurred_at, event_type, description, entry_hash, prev_hash)
         VALUES (:org, 'event_log', NULL, now() - interval '1 hour', 'Create', 'unfinished', :hash, :prev)
         RETURNING id`,
        { org: orgD, hash, prev: prev.entry_hash },
      );
      inserted.push(Number(row.id));
    }

    const { lines, output } = capture();
    const result = await runSiemExport(config(), [output], "test", later);
    expect(of(lines, orgD, "audit_ledger").map((l) => l.source_id)).toEqual([done]);
    expect(lines.some((l) => l.entry_hash === SENTINEL)).toBe(false);
    expect(result.errors).toBeGreaterThan(0);
    const row = await progress(orgD, "audit_ledger");
    expect(Number(row?.exported_through)).toBe(done);
    expect(row?.last_error).toBe(PENDING_MESSAGE);
  });

  it("sends agent_action_final per seal and counts missing rows", async () => {
    const orgE = await newOrg("E");
    const ids = [
      await insertAgentAction(orgE),
      await insertAgentAction(orgE),
      await insertAgentAction(orgE),
    ];
    expect(await sealAgentActions(orgE)).toBe(3);
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(
        `SELECT set_config('verifywise.gateway_log_delete', 'demo_data_removal', true)`,
        { transaction },
      );
      await sequelize.query(`DELETE FROM ai_gateway_mcp_audit_logs WHERE id = :id`, {
        replacements: { id: ids[1] },
        transaction,
      });
    });

    const { lines, output } = capture();
    await runSiemExport(config(), [output], "test", later);
    expect(of(lines, orgE, "agent_action_final").map((l) => l.source_id)).toEqual([ids[0], ids[2]]);
    const row = await progress(orgE, "agent_action_final");
    expect(Number(row?.exported_through)).toBe(1);
    expect(Number(row?.rows_missing)).toBe(1);
  });

  it("respects maxRowsPerRun", async () => {
    const orgF = await newOrg("F");
    const ids: number[] = [];
    for (let i = 0; i < 10; i++) ids.push(await insertSpend(orgF));

    const first = capture();
    const capped = await runSiemExport(config({ maxRowsPerRun: 3 }), [first.output], "test", later);
    expect(first.lines).toHaveLength(3);
    expect(capped.sent.gateway_call).toBe(3);
    expect(of(first.lines, orgF, "gateway_call").map((l) => l.source_id)).toEqual(ids.slice(0, 3));

    const rest = capture();
    await runSiemExport(config(), [rest.output], "test", later);
    expect(of(rest.lines, orgF, "gateway_call").map((l) => l.source_id)).toEqual(ids.slice(3));
  });

  it("marks every organization with rows waiting once an output fails", async () => {
    const waiting = [await newOrg("G"), await newOrg("H"), await newOrg("I")];
    const spendIds: number[] = [];
    for (const org of waiting) spendIds.push(await insertSpend(org));
    const guardrailId = await insertGuardrail(waiting[1]);

    let calls = 0;
    const down: SiemOutput = {
      name: "otlp",
      send: () => {
        calls += 1;
        return Promise.reject(new Error("connect ECONNREFUSED 10.0.0.5:4318"));
      },
      async shutdown() {},
    };
    const result = await runSiemExport(config(), [down], "test", later);
    // Nothing more is sent in the run once the output failed.
    expect(calls).toBe(1);
    expect(result.errors).toBeGreaterThan(0);
    for (const [i, org] of waiting.entries()) {
      const row = await progress(org, "gateway_call");
      expect({ org, error: row?.last_error }).toEqual({ org, error: OTLP_MESSAGE });
      expect(Number(row?.exported_through)).toBeLessThan(spendIds[i]);
    }
    const guardrail = await progress(waiting[1], "guardrail_decision");
    expect(guardrail?.last_error).toBe(OTLP_MESSAGE);
    expect(Number(guardrail?.exported_through)).toBeLessThan(guardrailId);
    // Organizations with nothing waiting are left alone.
    expect((await progress(waiting[0], "guardrail_decision"))?.last_error ?? null).toBeNull();

    const { lines, output } = capture();
    await runSiemExport(config(), [output], "test", later);
    for (const [i, org] of waiting.entries()) {
      expect(of(lines, org, "gateway_call").map((l) => l.source_id)).toEqual([spendIds[i]]);
      expect((await progress(org, "gateway_call"))?.last_error).toBeNull();
    }
  });

  it("marks every waiting organization when the output hangs past the budget", async () => {
    const waiting = [await newOrg("L"), await newOrg("M"), await newOrg("N")];
    const spendIds: number[] = [];
    for (const org of waiting) spendIds.push(await insertSpend(org));
    const hung: SiemOutput = {
      name: "stdout",
      send: () => new Promise<void>(() => undefined),
      async shutdown() {},
    };
    await runSiemExport(config({ maxSecondsPerRun: 1 }), [hung], "test", later);
    for (const [i, org] of waiting.entries()) {
      const row = await progress(org, "gateway_call");
      expect({ org, error: row?.last_error }).toEqual({ org, error: STDOUT_MESSAGE });
      expect(Number(row?.exported_through)).toBeLessThan(spendIds[i]);
    }
    await runSiemExport(config(), [capture().output], "test", later);
    for (const org of waiting) {
      expect((await progress(org, "gateway_call"))?.last_error).toBeNull();
    }
  });

  it("records a fixed message for one organization whose rows cannot be built", async () => {
    const broken = await newOrg("J");
    const fine = await newOrg("K");
    const brokenId = await insertSpend(broken);
    const fineId = await insertSpend(fine);

    const original = events.buildEvent;
    const spy = jest.spyOn(events, "buildEvent").mockImplementation((source, row, opts) => {
      if (Number(row.organization_id) === broken) throw new Error("bad row 10.0.0.5");
      return original(source, row, opts);
    });
    try {
      const { lines, output } = capture();
      const result = await runSiemExport(config(), [output], "test", later);
      expect(result.errors).toBeGreaterThan(0);
      expect(of(lines, fine, "gateway_call").map((l) => l.source_id)).toEqual([fineId]);
      expect(of(lines, broken)).toHaveLength(0);
      const row = await progress(broken, "gateway_call");
      expect(row?.last_error).toBe("Could not read the gateway_call records");
      expect(Number(row?.exported_through)).toBeLessThan(brokenId);
    } finally {
      spy.mockRestore();
    }

    const { lines, output } = capture();
    await runSiemExport(config(), [output], "test", later);
    expect(of(lines, broken, "gateway_call").map((l) => l.source_id)).toEqual([brokenId]);
    expect((await progress(broken, "gateway_call"))?.last_error).toBeNull();
  });
});
