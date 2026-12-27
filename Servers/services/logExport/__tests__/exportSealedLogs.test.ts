/**
 * The locked copy's export against a mocked database: which seals and ledger
 * entries a run takes under its limits, and the range it gives each
 * organization.
 */
import { mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

jest.mock("../../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));

import { sequelize } from "../../../database/db";
import { exportSealedLogs } from "../exportSealedLogs.service";
import { ledgerCheckpointObjectName, ledgerEntriesObjectName } from "../format";
import { parseRunLimit } from "../../../scripts/exportSealedLogs";

const query = sequelize.query as unknown as jest.Mock;
const transaction = sequelize.transaction as unknown as jest.Mock;

interface Org {
  stored: number;
  seqs: number[];
}

/** Spend seals per organization; other log types and the ledger are empty. */
function mockDatabase(spend: Record<number, Org>) {
  transaction.mockImplementation((opts: unknown, fn?: (t: unknown) => unknown) =>
    (fn ?? (opts as (t: unknown) => unknown))({}),
  );
  query.mockImplementation(async (sql: string, options: { replacements: any }) => {
    const r = options.replacements;
    if (sql.includes("WITH s AS")) {
      if (r.logType !== "spend") return [];
      return Object.entries(spend).map(([org, o]) => ({
        organization_id: Number(org),
        stored: o.stored,
        latest: o.seqs.length ? Math.max(...o.seqs) : 0,
      }));
    }
    if (sql.includes("FROM ai_gateway_log_seals") && sql.includes("seq > :stored")) {
      return spend[r.org].seqs
        .filter((seq) => seq > r.stored)
        .slice(0, r.limit)
        .map((seq) => ({
          seq,
          after_id: seq * 10 - 10,
          through_id: seq * 10,
          row_count: 0,
          first_epoch: "1765000000",
          last_epoch: "1765000000",
          batch_hash: "b".repeat(64),
          prev_seal_hash: "p".repeat(64),
          seal_hash: "s".repeat(64),
          hash_version: 1,
        }));
    }
    if (sql.includes("AS pruned_through_id")) return [{ n: 0, pruned_through_id: 0 }];
    if (sql.includes("UNION ALL")) return [];
    if (sql.includes("FROM organizations o")) return [];
    throw new Error(`unexpected query: ${sql.slice(0, 80)}`);
  });
}

let dir: string;
beforeEach(() => {
  jest.clearAllMocks();
  dir = mkdtempSync(join(tmpdir(), "vw-export-unit-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (maxSeals: number) =>
  exportSealedLogs({ outDir: dir, maxSeals, now: new Date("2026-12-19T02:30:00Z") });

const sealFiles = (m: { files: { path: string }[] }, org: number) =>
  m.files.map((f) => f.path).filter((p) => p.startsWith(`gateway/spend/org-${org}/`));

describe("exportSealedLogs (gateway)", () => {
  it("stops at a gap in seq and gives a range only up to it", async () => {
    mockDatabase({ 1: { stored: 0, seqs: [1, 2, 4, 5] } });
    const m = await run(100);
    expect(m.ranges).toEqual([
      { organizationId: 1, logType: "spend", from: 1, through: 2, rowsPruned: 0 },
    ]);
    expect(sealFiles(m, 1)).toEqual([
      "gateway/spend/org-1/seal-0000000001.jsonl",
      "gateway/spend/org-1/seal-0000000002.jsonl",
    ]);
  });

  it("gives an empty range when the first seal after the stored value is missing", async () => {
    mockDatabase({ 1: { stored: 3, seqs: [5, 6] } });
    const m = await run(100);
    expect(m.ranges).toEqual([
      { organizationId: 1, logType: "spend", from: 4, through: 3, rowsPruned: 0 },
    ]);
    expect(sealFiles(m, 1)).toEqual([]);
  });

  it("sets through to the last seal taken under the maxSeals cap", async () => {
    mockDatabase({
      1: { stored: 0, seqs: [1, 2, 3, 4, 5] },
      2: { stored: 2, seqs: [1, 2] },
      3: { stored: 0, seqs: [1, 2] },
    });
    const m = await run(2);
    expect(m.ranges).toEqual([
      { organizationId: 1, logType: "spend", from: 1, through: 2, rowsPruned: 0 },
      // Up to date: an empty range, so a good run clears an earlier failure.
      { organizationId: 2, logType: "spend", from: 3, through: 2, rowsPruned: 0 },
      // Still behind once the cap is used up: no range, not shown as copied.
    ]);
    expect(sealFiles(m, 1)).toHaveLength(2);
    expect(sealFiles(m, 3)).toEqual([]);
  });

  it("gives an empty range to an organization with a progress row but no seals", async () => {
    mockDatabase({ 7: { stored: 0, seqs: [] } });
    const m = await run(100);
    expect(m.ranges).toEqual([
      { organizationId: 7, logType: "spend", from: 1, through: 0, rowsPruned: 0 },
    ]);
    // No seals to read: only the targets query ran for spend.
    expect(query.mock.calls.some(([sql]) => sql.includes("seq > :stored"))).toBe(false);
  });
});

describe("exportSealedLogs (rows per query)", () => {
  /** One seal of `rowCount` rows of `logType`; answers the limits asked for. */
  async function exportRows(logType: string, rowCount: number) {
    transaction.mockImplementation((opts: unknown, fn?: (t: unknown) => unknown) =>
      (fn ?? (opts as (t: unknown) => unknown))({}),
    );
    const limits: number[] = [];
    query.mockImplementation(async (sql: string, options: { replacements: any }) => {
      const r = options.replacements;
      if (sql.includes("WITH s AS")) {
        return r.logType === logType ? [{ organization_id: 1, stored: 0, latest: 1 }] : [];
      }
      if (sql.includes("seq > :stored")) {
        return [{ seq: 1, after_id: 0, through_id: rowCount, row_count: rowCount }];
      }
      if (sql.includes("AS pruned_through_id")) return [{ n: rowCount, pruned_through_id: 0 }];
      if (sql.includes("UNION ALL")) {
        limits.push(r.limit);
        const left = Math.min(r.limit, rowCount - r.cursor);
        return Array.from({ length: left }, (_, i) => ({
          id: r.cursor + i + 1,
          row_hash: "h",
          text: "t",
        }));
      }
      if (sql.includes("FROM organizations o")) return [];
      throw new Error(`unexpected query: ${sql.slice(0, 80)}`);
    });
    await run(10);
    const [, ...rows] = readFileSync(
      join(dir, `gateway/${logType}/org-1/seal-0000000001.jsonl`),
      "utf8",
    )
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    return { limits, ids: rows.map((row) => row.id) };
  }

  it("reads raw prompts 20 at a time, as one can be 10 MB, and copies them all", async () => {
    const { limits, ids } = await exportRows("raw_prompt", 45);
    expect(limits).toEqual([20, 20, 20]);
    expect(ids).toEqual(Array.from({ length: 45 }, (_, i) => i + 1));
  });

  it("reads the other logs 500 at a time", async () => {
    const { limits, ids } = await exportRows("spend", 45);
    expect(limits).toEqual([500]);
    expect(ids).toHaveLength(45);
  });
});

interface LedgerOrg {
  stored: number | null;
  ids: number[];
  /** pruned_through_id of each retention checkpoint. */
  checkpoints?: number[];
}

/** Audit ledger entries per organization; the gateway has no seals. */
function mockLedger(orgs: Record<number, LedgerOrg>) {
  transaction.mockImplementation((opts: unknown, fn?: (t: unknown) => unknown) =>
    (fn ?? (opts as (t: unknown) => unknown))({}),
  );
  query.mockImplementation(async (sql: string, options: { replacements: any }) => {
    const r = options.replacements;
    if (sql.includes("WITH s AS")) return [];
    if (sql.includes("FROM organizations o")) {
      return Object.entries(orgs).map(([id, o]) => ({ id: Number(id), stored: o.stored }));
    }
    if (sql.includes("set_config")) return [{}];
    if (sql.includes("EXISTS")) return [{ found: orgs[r.org].ids.length > 0 }];
    if (sql.includes("FROM audit_ledger_retention_checkpoints")) {
      const list = [...(orgs[r.org].checkpoints ?? [])].sort((a, b) => a - b);
      return list.map((through, i) => ({
        id: i + 1,
        organization_id: r.org,
        pruned_through_id: through,
        anchor_hash: "a".repeat(64),
        cutoff: "2026-01-01T00:00:00.000Z",
        rows_deleted: 3,
        created_at: "2026-01-01T00:00:00.000Z",
        prev_through: i ? list[i - 1] : null,
      }));
    }
    if (sql.includes("FROM audit_ledger")) {
      return orgs[r.org].ids
        .filter((id) => id > r.cursor)
        .slice(0, r.limit)
        .map((id) => ({
          id,
          entry_type: "event",
          user_id: 1,
          occurred_at: new Date("2026-12-01T00:00:00Z"),
          event_type: "x",
          entity_type: "y",
          entity_id: id,
          action: "create",
          field_name: null,
          old_value: null,
          new_value: null,
          description: null,
          entry_hash: "e".repeat(64),
          prev_hash: "p".repeat(64),
        }));
    }
    throw new Error(`unexpected query: ${sql.slice(0, 80)}`);
  });
}

const runLedger = (maxLedgerEntries: number) =>
  exportSealedLogs({
    outDir: dir,
    maxSeals: 100,
    maxLedgerEntries,
    now: new Date("2026-12-19T02:30:00Z"),
  });

const ledgerFiles = (m: { files: { path: string }[] }, org: number) =>
  m.files.map((f) => f.path).filter((p) => p.startsWith(`ledger/org-${org}/`));

const range = (organizationId: number, from: number, through: number, rowsPruned = 0) => ({
  organizationId,
  logType: "audit_ledger",
  from,
  through,
  rowsPruned,
});

describe("exportSealedLogs (ledger limit)", () => {
  it("copies everything when the limit is not reached", async () => {
    mockLedger({ 1: { stored: null, ids: [1, 2, 3] }, 2: { stored: 0, ids: [4, 5] } });
    const m = await runLedger(5);
    expect(m.ranges).toEqual([range(1, 1, 3), range(2, 1, 5)]);
  });

  it("cuts an organization at the limit and gives the next one nothing", async () => {
    mockLedger({
      1: { stored: null, ids: [1, 2, 3, 4, 5] },
      2: { stored: 0, ids: [6, 7] },
      // Up to date: still an empty range, so a good run clears an earlier failure.
      3: { stored: 9, ids: [] },
    });
    const m = await runLedger(3);
    expect(m.ranges).toEqual([range(1, 1, 3), range(3, 10, 9)]);
    expect(ledgerFiles(m, 1)).toEqual([ledgerEntriesObjectName(1, 1, 3)]);
    expect(ledgerFiles(m, 2)).toEqual([]);
  });

  it("continues from where the previous cut range stopped", async () => {
    mockLedger({ 1: { stored: 3, ids: [1, 2, 3, 4, 5] }, 2: { stored: 0, ids: [6, 7] } });
    const m = await runLedger(3);
    expect(m.ranges).toEqual([range(1, 4, 5), range(2, 1, 6)]);
    expect(ledgerFiles(m, 2)).toEqual([ledgerEntriesObjectName(2, 6, 6)]);
  });

  it("does not export a checkpoint past the last entry a cut range wrote", async () => {
    mockLedger({ 1: { stored: 0, ids: [3, 4, 5, 6, 12], checkpoints: [2, 10] } });
    const m = await runLedger(2);
    // Through 4, not 10: the range never claims ids it did not write.
    expect(m.ranges).toEqual([range(1, 1, 4, 3)]);
    expect(ledgerFiles(m, 1)).toEqual([
      ledgerCheckpointObjectName(1, 2),
      ledgerEntriesObjectName(1, 3, 4),
    ]);
  });

  it("reaches a checkpoint past the last entry when the range is complete", async () => {
    mockLedger({ 1: { stored: 0, ids: [], checkpoints: [10] } });
    const m = await runLedger(1);
    expect(m.ranges).toEqual([range(1, 1, 10, 3)]);
  });

  it("is not cut when the limit ends exactly on the last entry", async () => {
    mockLedger({ 1: { stored: 0, ids: [1, 2], checkpoints: [] } });
    const m = await runLedger(2);
    expect(m.ranges).toEqual([range(1, 1, 2)]);
  });

  it("rejects a limit that is not a positive whole number", async () => {
    mockLedger({});
    await expect(runLedger(0)).rejects.toThrow("maxLedgerEntries");
  });
});

describe("parseRunLimit", () => {
  it("answers the default when unset or empty", () => {
    expect(parseRunLimit("X", undefined, 7)).toBe(7);
    expect(parseRunLimit("X", " ", 7)).toBe(7);
  });

  it("reads a positive whole number", () => {
    expect(parseRunLimit("X", "500", 7)).toBe(500);
  });

  it.each(["0", "-1", "1.5", "abc"])("rejects %p", (value) => {
    expect(() => parseRunLimit("LOG_EXPORT_MAX_LEDGER_ENTRIES", value, 7)).toThrow(
      "LOG_EXPORT_MAX_LEDGER_ENTRIES must be a positive whole number",
    );
  });
});
