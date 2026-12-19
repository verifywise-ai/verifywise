/**
 * Gateway part of the locked copy's export, against a mocked database: which
 * seals a run takes and the range it gives each organization.
 */
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

jest.mock("../../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));

import { sequelize } from "../../../database/db";
import { exportSealedLogs } from "../exportSealedLogs.service";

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
