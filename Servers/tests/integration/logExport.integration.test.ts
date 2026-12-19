/**
 * Locked log copy: export of sealed AI Gateway logs and the audit ledger, and
 * the record step that advances ai_gateway_log_exports (real database).
 *
 * LOCAL ONLY, not in the CI integration allowlist: it needs the AI Gateway's
 * tables and functions (alembic head, a0024 or later), which CI's backend
 * database does not have. Run it against a scratch database:
 *
 *   cd AIGateway/src && DB_NAME=<scratch db> alembic upgrade head
 *   cd Servers && DB_NAME=<scratch db> NODE_ENV=test JWT_SECRET=... \
 *     npm run test:integration -- --runTestsByPath tests/integration/logExport.integration.test.ts
 *
 * The export reads every organization in the database; assertions only look
 * at the two organizations this file creates.
 */

import { createHash } from "crypto";
import { mkdtempSync, readFileSync, existsSync, statSync, rmSync, cpSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { GENESIS_HASH, appendToAuditLedger, computeEntryHash } from "../../utils/auditLedger.utils";
import { exportSealedLogs } from "../../services/logExport/exportSealedLogs.service";
import { pruneAuditLedgerBatch } from "../../utils/auditLedgerRetention.utils";
import { recordLogExport } from "../../services/logExport/recordLogExport.service";
import { getLedgerCopyStatus } from "../../services/logExport/copyStatus.service";
import { manifestObjectName } from "../../services/logExport/format";
import type { Manifest } from "../../services/logExport/types";
import { createTestOrganization } from "./helpers";

jest.setTimeout(120000);

const SENTINEL = "pending".padEnd(64, "0");
const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

let orgA: number;
let orgB: number;
const dirs: string[] = [];
/** Organizations created by later cases, removed with A and B. */
const extraOrgs: number[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "vw-log-export-"));
  dirs.push(dir);
  return dir;
}

async function query<T = any>(sql: string, replacements: Record<string, unknown> = {}) {
  return (await sequelize.query(sql, { replacements, type: QueryTypes.SELECT })) as T[];
}

async function insertSpendRow(org: number, model: string, ageSql: string): Promise<number> {
  const [row] = await query<{ id: number }>(
    `INSERT INTO ai_gateway_spend_logs
       (organization_id, model, provider, prompt_tokens, metadata, response_text, created_at)
     VALUES (:org, :model, 'openai', 3, '{"route": "chat", "note": "naïve"}'::jsonb,
             'Réponse é', now() - (:age)::interval)
     RETURNING id`,
    { org, model, age: ageSql },
  );
  return Number(row.id);
}

async function seal(org: number): Promise<number> {
  const [row] = await query<{ n: number }>(
    `SELECT ai_gateway_seal_logs(:org, 'spend', interval '1 hour', 1000) AS n`,
    { org },
  );
  return Number(row.n);
}

async function insertLedgerRow(
  org: number,
  ageSql: string,
  description: string,
  prevHash: string,
): Promise<{ id: number; hash: string }> {
  const [rows] = (await sequelize.query(
    `INSERT INTO audit_ledger
         (organization_id, entry_type, user_id, occurred_at, event_type, description, entry_hash, prev_hash)
       VALUES (:org, 'event_log', NULL, now() - (:age)::interval, 'Create', :description, :sentinel, :prevHash)
       RETURNING id, occurred_at`,
    {
      replacements: { org, age: ageSql, description, sentinel: SENTINEL, prevHash },
      type: QueryTypes.INSERT,
    },
  )) as unknown as [{ id: number; occurred_at: Date }[], number];
  const { id, occurred_at } = rows[0];
  const hash = computeEntryHash({
    id,
    entry_type: "event_log",
    user_id: null,
    occurred_at: occurred_at.toISOString(),
    event_type: "Create",
    entity_type: null,
    entity_id: null,
    action: null,
    field_name: null,
    old_value: null,
    new_value: null,
    description,
    prev_hash: prevHash,
  });
  await sequelize.query(`UPDATE audit_ledger SET entry_hash = :hash WHERE id = :id`, {
    replacements: { hash, id },
  });
  return { id: Number(id), hash };
}

function readLines(dir: string, path: string): any[] {
  return readFileSync(join(dir, path), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

function readManifest(dir: string, manifest: Manifest): Manifest {
  const runs = join(dir, "runs");
  expect(existsSync(runs)).toBe(true);
  const stamp = manifest.createdAt.replace(/\.\d{3}Z$/, "Z").replace(/[-:]/g, "");
  return JSON.parse(readFileSync(join(runs, stamp, "manifest.json"), "utf8"));
}

const mine = (m: Manifest) => ({
  files: m.files.filter(
    (f) => f.path.includes(`/org-${orgA}/`) || f.path.includes(`/org-${orgB}/`),
  ),
  ranges: m.ranges.filter((r) => r.organizationId === orgA || r.organizationId === orgB),
});

async function progress(org: number, logType: string) {
  const rows = await query(
    `SELECT exported_through, rows_pruned_before_copy, last_success_at, last_attempt_at, last_error
       FROM ai_gateway_log_exports WHERE organization_id = :org AND log_type = :logType`,
    { org, logType },
  );
  return rows[0];
}

/** Seal hash as ai_gateway_log_seal_hash computes it, from a seal line. */
function sealHash(org: number, s: any): string {
  return sha256(
    [
      s.prev_seal_hash,
      org,
      "spend",
      s.seq,
      s.after_id,
      s.through_id,
      s.row_count,
      s.last_created_at,
      s.batch_hash,
    ].join("|"),
  );
}

let a: { removedId: number; ledger: { id: number; hash: string }[]; recentId: number };
let b: { prunedRows: number; ledgerPruned: { id: number; hash: string }; ledgerKept: number };

beforeAll(async () => {
  orgA = await createTestOrganization(`Log export A ${Date.now()}`);
  orgB = await createTestOrganization(`Log export B ${Date.now()}`);

  // Org A: three spend seals, one sealed row removed with a record.
  await insertSpendRow(orgA, "gpt-a1", "2 hours");
  await insertSpendRow(orgA, "gpt-a2", "2 hours");
  expect(await seal(orgA)).toBe(2);
  const removedId = await insertSpendRow(orgA, "gpt-a3", "2 hours");
  await insertSpendRow(orgA, "gpt-a4", "2 hours");
  expect(await seal(orgA)).toBe(2);
  await insertSpendRow(orgA, "gpt-a5", "2 hours");
  expect(await seal(orgA)).toBe(1);
  await sequelize.transaction(async (transaction) => {
    await sequelize.query(
      `SELECT set_config('verifywise.gateway_log_delete', 'demo_data_removal', true)`,
      { transaction },
    );
    await sequelize.query(`DELETE FROM ai_gateway_spend_logs WHERE id = :id`, {
      replacements: { id: removedId },
      transaction,
    });
  });

  // Org A ledger: three entries old enough to copy, one too recent.
  const l1 = await insertLedgerRow(orgA, "3 hours", "Créé é", GENESIS_HASH);
  const l2 = await insertLedgerRow(orgA, "3 hours", "second", l1.hash);
  const l3 = await insertLedgerRow(orgA, "2 hours", "third", l2.hash);
  await appendToAuditLedger({
    organizationId: orgA,
    entryType: "event_log",
    userId: null,
    eventType: "Update",
    description: "too recent to copy",
  });
  const [recent] = await query<{ id: number }>(
    `SELECT max(id) AS id FROM audit_ledger WHERE organization_id = :org`,
    { org: orgA },
  );
  a = { removedId, ledger: [l1, l2, l3], recentId: Number(recent.id) };

  // Org B: seal 1 pruned by retention before any export, seal 2 present.
  await insertSpendRow(orgB, "gpt-b1", "3 days");
  await insertSpendRow(orgB, "gpt-b2", "3 days");
  await insertSpendRow(orgB, "gpt-b3", "3 days");
  expect(await seal(orgB)).toBe(3);
  await sequelize.transaction(async (transaction) => {
    await sequelize.query(
      `INSERT INTO ai_gateway_log_prune_checkpoints (organization_id, log_type, through_seq, through_id, cutoff)
       SELECT organization_id, log_type, seq, through_id, now() - interval '2 days'
         FROM ai_gateway_log_seals WHERE organization_id = :org AND log_type = 'spend' AND seq = 1`,
      { replacements: { org: orgB }, transaction },
    );
    await sequelize.query(`SELECT set_config('verifywise.gateway_log_delete', 'retention', true)`, {
      transaction,
    });
    await sequelize.query(`DELETE FROM ai_gateway_spend_logs WHERE organization_id = :org`, {
      replacements: { org: orgB },
      transaction,
    });
  });
  await insertSpendRow(orgB, "gpt-b4", "2 hours");
  expect(await seal(orgB)).toBe(1);

  // Org B ledger: two entries pruned by retention, one left.
  const p1 = await insertLedgerRow(orgB, "14 months", "pruned 1", GENESIS_HASH);
  const p2 = await insertLedgerRow(orgB, "14 months", "pruned 2", p1.hash);
  const kept = await insertLedgerRow(orgB, "2 hours", "kept", p2.hash);
  await sequelize.transaction(async (transaction) => {
    await sequelize.query(
      `INSERT INTO audit_ledger_retention_checkpoints
         (organization_id, pruned_through_id, anchor_hash, cutoff, rows_deleted)
       VALUES (:org, :through, :anchor, now() - interval '13 months', 2)`,
      { replacements: { org: orgB, through: p2.id, anchor: p2.hash }, transaction },
    );
    await sequelize.query(`SELECT set_config('verifywise.ledger_retention', 'on', true)`, {
      transaction,
    });
    await sequelize.query(`DELETE FROM audit_ledger WHERE id IN (:ids)`, {
      replacements: { ids: [p1.id, p2.id] },
      transaction,
    });
  });
  b = { prunedRows: 3, ledgerPruned: p2, ledgerKept: kept.id };
});

afterAll(async () => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  try {
    // Gateway log rows reference the organization without a cascade.
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(
        `SELECT set_config('verifywise.gateway_log_delete', 'test_cleanup', true)`,
        {
          transaction,
        },
      );
      await sequelize.query(`DELETE FROM ai_gateway_spend_logs WHERE organization_id IN (:ids)`, {
        replacements: { ids: [orgA, orgB, ...extraOrgs] },
        transaction,
      });
      await sequelize.query(`DELETE FROM organizations WHERE id IN (:ids)`, {
        replacements: { ids: [orgA, orgB, ...extraOrgs] },
        transaction,
      });
    });
  } catch {
    // Scratch database: leftovers are harmless.
  }
  await sequelize.close();
});

describe("exportSealedLogs + recordLogExport", () => {
  let firstDir: string;
  let first: Manifest;

  it("stops after maxSeals seals", async () => {
    const dir = tempDir();
    const m = await exportSealedLogs({ outDir: dir, maxSeals: 1, now: new Date() });
    expect(m.files.filter((f) => f.path.startsWith("gateway/"))).toHaveLength(1);
  });

  it("writes seal files whose rows hash to their row hashes and chain to the seal", async () => {
    firstDir = tempDir();
    first = await exportSealedLogs({ outDir: firstDir, maxSeals: 20000, now: new Date() });
    expect(readManifest(firstDir, first)).toEqual(first);

    // Optional: keep this export so the standalone verify script can be run on it.
    if (process.env.LOG_EXPORT_KEEP_DIR) {
      cpSync(firstDir, process.env.LOG_EXPORT_KEEP_DIR, { recursive: true });
    }

    // Every file in the manifest exists with that size and checksum.
    for (const f of first.files) {
      const bytes = readFileSync(join(firstDir, f.path));
      expect(statSync(join(firstDir, f.path)).size).toBe(f.bytes);
      expect(sha256(bytes)).toBe(f.sha256);
    }

    const { files, ranges } = mine(first);
    const paths = files.map((f) => f.path).sort();
    const pad = (n: number) => String(n).padStart(10, "0");
    expect(paths).toEqual(
      [
        `gateway/spend/org-${orgA}/seal-0000000001.jsonl`,
        `gateway/spend/org-${orgA}/seal-0000000002.jsonl`,
        `gateway/spend/org-${orgA}/seal-0000000003.jsonl`,
        `gateway/spend/org-${orgB}/seal-0000000001.jsonl`,
        `gateway/spend/org-${orgB}/seal-0000000002.jsonl`,
        `ledger/org-${orgA}/entries-${pad(a.ledger[0].id)}-${pad(a.ledger[2].id)}.jsonl`,
        `ledger/org-${orgB}/checkpoint-${pad(b.ledgerPruned.id)}.json`,
        `ledger/org-${orgB}/entries-${pad(b.ledgerKept)}-${pad(b.ledgerKept)}.jsonl`,
      ].sort(),
    );

    // Org A seals: rows hash to row_hash, the batch hash and the seal hash
    // recompute, and each seal links to the one before.
    let prev = "0".repeat(64);
    for (const seq of [1, 2, 3]) {
      const [head, ...rows] = readLines(
        firstDir,
        `gateway/spend/org-${orgA}/seal-${pad(seq)}.jsonl`,
      );
      const s = head.seal;
      expect(s.seq).toBe(seq);
      expect(s.rows_pruned).toBeUndefined();
      expect(s.prev_seal_hash).toBe(prev);
      expect(rows).toHaveLength(s.row_count);
      for (const r of rows) {
        if (r.removed) {
          expect(r.id).toBe(a.removedId);
          expect(r.text).toBeUndefined();
        } else {
          expect(sha256(Buffer.from(r.text, "utf8"))).toBe(r.row_hash);
        }
      }
      expect(rows.map((r: any) => r.id)).toEqual(
        [...rows.map((r: any) => r.id)].sort((x, y) => x - y),
      );
      expect(sha256(rows.map((r: any) => r.row_hash).join(","))).toBe(s.batch_hash);
      expect(sealHash(orgA, s)).toBe(s.seal_hash);
      prev = s.seal_hash;
    }
    expect(
      readFileSync(join(firstDir, `gateway/spend/org-${orgA}/seal-${pad(2)}.jsonl`), "utf8"),
    ).toContain('"removed":true');

    // Org B seal 1: rows gone before the copy, only the seal line.
    const pruned = readLines(firstDir, `gateway/spend/org-${orgB}/seal-${pad(1)}.jsonl`);
    expect(pruned).toHaveLength(1);
    expect(pruned[0].seal.rows_pruned).toBe(true);
    expect(sealHash(orgB, pruned[0].seal)).toBe(pruned[0].seal.seal_hash);
    const [b2head, b2row] = readLines(firstDir, `gateway/spend/org-${orgB}/seal-${pad(2)}.jsonl`);
    expect(b2head.seal.prev_seal_hash).toBe(pruned[0].seal.seal_hash);
    expect(sha256(b2row.text)).toBe(b2row.row_hash);

    // Ledger: text hashes to entry_hash, prev_hash links, the recent entry is not copied.
    const ledgerA = readLines(
      firstDir,
      `ledger/org-${orgA}/entries-${pad(a.ledger[0].id)}-${pad(a.ledger[2].id)}.jsonl`,
    );
    expect(ledgerA.map((e) => e.id)).toEqual(a.ledger.map((e) => e.id));
    let prevHash = GENESIS_HASH;
    for (const e of ledgerA) {
      expect(sha256(Buffer.from(e.text, "utf8"))).toBe(e.entry_hash);
      expect(e.prev_hash).toBe(prevHash);
      prevHash = e.entry_hash;
    }
    expect(ledgerA.some((e) => e.id === a.recentId)).toBe(false);

    const checkpoint = JSON.parse(
      readFileSync(
        join(firstDir, `ledger/org-${orgB}/checkpoint-${pad(b.ledgerPruned.id)}.json`),
        "utf8",
      ),
    );
    expect(checkpoint.anchor_hash).toBe(b.ledgerPruned.hash);
    expect(checkpoint.pruned_through_id).toBe(b.ledgerPruned.id);
    const [keptLine] = readLines(
      firstDir,
      `ledger/org-${orgB}/entries-${pad(b.ledgerKept)}-${pad(b.ledgerKept)}.jsonl`,
    );
    expect(keptLine.prev_hash).toBe(checkpoint.anchor_hash);
    expect(sha256(keptLine.text)).toBe(keptLine.entry_hash);

    const byKey = Object.fromEntries(ranges.map((r) => [`${r.organizationId}:${r.logType}`, r]));
    expect(byKey[`${orgA}:spend`]).toEqual({
      organizationId: orgA,
      logType: "spend",
      from: 1,
      through: 3,
      rowsPruned: 0,
    });
    expect(byKey[`${orgB}:spend`]).toEqual({
      organizationId: orgB,
      logType: "spend",
      from: 1,
      through: 2,
      rowsPruned: 3,
    });
    expect(byKey[`${orgA}:audit_ledger`]).toEqual({
      organizationId: orgA,
      logType: "audit_ledger",
      from: 1,
      through: a.ledger[2].id,
      rowsPruned: 0,
    });
    expect(byKey[`${orgB}:audit_ledger`]).toMatchObject({ through: b.ledgerKept, rowsPruned: 2 });
  });

  it("records progress from the manifest, and a second export writes nothing new", async () => {
    const manifestPath = join(
      firstDir,
      "runs",
      first.createdAt.replace(/\.\d{3}Z$/, "Z").replace(/[-:]/g, ""),
      "manifest.json",
    );
    await recordLogExport({ manifestPath });

    const spendA = await progress(orgA, "spend");
    expect(Number(spendA.exported_through)).toBe(3);
    expect(spendA.last_success_at).not.toBeNull();
    expect(spendA.last_error).toBeNull();
    const spendB = await progress(orgB, "spend");
    expect(Number(spendB.exported_through)).toBe(2);
    expect(spendB.rows_pruned_before_copy).toBe(b.prunedRows);
    expect(Number((await progress(orgA, "audit_ledger")).exported_through)).toBe(a.ledger[2].id);
    expect((await progress(orgB, "audit_ledger")).rows_pruned_before_copy).toBe(2);

    // Recording the same manifest again changes nothing (job retries).
    await recordLogExport({ manifestPath });
    expect((await progress(orgB, "spend")).rows_pruned_before_copy).toBe(b.prunedRows);
    expect(Number((await progress(orgA, "spend")).exported_through)).toBe(3);

    const dir = tempDir();
    const second = await exportSealedLogs({ outDir: dir, maxSeals: 20000, now: new Date() });
    const { files, ranges } = mine(second);
    expect(files).toEqual([]);
    for (const r of ranges) expect(r.through).toBe(r.from - 1);
  });

  it("counts a fully pruned ledger once and moves progress past its checkpoint", async () => {
    const orgD = await createTestOrganization(`Log export D ${Date.now()}`);
    extraOrgs.push(orgD);
    const p1 = await insertLedgerRow(orgD, "14 months", "pruned 1", GENESIS_HASH);
    const p2 = await insertLedgerRow(orgD, "14 months", "pruned 2", p1.hash);
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(
        `INSERT INTO audit_ledger_retention_checkpoints
           (organization_id, pruned_through_id, anchor_hash, cutoff, rows_deleted)
         VALUES (:org, :through, :anchor, now() - interval '13 months', 2)`,
        { replacements: { org: orgD, through: p2.id, anchor: p2.hash }, transaction },
      );
      await sequelize.query(`SELECT set_config('verifywise.ledger_retention', 'on', true)`, {
        transaction,
      });
      await sequelize.query(`DELETE FROM audit_ledger WHERE id IN (:ids)`, {
        replacements: { ids: [p1.id, p2.id] },
        transaction,
      });
    });
    const checkpointPath = `ledger/org-${orgD}/checkpoint-${String(p2.id).padStart(10, "0")}.json`;

    for (const round of [1, 2]) {
      const dir = tempDir();
      const now = new Date();
      const m = await exportSealedLogs({ outDir: dir, maxSeals: 20000, now });
      const range = m.ranges.find((r) => r.organizationId === orgD && r.logType === "audit_ledger");
      const paths = m.files.map((f) => f.path).filter((p) => p.includes(`/org-${orgD}/`));
      if (round === 1) {
        expect(paths).toEqual([checkpointPath]);
        expect(range).toMatchObject({ from: 1, through: p2.id, rowsPruned: 2 });
      } else {
        expect(paths).toEqual([]);
        expect(range).toMatchObject({ from: p2.id + 1, through: p2.id, rowsPruned: 0 });
      }
      const stamp = now
        .toISOString()
        .replace(/\.\d{3}Z$/, "Z")
        .replace(/[-:]/g, "");
      await recordLogExport({ manifestPath: join(dir, "runs", stamp, "manifest.json") });
      const row = await progress(orgD, "audit_ledger");
      expect(Number(row.exported_through)).toBe(p2.id);
      expect(row.rows_pruned_before_copy).toBe(2);
    }

    // The entry the copy reaches is gone: the status guesses no time, and
    // says the entry was pruned.
    const wasEnabled = process.env.LOG_EXPORT_ENABLED;
    process.env.LOG_EXPORT_ENABLED = "true";
    try {
      const status = await getLedgerCopyStatus(orgD);
      expect(status.exportedThrough).toBe(p2.id);
      expect(status.copiedThroughTime).toBeNull();
      expect(status.copiedEntryPruned).toBe(true);
    } finally {
      if (wasEnabled === undefined) delete process.env.LOG_EXPORT_ENABLED;
      else process.env.LOG_EXPORT_ENABLED = wasEnabled;
    }
  });

  it("spreads the ledger over runs under maxLedgerEntries and reaches the end", async () => {
    // Catch every organization up first: the limit is shared by all of them.
    const exportAndRecord = async (maxLedgerEntries?: number) => {
      const dir = tempDir();
      const now = new Date();
      const m = await exportSealedLogs({ outDir: dir, maxSeals: 20000, maxLedgerEntries, now });
      await recordLogExport({ manifestPath: join(dir, manifestObjectName(now)) });
      return { dir, m };
    };
    await exportAndRecord();

    const orgE = await createTestOrganization(`Log export E ${Date.now()}`);
    extraOrgs.push(orgE);
    const e1 = await insertLedgerRow(orgE, "3 hours", "first", GENESIS_HASH);
    const e2 = await insertLedgerRow(orgE, "3 hours", "second", e1.hash);
    const e3 = await insertLedgerRow(orgE, "3 hours", "third", e2.hash);

    const copied: any[] = [];
    const rangesE = [];
    for (const expected of [[e1, e2], [e3]]) {
      const { dir, m } = await exportAndRecord(2);
      const range = m.ranges.find((r) => r.organizationId === orgE && r.logType === "audit_ledger");
      rangesE.push(range);
      const paths = m.files.map((f) => f.path).filter((p) => p.includes(`/org-${orgE}/`));
      expect(paths).toHaveLength(1);
      const lines = readLines(dir, paths[0]);
      expect(lines.map((l) => l.id)).toEqual(expected.map((e) => e.id));
      copied.push(...lines);
      expect(Number((await progress(orgE, "audit_ledger")).exported_through)).toBe(
        expected[expected.length - 1].id,
      );
    }
    expect(rangesE).toEqual([
      { organizationId: orgE, logType: "audit_ledger", from: 1, through: e2.id, rowsPruned: 0 },
      {
        organizationId: orgE,
        logType: "audit_ledger",
        from: e2.id + 1,
        through: e3.id,
        rowsPruned: 0,
      },
    ]);

    // The two runs together hold the whole chain, each entry hashing to itself.
    let prev = GENESIS_HASH;
    for (const line of copied) {
      expect(sha256(line.text)).toBe(line.entry_hash);
      expect(line.prev_hash).toBe(prev);
      prev = line.entry_hash;
    }
    expect(prev).toBe(e3.hash);
  });

  it("records a failure without moving progress", async () => {
    const before = await progress(orgA, "spend");
    await recordLogExport({ manifestPath: "", error: "upload" });
    const after = await progress(orgA, "spend");
    expect(after.last_error).toBe("Upload to the bucket failed");
    expect(Number(after.exported_through)).toBe(3);
    expect(after.last_success_at).toEqual(before.last_success_at);
    expect(new Date(after.last_attempt_at).getTime()).toBeGreaterThanOrEqual(
      new Date(before.last_attempt_at).getTime(),
    );
  });

  it("records only fixed text, never the value given", async () => {
    await recordLogExport({ manifestPath: "", error: "upload to gs://secret-bucket/x failed" });
    expect((await progress(orgA, "spend")).last_error).toBe("The copy failed");
  });

  it("shows a first-ever failure on every organization and log type", async () => {
    const orgC = await createTestOrganization(`Log export C ${Date.now()}`);
    extraOrgs.push(orgC);
    await recordLogExport({ manifestPath: "", error: "export" });
    for (const logType of ["spend", "guardrail", "agent_control", "audit_ledger"]) {
      const row = await progress(orgC, logType);
      expect(row).toBeDefined();
      expect(row.last_error).toBe("Export from the database failed");
      expect(row.last_attempt_at).not.toBeNull();
      expect(Number(row.exported_through)).toBe(0);
      expect(row.last_success_at).toBeNull();
      expect(row.rows_pruned_before_copy).toBe(0);
    }
    // Organizations with progress keep it.
    expect(Number((await progress(orgA, "spend")).exported_through)).toBe(3);
    expect((await progress(orgA, "spend")).last_success_at).not.toBeNull();
  });

  it("clears a failure on the next good run, also for a log type with no seals", async () => {
    await recordLogExport({ manifestPath: "", error: "upload" });
    const failed = await progress(orgA, "agent_control");
    expect(failed.last_error).toBe("Upload to the bucket failed");
    expect(failed.last_success_at).toBeNull();

    const dir = tempDir();
    const now = new Date();
    const m = await exportSealedLogs({ outDir: dir, maxSeals: 20000, now });
    expect(
      m.ranges.find((r) => r.organizationId === orgA && r.logType === "agent_control"),
    ).toEqual({
      organizationId: orgA,
      logType: "agent_control",
      from: 1,
      through: 0,
      rowsPruned: 0,
    });
    await recordLogExport({ manifestPath: join(dir, manifestObjectName(now)) });

    for (const logType of ["spend", "guardrail", "agent_control", "audit_ledger"]) {
      const row = await progress(orgA, logType);
      expect(row.last_error).toBeNull();
      expect(row.last_success_at).not.toBeNull();
    }
    const agentControl = await progress(orgA, "agent_control");
    expect(Number(agentControl.exported_through)).toBe(0);
    expect(Number((await progress(orgA, "spend")).exported_through)).toBe(3);
  });
});

describe("audit ledger cleanup hold", () => {
  it("with the copy on, deletes only ids the copy has reached", async () => {
    const org = await createTestOrganization();
    extraOrgs.push(org);
    const ids: number[] = [];
    for (let i = 1; i <= 6; i++) {
      const [row] = await query<{ id: string }>(
        `INSERT INTO audit_ledger
           (organization_id, entry_type, user_id, occurred_at, event_type, description, entry_hash, prev_hash)
         VALUES (:org, 'event_log', NULL,
                 now() - interval '14 months' + make_interval(secs => :i),
                 'Create', :description, :hash, :prev)
         RETURNING id`,
        {
          org,
          i,
          description: `old ${i}`,
          hash: String(i).padEnd(64, "a"),
          prev: String(i - 1).padEnd(64, "a"),
        },
      );
      ids.push(Number(row.id));
    }
    const remaining = async () =>
      (
        await query<{ id: string }>(
          `SELECT id FROM audit_ledger WHERE organization_id = :org ORDER BY id`,
          { org },
        )
      ).map((r) => Number(r.id));
    const [{ c: cutoff }] = await query<{ c: string }>(
      `SELECT (now() - interval '12 months')::text AS c`,
    );

    const prior = process.env.LOG_EXPORT_ENABLED;
    process.env.LOG_EXPORT_ENABLED = "true";
    try {
      // No progress row yet: nothing is copied, so nothing may be pruned.
      expect(await pruneAuditLedgerBatch(org, cutoff, 100)).toBe(0);
      expect(await remaining()).toEqual(ids);

      await sequelize.query(
        `INSERT INTO ai_gateway_log_exports (organization_id, log_type, exported_through)
         VALUES (:org, 'audit_ledger', :through)`,
        { replacements: { org, through: ids[2] } },
      );
      expect(await pruneAuditLedgerBatch(org, cutoff, 100)).toBe(3);
      expect(await remaining()).toEqual(ids.slice(3));
      expect(await pruneAuditLedgerBatch(org, cutoff, 100)).toBe(0);
    } finally {
      if (prior === undefined) delete process.env.LOG_EXPORT_ENABLED;
      else process.env.LOG_EXPORT_ENABLED = prior;
    }
  });
});
