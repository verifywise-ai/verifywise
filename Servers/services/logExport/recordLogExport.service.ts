/**
 * Record step of the locked log copy (RFI gap B4b): runs after the upload
 * succeeded and advances ai_gateway_log_exports from the run's manifest.
 *
 * exported_through moves only along ranges that continue the stored value
 * without a gap (advanceProgress), so a retried or stale manifest never skips
 * anything. Advancing it is what lets the gateway's retention cleanup delete
 * those rows, so a failed run must never get here with a manifest: it records
 * only last_attempt_at and a short last_error.
 */
import { promises as fs } from "fs";
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { advanceProgress, sanitizeErrorMessage } from "./format";
import { GATEWAY_LOG_TYPES, LOG_TYPES, Manifest, ManifestRange } from "./types";

export { advanceProgress };

export interface RecordOptions {
  /** The run's manifest.json. May be empty when recording a failure. */
  manifestPath: string;
  /** Set when the run failed: records the attempt and this message only. */
  error?: string;
}

const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/** Parses and checks a manifest; throws a short message when it is not one. */
export function parseManifest(raw: string): Manifest {
  let data: any;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("manifest is not valid JSON");
  }
  if (!data || data.version !== 1 || !Array.isArray(data.ranges) || !Array.isArray(data.files)) {
    throw new Error("manifest is not a version 1 manifest");
  }
  for (const r of data.ranges) {
    const ok =
      r &&
      isCount(r.organizationId) &&
      r.organizationId > 0 &&
      LOG_TYPES.includes(r.logType) &&
      isCount(r.from) &&
      r.from >= 1 &&
      isCount(r.through) &&
      r.through >= r.from - 1 &&
      isCount(r.rowsPruned);
    if (!ok) throw new Error("manifest has an invalid range");
  }
  return data as Manifest;
}

async function readManifest(path: string): Promise<Manifest> {
  let raw: string;
  try {
    raw = await fs.readFile(path, "utf8");
  } catch {
    throw new Error("manifest cannot be read");
  }
  return parseManifest(raw);
}

function group(ranges: ManifestRange[]): Map<string, ManifestRange[]> {
  const byKey = new Map<string, ManifestRange[]>();
  for (const r of ranges) {
    const key = `${r.organizationId}:${r.logType}`;
    byKey.set(key, [...(byKey.get(key) ?? []), r]);
  }
  return byKey;
}

async function recordSuccess(manifest: Manifest): Promise<void> {
  await sequelize.transaction(async (transaction: Transaction) => {
    for (const ranges of group(manifest.ranges).values()) {
      const { organizationId, logType } = ranges[0];
      const [row] = (await sequelize.query(
        `SELECT exported_through FROM ai_gateway_log_exports
          WHERE organization_id = :organizationId AND log_type = :logType
          FOR UPDATE`,
        { replacements: { organizationId, logType }, type: QueryTypes.SELECT, transaction },
      )) as { exported_through: string | number }[];
      const stored = row ? Number(row.exported_through) : 0;
      const next = advanceProgress(stored, ranges);
      // Ranges the run copied that continue the stored value; a replay of an
      // already recorded manifest adds nothing again.
      const applied = ranges.filter((r) => r.from > stored && r.through <= next);
      const rowsPruned = applied.reduce((sum, r) => sum + r.rowsPruned, 0);
      const outOfStep = next === stored && ranges.some((r) => r.through > stored);

      await sequelize.query(
        `INSERT INTO ai_gateway_log_exports
           (organization_id, log_type, exported_through, rows_pruned_before_copy,
            last_success_at, last_attempt_at, last_error)
         SELECT :organizationId, :logType, :next, :rowsPruned,
                CASE WHEN :outOfStep THEN NULL ELSE now() END, now(), :error
          WHERE EXISTS (SELECT 1 FROM organizations WHERE id = :organizationId)
         ON CONFLICT (organization_id, log_type) DO UPDATE SET
           exported_through = GREATEST(ai_gateway_log_exports.exported_through, EXCLUDED.exported_through),
           rows_pruned_before_copy = ai_gateway_log_exports.rows_pruned_before_copy
                                     + EXCLUDED.rows_pruned_before_copy,
           last_success_at = coalesce(EXCLUDED.last_success_at, ai_gateway_log_exports.last_success_at),
           last_attempt_at = EXCLUDED.last_attempt_at,
           last_error = EXCLUDED.last_error`,
        {
          replacements: {
            organizationId,
            logType,
            next,
            rowsPruned,
            outOfStep,
            error: outOfStep
              ? "copy out of step: the run did not continue the stored progress"
              : null,
          },
          transaction,
        },
      );
    }
  });
}

/**
 * Records a failed run on every organization and log type the copy covers:
 * rows already tracked, organizations with seals, and the manifest's ranges
 * when there is one. Progress and last_success_at stay as they are.
 */
async function recordFailure(message: string, manifest: Manifest | null): Promise<void> {
  const keys = manifest ? manifest.ranges.map((r) => [r.organizationId, r.logType]) : [];
  await sequelize.query(
    `WITH targets AS (
       SELECT organization_id, log_type FROM ai_gateway_log_exports
       UNION
       SELECT DISTINCT organization_id, log_type FROM ai_gateway_log_seals
        WHERE log_type IN (:gatewayTypes)
       UNION
       SELECT (k->>0)::int, k->>1 FROM jsonb_array_elements(CAST(:keys AS jsonb)) k
     )
     INSERT INTO ai_gateway_log_exports (organization_id, log_type, last_attempt_at, last_error)
     SELECT t.organization_id, t.log_type, now(), :message
       FROM targets t
      WHERE EXISTS (SELECT 1 FROM organizations o WHERE o.id = t.organization_id)
     ON CONFLICT (organization_id, log_type) DO UPDATE SET
       last_attempt_at = EXCLUDED.last_attempt_at,
       last_error = EXCLUDED.last_error`,
    {
      replacements: {
        gatewayTypes: [...GATEWAY_LOG_TYPES],
        keys: JSON.stringify(keys),
        message,
      },
    },
  );
}

export async function recordLogExport({ manifestPath, error }: RecordOptions): Promise<void> {
  if (error !== undefined) {
    let manifest: Manifest | null = null;
    if (manifestPath) {
      try {
        manifest = await readManifest(manifestPath);
      } catch {
        // A failed run may not have produced a usable manifest.
      }
    }
    await recordFailure(sanitizeErrorMessage(error), manifest);
    return;
  }
  if (!manifestPath) throw new Error("manifest path is required");
  await recordSuccess(await readManifest(manifestPath));
}
