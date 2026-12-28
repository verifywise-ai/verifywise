import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { MrmValidationModel } from "../domain.layer/models/mrm/mrmValidation.model";
import {
  MrmValidationStage,
  MrmValidationTrigger,
  MrmModelRole,
} from "../domain.layer/enums/mrm.enum";
import { MrmRevalidationTriggerSource } from "../domain.layer/enums/mrmMonitoring.enum";
import { ModelInventoryStatus } from "../domain.layer/enums/model-inventory-status.enum";
import { createValidationQuery } from "./mrm.utils";
import { ConflictException } from "../domain.layer/exceptions/custom.exception";

/**
 * MRM (Model Risk Management) — Branch 3 (revalidation triggers) data-access +
 * the unified trigger util.
 *
 * The 4 trigger sources (breach, material_change, tier_increase, scheduled) all
 * converge on ONE task-creation path: `triggerRevalidation`. Every firing is
 * recorded in the mrm_revalidation_events audit log — including no-ops where a
 * revalidation was already open for the model.
 *
 * Every query is tenant-isolated: `WHERE organization_id = :organizationId`.
 * Table names are UNQUALIFIED — the `search_path = verifywise` afterConnect hook
 * resolves the schema. Thin controllers call into these functions; all SQL lives
 * here per the backend Layer Flow.
 */

// PostgreSQL SQLSTATE for unique_violation (the one-active-validation partial
// unique index breach).
const PG_UNIQUE_VIOLATION = "23505";

// The stable key in a validation's report JSONB under which trigger-fired
// reasons are appended (so the open task carries the full list of what pushed
// for its revalidation, and the mrm_validations report is never clobbered).
const REVALIDATION_TRIGGERS_KEY = "revalidation_triggers";

/**
 * Map a trigger source to the mrm_validations.trigger enum:
 *   breach          -> breach
 *   tier_increase   -> change
 *   material_change -> change
 *   scheduled       -> periodic
 */
export function triggerSourceToValidationTrigger(
  source: MrmRevalidationTriggerSource,
): MrmValidationTrigger {
  switch (source) {
    case MrmRevalidationTriggerSource.BREACH:
      return MrmValidationTrigger.BREACH;
    case MrmRevalidationTriggerSource.SCHEDULED:
      return MrmValidationTrigger.PERIODIC;
    case MrmRevalidationTriggerSource.TIER_INCREASE:
    case MrmRevalidationTriggerSource.MATERIAL_CHANGE:
      return MrmValidationTrigger.CHANGE;
    default: {
      // Exhaustiveness guard: if a new MrmRevalidationTriggerSource value is
      // added and not handled above, `source` is no longer `never` and this
      // assignment fails to compile instead of silently mapping the new source
      // to CHANGE. The runtime fallback is intentional.
      const exhaustiveCheck: never = source;
      throw new Error(`Unhandled MrmRevalidationTriggerSource: ${String(exhaustiveCheck)}`);
    }
  }
}

/**
 * The open (non-validated) validation for a model, if any. Org-scoped. The
 * partial-unique index guarantees at most one, but ORDER BY id keeps this
 * deterministic even before the index is in place.
 */
export const getOpenValidationForModelQuery = async (
  organizationId: number,
  modelInventoryId: number,
  transaction?: Transaction,
): Promise<MrmValidationModel | null> => {
  const rows = (await sequelize.query(
    `SELECT * FROM mrm_validations
      WHERE organization_id = :organizationId
        AND model_inventory_id = :modelInventoryId
        AND stage <> :validated
      ORDER BY id ASC
      LIMIT 1`,
    {
      replacements: {
        organizationId,
        modelInventoryId,
        validated: MrmValidationStage.VALIDATED,
      },
      mapToModel: true,
      model: MrmValidationModel,
      transaction,
    },
  )) as MrmValidationModel[];
  return rows[0] ?? null;
};

/**
 * The user id assigned as the model's validator (from mrm_model_roles), or null
 * when unassigned. Deterministic: lowest id wins if somehow duplicated.
 */
export const getModelValidatorIdQuery = async (
  organizationId: number,
  modelInventoryId: number,
  transaction?: Transaction,
): Promise<number | null> => {
  const rows = (await sequelize.query(
    `SELECT r.user_id FROM mrm_model_roles r
       JOIN organization_members om
         ON om.user_id = r.user_id AND om.organization_id = :organizationId
      WHERE r.organization_id = :organizationId
        AND r.model_inventory_id = :modelInventoryId
        AND r.role = :role
      ORDER BY r.id ASC
      LIMIT 1`,
    {
      replacements: {
        organizationId,
        modelInventoryId,
        role: MrmModelRole.VALIDATOR,
      },
      type: QueryTypes.SELECT,
      transaction,
    },
  )) as { user_id: number | null }[];
  return rows[0]?.user_id ?? null;
};

/**
 * Append a trigger reason to an already-open validation's report JSONB under the
 * `revalidation_triggers` array — the least-invasive annotation (the validation
 * trigger enum can hold only ONE value, so the report array records the full
 * history of what pushed for this revalidation). The existing report sections
 * are preserved (jsonb concat merges at the top level). Idempotency of the array
 * itself is not required — each firing is a distinct dated entry.
 *
 * The read-modify-write (existing_array || new_entry) is serialized with a
 * SELECT ... FOR UPDATE row lock taken in the same transaction BEFORE the
 * UPDATE. Without it, two concurrent transactions each computing the concat
 * from the same pre-update value would silently drop one entry. The lock forces
 * the second appender to wait until the first commits, so it appends onto the
 * already-extended array.
 */
export const appendRevalidationReasonQuery = async (
  organizationId: number,
  validationId: number,
  entry: { source: MrmRevalidationTriggerSource; reason: string; at: string },
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `SELECT id FROM mrm_validations
      WHERE organization_id = :organizationId AND id = :validationId
      FOR UPDATE`,
    {
      replacements: { organizationId, validationId },
      transaction,
    },
  );
  await sequelize.query(
    `UPDATE mrm_validations
        SET report = jsonb_set(
              COALESCE(report, '{}'::jsonb),
              ARRAY[:key],
              COALESCE(report -> :key, '[]'::jsonb) || :entry::jsonb,
              true
            ),
            updated_at = :now
      WHERE organization_id = :organizationId AND id = :validationId`,
    {
      replacements: {
        organizationId,
        validationId,
        key: REVALIDATION_TRIGGERS_KEY,
        entry: JSON.stringify(entry),
        now: new Date(),
      },
      transaction,
    },
  );
};

/**
 * Clear the model's revalidation SEED flag (set by Branch 2 on breach). Called
 * once a real revalidation task exists so the fast indicator does not linger.
 * Idempotent — safe when the flag was never set.
 */
export const clearRevalidationFlagQuery = async (
  organizationId: number,
  modelInventoryId: number,
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE model_inventories
        SET mrm_revalidation_flagged = false,
            mrm_revalidation_flagged_at = NULL,
            mrm_revalidation_reason = NULL,
            updated_at = :now
      WHERE organization_id = :organizationId AND id = :modelInventoryId`,
    {
      replacements: { organizationId, modelInventoryId, now: new Date() },
      transaction,
    },
  );
};

/**
 * Append-only audit write: record ONE revalidation-trigger firing. Written for
 * EVERY firing, including no-ops (created_validation = false). Never throws to
 * the caller in a way that would roll back the task creation — kept inside the
 * same transaction as the task write so the audit and the task commit together.
 */
export const recordRevalidationEventQuery = async (
  organizationId: number,
  modelInventoryId: number,
  input: {
    trigger_source: MrmRevalidationTriggerSource;
    reason: string | null;
    resulting_validation_id: number | null;
    created_validation: boolean;
    source_ref?: Record<string, unknown> | null;
  },
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `INSERT INTO mrm_revalidation_events
       (organization_id, model_inventory_id, trigger_source, reason,
        resulting_validation_id, created_validation, source_ref, fired_at, created_at)
     VALUES
       (:organizationId, :modelInventoryId, :triggerSource, :reason,
        :resultingValidationId, :createdValidation, :sourceRef, :now, :now)`,
    {
      replacements: {
        organizationId,
        modelInventoryId,
        triggerSource: input.trigger_source,
        reason: input.reason,
        resultingValidationId: input.resulting_validation_id,
        createdValidation: input.created_validation,
        sourceRef: input.source_ref ? JSON.stringify(input.source_ref) : null,
        now: new Date(),
      },
      transaction,
    },
  );
};

export interface TriggerRevalidationResult {
  created_validation: boolean;
  validation_id: number | null;
}

/**
 * The ONE task-creation path all 4 trigger sources call.
 *
 * - No open validation for the model -> create a new mrm_validations row
 *   (stage not_started, trigger mapped from the source), routed to the model's
 *   validator (null if unassigned). Record a revalidation event with
 *   created_validation = true. Clear the seed flag if it was set.
 * - An open validation already exists -> do NOT create a second. Append the
 *   reason to the open validation's report `revalidation_triggers` array. Record
 *   a revalidation event with created_validation = false pointing at the
 *   already-open task.
 *
 * Idempotent and safe under the one-active-validation partial unique index: a
 * concurrent create that races and hits a 23505 is caught and re-resolved down
 * the "already-open" annotate path (no second task, audit still written).
 *
 * Deterministic, org-scoped, transaction-aware. When no transaction is passed,
 * one is opened internally so the task write + audit write commit atomically.
 */
export const triggerRevalidation = async (
  organizationId: number,
  modelInventoryId: number,
  source: MrmRevalidationTriggerSource,
  reason: string,
  sourceRef?: Record<string, unknown> | null,
  transaction?: Transaction,
  options?: { next_due?: Date | null },
): Promise<TriggerRevalidationResult> => {
  const ownTx = transaction === undefined;
  const tx = transaction ?? (await sequelize.transaction());
  try {
    const result = await runTriggerRevalidation(
      organizationId,
      modelInventoryId,
      source,
      reason,
      sourceRef ?? null,
      tx,
      options?.next_due ?? null,
    );
    if (ownTx) await tx.commit();
    return result;
  } catch (error) {
    if (ownTx) await tx.rollback();
    throw error;
  }
};

/**
 * Give an open validation a due date when it has none. Used when a scheduled
 * review lapses while a validation opened by another trigger is still open, so
 * the overdue sweep can track it. A date already set is kept.
 */
async function fillOpenValidationNextDueQuery(
  organizationId: number,
  validationId: number,
  nextDue: Date | null,
  tx: Transaction,
): Promise<void> {
  if (!nextDue) return;
  await sequelize.query(
    `UPDATE mrm_validations
        SET next_due = COALESCE(next_due, :nextDue)
      WHERE organization_id = :organizationId AND id = :validationId`,
    { replacements: { organizationId, validationId, nextDue }, transaction: tx },
  );
}

/**
 * Inner body — always runs inside a transaction. Split out so both the internal
 * and caller-supplied transaction paths share one implementation.
 */
async function runTriggerRevalidation(
  organizationId: number,
  modelInventoryId: number,
  source: MrmRevalidationTriggerSource,
  reason: string,
  sourceRef: Record<string, unknown> | null,
  tx: Transaction,
  nextDue: Date | null = null,
): Promise<TriggerRevalidationResult> {
  const firedAtIso = new Date().toISOString();

  // Already open? -> annotate + record a no-op event.
  const open = await getOpenValidationForModelQuery(organizationId, modelInventoryId, tx);
  if (open) {
    await fillOpenValidationNextDueQuery(organizationId, open.id!, nextDue, tx);
    await appendRevalidationReasonQuery(
      organizationId,
      open.id!,
      { source, reason, at: firedAtIso },
      tx,
    );
    await recordRevalidationEventQuery(
      organizationId,
      modelInventoryId,
      {
        trigger_source: source,
        reason,
        resulting_validation_id: open.id!,
        created_validation: false,
        source_ref: sourceRef,
      },
      tx,
    );
    return { created_validation: false, validation_id: open.id! };
  }

  // None open -> try to create a new not_started task routed to the validator.
  const validatorId = await getModelValidatorIdQuery(organizationId, modelInventoryId, tx);

  // SAVEPOINT around the INSERT: if it hits the one-active-validation unique index
  // (a concurrent trigger opened the task between our SELECT and INSERT), Postgres
  // poisons the whole transaction — every later statement, including the recovery
  // SELECT, would fail with "current transaction is aborted". Rolling back to the
  // savepoint restores a usable transaction so the annotate fallback can run and
  // the audit event is still written.
  const SAVEPOINT = "mrm_reval_insert";
  await sequelize.query(`SAVEPOINT ${SAVEPOINT}`, { transaction: tx });
  try {
    const created = await createValidationQuery(
      modelInventoryId,
      organizationId,
      {
        stage: MrmValidationStage.NOT_STARTED,
        trigger: triggerSourceToValidationTrigger(source),
        validator_id: validatorId,
        next_due: nextDue,
      },
      tx,
    );
    await sequelize.query(`RELEASE SAVEPOINT ${SAVEPOINT}`, { transaction: tx });

    // Stamp the first trigger reason into the new task's report array (same
    // annotation path as later firings), so the task always carries its full
    // trigger history regardless of how many times it fires.
    await appendRevalidationReasonQuery(
      organizationId,
      created.id!,
      { source, reason, at: firedAtIso },
      tx,
    );

    await recordRevalidationEventQuery(
      organizationId,
      modelInventoryId,
      {
        trigger_source: source,
        reason,
        resulting_validation_id: created.id!,
        created_validation: true,
        source_ref: sourceRef,
      },
      tx,
    );

    await clearRevalidationFlagQuery(organizationId, modelInventoryId, tx);

    return { created_validation: true, validation_id: created.id! };
  } catch (error) {
    // Race fallback: a concurrent trigger opened the task between our SELECT and
    // INSERT. createValidationQuery re-wraps the unique-violation (23505) as a
    // ConflictException on mrm_validations. Roll back to the savepoint to un-poison
    // the transaction, then re-resolve as the already-open annotate path so we never
    // create a second task and the audit is still written.
    const isOneActiveConflict =
      (error instanceof ConflictException &&
        (error as any)?.metadata?.resource === "mrm_validations") ||
      (error as any)?.original?.code === PG_UNIQUE_VIOLATION;
    if (isOneActiveConflict) {
      await sequelize.query(`ROLLBACK TO SAVEPOINT ${SAVEPOINT}`, { transaction: tx });
      const raced = await getOpenValidationForModelQuery(organizationId, modelInventoryId, tx);
      if (raced) {
        await fillOpenValidationNextDueQuery(organizationId, raced.id!, nextDue, tx);
        await appendRevalidationReasonQuery(
          organizationId,
          raced.id!,
          { source, reason, at: firedAtIso },
          tx,
        );
        await recordRevalidationEventQuery(
          organizationId,
          modelInventoryId,
          {
            trigger_source: source,
            reason,
            resulting_validation_id: raced.id!,
            created_validation: false,
            source_ref: sourceRef,
          },
          tx,
        );
        return { created_validation: false, validation_id: raced.id! };
      }
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Scheduled sweep (BullMQ daily job)
// ---------------------------------------------------------------------------

export interface DueValidationRow {
  model_inventory_id: number;
  next_due: Date | null;
}

/**
 * Models whose periodic review has come due: the latest signed-off validation's
 * next_due (set at sign-off from the tier) has passed, and no validation is open
 * for the model. Retired models are skipped, since a decommissioned model is no
 * longer reviewed. Org-scoped.
 *
 * A model whose open validation already has a due date is left out: that
 * review is the next cycle, and getDueRevalidationsQuery handles it if it idles.
 * An open validation with no due date (opened by a breach, a tier increase, a
 * change or a manual start) is included, so the sweep can annotate it and give
 * it the missed due date; otherwise neither query would ever see it.
 */
export const getLapsedScheduledReviewsQuery = async (
  organizationId: number,
  now: Date,
): Promise<DueValidationRow[]> => {
  return (await sequelize.query(
    `SELECT latest.model_inventory_id, latest.next_due
       FROM (
         SELECT DISTINCT ON (v.model_inventory_id) v.model_inventory_id, v.next_due
           FROM mrm_validations v
          WHERE v.organization_id = :organizationId
            AND v.stage = :validated
          ORDER BY v.model_inventory_id, v.signed_off_at DESC NULLS LAST, v.id DESC
       ) latest
       JOIN model_inventories mi
         ON mi.id = latest.model_inventory_id AND mi.organization_id = :organizationId
      WHERE latest.next_due IS NOT NULL
        AND latest.next_due <= :now
        AND mi.status IS DISTINCT FROM :retired
        AND NOT EXISTS (
          SELECT 1 FROM mrm_validations o
           WHERE o.organization_id = :organizationId
             AND o.model_inventory_id = latest.model_inventory_id
             AND o.stage <> :validated
             AND o.next_due IS NOT NULL
        )
      ORDER BY latest.model_inventory_id ASC`,
    {
      replacements: {
        organizationId,
        now,
        validated: MrmValidationStage.VALIDATED,
        retired: ModelInventoryStatus.RETIRED,
      },
      type: QueryTypes.SELECT,
    },
  )) as DueValidationRow[];
};

/**
 * Models with an OVERDUE + IDLE validation whose next_due has passed — org-scoped.
 * These are the periodic-revalidation candidates for the sweep.
 *
 * "Idle" is the key narrowing: the sweep only fires for validations still at
 * stage = 'not_started'. A validation that is IN_VALIDATION or UNDER_REVIEW is
 * being actively worked — annotating it daily with a spurious "periodic
 * revalidation due" nudge would be noise, so those are deliberately excluded.
 * A not_started task that is now past its next_due is the real "nobody has
 * picked this up yet" case the nudge is meant for.
 *
 * Once per lifecycle: a validation whose overdue alert has been claimed
 * (overdue_notified_at set, see notifyRevalidationDue) is skipped, so the sweep
 * annotates it and records a revalidation event once, not on every daily run.
 * The sweep claims that column right after annotating, so the two stay in step.
 */
export const getDueRevalidationsQuery = async (
  organizationId: number,
  now: Date,
): Promise<DueValidationRow[]> => {
  return (await sequelize.query(
    `SELECT model_inventory_id, next_due
       FROM mrm_validations
      WHERE organization_id = :organizationId
        AND stage = :notStarted
        AND next_due IS NOT NULL
        AND next_due <= :now
        AND overdue_notified_at IS NULL
      ORDER BY model_inventory_id ASC`,
    {
      replacements: {
        organizationId,
        notStarted: MrmValidationStage.NOT_STARTED,
        now,
      },
      type: QueryTypes.SELECT,
    },
  )) as DueValidationRow[];
};
