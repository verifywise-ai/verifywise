/**
 * Feature Settings Utilities
 *
 * Query helpers for the feature_settings table (shared schema with organization_id).
 */

import { sequelize } from "../database/db";
import { Transaction } from "sequelize";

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
  updated_by?: number;
}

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
    `SELECT * FROM feature_settings WHERE organization_id = :organizationId LIMIT 1`,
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
 * Save feature settings for an organization and return the saved row. The first
 * save creates the row, with the table's defaults for settings that were not
 * sent. Runs in the caller's transaction, or in its own.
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
    "updated_by",
  ] as const) {
    const value = updates[column];
    if (value !== undefined) values[column] = value;
  }
  const columns = Object.keys(values);
  const options = { replacements: { organizationId, ...values }, transaction };

  // The table has no unique key on organization_id: without the lock, two first
  // saves at once would each find no row and create one.
  await sequelize.query(
    `SELECT pg_advisory_xact_lock(hashtext('feature_settings'), :organizationId)`,
    { replacements: { organizationId }, transaction },
  );

  // Every row, should an organization have more than one, so that reads agree.
  const [updated] = await sequelize.query(
    `UPDATE feature_settings
     SET ${[...columns.map((column) => `${column} = :${column}`), "updated_at = NOW()"].join(", ")}
     WHERE organization_id = :organizationId
     RETURNING *`,
    options,
  );
  // A super admin without an organization has no settings to create.
  if ((updated as any[]).length > 0 || !organizationId) return (updated as any[])[0];

  const [created] = await sequelize.query(
    `INSERT INTO feature_settings (${["organization_id", ...columns].join(", ")})
     VALUES (${["organizationId", ...columns].map((name) => `:${name}`).join(", ")})
     RETURNING *`,
    options,
  );
  return (created as any[])[0];
}
