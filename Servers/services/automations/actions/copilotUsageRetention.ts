import { QueryTypes } from "sequelize";
import { sequelize } from "../../../database/db";
import { lockConnection } from "../../../extensions/copilot-usage/connection.service";
import {
  FORMER_PEOPLE_DAYS,
  PROCESSED_DAYS,
  STATS_DAYS,
} from "../../../extensions/copilot-usage/copilotUsage.constants";
import {
  RETENTION_BATCH_SIZE,
  RETENTION_MAX_BATCHES,
  deletedRowCount,
  safeRecordRetentionRun,
} from "../../../utils/dataRetention.utils";
import logger from "../../../utils/logger/fileLogger";
import { getAllOrganizationsQuery } from "../../../utils/organization.utils";
import { inOrganizationQueryScope } from "../../../utils/rlsScope.utils";

/**
 * Copilot usage: the daily deletion of expired results. Occurrences go after the organization's
 * own period, counted from the prompt, or from its check if it was sent before checking began
 * (kept_from): such a prompt can be older than the period when it is flagged. The hashes of
 * handled prompts and the daily counts go after a fixed one, and people once nothing needs
 * them; of those only the hash stays for FORMER_PEOPLE_DAYS. Findings are never changed, so
 * they keep their numbers.
 *
 * It runs for every organization with a connection row, whether the extension is on, off or no
 * longer part of the deployment: what was stored before still has to go.
 *
 * Every batch is its own transaction that locks the connection first, as a save does. So a
 * running sync waits for one batch at most, and nobody who just got an occurrence is deleted.
 * A run that reaches the limit of batches is "capped", and the next day goes on.
 */

/** Stored with a failed run. A database error could quote its statement, so it is not. */
const FAILED = "The cleanup of Copilot usage results did not finish.";

/** Lengths are in hours: a day in a time zone with summer time can have 23 or 25. */
const before = (days: string | number) =>
  `CAST(:now AS timestamptz) - make_interval(hours => 24 * ${days})`;
const TODAY = `CAST(CAST(:now AS timestamptz) AT TIME ZONE 'UTC' AS date)`;

const deleteWhere = (table: string, expired: string) =>
  `DELETE FROM ${table} WHERE organization_id = :orgId AND id IN (
     SELECT x.id FROM ${table} x WHERE x.organization_id = :orgId AND ${expired}
      LIMIT :batchSize)`;

/** A team whose group was not found is still a team. */
const IN_A_TEAM = `EXISTS (SELECT 1 FROM copilot_usage_teams t
  WHERE t.organization_id = x.organization_id AND t.group_id = x.group_id)`;
const FLAGGED = `EXISTS (SELECT 1 FROM copilot_usage_occurrences o
  WHERE o.organization_id = x.organization_id AND o.person_id = x.id)`;

/** In this order: people come last, because they go when their last occurrence is gone. */
const STEPS: Array<{ counts?: "occurrences" | "people"; sql: string }> = [
  {
    counts: "occurrences",
    sql: deleteWhere(
      "copilot_usage_occurrences",
      `COALESCE(x.kept_from, x.occurred_at) < CAST(:cutoff AS timestamptz)`,
    ),
  },
  { sql: deleteWhere("copilot_usage_processed", `x.handled_at < ${before(PROCESSED_DAYS)}`) },
  { sql: deleteWhere("copilot_usage_daily_stats", `x.day < ${TODAY} - ${STATS_DAYS}`) },
  { sql: deleteWhere("copilot_usage_approved_daily", `x.day < ${TODAY} - ${STATS_DAYS}`) },
  {
    sql: deleteWhere("copilot_usage_former_people", `x.updated_at < ${before(FORMER_PEOPLE_DAYS)}`),
  },
  {
    counts: "people",
    // The hash keeps somebody who comes back from being taken for new (people.service.ts).
    sql: `WITH gone AS (
       ${deleteWhere("copilot_usage_people", `NOT ${IN_A_TEAM} AND NOT ${FLAGGED}`)}
       RETURNING organization_id, person_hash)
     INSERT INTO copilot_usage_former_people (organization_id, person_hash, updated_at)
     SELECT organization_id, person_hash, CAST(:now AS timestamptz) FROM gone
     ON CONFLICT (organization_id, person_hash) DO UPDATE SET updated_at = EXCLUDED.updated_at;`,
  },
  {
    sql: `UPDATE copilot_usage_people
             SET name_encrypted = NULL, email_encrypted = NULL, updated_at = now()
           WHERE organization_id = :orgId AND id IN (
             SELECT x.id FROM copilot_usage_people x
              WHERE x.organization_id = :orgId
                AND (x.name_encrypted IS NOT NULL OR x.email_encrypted IS NOT NULL)
                AND NOT ${FLAGGED}
              LIMIT :batchSize);`,
  },
];

/** One batch, with the period as it is now. Null when the organization has no connection row. */
function runBatch(
  orgId: number,
  now: Date,
  sql: string,
): Promise<{ cutoff: string; rows: number } | null> {
  return sequelize.transaction(async (transaction) => {
    await lockConnection(orgId, transaction);
    const [period] = await sequelize.query<{ cutoff: Date }>(
      `SELECT ${before("retention_days")} AS cutoff FROM copilot_usage_connections
        WHERE organization_id = :orgId;`,
      { replacements: { orgId, now }, type: QueryTypes.SELECT, transaction },
    );
    if (!period) return null;
    const cutoff = period.cutoff.toISOString();
    const [, result] = await sequelize.query(sql, {
      replacements: { orgId, now, cutoff, batchSize: RETENTION_BATCH_SIZE },
      transaction,
    });
    return { cutoff, rows: deletedRowCount(result) };
  });
}

/**
 * Deletes what has expired for one organization and records the run. Answers how many
 * occurrences and people were deleted. A failure is recorded, with what went before it, and
 * thrown again.
 */
export function runCopilotUsageRetention(
  orgId: number,
  now: Date = new Date(),
): Promise<{ occurrences: number; people: number }> {
  return inOrganizationQueryScope(orgId, async () => {
    const deleted = { occurrences: 0, people: 0 };
    let cutoff: string | null = null;
    let batches = 0;
    const record = (run: { status: "success" | "capped" | "failed"; error?: string }) =>
      safeRecordRetentionRun({
        organizationId: orgId,
        recordType: "copilot_usage_occurrences",
        cutoff,
        deletedCount: deleted.occurrences,
        ...run,
      });

    const runSteps = async (): Promise<"success" | "capped"> => {
      for (const { counts, sql } of STEPS) {
        let rows = RETENTION_BATCH_SIZE;
        while (rows >= RETENTION_BATCH_SIZE) {
          if (batches >= RETENTION_MAX_BATCHES) return "capped";
          const batch = await runBatch(orgId, now, sql);
          if (!batch) return "success";
          batches += 1;
          ({ cutoff, rows } = batch);
          if (counts) deleted[counts] += rows;
        }
      }
      return "success";
    };

    try {
      const status = await runSteps();
      // No cutoff: there is no connection row, so there was nothing to clean up.
      if (cutoff !== null) await record({ status });
      return deleted;
    } catch (error) {
      await record({ status: "failed", error: FAILED });
      throw error;
    }
  });
}

/** The daily job. One organization's failure does not stop the others. */
export async function runCopilotUsageRetentionAllOrgs(): Promise<void> {
  for (const { id } of await getAllOrganizationsQuery()) {
    if (id === undefined || id === null) continue;
    try {
      const { occurrences, people } = await runCopilotUsageRetention(id);
      if (occurrences > 0 || people > 0) {
        logger.info(
          `Copilot usage retention org ${id}: occurrences=${occurrences} people=${people}`,
        );
      }
    } catch (error) {
      const { name, original } = (error ?? {}) as { name?: string; original?: { code?: string } };
      const cause = [name ?? "unknown error", original?.code].filter(Boolean).join(" ");
      logger.error(`Copilot usage retention failed for org ${id}: ${cause}`);
    }
  }
}
