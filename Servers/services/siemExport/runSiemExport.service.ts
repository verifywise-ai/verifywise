/**
 * One SIEM export run: reads new audit rows per source and organization, sends
 * them as JSON lines to every output, then moves that organization's cursor in
 * ai_gateway_siem_export_progress.
 *
 * - One run at a time: a transaction holds an advisory lock for the whole run;
 *   a run that cannot take it does nothing.
 * - Start: the first run records, per source, the newest row id (0 with
 *   `startFrom: beginning`) in ai_gateway_siem_export_start. An organization or
 *   source without a progress row starts there, so organizations created later
 *   lose nothing.
 * - Rows go out only once older than the lag, in id order, stopping at the
 *   first row that is too recent (ids and times are close to but not strictly
 *   in step) and, in the ledger, before a pending hash.
 * - The cursor moves only after every output took the batch. A failure leaves
 *   it, so the batch is sent again next run (at least once).
 * - `last_error` is read by Admins and Auditors of every organization: it only
 *   ever holds one of the fixed messages below. Error details go to the worker
 *   log.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import logger from "../../utils/logger/fileLogger";
import type { SiemConfig } from "./config";
import { buildEvent, SENT_COLUMNS, TIME_COLUMN } from "./events";
import type { SiemOutput } from "./outputs";
import { SIEM_SOURCES, SiemSource, SiemTable, SOURCE_TABLE } from "./types";

/** `pg_try_advisory_xact_lock(SIEM_EXPORT_LOCK_NS, 0)`; 9001 and 9102 are taken. */
export const SIEM_EXPORT_LOCK_NS = 9103;

const PENDING_HASH = "pending".padEnd(64, "0");

const OUTPUT_ERROR: Record<SiemOutput["name"], string> = {
  stdout: "Could not send to the container log output",
  otlp: "Could not send to the OTLP collector",
};
const PENDING_ERROR = "Stopped at a ledger entry whose hash was not finished";
const readError = (source: SiemSource) => `Could not read the ${source} records`;

export interface SiemRunResult {
  skipped: boolean;
  sent: Record<SiemSource, number>;
  errors: number;
}

type Row = Record<string, unknown>;

interface Batch {
  rows: Row[];
  /** Cursor after this batch: a row id, or a seal seq for agent_action_final. */
  through: number;
  /** agent_action_final: rows of the batch's seals that were already gone. */
  missing: number;
  /** The ledger stopped before a pending hash. */
  pending: boolean;
}

function select<T = Row>(
  sql: string,
  replacements: Record<string, unknown> = {},
  transaction?: Transaction,
): Promise<T[]> {
  return sequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction }) as Promise<
    T[]
  >;
}

/** audit_ledger has row-level security under the app role. */
async function scopeToOrganization(organizationId: number, transaction: Transaction) {
  await select(
    `SELECT set_config('app.current_org', :org, true)`,
    { org: String(organizationId) },
    transaction,
  );
}

function columnList(table: SiemTable, includePrompts: boolean): string {
  const columns = [...SENT_COLUMNS[table]];
  if (table === "ai_gateway_spend_logs" && includePrompts) columns.push("request_messages");
  return columns.join(", ");
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

// ---------------------------------------------------------------- start

/** Newest row id of a source's table, across every organization. */
async function newestId(source: SiemSource): Promise<number> {
  const table = SOURCE_TABLE[source];
  if (table !== "audit_ledger") {
    const [row] = await select<{ id: string | null }>(`SELECT max(id) AS id FROM ${table}`);
    return Number(row?.id ?? 0);
  }
  // Under the app role an unscoped read of the ledger sees no rows, so take
  // the newest id per organization. Runs once, when the start is recorded.
  return sequelize.transaction({ readOnly: true }, async (transaction) => {
    const orgs = await select<{ id: number }>(`SELECT id FROM organizations`, {}, transaction);
    let newest = 0;
    for (const org of orgs) {
      await scopeToOrganization(Number(org.id), transaction);
      const [row] = await select<{ id: string | null }>(
        `SELECT max(id) AS id FROM audit_ledger WHERE organization_id = :org`,
        { org: Number(org.id) },
        transaction,
      );
      newest = Math.max(newest, Number(row?.id ?? 0));
    }
    return newest;
  });
}

async function ensureStart(
  startFrom: SiemConfig["startFrom"],
): Promise<Record<SiemSource, number>> {
  const read = async () =>
    new Map(
      (
        await select<{ source: SiemSource; start_id: string }>(
          `SELECT source, start_id FROM ai_gateway_siem_export_start`,
        )
      ).map((r) => [r.source, Number(r.start_id)]),
    );
  let starts = await read();
  const missing = SIEM_SOURCES.filter((s) => !starts.has(s));
  if (missing.length) {
    for (const source of missing) {
      const startId = startFrom === "beginning" ? 0 : await newestId(source);
      await sequelize.query(
        `INSERT INTO ai_gateway_siem_export_start (source, start_id)
         VALUES (:source, :startId)
         ON CONFLICT (source) DO NOTHING`,
        { replacements: { source, startId } },
      );
    }
    starts = await read();
  }
  return Object.fromEntries(SIEM_SOURCES.map((s) => [s, starts.get(s) ?? 0])) as Record<
    SiemSource,
    number
  >;
}

/** Cursor of an organization that has no progress row for the source yet. */
async function initialCursor(source: SiemSource, org: number, startId: number): Promise<number> {
  if (source !== "agent_action_final") return startId;
  // Seals whose rows all lie at or before the start were history already.
  const [row] = await select<{ seq: string | null }>(
    `SELECT max(seq) AS seq FROM ai_gateway_log_seals
      WHERE organization_id = :org AND log_type = 'agent_control' AND through_id <= :startId`,
    { org, startId },
  );
  return Number(row?.seq ?? 0);
}

// ---------------------------------------------------------------- read

/** Rows up to the first one still inside the lag (and, in the ledger, pending). */
function takeSettled(table: SiemTable, rows: Row[], cutoff: Date, cursor: number): Batch {
  const timeColumn = TIME_COLUMN[table];
  const taken: Row[] = [];
  let pending = false;
  for (const row of rows) {
    const time = row[timeColumn];
    if (time !== null && time !== undefined && new Date(time as string) >= cutoff) break;
    if (table === "audit_ledger" && String(row.entry_hash ?? "").trim() === PENDING_HASH) {
      pending = true;
      break;
    }
    taken.push(row);
  }
  const through = taken.length ? Number(taken[taken.length - 1].id) : cursor;
  return { rows: taken, through, missing: 0, pending };
}

async function readRows(
  source: SiemSource,
  org: number,
  cursor: number,
  limit: number,
  cutoff: Date,
  includePrompts: boolean,
): Promise<Batch> {
  const table = SOURCE_TABLE[source] as SiemTable;
  const sql = `SELECT ${columnList(table, includePrompts)} FROM ${table}
                WHERE organization_id = :org AND id > :cursor
                ORDER BY id
                LIMIT :limit`;
  const replacements = { org, cursor, limit };
  if (table !== "audit_ledger") {
    return takeSettled(table, await select(sql, replacements), cutoff, cursor);
  }
  return sequelize.transaction({ readOnly: true }, async (transaction) => {
    await scopeToOrganization(org, transaction);
    return takeSettled(table, await select(sql, replacements, transaction), cutoff, cursor);
  });
}

/**
 * Rows of the organization's next Agent Control seals, whole seals only. The
 * first seal is always taken so a seal larger than the limit still goes out.
 */
async function readSeals(org: number, cursor: number, limit: number): Promise<Batch> {
  const seals = await select<{
    seq: number;
    after_id: string;
    through_id: string;
    row_count: number;
  }>(
    `SELECT seq, after_id, through_id, row_count FROM ai_gateway_log_seals
      WHERE organization_id = :org AND log_type = 'agent_control' AND seq > :cursor
      ORDER BY seq
      LIMIT :limit`,
    { org, cursor, limit },
  );
  const batch: Batch = { rows: [], through: cursor, missing: 0, pending: false };
  for (const seal of seals) {
    if (batch.rows.length && batch.rows.length + Number(seal.row_count) > limit) break;
    const rows = await select(
      `SELECT ${columnList("ai_gateway_mcp_audit_logs", false)} FROM ai_gateway_mcp_audit_logs
        WHERE organization_id = :org AND id > :after AND id <= :through
        ORDER BY id`,
      { org, after: Number(seal.after_id), through: Number(seal.through_id) },
    );
    batch.rows.push(...rows);
    // Rows a removal or retention deleted before their seal was sent.
    batch.missing += Math.max(0, Number(seal.row_count) - rows.length);
    batch.through = Number(seal.seq);
  }
  return batch;
}

// ---------------------------------------------------------------- send

/** Rejects once `ms` have passed; the send itself is left to finish or fail. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), Math.max(0, ms));
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Sends to every output; answers the fixed message of the first that failed. */
async function sendAll(
  outputs: SiemOutput[],
  lines: string[],
  deadline: number,
  org: number,
  source: SiemSource,
): Promise<string | null> {
  for (const output of outputs) {
    try {
      await within(output.send(lines), deadline - Date.now());
    } catch (err) {
      logger.error(
        `SIEM export: the ${output.name} output failed for organization ${org}, ${source}: ${errorText(err)}`,
      );
      return OUTPUT_ERROR[output.name];
    }
  }
  return null;
}

// ---------------------------------------------------------------- record

async function recordProgress(
  org: number,
  source: SiemSource,
  at: Date,
  p: { through: number; missing: number; success: boolean; error: string | null },
) {
  await sequelize.query(
    `INSERT INTO ai_gateway_siem_export_progress
       (organization_id, source, exported_through, rows_missing,
        last_success_at, last_attempt_at, last_error)
     VALUES (:org, :source, :through, :missing,
             CASE WHEN :success THEN CAST(:at AS timestamptz) END, :at, :error)
     ON CONFLICT (organization_id, source) DO UPDATE SET
       exported_through = EXCLUDED.exported_through,
       rows_missing = ai_gateway_siem_export_progress.rows_missing + EXCLUDED.rows_missing,
       last_success_at = coalesce(EXCLUDED.last_success_at,
                                  ai_gateway_siem_export_progress.last_success_at),
       last_attempt_at = EXCLUDED.last_attempt_at,
       last_error = EXCLUDED.last_error`,
    { replacements: { org, source, at, ...p } },
  );
}

/** Keeps the cursor; only the attempt and the fixed message are recorded. */
async function recordFailure(
  org: number,
  source: SiemSource,
  cursor: number,
  at: Date,
  error: string,
) {
  await sequelize.query(
    `INSERT INTO ai_gateway_siem_export_progress
       (organization_id, source, exported_through, last_attempt_at, last_error)
     VALUES (:org, :source, :cursor, :at, :error)
     ON CONFLICT (organization_id, source) DO UPDATE SET
       last_attempt_at = EXCLUDED.last_attempt_at,
       last_error = EXCLUDED.last_error`,
    { replacements: { org, source, cursor, at, error } },
  );
}

// ---------------------------------------------------------------- run

export async function runSiemExport(
  config: SiemConfig,
  outputs: SiemOutput[],
  deployment: string,
  now: () => Date = () => new Date(),
): Promise<SiemRunResult> {
  const sent = Object.fromEntries(SIEM_SOURCES.map((s) => [s, 0])) as Record<SiemSource, number>;
  const lock = await sequelize.transaction();
  try {
    const [held] = await select<{ locked: boolean }>(
      `SELECT pg_try_advisory_xact_lock(:ns, 0) AS locked`,
      { ns: SIEM_EXPORT_LOCK_NS },
      lock,
    );
    if (!held?.locked) return { skipped: true, sent, errors: 0 };

    const deadline = Date.now() + config.maxSecondsPerRun * 1000;
    const cutoff = new Date(now().getTime() - config.lagSeconds * 1000);
    const starts = await ensureStart(config.startFrom);
    let remaining = config.maxRowsPerRun;
    let errors = 0;

    for (const source of SIEM_SOURCES) {
      // Organizations that went longest without a successful batch go first.
      const targets = await select<{ id: number; exported_through: string | null }>(
        `SELECT o.id, p.exported_through
           FROM organizations o
           LEFT JOIN ai_gateway_siem_export_progress p
             ON p.organization_id = o.id AND p.source = :source
          ORDER BY p.last_success_at ASC NULLS FIRST, o.id`,
        { source },
      );
      for (const target of targets) {
        if (remaining <= 0 || Date.now() >= deadline) return { skipped: false, sent, errors };
        const org = Number(target.id);
        const hasProgress = target.exported_through !== null;
        const cursor = hasProgress
          ? Number(target.exported_through)
          : await initialCursor(source, org, starts[source]);
        const limit = Math.min(config.maxRowsPerSource, remaining);

        let batch: Batch;
        try {
          batch =
            source === "agent_action_final"
              ? await readSeals(org, cursor, limit)
              : await readRows(source, org, cursor, limit, cutoff, config.includePrompts);
        } catch (err) {
          logger.error(
            `SIEM export: could not read ${source} of organization ${org}: ${errorText(err)}`,
          );
          errors += 1;
          await recordFailure(org, source, cursor, now(), readError(source));
          continue;
        }

        const changed = batch.through !== cursor || batch.rows.length > 0 || batch.pending;
        // Nothing new: an existing cursor needs no write; a new one is pinned.
        if (!changed && hasProgress) continue;

        const lines = batch.rows.map((row) =>
          buildEvent(source, row, { includePrompts: config.includePrompts, deployment }),
        );
        if (lines.length) {
          const failure = await sendAll(outputs, lines, deadline, org, source);
          if (failure) {
            errors += 1;
            await recordFailure(org, source, cursor, now(), failure);
            continue;
          }
          sent[source] += lines.length;
          remaining -= lines.length;
        }

        if (batch.pending) {
          errors += 1;
          logger.warn(
            `SIEM export: organization ${org} has a ledger entry with a pending hash after id ${batch.through}`,
          );
        }
        await recordProgress(org, source, now(), {
          through: batch.through,
          missing: batch.missing,
          success: !batch.pending || lines.length > 0,
          error: batch.pending ? PENDING_ERROR : null,
        });
      }
    }
    return { skipped: false, sent, errors };
  } finally {
    // The lock transaction wrote nothing; ending it releases the lock.
    await lock.rollback().catch((err) => {
      logger.error(`SIEM export: could not release the run lock: ${errorText(err)}`);
    });
  }
}
