/**
 * Export step of the locked log copy.
 *
 * Writes, under `outDir`, everything not yet copied according to
 * ai_gateway_log_exports, plus `runs/<UTC time>/manifest.json`:
 *
 * - gateway/<log_type>/org-<id>/seal-<seq>.jsonl, one file per seal. Line 1 is
 *   the seal; then one line per row in id order: {"id","row_hash","text"}, where
 *   sha256(text) = row_hash, or {"id","row_hash","removed":true} for a row
 *   removed with a record. A seal whose rows retention deleted before the copy
 *   gets "rows_pruned": true and only the rows still there (usually none).
 * - ledger/org-<id>/entries-<first>-<last>.jsonl: audit ledger entries older
 *   than an hour, {"id","text","entry_hash","prev_hash"} with
 *   sha256(text) = entry_hash.
 * - ledger/org-<id>/checkpoint-<pruned_through_id>.json: retention
 *   checkpoints, so a copy that starts after a prune still verifies.
 *
 * Both parts have a per-run limit (maxSeals, maxLedgerEntries) shared by all
 * organizations, so a first backfill spreads over several runs. An
 * organization the limit cuts gets a range through the last whole seal or
 * entry written; one the limit leaves with nothing gets no range.
 *
 * It reads only; progress moves in recordLogExport, after the upload.
 */
import { createHash } from "crypto";
import { promises as fs } from "fs";
import { dirname, join } from "path";
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { entryHashText, ledgerRowHashPayload } from "../../utils/auditLedger.utils";
import {
  ledgerCheckpointObjectName,
  ledgerEntriesObjectName,
  manifestObjectName,
  sealObjectName,
} from "./format";
import {
  GATEWAY_LOG_TABLES,
  GATEWAY_LOG_TYPES,
  GatewayLogType,
  Manifest,
  ManifestFile,
  ManifestRange,
} from "./types";

const ROW_PAGE_SIZE = 500;
/** Rows per query for raw prompts: one row can be 10 MB. */
const RAW_PROMPT_PAGE_SIZE = 20;
const LEDGER_PAGE_SIZE = 1000;
/** Ledger entries this recent are not copied yet (their hash may still be pending). */
const LEDGER_MIN_AGE_MS = 60 * 60 * 1000;
const PENDING_HASH = "pending".padEnd(64, "0");
const WRITE_CHUNK_BYTES = 1 << 20;

/** Ledger entries one run copies at most when the caller sets no limit. */
export const DEFAULT_MAX_LEDGER_ENTRIES = 200000;

export interface ExportOptions {
  outDir: string;
  /** Stop after this many seals in this run (all organizations and types). */
  maxSeals: number;
  /**
   * Stop after this many audit ledger entries in this run (all organizations).
   * Default DEFAULT_MAX_LEDGER_ENTRIES.
   */
  maxLedgerEntries?: number;
  now: Date;
}

/** Writes one file in chunks, hashing exactly the bytes written. */
class ExportFile {
  private handle: fs.FileHandle | null = null;
  private hash = createHash("sha256");
  private bytes = 0;
  private pending: string[] = [];
  private pendingBytes = 0;

  private constructor(private readonly fullPath: string) {}

  static async open(fullPath: string): Promise<ExportFile> {
    const file = new ExportFile(fullPath);
    await fs.mkdir(dirname(fullPath), { recursive: true });
    file.handle = await fs.open(fullPath, "w");
    return file;
  }

  async line(value: unknown): Promise<void> {
    const text = `${JSON.stringify(value)}\n`;
    this.pending.push(text);
    this.pendingBytes += text.length;
    if (this.pendingBytes >= WRITE_CHUNK_BYTES) await this.flush();
  }

  private async flush(): Promise<void> {
    if (!this.pending.length) return;
    const buf = Buffer.from(this.pending.join(""), "utf8");
    this.pending = [];
    this.pendingBytes = 0;
    this.hash.update(buf);
    this.bytes += buf.length;
    await this.handle!.write(buf);
  }

  async close(): Promise<{ sha256: string; bytes: number }> {
    await this.flush();
    await this.handle!.close();
    this.handle = null;
    return { sha256: this.hash.digest("hex"), bytes: this.bytes };
  }

  async discard(): Promise<void> {
    if (this.handle) await this.handle.close();
    this.handle = null;
    await fs.rm(this.fullPath, { force: true });
  }
}

class ExportRun {
  readonly files: ManifestFile[] = [];
  readonly ranges: ManifestRange[] = [];

  constructor(readonly outDir: string) {}

  /**
   * Writes a file at `path` (relative to outDir) and lists it in the manifest.
   * With `finalPath`, the file is renamed to the path it answers once filled,
   * or dropped when it answers null.
   */
  async write(
    path: string,
    fill: (file: ExportFile) => Promise<void>,
    finalPath?: () => string | null,
  ): Promise<void> {
    const file = await ExportFile.open(join(this.outDir, path));
    try {
      await fill(file);
    } catch (err) {
      await file.discard();
      throw err;
    }
    const written = await file.close();
    const target = finalPath ? finalPath() : path;
    if (target === null) {
      await fs.rm(join(this.outDir, path), { force: true });
      return;
    }
    if (target !== path) await fs.rename(join(this.outDir, path), join(this.outDir, target));
    this.files.push({ path: target, ...written });
  }
}

/** One read-only snapshot, so a concurrent prune cannot split what we read. */
function snapshot<T>(fn: (transaction: Transaction) => Promise<T>): Promise<T> {
  return sequelize.transaction(
    { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true },
    fn,
  );
}

function select<T = any>(
  sql: string,
  replacements: Record<string, unknown>,
  transaction?: Transaction,
): Promise<T[]> {
  return sequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction }) as Promise<
    T[]
  >;
}

const trimHash = (h: unknown): string => String(h ?? "").trim();

// ---------------------------------------------------------------- gateway

interface SealRow {
  seq: number;
  after_id: string | number;
  through_id: string | number;
  row_count: number;
  first_epoch: string;
  last_epoch: string;
  batch_hash: string;
  prev_seal_hash: string;
  seal_hash: string;
  hash_version: number;
}

function rowsQuery(logType: GatewayLogType): string {
  // Names come from the fixed GATEWAY_LOG_TABLES map, never from input.
  const table = GATEWAY_LOG_TABLES[logType];
  return `
    SELECT id, row_hash, text FROM (
      SELECT t.id::bigint AS id,
             ai_gateway_log_row_hash_${logType}(t) AS row_hash,
             ai_gateway_log_row_text_${logType}(t) AS text
        FROM ${table} t
       WHERE t.organization_id = :org AND t.id > :cursor AND t.id <= :through
      UNION ALL
      SELECT r.row_id, r.row_hash::text, NULL
        FROM ai_gateway_log_removals r
       WHERE r.organization_id = :org AND r.log_type = :logType
         AND r.row_id > :cursor AND r.row_id <= :through
    ) x
    ORDER BY id
    LIMIT :limit`;
}

function countQuery(logType: GatewayLogType): string {
  const table = GATEWAY_LOG_TABLES[logType];
  return `
    SELECT
      (SELECT count(*) FROM ${table} t
        WHERE t.organization_id = :org AND t.id > :after AND t.id <= :through)
      + (SELECT count(*) FROM ai_gateway_log_removals r
          WHERE r.organization_id = :org AND r.log_type = :logType
            AND r.row_id > :after AND r.row_id <= :through) AS n,
      coalesce((SELECT through_id FROM ai_gateway_log_prune_checkpoints c
                 WHERE c.organization_id = :org AND c.log_type = :logType
                 ORDER BY c.through_seq DESC LIMIT 1), 0) AS pruned_through_id`;
}

/** Writes one seal file; answers how many of its rows were pruned before the copy. */
async function exportSeal(
  run: ExportRun,
  logType: GatewayLogType,
  organizationId: number,
  seal: SealRow,
): Promise<number> {
  const after = Number(seal.after_id);
  const through = Number(seal.through_id);
  let rowsPruned = 0;

  await snapshot(async (transaction) => {
    const [counted] = await select<{ n: string | number; pruned_through_id: string | number }>(
      countQuery(logType),
      { org: organizationId, logType, after, through },
      transaction,
    );
    const found = Number(counted.n);
    // Retention deleted (some of) this seal's rows before they were copied:
    // the seal itself still chains, its rows cannot be checked any more.
    const pruned = through <= Number(counted.pruned_through_id) && found < seal.row_count;
    if (pruned) rowsPruned = seal.row_count - found;

    await run.write(sealObjectName(logType, organizationId, seal.seq), async (file) => {
      await file.line({
        seal: {
          organization_id: organizationId,
          log_type: logType,
          seq: seal.seq,
          after_id: after,
          through_id: through,
          row_count: seal.row_count,
          first_created_at: seal.first_epoch,
          last_created_at: seal.last_epoch,
          batch_hash: trimHash(seal.batch_hash),
          prev_seal_hash: trimHash(seal.prev_seal_hash),
          seal_hash: trimHash(seal.seal_hash),
          hash_version: Number(seal.hash_version),
          ...(pruned ? { rows_pruned: true } : {}),
        },
      });
      const pageSize = logType === "raw_prompt" ? RAW_PROMPT_PAGE_SIZE : ROW_PAGE_SIZE;
      let cursor = after;
      for (;;) {
        const rows = await select<{ id: string | number; row_hash: string; text: string | null }>(
          rowsQuery(logType),
          { org: organizationId, logType, cursor, through, limit: pageSize },
          transaction,
        );
        for (const r of rows) {
          const id = Number(r.id);
          await file.line(
            r.text === null
              ? { id, row_hash: trimHash(r.row_hash), removed: true }
              : { id, row_hash: trimHash(r.row_hash), text: r.text },
          );
        }
        if (rows.length < pageSize) break;
        cursor = Number(rows[rows.length - 1].id);
      }
    });
  });
  return rowsPruned;
}

async function exportGateway(run: ExportRun, maxSeals: number): Promise<void> {
  let remaining = maxSeals;
  for (const logType of GATEWAY_LOG_TYPES) {
    // Organizations with seals of this type, and those that already have a
    // progress row (a failed run writes one for every organization). Like the
    // ledger's hasProgressRow, the latter always get a range, empty when there
    // is nothing new, so a successful run clears an earlier failure there.
    const targets = await select<{
      organization_id: number;
      stored: string | number;
      latest: string | number;
    }>(
      `WITH s AS (
         SELECT organization_id, max(seq) AS latest
           FROM ai_gateway_log_seals
          WHERE log_type = :logType
          GROUP BY organization_id
       ), e AS (
         SELECT organization_id, exported_through
           FROM ai_gateway_log_exports
          WHERE log_type = :logType
       )
       SELECT coalesce(s.organization_id, e.organization_id) AS organization_id,
              coalesce(e.exported_through, 0) AS stored,
              coalesce(s.latest, 0) AS latest
         FROM s FULL JOIN e ON e.organization_id = s.organization_id
        ORDER BY 1`,
      { logType },
    );
    for (const target of targets) {
      const organizationId = Number(target.organization_id);
      const stored = Number(target.stored);
      const behind = Number(target.latest) > stored;
      // Past the cap, an organization with seals still to copy gets no range:
      // it is not caught up, so its status must not read as copied.
      if (remaining <= 0 && behind) continue;
      const seals = behind
        ? await select<SealRow>(
            `SELECT seq, after_id, through_id, row_count,
                    extract(epoch FROM first_created_at)::text AS first_epoch,
                    extract(epoch FROM last_created_at)::text AS last_epoch,
                    batch_hash, prev_seal_hash, seal_hash, hash_version
               FROM ai_gateway_log_seals
              WHERE organization_id = :org AND log_type = :logType AND seq > :stored
              ORDER BY seq
              LIMIT :limit`,
            { org: organizationId, logType, stored, limit: remaining },
          )
        : [];
      let through = stored;
      let rowsPruned = 0;
      for (const seal of seals) {
        // A gap in seq would make the range non-contiguous: stop there.
        if (seal.seq !== through + 1) break;
        rowsPruned += await exportSeal(run, logType, organizationId, seal);
        through = seal.seq;
        remaining -= 1;
      }
      run.ranges.push({ organizationId, logType, from: stored + 1, through, rowsPruned });
    }
  }
}

// ---------------------------------------------------------------- ledger

interface CheckpointRow {
  id: string | number;
  organization_id: number;
  pruned_through_id: string | number;
  anchor_hash: string;
  cutoff: Date | string;
  rows_deleted: number;
  created_at: Date | string;
  prev_through: string | number | null;
}

const iso = (d: Date | string): string => (d instanceof Date ? d.toISOString() : String(d));

/**
 * Exports one organization's ledger entries and checkpoints past `stored`,
 * writing at most `budget` entries. Answers how many entries it wrote.
 */
async function exportLedgerOrg(
  run: ExportRun,
  organizationId: number,
  stored: number,
  hasProgressRow: boolean,
  cutoff: Date,
  budget: number,
): Promise<number> {
  return snapshot(async (transaction) => {
    // audit_ledger has row-level security under the app role.
    await select(
      `SELECT set_config('app.current_org', :org, true)`,
      {
        org: String(organizationId),
      },
      transaction,
    );

    const [any] = await select<{ found: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM audit_ledger WHERE organization_id = :org) AS found`,
      { org: organizationId },
      transaction,
    );
    const checkpoints = await select<CheckpointRow>(
      `SELECT id, organization_id, pruned_through_id, anchor_hash, cutoff, rows_deleted, created_at,
              lag(pruned_through_id) OVER (ORDER BY pruned_through_id, id) AS prev_through
         FROM audit_ledger_retention_checkpoints
        WHERE organization_id = :org
        ORDER BY pruned_through_id, id`,
      { org: organizationId },
      transaction,
    );
    if (!any.found && !checkpoints.length && !hasProgressRow) return 0;

    // Entries older than the cutoff, stopping at the first one that is not
    // (ids and times are close to but not strictly in step), or once the
    // run's budget is spent and another entry is waiting (`capped`).
    let first = 0;
    let last = 0;
    let written = 0;
    let capped = false;
    const fill = async (file: ExportFile) => {
      let cursor = stored;
      for (;;) {
        // One row past the budget tells a cut range from one that is done.
        const limit = Math.min(LEDGER_PAGE_SIZE, budget - written + 1);
        const rows = await select<Record<string, any>>(
          `SELECT id, entry_type, user_id, occurred_at, event_type, entity_type, entity_id,
                  action, field_name, old_value, new_value, description, entry_hash, prev_hash
             FROM audit_ledger
            WHERE organization_id = :org AND id > :cursor
            ORDER BY id
            LIMIT :limit`,
          { org: organizationId, cursor, limit },
          transaction,
        );
        for (const row of rows) {
          const occurred =
            row.occurred_at instanceof Date ? row.occurred_at : new Date(row.occurred_at);
          if (occurred >= cutoff || trimHash(row.entry_hash) === PENDING_HASH) return;
          if (written >= budget) {
            capped = true;
            return;
          }
          const id = Number(row.id);
          await file.line({
            id,
            text: entryHashText(ledgerRowHashPayload(row)),
            entry_hash: trimHash(row.entry_hash),
            prev_hash: trimHash(row.prev_hash),
          });
          if (!first) first = id;
          last = id;
          written += 1;
        }
        if (rows.length < limit) return;
        cursor = Number(rows[rows.length - 1].id);
      }
    };
    // The name carries the first and last id, known once written.
    await run.write(`ledger/org-${organizationId}/entries-partial.jsonl`, fill, () =>
      last ? ledgerEntriesObjectName(organizationId, first, last) : null,
    );

    // No budget left for an organization with entries waiting: no range, so
    // its status does not read as copied (like seals past maxSeals).
    if (capped && !last) return 0;

    // Checkpoints past what was copied: their anchors start the copy's chain.
    // Rows they deleted entirely past the stored progress were never copied.
    // A complete range reaches at least the latest such checkpoint, so progress
    // moves past it and these rows are counted once, even with no entry left.
    // A range the budget cut ends at its last entry, and takes only the
    // checkpoints up to it: it never claims ids it did not write.
    const pastStored = checkpoints.filter((c) => Number(c.pruned_through_id) > stored);
    const latestCheckpoint = pastStored.reduce(
      (max, c) => Math.max(max, Number(c.pruned_through_id)),
      0,
    );
    const through = capped ? last : Math.max(last || stored, latestCheckpoint);

    let rowsPruned = 0;
    const latestByThrough = new Map<number, CheckpointRow>();
    for (const c of pastStored) {
      const prunedThrough = Number(c.pruned_through_id);
      if (prunedThrough > through) continue;
      latestByThrough.set(prunedThrough, c);
      const prev = Number(c.prev_through ?? 0);
      if (prev >= stored && prev < prunedThrough) rowsPruned += Number(c.rows_deleted);
    }
    for (const [prunedThrough, c] of latestByThrough) {
      await run.write(ledgerCheckpointObjectName(organizationId, prunedThrough), (file) =>
        file.line({
          id: Number(c.id),
          organization_id: Number(c.organization_id),
          pruned_through_id: prunedThrough,
          anchor_hash: trimHash(c.anchor_hash),
          cutoff: iso(c.cutoff),
          rows_deleted: Number(c.rows_deleted),
          created_at: iso(c.created_at),
        }),
      );
    }

    run.ranges.push({
      organizationId,
      logType: "audit_ledger",
      from: stored + 1,
      through,
      rowsPruned,
    });
    return written;
  });
}

async function exportLedger(run: ExportRun, now: Date, maxEntries: number): Promise<void> {
  let remaining = maxEntries;
  const cutoff = new Date(now.getTime() - LEDGER_MIN_AGE_MS);
  const orgs = await select<{ id: number; stored: string | number | null }>(
    `SELECT o.id, e.exported_through AS stored
       FROM organizations o
       LEFT JOIN ai_gateway_log_exports e
         ON e.organization_id = o.id AND e.log_type = 'audit_ledger'
      ORDER BY o.id`,
    {},
  );
  for (const org of orgs) {
    remaining -= await exportLedgerOrg(
      run,
      Number(org.id),
      Number(org.stored ?? 0),
      org.stored !== null,
      cutoff,
      remaining,
    );
  }
}

// ---------------------------------------------------------------- run

/**
 * Exports everything not yet copied into `outDir` and writes the run's
 * manifest. Answers the manifest.
 */
export async function exportSealedLogs({
  outDir,
  maxSeals,
  maxLedgerEntries = DEFAULT_MAX_LEDGER_ENTRIES,
  now,
}: ExportOptions): Promise<Manifest> {
  if (!Number.isInteger(maxSeals) || maxSeals < 1) {
    throw new Error("maxSeals must be a positive whole number");
  }
  if (!Number.isInteger(maxLedgerEntries) || maxLedgerEntries < 1) {
    throw new Error("maxLedgerEntries must be a positive whole number");
  }
  await fs.mkdir(outDir, { recursive: true });
  const run = new ExportRun(outDir);

  await exportGateway(run, maxSeals);
  await exportLedger(run, now, maxLedgerEntries);

  const manifest: Manifest = {
    version: 1,
    createdAt: now.toISOString(),
    files: [...run.files].sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0)),
    ranges: run.ranges,
  };
  const manifestPath = join(outDir, manifestObjectName(now));
  await fs.mkdir(dirname(manifestPath), { recursive: true });
  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  return manifest;
}
