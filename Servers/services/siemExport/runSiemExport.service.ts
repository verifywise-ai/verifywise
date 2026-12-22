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
 *   in step), at the first row whose transaction is not older than every
 *   transaction still open (a lower id may still commit; see `SETTLED`) and,
 *   in the ledger, before a pending hash.
 * - The cursor moves only after every output took the batch. A failure leaves
 *   it, so the batch is sent again next run (at least once).
 * - `last_success_at` is the time a batch was last sent or the cursor last
 *   moved. Recording the starting point of a new organization is not a send.
 * - A send starts only with at least `SEND_FLOOR_MS` of the run left; with
 *   less, the run ends and the rest goes next run. A send still working at the
 *   run's deadline is an output failure if it was the run's first send (it had
 *   nearly the whole budget). After earlier sends it ends the run with no error
 *   recorded; a second cut at the same cursor records the output's failure for
 *   that target only.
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

/** A send needs at least this much of the run left (or half the run, if shorter). */
export const SEND_FLOOR_MS = 10_000;

/**
 * Selected with every row: true when the row's inserting transaction is older
 * than the oldest transaction still open. A row with a higher id can commit
 * before one with a lower id (several writers, an async log writer), so the
 * read stops at the first row that is not settled: a lower id that is still
 * uncommitted would otherwise be passed by the cursor and never sent. xmin is
 * a 32-bit transaction id; age() compares the two around wraparound. Freezing
 * keeps a row's original xmin (PostgreSQL 9.4+), so a row more than about 2^31
 * transactions old has a negative age: it is settled too, or the read would
 * stop at it for good.
 */
export const SETTLED = `(age(xmin) > (SELECT age(
    (pg_snapshot_xmin(pg_current_snapshot())::text::bigint % 4294967296)::text::xid
  )) OR age(xmin) < 0) AS siem_settled`;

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
    // org-scope: the export is deployment-wide and starts at the newest row of any organization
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

/**
 * Rows up to the first one still inside the lag, whose transaction is not
 * settled (`SETTLED`) or, in the ledger, whose hash is pending.
 */
function takeSettled(table: SiemTable, rows: Row[], cutoff: Date, cursor: number): Batch {
  const timeColumn = TIME_COLUMN[table];
  const taken: Row[] = [];
  let pending = false;
  for (const row of rows) {
    const time = row[timeColumn];
    if (time !== null && time !== undefined && new Date(time as string) >= cutoff) break;
    if (row.siem_settled === false) break;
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
  const sql = `SELECT ${columnList(table, includePrompts)}, ${SETTLED} FROM ${table}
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

/** The run's own deadline passed while a send was still working. */
class RunDeadline extends Error {}

/** Rejects with `RunDeadline` once `ms` have passed; the send itself is left to finish or fail. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RunDeadline(`timed out after ${ms} ms`)), Math.max(0, ms));
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

type SendResult =
  { kind: "sent" } | { kind: "failed"; message: string } | { kind: "outOfTime"; message: string };

/**
 * Organization and source -> the cursor its last send was cut at by the run's
 * deadline. A second cut at the same cursor means the batch cannot be sent
 * within a run (a stalled or very slow output), so it is recorded as that
 * output's failure instead of being retried silently forever. Per worker
 * process; a restart only allows one more silent cut.
 */
const deadlineCuts = new Map<string, number>();

/** Test hook: forget the deadline cuts of earlier runs. */
export function resetDeadlineCuts(): void {
  deadlineCuts.clear();
}

/**
 * Sends to every output. The first output that fails answers its fixed
 * message. A send still working when the run's deadline passes answers
 * `outOfTime`; `exportTarget` decides whether that is a failure.
 */
async function sendAll(
  outputs: SiemOutput[],
  lines: string[],
  deadline: number,
  org: number,
  source: SiemSource,
): Promise<SendResult> {
  for (const output of outputs) {
    try {
      await within(output.send(lines), deadline - Date.now());
    } catch (err) {
      if (err instanceof RunDeadline) {
        logger.warn(
          `SIEM export: the run ended while the ${output.name} output was sending for organization ${org}, ${source}; the cursor stays`,
        );
        return { kind: "outOfTime", message: OUTPUT_ERROR[output.name] };
      }
      logger.error(
        `SIEM export: the ${output.name} output failed for organization ${org}, ${source}: ${errorText(err)}`,
      );
      return { kind: "failed", message: OUTPUT_ERROR[output.name] };
    }
  }
  return { kind: "sent" };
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

/**
 * Keeps the cursor; only the attempt and the fixed message are recorded. With
 * no known cursor (`null`) only an existing progress row is updated, so a
 * failure never pins a wrong starting point.
 */
async function recordFailure(
  org: number,
  source: SiemSource,
  cursor: number | null,
  at: Date,
  error: string,
) {
  if (cursor === null) {
    await sequelize.query(
      `UPDATE ai_gateway_siem_export_progress SET last_attempt_at = :at, last_error = :error
        WHERE organization_id = :org AND source = :source`,
      { replacements: { org, source, at, error } },
    );
    return;
  }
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

/** A source that read cleanly and had nothing new: an earlier message is over. */
async function clearError(org: number, source: SiemSource, at: Date) {
  await sequelize.query(
    `UPDATE ai_gateway_siem_export_progress SET last_error = NULL, last_attempt_at = :at
      WHERE organization_id = :org AND source = :source`,
    { replacements: { org, source, at } },
  );
}

/** A failure write that fails is logged; the run goes on. */
async function recordFailureSafely(
  org: number,
  source: SiemSource,
  cursor: number | null,
  at: Date,
  error: string,
) {
  try {
    await recordFailure(org, source, cursor, at, error);
  } catch (err) {
    logger.error(
      `SIEM export: could not record the failure of ${source} for organization ${org}: ${errorText(err)}`,
    );
  }
}

const UPSERT_FAILURE = `
  ON CONFLICT (organization_id, source) DO UPDATE SET
    last_attempt_at = EXCLUDED.last_attempt_at,
    last_error = EXCLUDED.last_error`;

/**
 * After an output failed, records its message for every organization of the
 * source that has rows waiting, cursor unchanged. Reads no rows and builds no
 * events, so it costs one statement per source (one per organization for the
 * ledger, which row-level security scopes per organization).
 */
async function markWaiting(
  source: SiemSource,
  startId: number,
  cutoff: Date,
  at: Date,
  error: string,
): Promise<number> {
  const table = SOURCE_TABLE[source];
  if (table === "audit_ledger") {
    const waiting = await sequelize.transaction({ readOnly: true }, async (transaction) => {
      const orgs = await select<{ id: number; cursor: string }>(
        `SELECT o.id, coalesce(p.exported_through, :startId) AS cursor
           FROM organizations o
           LEFT JOIN ai_gateway_siem_export_progress p
             ON p.organization_id = o.id AND p.source = 'audit_ledger'`,
        { startId },
        transaction,
      );
      const found: { org: number; cursor: number }[] = [];
      for (const o of orgs) {
        const org = Number(o.id);
        await scopeToOrganization(org, transaction);
        const [row] = await select<{ found: boolean }>(
          `SELECT EXISTS (SELECT 1 FROM audit_ledger
                           WHERE organization_id = :org AND id > :cursor
                             AND occurred_at < :cutoff) AS found`,
          { org, cursor: Number(o.cursor), cutoff },
          transaction,
        );
        if (row?.found) found.push({ org, cursor: Number(o.cursor) });
      }
      return found;
    });
    for (const w of waiting) await recordFailure(w.org, source, w.cursor, at, error);
    return waiting.length;
  }

  const sql =
    source === "agent_action_final"
      ? `INSERT INTO ai_gateway_siem_export_progress
           (organization_id, source, exported_through, last_attempt_at, last_error)
         SELECT o.id, :source,
                coalesce(p.exported_through,
                         (SELECT coalesce(max(s.seq), 0) FROM ai_gateway_log_seals s
                           WHERE s.organization_id = o.id AND s.log_type = 'agent_control'
                             AND s.through_id <= :startId)),
                :at, :error
           FROM organizations o
           LEFT JOIN ai_gateway_siem_export_progress p
             ON p.organization_id = o.id AND p.source = :source
          WHERE EXISTS (SELECT 1 FROM ai_gateway_log_seals s
                         WHERE s.organization_id = o.id AND s.log_type = 'agent_control'
                           AND CASE WHEN p.exported_through IS NULL THEN s.through_id > :startId
                                    ELSE s.seq > p.exported_through END)
         ${UPSERT_FAILURE}
         RETURNING organization_id`
      : `INSERT INTO ai_gateway_siem_export_progress
           (organization_id, source, exported_through, last_attempt_at, last_error)
         SELECT o.id, :source, coalesce(p.exported_through, :startId), :at, :error
           FROM organizations o
           LEFT JOIN ai_gateway_siem_export_progress p
             ON p.organization_id = o.id AND p.source = :source
          WHERE EXISTS (SELECT 1 FROM ${table} t
                         WHERE t.organization_id = o.id
                           AND t.id > coalesce(p.exported_through, :startId)
                           AND t.created_at < :cutoff)
         ${UPSERT_FAILURE}
         RETURNING organization_id`;
  const [rows] = (await sequelize.query(sql, {
    replacements: { source, startId, cutoff, at, error },
  })) as [unknown[], unknown];
  return rows.length;
}

// ---------------------------------------------------------------- run

type Step =
  | { kind: "done"; sent: number; error: boolean }
  | { kind: "outputFailed"; message: string }
  | { kind: "outOfTime" };

/**
 * One organization and source: read, build, send, record. Any error other
 * than a failed send is recorded as the source's fixed read message, so one
 * bad row or write never stops the run.
 */
async function exportTarget(
  source: SiemSource,
  target: { id: number; exported_through: string | null; last_error: string | null },
  ctx: {
    config: SiemConfig;
    outputs: SiemOutput[];
    deployment: string;
    now: () => Date;
    startId: number;
    cutoff: Date;
    deadline: number;
    sendFloorMs: number;
    /** Nothing was sent yet in this run. */
    firstSend: boolean;
    limit: number;
  },
): Promise<Step> {
  const org = Number(target.id);
  const hasProgress = target.exported_through !== null;
  let cursor: number | null = hasProgress ? Number(target.exported_through) : null;
  try {
    if (cursor === null) cursor = await initialCursor(source, org, ctx.startId);
    const batch =
      source === "agent_action_final"
        ? await readSeals(org, cursor, ctx.limit)
        : await readRows(source, org, cursor, ctx.limit, ctx.cutoff, ctx.config.includePrompts);

    const changed = batch.through !== cursor || batch.rows.length > 0 || batch.pending;
    // Nothing new: an existing cursor needs no write, except to clear the
    // message of an earlier failure that is over; a new cursor is pinned.
    if (!changed && hasProgress) {
      if (target.last_error) await clearError(org, source, ctx.now());
      return { kind: "done", sent: 0, error: false };
    }

    const lines = batch.rows.map((row) =>
      buildEvent(source, row, {
        includePrompts: ctx.config.includePrompts,
        deployment: ctx.deployment,
      }),
    );
    if (lines.length) {
      // Too little of the run left: end it before sending rather than cut the
      // send short and record a failure for a send that may still succeed.
      if (ctx.deadline - Date.now() < ctx.sendFloorMs) return { kind: "outOfTime" };
      const send = await sendAll(ctx.outputs, lines, ctx.deadline, org, source);
      const cutKey = `${org}:${source}`;
      if (send.kind === "outOfTime") {
        // The run's first send had nearly the whole budget: the output hangs
        // (stdout has no timeout of its own) or cannot take a batch in a run.
        if (ctx.firstSend) {
          deadlineCuts.delete(cutKey);
          await recordFailureSafely(org, source, cursor, ctx.now(), send.message);
          return { kind: "outputFailed", message: send.message };
        }
        if (deadlineCuts.get(cutKey) !== cursor) {
          deadlineCuts.set(cutKey, cursor);
          return { kind: "outOfTime" };
        }
        // Cut twice at the same cursor: this target is stuck. Show it on this
        // target only; the output is not down for everyone.
        deadlineCuts.delete(cutKey);
        await recordFailureSafely(org, source, cursor, ctx.now(), send.message);
        return { kind: "done", sent: 0, error: true };
      }
      deadlineCuts.delete(cutKey);
      if (send.kind === "failed") {
        await recordFailureSafely(org, source, cursor, ctx.now(), send.message);
        return { kind: "outputFailed", message: send.message };
      }
    }

    if (batch.pending) {
      logger.warn(
        `SIEM export: organization ${org} has a ledger entry with a pending hash after id ${batch.through}`,
      );
    }
    await recordProgress(org, source, ctx.now(), {
      through: batch.through,
      missing: batch.missing,
      // Pinning a new organization's starting point sends nothing.
      success: lines.length > 0 || (hasProgress && batch.through !== cursor),
      error: batch.pending ? PENDING_ERROR : null,
    });
    return { kind: "done", sent: lines.length, error: batch.pending };
  } catch (err) {
    logger.error(`SIEM export: ${source} of organization ${org} failed: ${errorText(err)}`);
    await recordFailureSafely(org, source, cursor, ctx.now(), readError(source));
    return { kind: "done", sent: 0, error: true };
  }
}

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

    const budgetMs = config.maxSecondsPerRun * 1000;
    const deadline = Date.now() + budgetMs;
    const sendFloorMs = Math.min(SEND_FLOOR_MS, budgetMs / 2);
    const cutoff = new Date(now().getTime() - config.lagSeconds * 1000);
    const starts = await ensureStart(config.startFrom);
    let remaining = config.maxRowsPerRun;
    let errors = 0;
    let outputFailure: string | null = null;

    sources: for (const source of SIEM_SOURCES) {
      // Organizations that went longest without a successful batch go first.
      const targets = await select<{
        id: number;
        exported_through: string | null;
        last_error: string | null;
      }>(
        `SELECT o.id, p.exported_through, p.last_error
           FROM organizations o
           LEFT JOIN ai_gateway_siem_export_progress p
             ON p.organization_id = o.id AND p.source = :source
          ORDER BY p.last_success_at ASC NULLS FIRST, o.id`,
        { source },
      );
      for (const target of targets) {
        if (remaining <= 0 || Date.now() >= deadline) break sources;
        const step = await exportTarget(source, target, {
          config,
          outputs,
          deployment,
          now,
          startId: starts[source],
          cutoff,
          deadline,
          sendFloorMs,
          firstSend: remaining === config.maxRowsPerRun,
          limit: Math.min(config.maxRowsPerSource, remaining),
        });
        if (step.kind === "outOfTime") break sources;
        if (step.kind === "outputFailed") {
          errors += 1;
          outputFailure = step.message;
          break sources;
        }
        if (step.error) errors += 1;
        sent[source] += step.sent;
        remaining -= step.sent;
      }
    }

    // An output that failed is likely down for every organization: send
    // nothing more this run, and show the failure to every organization with
    // rows waiting rather than only to the few tried before the budget ran out.
    if (outputFailure) {
      for (const source of SIEM_SOURCES) {
        try {
          await markWaiting(source, starts[source], cutoff, now(), outputFailure);
        } catch (err) {
          logger.error(
            `SIEM export: could not mark the organizations waiting on ${source}: ${errorText(err)}`,
          );
        }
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
