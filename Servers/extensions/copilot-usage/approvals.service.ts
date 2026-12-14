import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { ValidationException } from "../../domain.layer/exceptions/custom.exception";
import {
  linkUseCaseToAiAppQuery,
  unapprovedUseCaseSql,
  type ProjectViewer,
} from "../../utils/aiAppProject.utils";
import { projectVisibilitySql } from "../../utils/projectVisibility.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { lockConnection, write } from "./connection.service";
import { CopilotUsageError } from "./copilotUsage.errors";
import type { PurposeRule } from "./purposes.service";
import { assertOwned, isId, lockSettings, readSettings } from "./settings.service";
import { normalizeGroupId, readTeams } from "./teams.service";
import { refuse, validateFields } from "./validation";

/**
 * Which use case approves a purpose, for which teams and days. Every exported function runs
 * in inOrganizationQueryScope for the reason given in connection.service.
 *
 * - `group_ids` null means every team. It has to be sent as null, and a list is never
 *   shortened when a team goes, so an approval cannot widen by itself.
 * - Dates are calendar days in UTC, both ends included.
 * - An approval works only while its use case is linked to the Copilot app of the settings
 *   and is neither waiting for approval nor rejected. That is worked out on every read.
 */

export const MAX_APPROVALS = 200;

export type ApprovalState =
  | "active"
  | "upcoming"
  | "ended"
  | "not_linked"
  | "use_case_pending"
  | "use_case_rejected"
  | "no_effect";

/** What the event log may name: the use case by its id only. */
export interface ApprovalValues {
  id: number;
  purpose_id: number;
  use_case: { id: number };
  group_ids: string[] | null;
  starts_on: string;
  ends_on: string | null;
}

export interface Approval extends ApprovalValues {
  /** `title` is null when the viewer may not see the use case. */
  use_case: { id: number; uc_id: string | null; title: string | null };
  state: ApprovalState;
}

export interface ApprovalForCheck {
  id: number;
  purposeId: number;
  groupIds: string[] | null;
  startsOn: string;
  endsOn: string | null;
  /** Linked to the current Copilot app, and neither pending nor rejected, at this moment. */
  usable: boolean;
}

interface ApprovalInput {
  purpose_id: number;
  project_id: number;
  group_ids: string[] | null;
  starts_on: string;
  ends_on: string | null;
}

// ---- Validation ------------------------------------------------------------

/** A real day as YYYY-MM-DD. PostgreSQL has no year 0. */
function day(value: unknown): string {
  if (typeof value !== "string" || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) {
    return refuse("invalid_approval");
  }
  const date = new Date(`${value}T00:00:00Z`);
  const exists = !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  return exists ? value : refuse("invalid_approval");
}

function groupIds(value: unknown): string[] | null {
  if (value === null) return null;
  if (!Array.isArray(value) || value.length === 0) return refuse("invalid_approval");
  return [...new Set(value.map((id) => normalizeGroupId(id) ?? refuse("invalid_approval")))];
}

/** The fields a save accepts (also the column names); each answers the value to store. */
const FIELDS: { [K in keyof ApprovalInput]: (value: unknown) => ApprovalInput[K] } = {
  purpose_id: (v) => (isId(v) ? v : refuse("invalid_approval")),
  project_id: (v) => (isId(v) ? v : refuse("invalid_use_case")),
  group_ids: groupIds,
  starts_on: day,
  ends_on: (v) => (v === null ? null : day(v)),
};
const FIELD_NAMES = Object.keys(FIELDS) as Array<keyof ApprovalInput>;

const validate = (input: unknown) => validateFields(input, FIELDS, "invalid_approval");

/** YYYY-MM-DD sorts as text. */
function assertInOrder({ starts_on, ends_on }: Pick<ApprovalInput, "starts_on" | "ends_on">) {
  if (ends_on !== null && ends_on < starts_on) refuse("invalid_approval");
}

// ---- Reading ---------------------------------------------------------------

interface StoredApproval extends ApprovalInput {
  id: number;
}
interface ApprovalRow extends StoredApproval {
  linked: boolean;
  unapproved: "pending" | "rejected" | null;
}
interface ApprovalListRow extends ApprovalRow {
  rule: PurposeRule;
  uc_id: string | null;
  title: string | null;
}

/** The stored values of an approval `a`. */
const VALUES = `a.id, a.purpose_id, a.project_id, a.group_ids::text[] AS group_ids,
  to_char(a.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(a.ends_on, 'YYYY-MM-DD') AS ends_on`;

/**
 * Columns and tables of an approval `a` with its purpose `pu`, its use case `p` and the
 * settings `c`. The joins leave out a row that points at another organization, which the
 * foreign keys do not prevent.
 */
const COLUMNS = `${VALUES},
  EXISTS (SELECT 1 FROM ai_apps_projects l
           WHERE l.organization_id = a.organization_id AND l.ai_app_id = c.ai_app_id
             AND l.project_id = a.project_id) AS linked,
  ${unapprovedUseCaseSql("a.organization_id", "a.project_id")} AS unapproved`;
const TABLES = `copilot_usage_approvals a
  JOIN copilot_usage_purposes pu
    ON pu.id = a.purpose_id AND pu.organization_id = a.organization_id
  JOIN projects p ON p.id = a.project_id AND p.organization_id = a.organization_id
  LEFT JOIN copilot_usage_connections c ON c.organization_id = a.organization_id`;

const toValues = (row: StoredApproval): ApprovalValues => ({
  id: row.id,
  purpose_id: row.purpose_id,
  use_case: { id: row.project_id },
  group_ids: row.group_ids,
  starts_on: row.starts_on,
  ends_on: row.ends_on,
});

/** Only the most serious state is shown: what stops the approval comes before its dates. */
function stateOf(row: ApprovalListRow, today: string): ApprovalState {
  if (row.rule === "prohibited") return "no_effect";
  if (!row.linked) return "not_linked";
  if (row.unapproved) return `use_case_${row.unapproved}`;
  if (row.starts_on > today) return "upcoming";
  return row.ends_on !== null && row.ends_on < today ? "ended" : "active";
}

/** All approvals, or the one with this id. */
async function readApprovals(
  orgId: number,
  viewer: ProjectViewer,
  id: number | null = null,
  transaction?: Transaction,
): Promise<Approval[]> {
  const visibility = projectVisibilitySql("p", viewer);
  const rows = await sequelize.query<ApprovalListRow>(
    `SELECT ${COLUMNS}, pu.rule, p.uc_id,
            CASE WHEN true${visibility.sql} THEN p.project_title END AS title
       FROM ${TABLES}
      WHERE a.organization_id = :organizationId AND (CAST(:id AS int) IS NULL OR a.id = :id)
      ORDER BY a.starts_on DESC, a.id DESC;`,
    {
      replacements: { ...visibility.replacements, organizationId: orgId, id },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  const today = new Date().toISOString().slice(0, 10);
  return rows.map((row) => ({
    ...toValues(row),
    use_case: { id: row.project_id, uc_id: row.uc_id, title: row.title },
    state: stateOf(row, today),
  }));
}

/** The latest start first. */
export function listApprovals(orgId: number, viewer: ProjectViewer): Promise<Approval[]> {
  return inOrganizationQueryScope(orgId, () => readApprovals(orgId, viewer));
}

/** What deciding on a prompt needs, in one query. Dates and the purpose's rule are not judged. */
export function loadApprovalsForCheck(
  orgId: number,
  transaction?: Transaction,
): Promise<ApprovalForCheck[]> {
  return inOrganizationQueryScope(orgId, async () => {
    const rows = await sequelize.query<ApprovalRow>(
      `SELECT ${COLUMNS} FROM ${TABLES} WHERE a.organization_id = :orgId ORDER BY a.id;`,
      { replacements: { orgId }, type: QueryTypes.SELECT, transaction },
    );
    return rows.map((row) => ({
      id: row.id,
      purposeId: row.purpose_id,
      groupIds: row.group_ids,
      startsOn: row.starts_on,
      endsOn: row.ends_on,
      usable: row.linked && row.unapproved === null,
    }));
  });
}

// ---- Writing ---------------------------------------------------------------
// Every save locks in this order: the member who saves it, the Copilot app, the use case,
// the purpose, the settings (a new approval only), the approval. Deleting an approval locks the
// settings, then the approval. Removing a member and deleting an app, a use case or a purpose
// each reach the approval from their own row, so each takes its locks in this order too.

/**
 * The person saving, whose membership and account then stay until the save ends. Refuses one
 * who has been removed since the request was let in: links, history and approvals name them.
 */
async function lockMember(orgId: number, userId: number, transaction: Transaction): Promise<void> {
  const [member] = await sequelize.query<{ user_id: number }>(
    `SELECT m.user_id FROM organization_members m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = :orgId AND m.user_id = :userId FOR KEY SHARE;`,
    { replacements: { orgId, userId }, type: QueryTypes.SELECT, transaction },
  );
  if (!member) throw new CopilotUsageError("not_a_member");
}

/** The Copilot app of the settings, locked. One chosen meanwhile counts as chosen afterwards. */
async function lockCopilotApp(orgId: number, transaction: Transaction): Promise<number> {
  const { ai_app: app } = await readSettings(orgId, transaction);
  if (!app) return refuse("no_ai_app");
  await assertOwned(
    `SELECT id FROM ai_apps WHERE id = :id AND organization_id = :orgId FOR KEY SHARE;`,
    orgId,
    app.id,
    "no_ai_app",
    transaction,
  );
  return app.id;
}

/**
 * Locks the use case and links it to the app, unless it is linked already. One the viewer may
 * not see gives the same refusal as another organization's and one that does not exist.
 */
async function linkUseCase(
  orgId: number,
  viewer: ProjectViewer,
  appId: number,
  projectId: number,
  transaction: Transaction,
): Promise<void> {
  await assertOwned(
    `SELECT id FROM projects WHERE id = :id AND organization_id = :orgId FOR KEY SHARE;`,
    orgId,
    projectId,
    "invalid_use_case",
    transaction,
  );
  let found: boolean;
  try {
    found = await linkUseCaseToAiAppQuery(appId, projectId, viewer, orgId, transaction);
  } catch (error) {
    if (error instanceof ValidationException) throw new CopilotUsageError("use_case_not_approved");
    throw error;
  }
  if (!found) throw new CopilotUsageError("invalid_use_case");
}

/** Locks the purpose against a change of its rule, and refuses a prohibited one. */
async function lockApprovablePurpose(
  orgId: number,
  purposeId: number,
  transaction: Transaction,
): Promise<void> {
  const [purpose] = await sequelize.query<{ rule: PurposeRule }>(
    `SELECT rule FROM copilot_usage_purposes
      WHERE id = :purposeId AND organization_id = :orgId FOR KEY SHARE;`,
    { replacements: { orgId, purposeId }, type: QueryTypes.SELECT, transaction },
  );
  if (!purpose) throw new CopilotUsageError("purpose_not_found");
  if (purpose.rule === "prohibited") throw new CopilotUsageError("purpose_prohibited");
}

/** Refuses a group that is neither a team of the organization nor on the approval already. */
async function assertKnownGroups(
  orgId: number,
  sent: string[] | null | undefined,
  current: string[] | null,
  transaction: Transaction,
): Promise<void> {
  if (!sent) return;
  const teams = await readTeams(orgId, transaction);
  const known = new Set([...teams.map((team) => team.group_id), ...(current ?? [])]);
  if (!sent.every((id) => known.has(id))) refuse("invalid_approval");
}

/** For a UUID[] column: the ids are normalized, so they need no quoting. */
const toArray = (ids: string[] | null | undefined): string | null =>
  ids ? `{${ids.join()}}` : null;

/**
 * Records an approval and links its use case to the Copilot app when it is not linked yet,
 * both or neither.
 */
export async function createApproval(
  orgId: number,
  viewer: ProjectViewer,
  input: unknown,
): Promise<Approval> {
  const { purpose_id, project_id, group_ids, starts_on, ends_on = null } = validate(input);
  if (
    purpose_id === undefined ||
    project_id === undefined ||
    group_ids === undefined ||
    starts_on === undefined
  ) {
    throw new CopilotUsageError("invalid_approval");
  }
  assertInOrder({ starts_on, ends_on });
  return inOrganizationQueryScope(orgId, () =>
    sequelize.transaction(async (transaction) => {
      await lockMember(orgId, viewer.userId, transaction);
      const appId = await lockCopilotApp(orgId, transaction);
      await linkUseCase(orgId, viewer, appId, project_id, transaction);
      await lockApprovablePurpose(orgId, purpose_id, transaction);
      await assertKnownGroups(orgId, group_ids, null, transaction);
      // New approvals take turns on the settings row, so together they cannot pass the limit.
      await lockSettings(orgId, transaction);
      const [{ id }] = await write<{ id: number }>(
        `INSERT INTO copilot_usage_approvals
           (organization_id, purpose_id, project_id, group_ids, starts_on, ends_on, created_by)
         VALUES (:orgId, :purpose_id, :project_id, CAST(:group_ids AS uuid[]), :starts_on,
           :ends_on, :createdBy)
         RETURNING id;`,
        {
          orgId,
          purpose_id,
          project_id,
          group_ids: toArray(group_ids),
          starts_on,
          ends_on,
          createdBy: viewer.userId,
        },
        transaction,
      );
      const [{ total }] = await sequelize.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM copilot_usage_approvals
          WHERE organization_id = :orgId;`,
        { replacements: { orgId }, type: QueryTypes.SELECT, transaction },
      );
      if (total > MAX_APPROVALS) throw new CopilotUsageError("too_many_approvals");
      const [created] = await readApprovals(orgId, viewer, id, transaction);
      return created;
    }),
  );
}

async function readApproval(
  orgId: number,
  id: number,
  transaction: Transaction,
  lock = "",
): Promise<ApprovalRow> {
  const [row] = await sequelize.query<ApprovalRow>(
    `SELECT ${COLUMNS} FROM ${TABLES}
      WHERE a.organization_id = :orgId AND a.id = :id ${lock};`,
    { replacements: { orgId, id }, type: QueryTypes.SELECT, transaction },
  );
  if (!row) throw new CopilotUsageError("approval_not_found");
  return row;
}

/**
 * Saves the fields sent and leaves the others as they are. Like a new approval it links the
 * use case when that is not linked. One that is linked and stays is not checked again, so
 * the dates and teams can still be changed after it was rejected or the purpose prohibited.
 * Answers the approval before and after the change; `before` is for the event log.
 */
export async function updateApproval(
  orgId: number,
  viewer: ProjectViewer,
  id: number,
  input: unknown,
): Promise<{ before: ApprovalValues; after: Approval }> {
  const changes = validate(input);
  if (!isId(id)) throw new CopilotUsageError("approval_not_found");
  return inOrganizationQueryScope(orgId, () =>
    sequelize.transaction(async (transaction) => {
      await lockMember(orgId, viewer.userId, transaction);
      const found = await readApproval(orgId, id, transaction);
      const projectId = changes.project_id ?? found.project_id;
      const purposeId = changes.purpose_id ?? found.purpose_id;
      if (projectId !== found.project_id || !found.linked) {
        const appId = await lockCopilotApp(orgId, transaction);
        await linkUseCase(orgId, viewer, appId, projectId, transaction);
      }
      if (purposeId !== found.purpose_id) {
        await lockApprovablePurpose(orgId, purposeId, transaction);
      }
      const current = await readApproval(orgId, id, transaction, "FOR UPDATE OF a");
      assertInOrder({ ...current, ...changes });
      await assertKnownGroups(orgId, changes.group_ids, current.group_ids, transaction);
      // Column names come from FIELDS, never from the request.
      const columns = FIELD_NAMES.filter((name) => changes[name] !== undefined).map((name) =>
        name === "group_ids" ? "group_ids = CAST(:group_ids AS uuid[])" : `${name} = :${name}`,
      );
      await write(
        `UPDATE copilot_usage_approvals SET ${columns.join(", ")}, updated_at = now()
          WHERE id = :id AND organization_id = :orgId;`,
        { orgId, id, ...changes, group_ids: toArray(changes.group_ids) },
        transaction,
      );
      const [after] = await readApprovals(orgId, viewer, id, transaction);
      return { before: toValues(current), after };
    }),
  );
}

/**
 * The use case stays linked to the Copilot app. The approval's daily counts go with it, which
 * the daily cleanup may be deleting too: both lock the connection first, so they take turns.
 * Answers what was deleted, for the event log.
 */
export async function deleteApproval(orgId: number, id: number): Promise<ApprovalValues> {
  if (!isId(id)) throw new CopilotUsageError("approval_not_found");
  return inOrganizationQueryScope(orgId, () =>
    sequelize.transaction(async (transaction) => {
      // Not lockSettings: an approval has a settings row, and none is made for an unknown id.
      await lockConnection(orgId, transaction);
      const [deleted] = await write<StoredApproval>(
        `DELETE FROM copilot_usage_approvals a WHERE a.id = :id AND a.organization_id = :orgId
         RETURNING ${VALUES};`,
        { orgId, id },
        transaction,
      );
      if (!deleted) throw new CopilotUsageError("approval_not_found");
      return toValues(deleted);
    }),
  );
}
