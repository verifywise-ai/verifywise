import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { IS_ADMIN, listAdmins, readAdminRoleIds, type CopilotAdmin } from "./admins.service";
import { getConnection, lockConnection, write, type ConnectionView } from "./connection.service";
import { EARLIER_DAYS, type EarlierDays } from "./copilotUsage.constants";
import { CopilotUsageError, type CopilotUsageErrorCode } from "./copilotUsage.errors";
import { listTeams, type Team } from "./teams.service";
import { isPlainObject } from "./validation";

/**
 * What an organization chose for Copilot usage, and who is notified about findings.
 * Settings live on the connection row, which may exist before any tenant is connected.
 * Every exported function runs in inOrganizationQueryScope for the reason given in
 * connection.service.
 */

export interface CopilotUsageSettings {
  ai_app: { id: number; name: string } | null;
  llm_key: { id: number; provider: string; model: string } | null;
  daily_limit: number;
  retention_days: number;
  show_employee_names: boolean;
  /** Prompts from this many days before a person's coverage are checked too. 0: none. */
  earlier_days: EarlierDays;
  /** The owner of the sensitive use is notified about its findings, as long as they are an Admin. */
  notify_owner: boolean;
  /**
   * Who else is. Null: every Admin, also one who becomes it later. Somebody who is not an Admin
   * any more can still be on the list, but is not notified.
   */
  notify_user_ids: number[] | null;
}

export interface CopilotUsageOverview {
  connection: ConnectionView;
  teams: Team[];
  settings: CopilotUsageSettings;
  /** The people who can be chosen to be notified. */
  admins: CopilotAdmin[];
}

/** The column defaults of copilot_usage_connections, for an organization without a row. */
const DEFAULT_SETTINGS: CopilotUsageSettings = {
  ai_app: null,
  llm_key: null,
  daily_limit: 5000,
  retention_days: 90,
  show_employee_names: true,
  earlier_days: 0,
  notify_owner: true,
  notify_user_ids: null,
};

const MAX_ID = 2 ** 31 - 1;
const isWholeNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
export const isId = (value: unknown): value is number => isWholeNumber(value, 1, MAX_ID);

interface SettingsInput {
  ai_app_id?: number | null;
  llm_key_id?: number | null;
  daily_limit?: number;
  retention_days?: number;
  show_employee_names?: boolean;
  earlier_days?: EarlierDays;
  notify_owner?: boolean;
  notify_user_ids?: number[] | null;
}

/** Sent as true with 7 or 30 earlier days. It is no setting, so it is not stored. */
const CONFIRMATION = "confirm_earlier_prompts";

/** The fields a save accepts (also the column names), each with its check and refusal. */
const FIELDS: Record<
  keyof SettingsInput,
  { valid: (value: unknown) => boolean; refusal: CopilotUsageErrorCode }
> = {
  ai_app_id: { valid: (v) => v === null || isId(v), refusal: "invalid_ai_app" },
  llm_key_id: { valid: (v) => v === null || isId(v), refusal: "invalid_llm_key" },
  daily_limit: { valid: (v) => isWholeNumber(v, 100, 50000), refusal: "invalid_daily_limit" },
  retention_days: { valid: (v) => isWholeNumber(v, 30, 365), refusal: "invalid_retention_days" },
  show_employee_names: {
    valid: (v) => typeof v === "boolean",
    refusal: "invalid_show_employee_names",
  },
  earlier_days: {
    valid: (v) => (EARLIER_DAYS as readonly unknown[]).includes(v),
    refusal: "invalid_earlier_days",
  },
  notify_owner: { valid: (v) => typeof v === "boolean", refusal: "invalid_notify_owner" },
  notify_user_ids: {
    valid: (v) => v === null || (Array.isArray(v) && v.every(isId) && new Set(v).size === v.length),
    refusal: "invalid_notify_users",
  },
};
const FIELD_NAMES = Object.keys(FIELDS) as Array<keyof SettingsInput>;

function validateSettings(input: unknown): SettingsInput {
  if (!isPlainObject(input)) throw new CopilotUsageError("invalid_settings");
  const { [CONFIRMATION]: confirmed, ...settings } = input;
  const sent = Object.keys(settings);
  if (sent.length === 0 || sent.some((name) => !(FIELD_NAMES as string[]).includes(name))) {
    throw new CopilotUsageError("invalid_settings");
  }
  for (const name of FIELD_NAMES) {
    if (sent.includes(name) && !FIELDS[name].valid(settings[name])) {
      throw new CopilotUsageError(FIELDS[name].refusal);
    }
  }
  if (settings.earlier_days && confirmed !== true) {
    throw new CopilotUsageError("earlier_prompts_not_confirmed");
  }
  return settings as SettingsInput;
}

interface SettingsRow {
  ai_app_id: number | null;
  ai_app_name: string | null;
  llm_key_id: number | null;
  llm_key_provider: string | null;
  llm_key_model: string | null;
  daily_limit: number;
  retention_days: number;
  show_employee_names: boolean;
  earlier_days: EarlierDays;
  notify_owner: boolean;
  notify_user_ids: number[] | null;
}

export async function readSettings(
  orgId: number,
  transaction?: Transaction,
): Promise<CopilotUsageSettings> {
  const [row] = await sequelize.query<SettingsRow>(
    `SELECT a.id AS ai_app_id, a.name AS ai_app_name,
            k.id AS llm_key_id, k.name AS llm_key_provider, k.model AS llm_key_model,
            c.daily_limit, c.retention_days, c.show_employee_names, c.earlier_days,
            c.notify_owner, c.notify_user_ids
       FROM copilot_usage_connections c
       LEFT JOIN ai_apps a ON a.id = c.ai_app_id AND a.organization_id = c.organization_id
       LEFT JOIN llm_keys k ON k.id = c.llm_key_id AND k.organization_id = c.organization_id
      WHERE c.organization_id = :orgId;`,
    { replacements: { orgId }, type: QueryTypes.SELECT, transaction },
  );
  if (!row) return DEFAULT_SETTINGS;
  return {
    ai_app: row.ai_app_id === null ? null : { id: row.ai_app_id, name: row.ai_app_name as string },
    llm_key:
      row.llm_key_id === null
        ? null
        : {
            id: row.llm_key_id,
            provider: row.llm_key_provider as string,
            model: row.llm_key_model as string,
          },
    daily_limit: row.daily_limit,
    retention_days: row.retention_days,
    show_employee_names: row.show_employee_names,
    earlier_days: row.earlier_days,
    notify_owner: row.notify_owner,
    notify_user_ids: row.notify_user_ids,
  };
}

/** How long occurrences are kept, or null when the organization has no connection row. */
export function readRetentionDays(orgId: number): Promise<number | null> {
  return inOrganizationQueryScope(orgId, async () => {
    const [row] = await sequelize.query<{ retention_days: number }>(
      `SELECT retention_days FROM copilot_usage_connections WHERE organization_id = :orgId;`,
      { replacements: { orgId }, type: QueryTypes.SELECT },
    );
    return row?.retention_days ?? null;
  });
}

/** The connection, teams, settings and Admins in one answer. */
export function getOverview(orgId: number): Promise<CopilotUsageOverview> {
  return inOrganizationQueryScope(orgId, async () => ({
    connection: await getConnection(orgId),
    teams: await listTeams(orgId),
    settings: await readSettings(orgId),
    admins: await listAdmins(orgId),
  }));
}

/**
 * Creates the organization's row if there is none, and locks it, so that two saves take turns.
 * A save first locks the rows it refers to (app, key, members, purpose), then calls this.
 * Deleting such a row takes its locks in the same order, so the two cannot deadlock.
 */
export async function lockSettings(orgId: number, transaction: Transaction): Promise<void> {
  await write(
    `INSERT INTO copilot_usage_connections (organization_id) VALUES (:orgId)
     ON CONFLICT (organization_id) DO NOTHING;`,
    { orgId },
    transaction,
  );
  await lockConnection(orgId, transaction);
}

/** Another organization's row and one that does not exist give the same refusal. */
export async function assertOwned(
  sql: string,
  orgId: number,
  id: number | null | undefined,
  refusal: CopilotUsageErrorCode,
  transaction: Transaction,
  extra: Record<string, unknown> = {},
): Promise<void> {
  if (id === null || id === undefined) return;
  const rows = await sequelize.query(sql, {
    replacements: { ...extra, orgId, id },
    type: QueryTypes.SELECT,
    transaction,
  });
  if (rows.length === 0) throw new CopilotUsageError(refusal);
}

/**
 * Refuses the list if anybody on it is not an Admin now. Their memberships are locked, so that
 * somebody who is being removed cannot be put back on the list.
 */
async function assertAdmins(
  orgId: number,
  userIds: number[],
  adminRoleIds: number[],
  transaction: Transaction,
): Promise<void> {
  if (userIds.length === 0) return;
  const found = await sequelize.query(
    `SELECT m.user_id FROM organization_members m
      WHERE m.organization_id = :orgId AND m.user_id IN (:userIds) AND ${IS_ADMIN}
      ORDER BY m.user_id FOR KEY SHARE OF m;`,
    { replacements: { orgId, userIds, adminRoleIds }, type: QueryTypes.SELECT, transaction },
  );
  if (found.length !== userIds.length) throw new CopilotUsageError("invalid_notify_users");
}

/**
 * Saves the fields sent and leaves the others, and everything about the connection, as they
 * are. Turning the employee names off deletes the stored ones in the same save. Having earlier
 * prompts checked needs the Admin's confirmation. Answers the settings before and after, for
 * the event log.
 */
export async function saveSettings(
  orgId: number,
  input: unknown,
): Promise<{ before: CopilotUsageSettings; after: CopilotUsageSettings }> {
  const changes = validateSettings(input);
  const columns = FIELD_NAMES.filter((name) => changes[name] !== undefined);
  const { notify_user_ids: notified } = changes;
  return inOrganizationQueryScope(orgId, async () => {
    const adminRoleIds = notified ? await readAdminRoleIds(orgId) : [];
    return sequelize.transaction(async (transaction) => {
      await assertAdmins(orgId, notified ?? [], adminRoleIds, transaction);
      await assertOwned(
        `SELECT id FROM ai_apps WHERE id = :id AND organization_id = :orgId FOR KEY SHARE;`,
        orgId,
        changes.ai_app_id,
        "invalid_ai_app",
        transaction,
      );
      await assertOwned(
        `SELECT id FROM llm_keys WHERE id = :id AND organization_id = :orgId FOR KEY SHARE;`,
        orgId,
        changes.llm_key_id,
        "invalid_llm_key",
        transaction,
      );
      await lockSettings(orgId, transaction);
      const before = await readSettings(orgId, transaction);
      // Column names come from FIELDS, never from the request.
      await write(
        `UPDATE copilot_usage_connections
            SET ${columns.map((name) => `${name} = :${name}`).join(", ")}, updated_at = now()
          WHERE organization_id = :orgId;`,
        // As an array literal, because a list would be written out as "1, 2".
        { orgId, ...changes, ...(notified && { notify_user_ids: `{${notified.join(",")}}` }) },
        transaction,
      );
      if (changes.show_employee_names === false) {
        await write(
          `UPDATE copilot_usage_people
              SET name_encrypted = NULL, email_encrypted = NULL, updated_at = now()
            WHERE organization_id = :orgId
              AND (name_encrypted IS NOT NULL OR email_encrypted IS NOT NULL);`,
          { orgId },
          transaction,
        );
      }
      return { before, after: await readSettings(orgId, transaction) };
    });
  });
}
