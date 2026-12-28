/**
 * Delivery guarantees of one SIEM export run, with `sequelize` replaced by a
 * small in-memory model of the tables the run reads and writes. The same
 * paths run against PostgreSQL in tests/integration/siemExport.integration.test.ts
 * (local only); these run in CI.
 */

jest.mock("../../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { sequelize } from "../../../database/db";
import { readSiemConfig, SiemConfig } from "../config";
import type { SiemOutput } from "../outputs";
import { resetDeadlineCuts, runSiemExport, SEND_FLOOR_MS } from "../runSiemExport.service";
import { SiemSource } from "../types";

type Row = Record<string, unknown>;

interface Progress {
  exported_through: number;
  rows_missing: number;
  last_success_at: Date | null;
  last_attempt_at: Date | null;
  last_error: string | null;
}

const ORG = 1;
const NOW = new Date("2026-12-19T12:00:00Z");
const OLD = new Date(NOW.getTime() - 10 * 60 * 1000).toISOString();
const RECENT = new Date(NOW.getTime() - 10 * 1000).toISOString();
const PENDING = "pending".padEnd(64, "0");
const HASH = "a".repeat(64);

const TABLE_OF: Record<string, SiemSource> = {
  audit_ledger: "audit_ledger",
  ai_gateway_spend_logs: "gateway_call",
  ai_gateway_guardrail_logs: "guardrail_decision",
};

let db: {
  lockFree: boolean;
  starts: Partial<Record<SiemSource, number>>;
  progress: Map<string, Progress>;
  tables: Record<string, Row[]>;
  sql: string[];
  failReads: Set<string>;
  onRead?: () => void;
  marked: number;
};

const key = (org: number, source: string) => `${org}:${source}`;

function fakeQuery(sql: string, opts: { replacements?: Record<string, unknown> } = {}) {
  db.sql.push(sql);
  const r = opts.replacements ?? {};
  const s = sql.replace(/\s+/g, " ");

  if (s.includes("pg_try_advisory_xact_lock")) return [{ locked: db.lockFree }];
  if (s.includes("set_config(")) return [];
  if (s.startsWith("SELECT source, start_id FROM ai_gateway_siem_export_start")) {
    return Object.entries(db.starts).map(([source, start_id]) => ({ source, start_id }));
  }
  if (s.startsWith("INSERT INTO ai_gateway_siem_export_start")) {
    const source = r.source as SiemSource;
    if (db.starts[source] === undefined) db.starts[source] = Number(r.startId);
    return [[], 0];
  }
  if (s.startsWith("SELECT id FROM organizations")) return [{ id: ORG }];
  let m = /^SELECT max\(id\) AS id FROM (\w+)/.exec(s);
  if (m) {
    const rows = db.tables[m[1]] ?? [];
    return [{ id: rows.length ? Math.max(...rows.map((x) => Number(x.id))) : null }];
  }
  if (s.startsWith("SELECT max(seq) AS seq FROM ai_gateway_log_seals")) return [{ seq: null }];
  if (s.startsWith("SELECT seq, after_id")) return [];
  if (s.startsWith("SELECT o.id, p.exported_through")) {
    const p = db.progress.get(key(ORG, r.source as string));
    return [
      {
        id: ORG,
        exported_through: p ? String(p.exported_through) : null,
        last_error: p?.last_error ?? null,
      },
    ];
  }
  m =
    /^SELECT .* FROM (\w+) WHERE organization_id = :org AND id > :cursor ORDER BY id LIMIT :limit/.exec(
      s,
    );
  if (m) {
    const table = m[1];
    db.onRead?.();
    if (db.failReads.has(table)) throw new Error("connection reset");
    return (db.tables[table] ?? [])
      .filter((x) => x.organization_id === r.org && Number(x.id) > Number(r.cursor))
      .sort((a, b) => Number(a.id) - Number(b.id))
      .slice(0, Number(r.limit))
      .map((x) => ({ siem_settled: true, ...x }));
  }
  if (s.startsWith("INSERT INTO ai_gateway_siem_export_progress") && s.includes("rows_missing,")) {
    const k = key(Number(r.org), r.source as string);
    const prev = db.progress.get(k);
    db.progress.set(k, {
      exported_through: Number(r.through),
      rows_missing: (prev?.rows_missing ?? 0) + Number(r.missing),
      last_success_at: r.success ? (r.at as Date) : (prev?.last_success_at ?? null),
      last_attempt_at: r.at as Date,
      last_error: (r.error as string | null) ?? null,
    });
    return [[], 1];
  }
  if (s.includes("RETURNING organization_id") || s.includes("SELECT EXISTS")) {
    db.marked += 1;
    return s.includes("SELECT EXISTS") ? [{ found: false }] : [[], 0];
  }
  if (s.startsWith("INSERT INTO ai_gateway_siem_export_progress")) {
    const k = key(Number(r.org), r.source as string);
    const prev = db.progress.get(k);
    db.progress.set(k, {
      exported_through: prev ? prev.exported_through : Number(r.cursor),
      rows_missing: prev?.rows_missing ?? 0,
      last_success_at: prev?.last_success_at ?? null,
      last_attempt_at: r.at as Date,
      last_error: r.error as string,
    });
    return [[], 1];
  }
  if (s.startsWith("UPDATE ai_gateway_siem_export_progress")) {
    const p = db.progress.get(key(Number(r.org), r.source as string));
    if (p) {
      p.last_attempt_at = r.at as Date;
      p.last_error = s.includes("last_error = NULL") ? null : (r.error as string);
    }
    return [[], p ? 1 : 0];
  }
  if (s.startsWith("SELECT o.id, coalesce(p.exported_through")) return [];
  throw new Error(`unexpected SQL: ${s.slice(0, 80)}`);
}

const query = sequelize.query as unknown as jest.Mock;
const transaction = sequelize.transaction as unknown as jest.Mock;

function output(send: (lines: string[]) => Promise<void> = async () => undefined) {
  const sent: string[][] = [];
  const out: SiemOutput = {
    name: "otlp",
    send: jest.fn(async (lines: string[]) => {
      sent.push(lines);
      await send(lines);
    }),
    shutdown: async () => undefined,
  };
  return { out, sent };
}

const config = (over: Partial<SiemConfig> = {}): SiemConfig => ({
  ...readSiemConfig({ SIEM_EXPORT_ENABLED: "true" }),
  ...over,
});

const run = (outputs: SiemOutput[], over: Partial<SiemConfig> = {}) =>
  runSiemExport(config(over), outputs, "test", () => NOW);

const spend = (id: number, created_at = OLD, extra: Row = {}): Row => ({
  id,
  organization_id: ORG,
  created_at,
  model: "m",
  provider: "p",
  ...extra,
});

const ledger = (id: number, entry_hash = HASH): Row => ({
  id,
  organization_id: ORG,
  occurred_at: OLD,
  entry_type: "event",
  entry_hash,
  prev_hash: HASH,
});

function progressAt(source: SiemSource, exported_through: number, over: Partial<Progress> = {}) {
  db.progress.set(key(ORG, source), {
    exported_through,
    rows_missing: 0,
    last_success_at: new Date("2026-12-18T00:00:00Z"),
    last_attempt_at: new Date("2026-12-18T00:00:00Z"),
    last_error: null,
    ...over,
  });
}

const ids = (lines: string[]) => lines.map((l) => JSON.parse(l).source_id as number);

beforeEach(() => {
  resetDeadlineCuts();
  db = {
    lockFree: true,
    starts: {
      audit_ledger: 0,
      gateway_call: 0,
      guardrail_decision: 0,
      agent_action: 0,
      agent_action_final: 0,
    },
    progress: new Map(),
    tables: {},
    sql: [],
    failReads: new Set(),
    marked: 0,
  };
  query.mockReset().mockImplementation(async (sql: string, opts) => fakeQuery(sql, opts));
  transaction.mockReset().mockImplementation(async (...args: unknown[]) => {
    const cb = args.find((a) => typeof a === "function") as
      ((t: unknown) => Promise<unknown>) | undefined;
    const tx = { rollback: jest.fn(async () => undefined) };
    return cb ? cb(tx) : tx;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

test("does nothing while another run holds the lock", async () => {
  db.lockFree = false;
  const { out } = output();
  const result = await run([out]);
  expect(result).toEqual(expect.objectContaining({ skipped: true, errors: 0 }));
  expect(out.send).not.toHaveBeenCalled();
  expect(db.sql).toHaveLength(1);
});

test("sends settled rows and moves the cursor past them", async () => {
  progressAt("gateway_call", 10);
  db.tables.ai_gateway_spend_logs = [spend(11), spend(12)];
  const { out, sent } = output();
  const result = await run([out]);
  expect(result.sent.gateway_call).toBe(2);
  expect(ids(sent[0])).toEqual([11, 12]);
  const p = db.progress.get(key(ORG, "gateway_call"))!;
  expect(p.exported_through).toBe(12);
  expect(p.last_success_at).toEqual(NOW);
  expect(p.last_error).toBeNull();
});

test("keeps the cursor when the output fails", async () => {
  progressAt("gateway_call", 10);
  db.tables.ai_gateway_spend_logs = [spend(11), spend(12)];
  const { out } = output(async () => {
    throw new Error("collector down");
  });
  const result = await run([out]);
  expect(result.errors).toBe(1);
  expect(result.sent.gateway_call).toBe(0);
  const p = db.progress.get(key(ORG, "gateway_call"))!;
  expect(p.exported_through).toBe(10);
  expect(p.last_error).toBe("Could not send to the OTLP collector");
  expect(p.last_success_at).toEqual(new Date("2026-12-18T00:00:00Z"));
  // Every source gets its waiting organizations marked.
  expect(db.marked).toBeGreaterThan(0);
});

test("stops at the first row still inside the lag", async () => {
  progressAt("gateway_call", 10);
  db.tables.ai_gateway_spend_logs = [spend(11), spend(12, RECENT), spend(13)];
  const { out, sent } = output();
  await run([out]);
  expect(ids(sent[0])).toEqual([11]);
  expect(db.progress.get(key(ORG, "gateway_call"))!.exported_through).toBe(11);
});

test("stops at the first row whose transaction is not settled", async () => {
  progressAt("guardrail_decision", 10);
  db.tables.ai_gateway_guardrail_logs = [
    { id: 11, organization_id: ORG, created_at: OLD, siem_settled: true },
    { id: 12, organization_id: ORG, created_at: OLD, siem_settled: false },
    { id: 13, organization_id: ORG, created_at: OLD, siem_settled: true },
  ];
  const { out, sent } = output();
  await run([out]);
  expect(ids(sent[0])).toEqual([11]);
  expect(db.progress.get(key(ORG, "guardrail_decision"))!.exported_through).toBe(11);
});

test("every row read carries the transaction visibility guard", async () => {
  await run([output().out]);
  const reads = db.sql.filter((s) => /WHERE organization_id = :org AND id > :cursor/.test(s));
  const tables = reads.map((s) => /FROM (\w+)/.exec(s.replace(/\s+/g, " "))![1]);
  expect(new Set(tables)).toEqual(new Set([...Object.keys(TABLE_OF), "ai_gateway_mcp_audit_logs"]));
  for (const s of reads) {
    expect(s).toContain("age(xmin) >");
    expect(s).toContain("pg_snapshot_xmin(pg_current_snapshot())");
  }
});

test("stops before a pending ledger hash and records the fixed message", async () => {
  progressAt("audit_ledger", 10);
  db.tables.audit_ledger = [ledger(11), ledger(12, PENDING), ledger(13)];
  const { out, sent } = output();
  const result = await run([out]);
  expect(ids(sent[0])).toEqual([11]);
  expect(result.errors).toBe(1);
  const p = db.progress.get(key(ORG, "audit_ledger"))!;
  expect(p.exported_through).toBe(11);
  expect(p.last_error).toBe("Stopped at a ledger entry whose hash was not finished");
  expect(p.last_success_at).toEqual(NOW);
});

test("a pending hash with nothing before it is not a success", async () => {
  progressAt("audit_ledger", 10);
  db.tables.audit_ledger = [ledger(11, PENDING)];
  const { out } = output();
  await run([out]);
  const p = db.progress.get(key(ORG, "audit_ledger"))!;
  expect(p.exported_through).toBe(10);
  expect(p.last_success_at).toEqual(new Date("2026-12-18T00:00:00Z"));
  expect(out.send).not.toHaveBeenCalled();
});

test("pins a new organization's start without recording a success", async () => {
  db.starts.gateway_call = 50;
  db.tables.ai_gateway_spend_logs = [spend(40)];
  const { out } = output();
  await run([out]);
  expect(out.send).not.toHaveBeenCalled();
  const p = db.progress.get(key(ORG, "gateway_call"))!;
  expect(p.exported_through).toBe(50);
  expect(p.last_success_at).toBeNull();
  expect(p.last_attempt_at).toEqual(NOW);
});

test("a new organization's first events are sent and recorded as a success", async () => {
  db.starts.gateway_call = 50;
  db.tables.ai_gateway_spend_logs = [spend(51)];
  const { out, sent } = output();
  await run([out]);
  expect(ids(sent[0])).toEqual([51]);
  const p = db.progress.get(key(ORG, "gateway_call"))!;
  expect(p.exported_through).toBe(51);
  expect(p.last_success_at).toEqual(NOW);
});

test("records the start once, from the newest row", async () => {
  db.starts = {};
  db.tables.ai_gateway_spend_logs = [spend(7), spend(9)];
  await run([output().out]);
  expect(db.starts.gateway_call).toBe(9);
  expect(db.starts.audit_ledger).toBe(0);
});

test("ends the run before a send with too little time left, without a failure", async () => {
  progressAt("gateway_call", 10);
  db.tables.ai_gateway_spend_logs = [spend(11)];
  let clock = 1_000_000;
  jest.spyOn(Date, "now").mockImplementation(() => clock);
  // Reading takes most of the run: less than the floor is left for the send.
  db.onRead = () => {
    clock += 45_000 - SEND_FLOOR_MS + 1;
    db.onRead = undefined;
  };
  const { out } = output();
  const result = await run([out], { maxSecondsPerRun: 45 });
  expect(out.send).not.toHaveBeenCalled();
  expect(result.errors).toBe(0);
  expect(db.marked).toBe(0);
  const p = db.progress.get(key(ORG, "gateway_call"))!;
  expect(p.exported_through).toBe(10);
  expect(p.last_error).toBeNull();
  expect(p.last_attempt_at).toEqual(new Date("2026-12-18T00:00:00Z"));
});

/** Takes the audit_ledger batch, then never finishes a later send. */
const slowAfterFirst = () => {
  let sends = 0;
  return output(() => (sends++ === 0 ? Promise.resolve() : new Promise<void>(() => undefined)));
};

test("a run's first send still working at the deadline is an output failure for everyone", async () => {
  progressAt("gateway_call", 10);
  db.tables.ai_gateway_spend_logs = [spend(11)];
  const { out } = output(() => new Promise<void>(() => undefined));
  const result = await run([out], { maxSecondsPerRun: 1 });
  expect(result.errors).toBe(1);
  expect(db.marked).toBeGreaterThan(0);
  const p = db.progress.get(key(ORG, "gateway_call"))!;
  expect(p.exported_through).toBe(10);
  expect(p.last_error).toBe("Could not send to the OTLP collector");
});

test("a later send cut at the deadline is silent once, then fails that target only", async () => {
  progressAt("audit_ledger", 10);
  progressAt("gateway_call", 10);
  db.tables.audit_ledger = [ledger(11)];
  db.tables.ai_gateway_spend_logs = [spend(11)];
  const first = await run([slowAfterFirst().out], { maxSecondsPerRun: 1 });
  expect(first.sent.audit_ledger).toBe(1);
  expect(first.errors).toBe(0);
  expect(db.progress.get(key(ORG, "gateway_call"))!.last_error).toBeNull();

  db.tables.audit_ledger = [ledger(12)];
  const second = await run([slowAfterFirst().out], { maxSecondsPerRun: 1 });
  expect(second.sent.audit_ledger).toBe(1);
  expect(second.errors).toBe(1);
  expect(db.marked).toBe(0);
  const p = db.progress.get(key(ORG, "gateway_call"))!;
  expect(p.exported_through).toBe(10);
  expect(p.last_error).toBe("Could not send to the OTLP collector");
});

test("sends when exactly the floor is left", async () => {
  progressAt("gateway_call", 10);
  db.tables.ai_gateway_spend_logs = [spend(11)];
  let clock = 1_000_000;
  jest.spyOn(Date, "now").mockImplementation(() => clock);
  db.onRead = () => {
    clock += 45_000 - SEND_FLOOR_MS;
    db.onRead = undefined;
  };
  const { out } = output();
  await run([out], { maxSecondsPerRun: 45 });
  expect(out.send).toHaveBeenCalledTimes(1);
});

test("clears an earlier error once the source reads cleanly with nothing new", async () => {
  progressAt("guardrail_decision", 10, {
    last_error: "Could not read the guardrail_decision records",
  });
  const result = await run([output().out]);
  expect(result.errors).toBe(0);
  const p = db.progress.get(key(ORG, "guardrail_decision"))!;
  expect(p.last_error).toBeNull();
  expect(p.exported_through).toBe(10);
  expect(p.last_attempt_at).toEqual(NOW);
});

test("an idle source without an error is not written", async () => {
  progressAt("guardrail_decision", 10);
  await run([output().out]);
  expect(db.progress.get(key(ORG, "guardrail_decision"))!.last_attempt_at).toEqual(
    new Date("2026-12-18T00:00:00Z"),
  );
  expect(db.sql.some((s) => s.includes("last_error = NULL"))).toBe(false);
});

test("a read error records the fixed message and keeps the cursor", async () => {
  progressAt("gateway_call", 10);
  db.tables.ai_gateway_spend_logs = [spend(11)];
  db.failReads.add("ai_gateway_spend_logs");
  const { out } = output();
  const result = await run([out]);
  expect(result.errors).toBe(1);
  expect(out.send).not.toHaveBeenCalled();
  const p = db.progress.get(key(ORG, "gateway_call"))!;
  expect(p.exported_through).toBe(10);
  expect(p.last_error).toBe("Could not read the gateway_call records");
  expect(p.last_error).not.toContain("connection reset");
});
