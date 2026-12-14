import { QueryTypes, Transaction, UniqueConstraintError } from "sequelize";
import { sequelize } from "../../database/db";
import { getRoleById } from "../../utils/roleMap";
import { roleInfoHasPermission } from "../../utils/rolePermissions.utils";
import type { ProjectViewer } from "../../utils/projectVisibility.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { listApprovals, type Approval } from "./approvals.service";
import { write } from "./connection.service";
import { CopilotUsageError, type CopilotUsageErrorCode } from "./copilotUsage.errors";
import { closeFindingsOfPurpose } from "./findings.service";
import {
  assertOwned,
  isId,
  lockSettings,
  readSettings,
  type CopilotUsageSettings,
} from "./settings.service";
import { listTeams, type Team } from "./teams.service";
import { refuse, validateFields } from "./validation";

/**
 * The purposes an organization cares about. Every exported function runs in
 * inOrganizationQueryScope for the reason given in connection.service.
 *
 * An owner must be able to open findings: a current member whose role holds
 * organization.admin, or a Copilot usage reviewer who is a current member. Somebody can stop
 * being one after they were chosen, so this is worked out on every read (`owner_needed`).
 */

export const MAX_PURPOSES = 30;
const MAX_NAME_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 1000;
const MAX_EXAMPLES = 5;
const MAX_EXAMPLE_LENGTH = 500;

export type PurposeRule = "prohibited" | "needs_approval";
const RULES: readonly unknown[] = ["prohibited", "needs_approval"] satisfies PurposeRule[];

export interface PurposeOwner {
  id: number;
  name: string;
  surname: string;
}

export interface Purpose {
  id: number;
  name: string;
  description: string;
  examples: string[];
  rule: PurposeRule;
  enabled: boolean;
  /** Null when nobody is chosen or the person left the organization. */
  owner: PurposeOwner | null;
  /** True without an owner, and when the owner is no longer an Admin or a reviewer. */
  owner_needed: boolean;
  policy: { id: number; title: string } | null;
}

export interface PurposesOverview {
  purposes: Purpose[];
  approvals: Approval[];
  teams: Team[];
  ai_app: CopilotUsageSettings["ai_app"];
  owners: PurposeOwner[];
}

interface PurposeInput {
  name: string;
  description: string;
  examples: string[];
  rule: PurposeRule;
  owner_id: number | null;
  policy_id: number | null;
  enabled: boolean;
}

export interface StarterPurpose extends Pick<PurposeInput, "name" | "description" | "examples"> {
  /** Names the starter in every language. */
  key: string;
}

// ---- Validation ------------------------------------------------------------

/** PostgreSQL cannot store a NUL character. */
function text(value: unknown, maxLength: number): string {
  if (typeof value !== "string" || value.includes("\0")) return refuse("invalid_purpose");
  const trimmed = value.trim();
  return trimmed.length <= maxLength ? trimmed : refuse("invalid_purpose");
}

function examples(value: unknown): string[] {
  if (!Array.isArray(value)) return refuse("invalid_purpose");
  const filled = value.map((example) => text(example, MAX_EXAMPLE_LENGTH)).filter(Boolean);
  return filled.length <= MAX_EXAMPLES ? filled : refuse("invalid_purpose");
}

const idOrNull = (value: unknown, refusal: CopilotUsageErrorCode): number | null =>
  value === null || isId(value) ? value : refuse(refusal);

/** The fields a save accepts (also the column names); each answers the value to store. */
const FIELDS: { [K in keyof PurposeInput]: (value: unknown) => PurposeInput[K] } = {
  name: (v) => text(v, MAX_NAME_LENGTH) || refuse("invalid_purpose"),
  description: (v) => text(v, MAX_DESCRIPTION_LENGTH),
  examples,
  rule: (v) => (RULES.includes(v) ? (v as PurposeRule) : refuse("invalid_purpose")),
  owner_id: (v) => idOrNull(v, "invalid_owner"),
  policy_id: (v) => idOrNull(v, "invalid_policy"),
  enabled: (v) => (typeof v === "boolean" ? v : refuse("invalid_purpose")),
};
const FIELD_NAMES = Object.keys(FIELDS) as Array<keyof PurposeInput>;

/** What a new purpose gets for a field that is not sent. The name has no default. */
const NEW_PURPOSE: Omit<PurposeInput, "name"> = {
  description: "",
  examples: [],
  rule: "needs_approval",
  owner_id: null,
  policy_id: null,
  enabled: false,
};

const validate = (input: unknown) => validateFields(input, FIELDS, "invalid_purpose");

// ---- Reading ---------------------------------------------------------------

/**
 * The roles in use here that hold organization.admin, custom ones included. Read before a
 * transaction is opened: the role caches load over a connection of their own.
 */
async function readAdminRoleIds(orgId: number): Promise<number[]> {
  const rows = await sequelize.query<{ role_id: number }>(
    `SELECT DISTINCT role_id FROM organization_members WHERE organization_id = :orgId;`,
    { replacements: { orgId }, type: QueryTypes.SELECT },
  );
  const ids: number[] = [];
  for (const { role_id: id } of rows) {
    const role = await getRoleById(id);
    if (role && (await roleInfoHasPermission(orgId, role, "organization.admin"))) ids.push(id);
  }
  return ids;
}

/** Whether the member `m` can own a purpose. */
const ELIGIBLE = `(m.role_id = ANY(ARRAY[:adminRoleIds]::int[]) OR EXISTS (
  SELECT 1 FROM copilot_usage_reviewers r
   WHERE r.organization_id = m.organization_id AND r.user_id = m.user_id))`;

interface PurposeRow extends Omit<Purpose, "owner" | "owner_needed" | "policy"> {
  owner_id: number | null;
  owner_name: string | null;
  owner_surname: string | null;
  owner_eligible: boolean;
  policy_id: number | null;
  policy_title: string | null;
}

/** All purposes, or the one with this id. */
async function readPurposes(
  orgId: number,
  adminRoleIds: number[],
  id: number | null = null,
  transaction?: Transaction,
): Promise<Purpose[]> {
  const rows = await sequelize.query<PurposeRow>(
    `SELECT p.id, p.name, p.description, p.examples, p.rule, p.enabled,
            u.id AS owner_id, u.name AS owner_name, u.surname AS owner_surname,
            COALESCE(${ELIGIBLE}, false) AS owner_eligible,
            pm.id AS policy_id, pm.title AS policy_title
       FROM copilot_usage_purposes p
       LEFT JOIN organization_members m
         ON m.user_id = p.owner_id AND m.organization_id = p.organization_id
       LEFT JOIN users u ON u.id = m.user_id
       LEFT JOIN policy_manager pm
         ON pm.id = p.policy_id AND pm.organization_id = p.organization_id
      WHERE p.organization_id = :orgId AND (CAST(:id AS int) IS NULL OR p.id = :id)
      ORDER BY lower(p.name), p.id;`,
    { replacements: { orgId, adminRoleIds, id }, type: QueryTypes.SELECT, transaction },
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    examples: row.examples,
    rule: row.rule,
    enabled: row.enabled,
    owner:
      row.owner_id === null
        ? null
        : {
            id: row.owner_id,
            name: row.owner_name as string,
            surname: row.owner_surname as string,
          },
    owner_needed: !row.owner_eligible,
    policy:
      row.policy_id === null ? null : { id: row.policy_id, title: row.policy_title as string },
  }));
}

export function listPurposes(orgId: number): Promise<Purpose[]> {
  return inOrganizationQueryScope(orgId, async () =>
    readPurposes(orgId, await readAdminRoleIds(orgId)),
  );
}

const readEligibleOwners = (orgId: number, adminRoleIds: number[]): Promise<PurposeOwner[]> =>
  sequelize.query<PurposeOwner>(
    `SELECT u.id, u.name, u.surname
       FROM organization_members m
       JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = :orgId AND ${ELIGIBLE}
      ORDER BY u.name, u.surname, u.id;`,
    { replacements: { orgId, adminRoleIds }, type: QueryTypes.SELECT },
  );

/** The people who can be chosen as an owner. */
export function listEligibleOwners(orgId: number): Promise<PurposeOwner[]> {
  return inOrganizationQueryScope(orgId, async () =>
    readEligibleOwners(orgId, await readAdminRoleIds(orgId)),
  );
}

/** Everything the Sensitive uses tab shows, in one answer. */
export function getPurposesOverview(
  orgId: number,
  viewer: ProjectViewer,
): Promise<PurposesOverview> {
  return inOrganizationQueryScope(orgId, async () => {
    const adminRoleIds = await readAdminRoleIds(orgId);
    return {
      purposes: await readPurposes(orgId, adminRoleIds),
      approvals: await listApprovals(orgId, viewer),
      teams: await listTeams(orgId),
      ai_app: (await readSettings(orgId)).ai_app,
      owners: await readEligibleOwners(orgId, adminRoleIds),
    };
  });
}

// ---- Writing ---------------------------------------------------------------

/**
 * Runs a save in one transaction. The rows it refers to are locked first, then the purpose:
 * the order in which removing a member or deleting a policy reaches it.
 */
async function save<T>(
  orgId: number,
  changes: Partial<PurposeInput>,
  work: (transaction: Transaction, adminRoleIds: number[]) => Promise<T>,
): Promise<T> {
  return inOrganizationQueryScope(orgId, async () => {
    const adminRoleIds = await readAdminRoleIds(orgId);
    try {
      return await sequelize.transaction(async (transaction) => {
        await assertOwned(
          `SELECT m.user_id FROM organization_members m
            WHERE m.user_id = :id AND m.organization_id = :orgId AND ${ELIGIBLE}
              FOR KEY SHARE OF m;`,
          orgId,
          changes.owner_id,
          "invalid_owner",
          transaction,
          { adminRoleIds },
        );
        await assertOwned(
          `SELECT id FROM policy_manager
            WHERE id = :id AND organization_id = :orgId FOR KEY SHARE;`,
          orgId,
          changes.policy_id,
          "invalid_policy",
          transaction,
        );
        return work(transaction, adminRoleIds);
      });
    } catch (error) {
      // The only unique value a save can repeat is the name.
      if (error instanceof UniqueConstraintError) throw new CopilotUsageError("duplicate_purpose");
      throw error;
    }
  });
}

/** The purpose as saved. Throwing here undoes the save. */
function assertCanBeOn(purpose: Purpose, ownerMayBeMissing = false): void {
  if (!purpose.enabled) return;
  if (!purpose.description) throw new CopilotUsageError("invalid_purpose");
  if (purpose.owner_needed && !ownerMayBeMissing) throw new CopilotUsageError("owner_required");
}

/** New purposes take turns on the settings row, so together they cannot pass the limit. */
async function assertWithinLimit(orgId: number, transaction: Transaction): Promise<void> {
  const [{ total }] = await sequelize.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM copilot_usage_purposes WHERE organization_id = :orgId;`,
    { replacements: { orgId }, type: QueryTypes.SELECT, transaction },
  );
  if (total > MAX_PURPOSES) throw new CopilotUsageError("too_many_purposes");
}

const INSERT = `INSERT INTO copilot_usage_purposes
    (organization_id, starter_key, name, description, examples, rule, owner_id, policy_id,
     enabled)
  VALUES (:orgId, :starterKey, :name, :description, ARRAY[:examples]::text[], :rule, :owner_id,
    :policy_id, :enabled)`;

export async function createPurpose(orgId: number, input: unknown): Promise<Purpose> {
  const { name, ...rest } = validate(input);
  if (name === undefined) throw new CopilotUsageError("invalid_purpose");
  const purpose: PurposeInput = { ...NEW_PURPOSE, ...rest, name };
  return save(orgId, purpose, async (transaction, adminRoleIds) => {
    await lockSettings(orgId, transaction);
    const [{ id }] = await write<{ id: number }>(
      `${INSERT} RETURNING id;`,
      { orgId, starterKey: null, ...purpose },
      transaction,
    );
    await assertWithinLimit(orgId, transaction);
    const [created] = await readPurposes(orgId, adminRoleIds, id, transaction);
    assertCanBeOn(created);
    return created;
  });
}

/** Another organization's purpose and one that does not exist give the same refusal. */
async function lockPurpose(
  orgId: number,
  id: number,
  adminRoleIds: number[],
  transaction: Transaction,
): Promise<Purpose> {
  await assertOwned(
    `SELECT id FROM copilot_usage_purposes
      WHERE id = :id AND organization_id = :orgId FOR UPDATE;`,
    orgId,
    id,
    "purpose_not_found",
    transaction,
  );
  const [purpose] = await readPurposes(orgId, adminRoleIds, id, transaction);
  return purpose;
}

/**
 * Saves the fields sent and leaves the others as they are. A purpose that is on and lost its
 * owner can still be edited; it needs an owner again when one is sent or it is turned on.
 */
export async function updatePurpose(
  orgId: number,
  id: number,
  input: unknown,
): Promise<{ before: Purpose; after: Purpose }> {
  const changes = validate(input);
  if (!isId(id)) throw new CopilotUsageError("purpose_not_found");
  return save(orgId, changes, async (transaction, adminRoleIds) => {
    const before = await lockPurpose(orgId, id, adminRoleIds, transaction);
    // Column names come from FIELDS, never from the request.
    const columns = FIELD_NAMES.filter((name) => changes[name] !== undefined).map((name) =>
      name === "examples" ? "examples = ARRAY[:examples]::text[]" : `${name} = :${name}`,
    );
    await write(
      `UPDATE copilot_usage_purposes SET ${columns.join(", ")}, updated_at = now()
        WHERE id = :id AND organization_id = :orgId;`,
      { orgId, id, ...changes },
      transaction,
    );
    const [after] = await readPurposes(orgId, adminRoleIds, id, transaction);
    assertCanBeOn(after, before.enabled && changes.owner_id === undefined);
    return { before, after };
  });
}

/**
 * Deletes the purpose and its approvals. Its open findings are closed; findings and flagged
 * prompts stay with the copied name. Answers the purpose as it was, for the event log.
 *
 * The settings are locked after the purpose, the order of every save here. A disconnect holds
 * the same lock while it deletes flagged prompts, which this changes too, so they take turns.
 */
export async function deletePurpose(orgId: number, id: number): Promise<Purpose> {
  if (!isId(id)) throw new CopilotUsageError("purpose_not_found");
  return save(orgId, {}, async (transaction, adminRoleIds) => {
    const purpose = await lockPurpose(orgId, id, adminRoleIds, transaction);
    await lockSettings(orgId, transaction);
    await closeFindingsOfPurpose(orgId, id, transaction);
    await write(
      `DELETE FROM copilot_usage_purposes WHERE id = :id AND organization_id = :orgId;`,
      { orgId, id },
      transaction,
    );
    return purpose;
  });
}

/**
 * Adds the starter list in the language the texts are in, switched off and without an owner.
 * A starter that was added before, in any language and whatever its name is now, is skipped,
 * and so is a name that exists already. Answers the purposes added; when they do not all fit
 * within the limit, none is.
 */
export async function addStarterPurposes(
  orgId: number,
  starters: StarterPurpose[],
): Promise<Purpose[]> {
  return save(orgId, {}, async (transaction, adminRoleIds) => {
    await lockSettings(orgId, transaction);
    const added = new Set<number>();
    for (const { key: starterKey, ...texts } of starters) {
      const rows = await write<{ id: number }>(
        `${INSERT} ON CONFLICT DO NOTHING RETURNING id;`,
        { orgId, starterKey, ...NEW_PURPOSE, ...texts },
        transaction,
      );
      for (const { id } of rows) added.add(id);
    }
    if (added.size === 0) return [];
    await assertWithinLimit(orgId, transaction);
    const purposes = await readPurposes(orgId, adminRoleIds, null, transaction);
    return purposes.filter((purpose) => added.has(purpose.id));
  });
}
