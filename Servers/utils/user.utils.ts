/**
 * @file user.utils.ts
 * @description This file contains utility functions for performing CRUD operations on the 'users' table in the database.
 *
 * The functions included are:
 * - `getAllUsersQuery`: Fetches all users from the database.
 * - `getUserByEmailQuery`: Fetches a user by their email address.
 * - `getUserByIdQuery`: Fetches a user by their ID.
 * - `createNewUserQuery`: Creates a new user in the database.
 * - `resetPasswordQuery`: Resets the password for a user identified by their email.
 * - `updateUserByIdQuery`: Updates user details by their ID.
 * - `removeUserFromOrganizationQuery`: Removes a user from one organization.
 * - `deleteUserAccountQuery`: Deletes a user's account from every organization.
 *
 * Each function interacts with the database using SQL queries and returns the result.
 *
 * @module utils/user.utils
 */

import { UserModel } from "../domain.layer/models/user/user.model";
import { sequelize } from "../database/db";
import { withLegacyHighRiskRole } from "./highRiskRoles.utils";
import { QueryTypes, Transaction } from "sequelize";
import { ProjectModel } from "../domain.layer/models/project/project.model";
import { VendorModel } from "../domain.layer/models/vendor/vendor.model";
import { RiskModel } from "../domain.layer/models/risks/risk.model";
import { VendorRiskModel } from "../domain.layer/models/vendorRisk/vendorRisk.model";
import { FileModel } from "../domain.layer/models/file/file.model";
import { deleteFileById } from "./fileUpload.utils";
import { resolveFileContent } from "../services/storage";
import { reassignAgentOwnersOfDeletedUsersQuery } from "./agentDiscovery.utils";
import { AutomationModel } from "../domain.layer/models/automation/automation.model";
import { addOrganizationMemberQuery } from "./organizationMember.utils";
import {
  formatEntityFieldChanges,
  getFieldLabel,
  recordFieldChangesBulk,
} from "./changeHistory.base.utils";
import { EntityType, formatUserLists, runInSavepoint } from "../config/changeHistory.config";
import logger, { logStructuredError } from "./logger/fileLogger";
import { revokeUserOrganizationTokens } from "./refreshToken.utils";
import { invalidateAuthContextAfterCommit } from "./authContext.utils";

/**
 * Retrieves all users from the database.
 *
 * This function executes a SQL query to select all records from the `users` table.
 * It returns a promise that resolves to an array of `User` objects.
 *
 * @returns {Promise<User[]>} A promise that resolves to an array of `User` objects.
 *
 * @example
 * // Example usage:
 * getAllUsersQuery().then(users => {
 * }).catch(error => {
 *   console.error(error);
 * });
 *
 * @throws {Error} If there is an error executing the SQL query.
 */
export const getAllUsersQuery = async (organization_id: number): Promise<UserModel[]> => {
  const users = await sequelize.query(
    `SELECT u.*, om.role_id
       FROM users u
       JOIN organization_members om ON om.user_id = u.id AND om.organization_id = :organization_id
      ORDER BY u.created_at DESC, u.id ASC`,
    {
      replacements: { organization_id },
      mapToModel: true,
      model: UserModel,
    },
  );
  return users;
};

/**
 * Retrieves a user from the database by their email address.
 *
 * Identity only: a user's organizations and roles are their
 * organization_members rows (getUserOrganizationsQuery).
 *
 * @param {string} email - The email address of the user to retrieve.
 * @returns {Promise<User | null>} A promise that resolves to the user object or null.
 *
 * @throws {Error} If there is an error executing the SQL query.
 */
export const getUserByEmailQuery = async (email: string): Promise<UserModel | null> => {
  try {
    const [userObj] = await sequelize.query(
      `
      SELECT users.*
      FROM users
      WHERE LOWER(TRIM(users.email)) = LOWER(TRIM(:email))
      LIMIT 1
      `,
      {
        replacements: { email },
        type: QueryTypes.SELECT,
      },
    );

    return (userObj as UserModel | undefined) ?? null;
  } catch (error) {
    logStructuredError(
      "Error getting user by email",
      error,
      "getUserByEmailQuery",
      "user.utils.ts",
    );
    throw error;
  }
};

/**
 * The OpenID Connect account with this identity: the provider's issuer and
 * the subject it gives the user. The pair is unique (users_sso_identity_uidx);
 * an email never stands in for it.
 */
export const getUserBySsoIdentityQuery = async (
  issuer: string,
  sub: string,
  transaction?: Transaction,
): Promise<UserModel | null> => {
  const [userObj] = await sequelize.query(
    `SELECT users.*
       FROM users
      WHERE sso_provider = 'OIDC' AND sso_issuer = :issuer AND sso_user_id = :sub
      LIMIT 1`,
    {
      replacements: { issuer, sub },
      type: QueryTypes.SELECT,
      ...(transaction ? { transaction } : {}),
    },
  );
  return (userObj as UserModel | undefined) ?? null;
};

/**
 * Retrieves a user from the database by their unique identifier.
 *
 * @param {number} id - The unique identifier of the user.
 * @returns {Promise<UserModel>} A promise that resolves to the user object.
 *
 * @throws {Error} If the query fails.
 *
 * @example
 * ```typescript
 * const userId = 12345;
 * getUserByIdQuery(userId)
 *   .then(user => {
 *     // user is a UserModel instance with all methods available
 *   })
 *   .catch(error => {
 *     console.error(error);
 *   });
 * ```
 */
export const getUserByIdQuery = async (
  id: number,
  transaction: Transaction | null = null,
  /**
   * When given, only a member of this organization is returned, with role_id
   * set to their role in it. Without it, the user is identity only.
   */
  organizationId?: number,
): Promise<UserModel> => {
  const query =
    organizationId !== undefined
      ? `SELECT u.*, om.role_id
           FROM users u
           JOIN organization_members om ON om.user_id = u.id AND om.organization_id = :organizationId
          WHERE u.id = :id`
      : `SELECT * FROM users WHERE id = :id`;
  const users = await sequelize.query<UserModel>(query, {
    replacements: { id, organizationId },
    model: UserModel,
    mapToModel: true, // converts results into UserModel instances
    ...(transaction ? { transaction } : {}), // include transaction if provided
  });

  // users will be an array. Return first element or null if not found
  return users[0];
};

/**
 * Retrieves a user from the database by their ID, throwing an error if not found.
 * This is a safe wrapper around getUserByIdQuery for cases where the user must exist.
 *
 * @param {number} id - The unique identifier of the user.
 * @returns {Promise<UserModel>} A promise that resolves to the user object.
 * @throws {Error} If the user is not found or the query fails.
 *
 * @example
 * ```typescript
 * // Use this when you expect the user to exist
 * const user = await getUserByIdOrThrow(12345);
 * // No null check needed - will throw if user doesn't exist
 * console.log(user.name);
 * ```
 */
/**
 * The distinct ids to check, or null when any value is set but is not a
 * positive integer. Fails closed: a value such as 5.5 must never skip the
 * check, because PostgreSQL would round it into a different user id.
 * null, undefined and 0 mean "none".
 */
export const parseReferencedIds = (values: unknown[]): number[] | null => {
  const ids = new Set<number>();
  for (const value of values) {
    if (value === null || value === undefined || value === 0) continue;
    const id =
      typeof value === "number"
        ? value
        : typeof value === "string" && /^\d+$/.test(value)
          ? Number(value)
          : NaN;
    if (!Number.isInteger(id) || id <= 0) return null;
    ids.add(id);
  }
  return Array.from(ids);
};

/** Returns the ids in `userIds` that are not users of `organizationId` (invalid ids are ignored). */
export const findUsersNotInOrganization = async (
  userIds: number[],
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<number[]> => {
  const unique = Array.from(new Set(userIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (unique.length === 0) return [];

  const rows = (await sequelize.query(
    `SELECT user_id AS id FROM organization_members
     WHERE organization_id = :organizationId
       AND user_id IN (:userIds);`,
    {
      replacements: { organizationId, userIds: unique },
      type: QueryTypes.SELECT,
      ...(transaction ? { transaction } : {}),
    },
  )) as { id: number }[];

  const found = new Set(rows.map((r) => r.id));
  return unique.filter((id) => !found.has(id));
};

/** One user-id field of a row, for findUserFieldOutsideOrganization. */
export interface UserFieldCheck {
  /** Column name. */
  field: string;
  /** The value being written; undefined means the field is not written. */
  value: unknown;
  /** The value already stored on the row (updates only). */
  stored?: unknown;
}

/**
 * A check findUserFieldOutsideOrganization refused: "invalid" when the value
 * is not a user id at all (a name, 5.5, -3), "outside" when it is the id of a
 * user who is not a member of the organization.
 */
export interface UserFieldViolation extends UserFieldCheck {
  reason: "invalid" | "outside";
}

/**
 * Tenant guard for the user ids a row points at (owner, assignee, reviewer):
 * returns the first check whose value is not a user id, or names a user who
 * is not a member of the organization, or null. The caller throws a
 * ValidationException naming that field, so names and assignment emails
 * never cross tenants.
 *
 * Only a new or changed value is checked. Removing a member does not clear
 * every row they were named on, and an unchanged stored id must not block
 * the other edits of that row. null, '' and 0 mean "none" and pass; any other
 * value that is not a positive integer is refused (fails closed).
 */
export const findUserFieldOutsideOrganization = async (
  checks: UserFieldCheck[],
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<UserFieldViolation | null> => {
  for (const check of checks) {
    const { value, stored } = check;
    if (value === undefined || value === "") continue;
    if (stored !== undefined && String(value ?? "").trim() === String(stored ?? "")) continue;
    const ids = parseReferencedIds([value]);
    if (ids === null) return { ...check, reason: "invalid" };
    if (ids.length === 0) continue;
    const outside = await findUsersNotInOrganization(ids, organizationId, transaction);
    if (outside.length > 0) return { ...check, reason: "outside" };
  }
  return null;
};

export const getUserByIdOrThrow = async (id: number): Promise<UserModel> => {
  const user = await getUserByIdQuery(id);
  if (!user) {
    throw new Error(`User not found with ID: ${id}`);
  }
  return user;
};

export const doesUserBelongsToOrganizationQuery = async (
  userId: number,
  organizationId: number,
) => {
  const result = (await sequelize.query(
    "SELECT COUNT(*) > 0 AS belongs FROM organization_members WHERE user_id = :userId AND organization_id = :organizationId",
    {
      replacements: { userId, organizationId },
    },
  )) as [{ belongs: boolean }[], number];
  return result[0][0];
};

/**
 * Creates a new user and their first organization membership.
 *
 * @param user - The user's identity details, excluding the user ID.
 * @param membership - The organization the user joins and their role in it.
 * @returns The new user, with role_id set to their role in that organization.
 *
 * @throws Will throw an error if the database query fails.
 */
export const createNewUserQuery = async (
  user: Omit<UserModel, "id">,
  membership: { organizationId: number; roleId: number },
  transaction: Transaction,
  is_demo: boolean = false,
): Promise<UserModel> => {
  const { name, surname, email, password_hash, sso_provider, sso_user_id, sso_issuer } = user;
  const created_at = new Date();
  const last_login = new Date();

  try {
    const result = await sequelize.query(
      `INSERT INTO users (name, surname, email, password_hash, created_at, last_login, is_demo, sso_provider, sso_user_id, sso_issuer)
        VALUES (:name, :surname, :email, :password_hash, :created_at, :last_login, :is_demo, :sso_provider, :sso_user_id, :sso_issuer) RETURNING *`,
      {
        replacements: {
          name,
          surname,
          email,
          password_hash: password_hash ?? null,
          created_at,
          last_login,
          is_demo,
          sso_provider: sso_provider ?? null,
          sso_user_id: sso_user_id ?? null,
          sso_issuer: sso_issuer ?? null,
        },
        mapToModel: true,
        model: UserModel,
        transaction,
      },
    );

    const created = result[0];
    await addOrganizationMemberQuery(
      membership.organizationId,
      created.id!,
      membership.roleId,
      transaction,
    );
    created.role_id = membership.roleId;
    return created;
  } catch (error) {
    logStructuredError("Error creating new user", error, "createNewUserQuery", "user.utils.ts");
    throw error;
  }
};

/**
 * Resets the password for a user identified by their email.
 *
 * @param email - The email address of the user whose password is to be reset.
 * @param newPassword - The new password to be set for the user.
 * @returns A promise that resolves to the updated user object.
 *
 * @throws Will throw an error if the database query fails.
 */
export const resetPasswordQuery = async (
  email: string,
  newPassword: string,
  transaction: Transaction,
): Promise<UserModel> => {
  const result = await sequelize.query(
    `UPDATE users SET password_hash = :password_hash WHERE email = :email RETURNING *`,
    {
      replacements: {
        password_hash: newPassword,
        email,
      },
      mapToModel: true,
      model: UserModel,
      // type: QueryTypes.UPDATE
      transaction,
    },
  );
  return result[0];
};

/**
 * Updates a user in the database by their ID.
 *
 * @param {string} id - The ID of the user to update.
 * @param {Partial<User>} user - An object containing the user properties to update.
 *                               Only the provided properties will be updated.
 * @returns {Promise<User>} A promise that resolves to the updated user object.
 *
 * @example
 * const updatedUser = await updateUserByIdQuery('123', {
 *   name: 'John Doe',
 *   email: 'john.doe@example.com',
 *   last_login: new Date()
 * });
 *
 * A role is per organization: updateOrganizationMemberRoleQuery.
 */
export const updateUserByIdQuery = async (
  id: number,
  user: Partial<UserModel>,
  transaction?: Transaction,
): Promise<UserModel> => {
  const updateUser: Partial<Record<keyof UserModel, any>> = {};
  const setClause = ["name", "surname", "email", "last_login"]
    .filter((f) => {
      if (user[f as keyof UserModel] !== undefined && user[f as keyof UserModel]) {
        updateUser[f as keyof UserModel] = user[f as keyof UserModel];
        return true;
      }
      return false;
    })
    .map((f) => `${f} = :${f}`)
    .join(", ");

  const query = `UPDATE users SET ${setClause} WHERE id = :id RETURNING *;`;

  updateUser.id = id;

  const result = await sequelize.query(query, {
    replacements: updateUser,
    mapToModel: true,
    model: UserModel,
    // type: QueryTypes.UPDATE,
    transaction,
  });

  return result[0];
};

/**
 * True if `userId` holds the built-in Admin role and is the only member of
 * `organizationId` who does. Locks every Admin membership of the organization
 * (in user id order) for the rest of the transaction, so two concurrent demotions or
 * deletions cannot each see the other Admin and leave the organization with
 * none: the second waits, then re-reads the first one's change.
 */
export const isLastAdminQuery = async (
  organizationId: number,
  userId: number,
  transaction: Transaction,
): Promise<boolean> => {
  const rows = (await sequelize.query(
    `SELECT om.user_id AS id
       FROM organization_members om
       JOIN roles r ON r.id = om.role_id
      WHERE om.organization_id = :organizationId
        AND r.organization_id IS NULL
        AND r.name = 'Admin'
      ORDER BY om.user_id
        FOR UPDATE OF om`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  )) as { id: number }[];
  return rows.length === 1 && rows[0].id === userId;
};

type HistoryChange = Parameters<typeof recordFieldChangesBulk>[1][number];

/** The records of one type whose `field` named a user until it was cleared. */
interface ClearedField {
  field: string;
  ids: number[];
  /** Those of `ids` that were deleted before: they get history, but no webhook event. */
  deletedIds?: number[];
}

/**
 * The "Team members" change of each use case a user was just removed from:
 * the list with them and the list without. The remaining members of all the
 * use cases are read at once, and so are the names.
 */
const memberRemovalChanges = async (
  userId: number,
  projectIds: number[],
  organizationId: number,
  transaction: Transaction,
): Promise<HistoryChange[]> => {
  if (projectIds.length === 0) return [];
  const remaining = (await sequelize.query(
    `SELECT project_id, user_id FROM projects_members
     WHERE organization_id = :organizationId AND project_id IN (:projectIds)
     ORDER BY user_id`,
    { replacements: { organizationId, projectIds }, type: QueryTypes.SELECT, transaction },
  )) as { project_id: number; user_id: number }[];
  const after = new Map<number, number[]>(projectIds.map((projectId) => [projectId, []]));
  for (const member of remaining) after.get(member.project_id)?.push(member.user_id);

  const lists = [...after.values()];
  const names = await formatUserLists(
    [...lists.map((ids) => [...ids, userId].sort((a, b) => a - b)), ...lists],
    { organizationId, transaction },
  );
  const fieldName = getFieldLabel("use_case", "members");
  return [...after.keys()].map((entityId, index) => ({
    entityId,
    fieldName,
    oldValue: names[index],
    newValue: names[lists.length + index],
  }));
};

/**
 * Records what removing a user cleared on records of one type, as system
 * changes. Call it while the user is still a member, so the history names
 * them. Fields the entity type does not track (audit columns) are not recorded.
 *
 * Best effort: in a savepoint, so a failed write is logged and never blocks
 * the removal. One bulk insert for all the records; its ledger appends run one
 * after another after commit.
 */
const recordClearedUser = async (
  entityType: EntityType,
  userId: number,
  cleared: ClearedField[],
  organizationId: number,
  transaction: Transaction,
  leftProjectIds: number[] = [],
): Promise<void> => {
  const changed = cleared.filter(({ ids }) => ids.length > 0);
  if (changed.length === 0 && leftProjectIds.length === 0) return;
  try {
    await runInSavepoint(async () => {
      const changes: HistoryChange[] = [];
      for (const { field, ids } of changed) {
        const formatted = await formatEntityFieldChanges(
          entityType,
          { [field]: userId },
          { [field]: null },
          [field],
          { organizationId, transaction },
        );
        for (const change of formatted) {
          for (const entityId of ids) changes.push({ entityId, ...change });
        }
      }
      changes.push(
        ...(await memberRemovalChanges(userId, leftProjectIds, organizationId, transaction)),
      );
      await recordFieldChangesBulk(
        entityType,
        changes,
        null,
        organizationId,
        transaction,
        true,
        new Set(changed.flatMap(({ deletedIds = [] }) => deletedIds)),
      );
    }, transaction);
  } catch (error) {
    logger.error(`Error recording ${entityType} fields cleared for user ${userId}: ${error}`);
  }
};

/**
 * Clears the owner (assignee_id) of the user's incidents in one organization
 * and records each clear in the incident's history as a system change. An
 * archived incident is not a deleted one (restoring it is an ordinary update),
 * so its change also sends a webhook event.
 */
const clearIncidentOwnerQuery = async (
  id: number,
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  const cleared = (await sequelize.query(
    `UPDATE ai_incident_managements SET assignee_id = NULL, updated_at = NOW()
     WHERE organization_id = :organizationId AND assignee_id = :id
     RETURNING id`,
    { replacements: { id, organizationId }, type: QueryTypes.SELECT, transaction },
  )) as { id: number }[];
  const ids = cleared.map((incident) => incident.id);
  await recordClearedUser(
    "incident",
    id,
    [{ field: "assignee_id", ids }],
    organizationId,
    transaction,
  );
};

/**
 * Clears one organization's references to a user: assignment columns go to
 * NULL, agents they primarily own move to their next owner, and their project
 * and group memberships in that organization are deleted (a group row left
 * behind would grant access again if they rejoined). They also leave the list
 * of people notified about Copilot usage findings. Audit columns are kept.
 *
 * Cleared owners, assignees, reviewers, approvers and team members are
 * recorded in each record's change history, unless `organizationDeleted`: the
 * records then go with the organization, and incident owners are left as they are.
 */
const clearOrganizationReferencesToUser = async (
  id: number,
  organizationId: number,
  transaction: Transaction,
  { organizationDeleted = false }: { organizationDeleted?: boolean } = {},
): Promise<void> => {
  // `entityType`: the change history that records the cleared fields it tracks.
  // `softDelete`: the table keeps deleted records, marked by `is_deleted`.
  const usersFK: {
    table: string;
    model: unknown;
    fields: string[];
    entityType?: EntityType;
    softDelete?: boolean;
  }[] = [
    {
      table: "projects",
      model: ProjectModel,
      fields: ["owner", "last_updated_by"],
      entityType: "use_case",
    },
    {
      table: "vendors",
      model: VendorModel,
      fields: ["assignee", "reviewer"],
      entityType: "vendor",
    },
    // {
    //   table: "controls",
    //   model: ControlModel,
    //   fields: ["approver", "owner", "reviewer"],
    // },
    // {
    //   table: "subcontrols",
    //   model: SubcontrolModel,
    //   fields: ["approver", "owner", "reviewer"],
    // },
    {
      table: "risks",
      model: RiskModel,
      fields: ["risk_owner", "risk_approval"],
      entityType: "risk",
      softDelete: true,
    },
    {
      table: "vendorrisks",
      model: VendorRiskModel,
      fields: ["action_owner"],
      entityType: "vendor_risk",
      softDelete: true,
    },
    { table: "files", model: FileModel, fields: ["uploaded_by"] },
    { table: "automations", model: AutomationModel, fields: ["created_by"] },
    { table: "invitations", model: null as any, fields: ["invited_by"] },
    { table: "copilot_usage_purposes", model: null as any, fields: ["owner_id"] },
    { table: "copilot_usage_approvals", model: null as any, fields: ["created_by"] },
    { table: "agent_skills", model: null as any, fields: ["owner_id"], entityType: "agent_skill" },
  ];

  const clearedByType = new Map<EntityType, ClearedField[]>();
  for (const entry of usersFK) {
    const cleared = await Promise.all(
      entry.fields.map(async (field): Promise<ClearedField> => {
        const rows = (await sequelize.query(
          `UPDATE ${entry.table} SET ${field} = :x WHERE organization_id = :organizationId AND ${field} = :id RETURNING id${entry.softDelete ? ", is_deleted" : ""}`,
          {
            replacements: { x: null, id, organizationId },
            type: QueryTypes.SELECT,
            transaction,
          },
        )) as { id: number; is_deleted?: boolean }[];
        return {
          field,
          ids: rows.map((row) => row.id),
          deletedIds: rows.filter((row) => row.is_deleted).map((row) => row.id),
        };
      }),
    );
    if (entry.entityType) clearedByType.set(entry.entityType, cleared);
  }

  if (!organizationDeleted) await clearIncidentOwnerQuery(id, organizationId, transaction);

  // Agents whose primary owner is this user move to their next remaining owner.
  await reassignAgentOwnersOfDeletedUsersQuery([id], organizationId, transaction);

  await sequelize.query(
    `DELETE FROM raci_entries WHERE organization_id = :organizationId AND user_id = :user_id`,
    {
      replacements: { user_id: id, organizationId },
      type: QueryTypes.DELETE,
      transaction,
    },
  );

  const left = (await sequelize.query(
    `DELETE FROM projects_members WHERE organization_id = :organizationId AND user_id = :user_id
     RETURNING project_id`,
    {
      replacements: { user_id: id, organizationId },
      type: QueryTypes.SELECT,
      transaction,
    },
  )) as { project_id: number }[];

  if (!organizationDeleted) {
    for (const [entityType, cleared] of clearedByType) {
      await recordClearedUser(
        entityType,
        id,
        cleared,
        organizationId,
        transaction,
        entityType === "use_case" ? left.map((member) => member.project_id) : [],
      );
    }
  }

  await sequelize.query(
    `DELETE FROM group_members WHERE organization_id = :organizationId AND user_id = :user_id`,
    {
      replacements: { user_id: id, organizationId },
      type: QueryTypes.DELETE,
      transaction,
    },
  );

  await sequelize.query(
    `UPDATE copilot_usage_connections
        SET notify_user_ids = array_remove(notify_user_ids, :user_id)
      WHERE organization_id = :organizationId AND :user_id = ANY(notify_user_ids)`,
    {
      replacements: { user_id: id, organizationId },
      type: QueryTypes.UPDATE,
      transaction,
    },
  );
};

/**
 * Removes a user from one organization: clears that organization's references
 * to them, revokes their refresh tokens for it, and deletes the membership.
 * When it was their last membership the account is deleted too, in the same
 * transaction, unless they are a super admin.
 *
 * `organizationDeleted` is for deleting the whole organization in the same
 * transaction: its records go with it, so no history is written for them and
 * incident owners are not cleared.
 *
 * @returns `removed` false when the user is not a member of the organization;
 *   nothing is changed then.
 */
export const removeUserFromOrganizationQuery = async (
  id: number,
  organizationId: number,
  transaction: Transaction,
  { organizationDeleted = false }: { organizationDeleted?: boolean } = {},
): Promise<{ removed: boolean; accountDeleted: boolean }> => {
  // Lock the membership before clearing: a non-member returns here with
  // nothing changed, and two removals of the same member run one after the
  // other. Incident writes take no lock on it, so this does not stop a
  // concurrent create or owner change from naming this user (see incidents.md).
  const membership = await sequelize.query(
    `SELECT user_id FROM organization_members
     WHERE organization_id = :organizationId AND user_id = :id
     FOR UPDATE`,
    { replacements: { id, organizationId }, type: QueryTypes.SELECT, transaction },
  );
  if (membership.length === 0) {
    return { removed: false, accountDeleted: false };
  }
  await clearOrganizationReferencesToUser(id, organizationId, transaction, { organizationDeleted });
  await revokeUserOrganizationTokens(id, organizationId, transaction);

  const removed = (await sequelize.query(
    `DELETE FROM organization_members
     WHERE organization_id = :organizationId AND user_id = :id
     RETURNING user_id`,
    { replacements: { id, organizationId }, type: QueryTypes.SELECT, transaction },
  )) as { user_id: number }[];
  if (removed.length === 0) {
    return { removed: false, accountDeleted: false };
  }

  // The helper sees every organization's memberships: under RLS enforcement a
  // plain NOT EXISTS here only sees the current organization's rows. A super
  // admin keeps their account as a pure super admin.
  const deleted = (await sequelize.query(
    `DELETE FROM users
     WHERE id = :id
       AND NOT verifywise.user_has_organization_membership(:id)
       AND NOT EXISTS (SELECT 1 FROM super_admins WHERE user_id = :id)
     RETURNING id`,
    { replacements: { id }, type: QueryTypes.SELECT, transaction },
  )) as { id: number }[];
  await invalidateAuthContextAfterCommit(transaction, [id]);
  return { removed: true, accountDeleted: deleted.length > 0 };
};

/**
 * Deletes a user's account: clears every organization's references to them,
 * then deletes the user. Memberships, refresh tokens and a super_admins row go
 * with it (ON DELETE CASCADE).
 *
 * @returns false when the user does not exist.
 */
export const deleteUserAccountQuery = async (
  id: number,
  transaction: Transaction,
): Promise<boolean> => {
  // Locked before anything is cleared, as in removeUserFromOrganizationQuery, so a write
  // that locks its author's membership first cannot deadlock with this one.
  const memberships = (await sequelize.query(
    `SELECT organization_id FROM organization_members WHERE user_id = :id
     ORDER BY organization_id
     FOR UPDATE`,
    { replacements: { id }, type: QueryTypes.SELECT, transaction },
  )) as { organization_id: number }[];
  for (const { organization_id } of memberships) {
    await clearOrganizationReferencesToUser(id, organization_id, transaction);
  }

  const deleted = (await sequelize.query(`DELETE FROM users WHERE id = :id RETURNING id`, {
    replacements: { id },
    type: QueryTypes.SELECT,
    transaction,
  })) as { id: number }[];
  if (deleted.length > 0) {
    await invalidateAuthContextAfterCommit(transaction, [id]);
  }
  return deleted.length > 0;
};

/**
 * Checks if any user exists in the database.
 *
 * This function executes a SQL query to count the number of users in the `users` table.
 * It returns a promise that resolves to a boolean indicating whether any user exists.
 *
 * @returns {Promise<boolean>} A promise that resolves to a boolean indicating whether any user exists.
 *
 * @example
 * const userExists = await checkUserExistsQuery();
 *
 * @throws {Error} If there is an error executing the SQL query.
 */
export const checkUserExistsQuery = async (): Promise<boolean> => {
  try {
    const result = await sequelize.query<{ count: number }>("SELECT COUNT(*) FROM users", {
      type: QueryTypes.SELECT,
    });
    return result[0].count > 0;
  } catch (error) {
    logStructuredError(
      "Error checking user existence",
      error,
      "checkUserExistsQuery",
      "user.utils.ts",
    );
    throw error;
  }
};

export const getUserProjects = async (userId: number, organizationId: number) => {
  const result = await sequelize.query(
    `SELECT p.* FROM projects p
     INNER JOIN projects_members pm ON p.id = pm.project_id AND pm.organization_id = :organizationId
     WHERE p.organization_id = :organizationId AND pm.user_id = :user_id`,
    {
      replacements: { user_id: userId, organizationId },
      mapToModel: true,
      model: ProjectModel,
    },
  );
  result.forEach((project) => withLegacyHighRiskRole(project));
  return result;
};

export const uploadUserProfilePhotoQuery = async (
  userId: number,
  fileId: number,
  organizationId: number,
  transaction: Transaction,
) => {
  // Get current profile photo ID if exists
  const getPhotoQuery = `SELECT profile_photo_id FROM users WHERE id = :userId;`;
  const currentPhoto = (await sequelize.query(getPhotoQuery, {
    replacements: { userId },
    transaction,
  })) as [{ profile_photo_id: number | null }[], number];
  const deleteFileId = currentPhoto[0][0]?.profile_photo_id;

  // Update user's profile_photo_id
  const updatePhotoQuery = `UPDATE users SET profile_photo_id = :fileId WHERE id = :userId RETURNING profile_photo_id;`;
  const result = (await sequelize.query(updatePhotoQuery, {
    replacements: { fileId, userId },
    transaction,
  })) as [{ profile_photo_id: number }[], number];

  // Delete old file if it exists
  if (deleteFileId) {
    await deleteFileById(deleteFileId, organizationId, transaction);
  }

  return result[0][0];
};

export const getUserProfilePhotoQuery = async (userId: number, organizationId: number) => {
  const result = (await sequelize.query(
    `SELECT f.content, f.type, f.storage_provider, f.storage_key
     FROM users u
     INNER JOIN files f ON u.profile_photo_id = f.id AND f.organization_id = :organizationId
     WHERE u.id = :userId
     LIMIT 1;`,
    { replacements: { userId, organizationId } },
  )) as [
    {
      content: Buffer | null;
      type: string;
      storage_provider: string | null;
      storage_key: string | null;
    }[],
    number,
  ];

  const row = result[0][0];
  if (!row) return null;

  // Bytes may live in the content column (default) or external storage.
  return { content: await resolveFileContent(row), type: row.type };
};

export const deleteUserProfilePhotoQuery = async (
  userId: number,
  organizationId: number,
  transaction: Transaction,
) => {
  // Get current profile photo ID
  const currentPhoto = (await sequelize.query(
    `SELECT profile_photo_id FROM users WHERE id = :userId;`,
    { replacements: { userId }, transaction },
  )) as [{ profile_photo_id: number | null }[], number];

  const deleteFileId = currentPhoto[0][0]?.profile_photo_id;

  // Set profile_photo_id to NULL
  const result = (await sequelize.query(
    `UPDATE users SET profile_photo_id = NULL WHERE id = :userId RETURNING profile_photo_id;`,
    { replacements: { userId }, transaction },
  )) as [{ profile_photo_id: number | null }[], number];

  // Delete the file if it exists
  let deleted = false;
  if (deleteFileId) {
    deleted = await deleteFileById(deleteFileId, organizationId, transaction);
  }

  return deleted && result[0][0].profile_photo_id === null;
};

/**
 * Removes one organization's demo users.
 *
 * Scoped by organization: removing demo data from one org must never touch
 * another org's users. A demo user who is also a member of another
 * organization keeps their account and that membership.
 *
 * @param organizationId - The organization whose demo users are removed.
 * @param transaction - The database transaction to use.
 * @returns A promise that resolves when the demo users are removed.
 */
export const deleteDemoUsersQuery = async (
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  const demoUsers = (await sequelize.query(
    `SELECT u.id
       FROM users u
       JOIN organization_members om ON om.user_id = u.id AND om.organization_id = :organizationId
      WHERE u.is_demo = true`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  )) as { id: number }[];
  if (demoUsers.length === 0) return;
  const userIds = demoUsers.map((u) => Number(u.id));

  await reassignAgentOwnersOfDeletedUsersQuery(userIds, organizationId, transaction);
  await sequelize.query(
    `DELETE FROM organization_members
     WHERE organization_id = :organizationId AND user_id IN (:userIds)`,
    { replacements: { organizationId, userIds }, transaction },
  );
  // See removeUserFromOrganizationQuery: a plain NOT EXISTS is blind to other
  // organizations under RLS enforcement.
  await sequelize.query(
    `DELETE FROM users u
     WHERE u.id IN (:userIds)
       AND NOT verifywise.user_has_organization_membership(u.id)`,
    { replacements: { userIds }, transaction },
  );
  await invalidateAuthContextAfterCommit(transaction, userIds);
};
