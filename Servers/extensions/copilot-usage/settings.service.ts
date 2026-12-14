import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { getConnection, lockConnection, write, type ConnectionView } from "./connection.service";
import { EARLIER_DAYS, type EarlierDays } from "./copilotUsage.constants";
import { CopilotUsageError, type CopilotUsageErrorCode } from "./copilotUsage.errors";
import { listTeams, type Team } from "./teams.service";
import { isPlainObject } from "./validation";

/**
 * What an organization chose for Copilot usage, and who may see prompts and employee pages.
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
}

export interface Reviewer {
  user_id: number;
  name: string;
  surname: string;
  email: string;
  can_view_prompts: boolean;
  can_view_employees: boolean;
}

/** A stored row: what somebody may see, without who they are. */
export type ReviewerAccess = Pick<Reviewer, "user_id" | "can_view_prompts" | "can_view_employees">;

export interface CopilotUsageOverview {
  connection: ConnectionView;
  teams: Team[];
  settings: CopilotUsageSettings;
  reviewers: Reviewer[];
}

/** The column defaults of copilot_usage_connections, for an organization without a row. */
const DEFAULT_SETTINGS: CopilotUsageSettings = {
  ai_app: null,
  llm_key: null,
  daily_limit: 5000,
  retention_days: 90,
  show_employee_names: true,
  earlier_days: 0,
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
}

export async function readSettings(
  orgId: number,
  transaction?: Transaction,
): Promise<CopilotUsageSettings> {
  const [row] = await sequelize.query<SettingsRow>(
    `SELECT a.id AS ai_app_id, a.name AS ai_app_name,
            k.id AS llm_key_id, k.name AS llm_key_provider, k.model AS llm_key_model,
            c.daily_limit, c.retention_days, c.show_employee_names, c.earlier_days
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

/** The reviewers of an organization who are members of it now: somebody who left is not one. */
const CURRENT_REVIEWERS = `copilot_usage_reviewers r
       JOIN organization_members m
         ON m.user_id = r.user_id AND m.organization_id = r.organization_id
       JOIN users u ON u.id = r.user_id
      WHERE r.organization_id = :orgId`;

function readReviewers(orgId: number, transaction?: Transaction): Promise<Reviewer[]> {
  return sequelize.query<Reviewer>(
    `SELECT r.user_id, u.name, u.surname, u.email, r.can_view_prompts, r.can_view_employees
       FROM ${CURRENT_REVIEWERS}
      ORDER BY u.name, u.surname, r.user_id;`,
    { replacements: { orgId }, type: QueryTypes.SELECT, transaction },
  );
}

/** Whether this user is on the list readReviewers answers, whatever the two flags say. */
export function isCurrentReviewer(orgId: number, userId: number): Promise<boolean> {
  return inOrganizationQueryScope(orgId, async () => {
    const found = await sequelize.query(
      `SELECT r.user_id FROM ${CURRENT_REVIEWERS} AND r.user_id = :userId;`,
      { replacements: { orgId, userId }, type: QueryTypes.SELECT },
    );
    return found.length > 0;
  });
}

/** Every stored row, also of somebody who is no longer a member. */
function readReviewerAccess(orgId: number, transaction: Transaction): Promise<ReviewerAccess[]> {
  return sequelize.query<ReviewerAccess>(
    `SELECT user_id, can_view_prompts, can_view_employees FROM copilot_usage_reviewers
      WHERE organization_id = :orgId ORDER BY user_id;`,
    { replacements: { orgId }, type: QueryTypes.SELECT, transaction },
  );
}

/** The connection, teams, settings and reviewers in one answer. */
export function getOverview(orgId: number): Promise<CopilotUsageOverview> {
  return inOrganizationQueryScope(orgId, async () => ({
    connection: await getConnection(orgId),
    teams: await listTeams(orgId),
    settings: await readSettings(orgId),
    reviewers: await readReviewers(orgId),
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
  return inOrganizationQueryScope(orgId, () =>
    sequelize.transaction(async (transaction) => {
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
        { orgId, ...changes },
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
    }),
  );
}

interface ReviewerInput {
  userId: number;
  prompts: boolean;
  employees: boolean;
}

/** Checks the whole list before anything is read or stored. A missing flag means false. */
function validateReviewers(input: unknown): ReviewerInput[] {
  if (!Array.isArray(input)) throw new CopilotUsageError("invalid_reviewers");
  const seen = new Set<number>();
  return input.map((entry: unknown) => {
    if (!isPlainObject(entry)) throw new CopilotUsageError("invalid_reviewers");
    const {
      user_id: userId,
      can_view_prompts: prompts = false,
      can_view_employees: employees = false,
    } = entry;
    if (typeof prompts !== "boolean" || typeof employees !== "boolean") {
      throw new CopilotUsageError("invalid_reviewers");
    }
    if (!isId(userId)) throw new CopilotUsageError("invalid_reviewer");
    if (seen.has(userId)) throw new CopilotUsageError("duplicate_reviewer");
    seen.add(userId);
    return { userId, prompts, employees };
  });
}

/**
 * Replaces the list. Every person must be a current member of the organization. Answers the
 * rows stored before and the new list, for the event log.
 */
export async function saveReviewers(
  orgId: number,
  input: unknown,
): Promise<{ before: ReviewerAccess[]; after: Reviewer[] }> {
  const reviewers = validateReviewers(input);
  const userIds = reviewers.map((reviewer) => reviewer.userId);
  return inOrganizationQueryScope(orgId, () =>
    sequelize.transaction(async (transaction) => {
      if (userIds.length > 0) {
        const members = await sequelize.query(
          `SELECT m.user_id FROM organization_members m JOIN users u ON u.id = m.user_id
            WHERE m.organization_id = :orgId AND m.user_id IN (:userIds)
            ORDER BY m.user_id FOR KEY SHARE;`,
          { replacements: { orgId, userIds }, type: QueryTypes.SELECT, transaction },
        );
        if (members.length !== userIds.length) throw new CopilotUsageError("invalid_reviewer");
      }
      await lockSettings(orgId, transaction);
      const before = await readReviewerAccess(orgId, transaction);
      await write(
        userIds.length > 0
          ? `DELETE FROM copilot_usage_reviewers
              WHERE organization_id = :orgId AND user_id NOT IN (:userIds);`
          : `DELETE FROM copilot_usage_reviewers WHERE organization_id = :orgId;`,
        { orgId, userIds },
        transaction,
      );
      for (const reviewer of reviewers) {
        await write(
          `INSERT INTO copilot_usage_reviewers
             (organization_id, user_id, can_view_prompts, can_view_employees)
           VALUES (:orgId, :userId, :prompts, :employees)
           ON CONFLICT (organization_id, user_id) DO UPDATE
             SET can_view_prompts = EXCLUDED.can_view_prompts,
                 can_view_employees = EXCLUDED.can_view_employees, updated_at = now();`,
          { orgId, ...reviewer },
          transaction,
        );
      }
      return { before, after: await readReviewers(orgId, transaction) };
    }),
  );
}
