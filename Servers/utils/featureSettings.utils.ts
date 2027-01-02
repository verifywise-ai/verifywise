/**
 * Feature Settings Utilities
 *
 * Query helpers for the feature_settings table (shared schema with organization_id).
 */

import { sequelize } from "../database/db";
import { Transaction } from "sequelize";
import { CustomException } from "../domain.layer/exceptions/custom.exception";
import { isRawPromptStoreOn } from "./rawPromptStoreState.utils";

/** The settings of /api/feature-settings. Webhooks have an API of their own. */
interface FeatureSettingsRow {
  id: number;
  lifecycle_enabled: boolean;
  audit_ledger_enabled: boolean;
  skill_second_approver_required: boolean;
  updated_at: string;
  updated_by: number | null;
}

interface FeatureSettingsUpdates {
  lifecycle_enabled?: boolean;
  audit_ledger_enabled?: boolean;
  skill_second_approver_required?: boolean;
  /** Saved here because the row is shared. Turned on, it also gets the time. */
  webhooks_enabled?: boolean;
  updated_by?: number;
}

const COLUMNS = `id, organization_id, lifecycle_enabled, audit_ledger_enabled, updated_at,
  updated_by, skill_second_approver_required`;

/**
 * Get feature settings for an organization. The row exists only once a setting
 * has been saved (updateFeatureSettingsQuery); until then this answers the
 * table's defaults.
 */
export async function getFeatureSettingsQuery(
  organizationId: number,
  transaction?: Transaction,
): Promise<FeatureSettingsRow> {
  const [rows] = await sequelize.query(
    `SELECT ${COLUMNS} FROM feature_settings WHERE organization_id = :organizationId LIMIT 1`,
    { replacements: { organizationId }, ...(transaction ? { transaction } : {}) },
  );

  if ((rows as any[]).length === 0) {
    return {
      id: 1,
      lifecycle_enabled: true,
      audit_ledger_enabled: true,
      skill_second_approver_required: false,
      updated_at: new Date().toISOString(),
      updated_by: null,
    };
  }

  return (rows as any[])[0];
}

/**
 * Makes saves of an organization's settings wait for each other until the
 * transaction ends. The table has no unique key on organization_id: without this,
 * two first saves at once would each find no row and create one. The AI Gateway
 * takes the same lock when it switches the raw prompt store on
 * (AIGateway/src/crud/guardrails.py).
 */
export async function lockFeatureSettings(
  organizationId: number,
  transaction: Transaction,
): Promise<void> {
  await sequelize.query(
    `SELECT pg_advisory_xact_lock(hashtext('feature_settings'), :organizationId)`,
    { replacements: { organizationId }, transaction },
  );
}

/**
 * Save feature settings for an organization and return the saved row. The first
 * save creates the row, with the table's defaults for settings that were not
 * sent. Runs in the caller's transaction, or in its own.
 *
 * Throws a CustomException, and saves nothing, when the audit ledger is to be
 * turned off while original AI Gateway prompts are kept (409), or while that
 * cannot be told (503): every read of an original is recorded in the ledger.
 */
export async function updateFeatureSettingsQuery(
  organizationId: number,
  updates: FeatureSettingsUpdates,
  transaction?: Transaction,
): Promise<FeatureSettingsRow> {
  if (!transaction) {
    return sequelize.transaction((own) => updateFeatureSettingsQuery(organizationId, updates, own));
  }

  const values: Record<string, boolean | number> = {};
  for (const column of [
    "lifecycle_enabled",
    "audit_ledger_enabled",
    "skill_second_approver_required",
    "webhooks_enabled",
    "updated_by",
  ] as const) {
    const value = updates[column];
    if (value !== undefined) values[column] = value;
  }
  const settings = Object.keys(values).map((column) => ({ column, value: `:${column}` }));
  if (updates.webhooks_enabled) {
    // Not now(), which is from before a wait for the lock.
    settings.push({ column: "webhooks_enabled_at", value: "clock_timestamp()" });
  }
  const options = { replacements: { organizationId, ...values }, transaction };

  // The check below still holds at the commit.
  await lockFeatureSettings(organizationId, transaction);

  if (updates.audit_ledger_enabled === false) {
    await assertLedgerCanBeTurnedOff(organizationId, transaction);
  }

  // Every row, should an organization have more than one, so that reads agree.
  const [updated] = await sequelize.query(
    `UPDATE feature_settings
     SET ${[...settings.map(({ column, value }) => `${column} = ${value}`), "updated_at = NOW()"].join(", ")}
     WHERE organization_id = :organizationId
     RETURNING ${COLUMNS}`,
    options,
  );
  // A super admin without an organization has no settings to create.
  if ((updated as any[]).length > 0 || !organizationId) return (updated as any[])[0];

  const [created] = await sequelize.query(
    `INSERT INTO feature_settings (${["organization_id", ...settings.map(({ column }) => column)].join(", ")})
     VALUES (${[":organizationId", ...settings.map(({ value }) => value)].join(", ")})
     RETURNING ${COLUMNS}`,
    options,
  );
  return (created as any[])[0];
}

async function assertLedgerCanBeTurnedOff(
  organizationId: number,
  transaction: Transaction,
): Promise<void> {
  let storeOn: boolean;
  try {
    storeOn = await isRawPromptStoreOn(organizationId, transaction);
  } catch (error) {
    throw new CustomException(
      "Could not check whether the restricted prompt store is on, so nothing was changed. Try again",
      { statusCode: 503, code: "raw_prompt_store_unknown", cause: error as Error },
    );
  }
  if (storeOn) {
    throw new CustomException(
      "Switch off the restricted prompt store first: every read of an original prompt is recorded in the audit ledger",
      { statusCode: 409, code: "raw_prompt_store_on" },
    );
  }
}
