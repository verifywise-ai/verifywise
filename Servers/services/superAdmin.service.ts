/**
 * Shared super-admin business logic.
 *
 * Called by both the REST controllers (super-admin console) and the MCP tools,
 * so each operation has one implementation regardless of how it was reached.
 *
 * Deliberately excluded: request-shape validation, i18n, HTTP status mapping,
 * and invitation email delivery. Those belong to whichever transport is in
 * front — the controller validates request bodies and maps errors to status
 * codes; the MCP tools validate via their zod schemas. What lives here is the
 * part that touches the database.
 */

import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { emailValidation } from "../domain.layer/validations/email.valid";
import { OrganizationModel } from "../domain.layer/models/organization/organization.model";
import { createOrganizationQuery } from "../utils/organization.utils";
import { createNewUserWrapper } from "../controllers/user.ctrl";
import { createInvitationQuery } from "../utils/invitation.utils";
import {
  deleteUserAccountQuery,
  getUserByEmailQuery,
  getUserByIdQuery,
  isLastAdminQuery,
  removeUserFromOrganizationQuery,
} from "../utils/user.utils";
import {
  addOrganizationMemberQuery,
  getUserOrganizationsQuery,
  updateOrganizationMemberRoleQuery,
} from "../utils/organizationMember.utils";
import { inviteRoleRefusal } from "../utils/inviteRole.utils";
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";
import { INVITATION_LIFETIME_MS } from "../utils/jwt.utils";
import { isUserSuperAdmin, type OrganizationRow } from "../utils/superAdmin.utils";
import {
  issuePasswordResetLink,
  SUPER_ADMIN_RESET_LINK_LIFETIME_MS,
} from "../utils/passwordReset.utils";
import {
  activityRoleName,
  recordSuperAdminActivity,
  snapshotActivityActor,
  userLabel,
  type ActivityActor,
} from "./superAdminActivity.service";

/** Identity translator, so a caller without an i18n context (MCP) can omit one. */
const identity = (message: string) => message;

export interface CreateOrgWithUserInput {
  orgName: string;
  logo?: string;
  mode: "invite" | "direct";
  user: {
    email: string;
    name: string;
    surname?: string;
    roleId: number;
    password?: string;
  };
  /** User id recorded as the inviter; only read in invite mode. */
  invitedBy: number;
  /** Translator for the one user-facing message this can raise. */
  t?: (message: string) => string;
  /** Set by a super admin caller: the action is recorded in the activity log. */
  activity?: ActivityActor;
}

export interface CreateOrgWithUserResult {
  organizationId: number;
  /** Stored on the invitation row; the emailed link must be signed for the same instant. */
  invitationExpiresAt: Date;
  /** Direct mode added an existing account: its name and password are unchanged. */
  existingAccount: boolean;
}

/**
 * Create an organization and its first user in one transaction.
 *
 * Either both persist or neither does — prevents orphan orgs when the user
 * step fails. In invite mode the email is NOT sent here: the row is committed
 * first so a delivery failure still leaves a usable invitation behind, and the
 * caller decides how to report that.
 *
 * An email that already has an account is added to the new organization
 * (direct) or gets the join link (invite); a pure super admin is refused.
 */
export async function createOrganizationWithUser(
  input: CreateOrgWithUserInput,
): Promise<CreateOrgWithUserResult> {
  const t = input.t ?? identity;
  const transaction = await sequelize.transaction();
  const invitationExpiresAt = new Date(Date.now() + INVITATION_LIFETIME_MS);

  try {
    const orgModel = await OrganizationModel.createNewOrganization(
      input.orgName.trim(),
      input.logo,
    );
    const createdOrg = await createOrganizationQuery(orgModel, transaction);
    const organizationId = createdOrg.id!;

    // The same role check as an invite, for either mode: the new organization
    // has no custom roles yet, so only a built-in role other than SuperAdmin
    // passes.
    if (await inviteRoleRefusal(organizationId, null, input.user.roleId)) {
      throw new ValidationException(t("Unknown role"), "roleId");
    }

    // A pure super admin never joins an organization.
    const existing = await getUserByEmailQuery(input.user.email);
    if (existing && (await getUserOrganizationsQuery(existing.id!, transaction)).length === 0) {
      throw new ConflictException(t("A super admin cannot join an organization"));
    }

    if (input.mode === "direct" && existing) {
      await addOrganizationMemberQuery(
        organizationId,
        existing.id!,
        input.user.roleId,
        transaction,
      );
    } else if (input.mode === "direct") {
      if (!input.user.password) {
        throw new ValidationException(t("password is required for direct creation"), "password");
      }
      await createNewUserWrapper(
        {
          name: input.user.name,
          surname: input.user.surname!,
          email: input.user.email,
          password: input.user.password,
          roleId: input.user.roleId,
          organizationId,
        },
        transaction,
      );
    } else {
      await createInvitationQuery(
        organizationId,
        input.user.email,
        input.user.name,
        input.user.surname ?? "",
        input.user.roleId,
        input.invitedBy,
        invitationExpiresAt,
        { transaction },
      );
    }

    if (input.activity) {
      const orgName = input.orgName.trim();
      await recordSuperAdminActivity(
        input.activity,
        {
          action: "organization.create_with_user",
          target: { type: "organization", id: organizationId, label: orgName },
          organization: { id: organizationId, name: orgName },
          details: {
            mode: input.mode,
            user: userLabel(input.user),
            role: await activityRoleName(input.user.roleId),
            existing_account: !!existing,
          },
        },
        transaction,
      );
    }

    await transaction.commit();
    return {
      organizationId,
      invitationExpiresAt,
      existingAccount: input.mode === "direct" && !!existing,
    };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

/**
 * Delete an organization and remove everyone from it.
 *
 * Members are removed first so their FK references are cleared before the
 * organization row is removed; the rest is left to the cascade. A member of
 * another organization keeps their account; anyone else's account is deleted.
 */
export async function deleteOrganization(
  organizationId: number,
  activity?: ActivityActor,
): Promise<{ usersRemoved: number }> {
  const transaction = await sequelize.transaction();
  try {
    // Read before the delete: the log keeps the name the organization had, and
    // the actor's own account may go with it.
    const actor = activity && (await snapshotActivityActor(activity, transaction));
    const [organization] = activity
      ? await sequelize.query<{ name: string }>(
          `SELECT name FROM organizations WHERE id = :organizationId`,
          { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
        )
      : [];

    const users = await sequelize.query<{ id: number }>(
      `SELECT user_id AS id FROM organization_members WHERE organization_id = :organizationId`,
      { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
    );

    for (const user of users) {
      await removeUserFromOrganizationQuery(user.id, organizationId, transaction, {
        organizationDeleted: true,
      });
    }

    await sequelize.query(`DELETE FROM organizations WHERE id = :organizationId`, {
      replacements: { organizationId },
      transaction,
    });

    if (actor && organization) {
      await recordSuperAdminActivity(
        actor,
        {
          action: "organization.delete",
          target: { type: "organization", id: organizationId, label: organization.name },
          organization: { id: organizationId, name: organization.name },
          details: { users_removed: users.length },
        },
        transaction,
      );
    }

    await transaction.commit();
    return { usersRemoved: users.length };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export interface UpdateOrganizationInput {
  name?: string;
  logo?: string;
}

/**
 * Rename an organization or change its logo.
 *
 * Throws when neither field is supplied: an UPDATE with no assignments is a
 * caller error, not a no-op worth reporting as success.
 */
export async function updateOrganization(
  organizationId: number,
  input: UpdateOrganizationInput,
  t: (message: string) => string = identity,
  activity?: ActivityActor,
): Promise<OrganizationRow | undefined> {
  const updates: string[] = [];
  const replacements: Record<string, unknown> = { organizationId };

  if (input.name !== undefined) {
    updates.push("name = :name");
    replacements.name = input.name;
  }
  if (input.logo !== undefined) {
    updates.push("logo = :logo");
    replacements.logo = input.logo;
  }

  if (updates.length === 0) {
    throw new ValidationException(t("No fields to update"), "name");
  }

  const [before] = activity
    ? await sequelize.query<OrganizationRow>(
        `SELECT * FROM organizations WHERE id = :organizationId`,
        { replacements: { organizationId }, type: QueryTypes.SELECT },
      )
    : [];

  await sequelize.query(
    `UPDATE organizations SET ${updates.join(", ")}, updated_at = NOW() WHERE id = :organizationId`,
    { replacements },
  );

  const [updated] = await sequelize.query<OrganizationRow>(
    `SELECT * FROM organizations WHERE id = :organizationId`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  );

  if (activity && before && updated) {
    const changes: Record<string, unknown> = {};
    if (input.name !== undefined && before.name !== updated.name) {
      changes.name = { from: before.name, to: updated.name };
    }
    // A logo can be a large data URL: only the fact that it changed is kept.
    if (input.logo !== undefined && before.logo !== updated.logo) {
      changes.logo = { changed: true };
    }
    if (Object.keys(changes).length > 0) {
      await recordSuperAdminActivity(activity, {
        action: "organization.update",
        target: { type: "organization", id: organizationId, label: updated.name },
        organization: { id: organizationId, name: updated.name },
        details: { changes },
      });
    }
  }

  return updated;
}

export interface CreateUserInOrgInput {
  organizationId: number;
  email: string;
  name: string;
  surname: string;
  /** Required for a new account; an existing account keeps its own. */
  password?: string;
  roleId: number;
  t?: (message: string) => string;
  /** Set by a super admin caller: the action is recorded in the activity log. */
  activity?: ActivityActor;
}

/**
 * Create an active user inside an existing organization. No invitation email —
 * the password is set here and the account works immediately.
 *
 * An email that already has an account adds that account to the organization
 * instead; its name and password are left as they are. A pure super admin
 * (no membership) never joins an organization, and a member is refused.
 */
export async function createUserInOrganization(input: CreateUserInOrgInput): Promise<any> {
  const t = input.t ?? identity;
  const transaction = await sequelize.transaction();
  try {
    // The same role check as an invite into this organization.
    if (await inviteRoleRefusal(input.organizationId, null, input.roleId)) {
      throw new ValidationException(t("Unknown role"), "roleId");
    }

    const existing = await getUserByEmailQuery(input.email);
    if (existing) {
      const organizations = await getUserOrganizationsQuery(existing.id!, transaction);
      if (organizations.length === 0) {
        throw new ConflictException(t("A super admin cannot join an organization"));
      }
      if (organizations.some((o) => o.organization_id === input.organizationId)) {
        throw new ConflictException(t("User is already a member of this organization"));
      }
      await addOrganizationMemberQuery(
        input.organizationId,
        existing.id!,
        input.roleId,
        transaction,
      );
      await recordUserCreated(input, existing.id!, userLabel(existing), true, transaction);
      await transaction.commit();
      const { password_hash, ...safeUser } = existing as any;
      return { ...safeUser, role_id: input.roleId, existing_account: true };
    }

    if (!input.password) {
      throw new ValidationException(t("password is required for a new account"), "password");
    }
    const user = await createNewUserWrapper(
      {
        name: input.name,
        surname: input.surname,
        email: input.email,
        password: input.password,
        roleId: input.roleId,
        organizationId: input.organizationId,
      },
      transaction,
    );
    await recordUserCreated(
      input,
      user.id!,
      userLabel({ name: input.name, surname: input.surname, email: input.email }),
      false,
      transaction,
    );
    await transaction.commit();
    const { password_hash, ...safeUser } = user.toJSON() as any;
    return safeUser;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

async function recordUserCreated(
  input: CreateUserInOrgInput,
  userId: number,
  label: string | null,
  existingAccount: boolean,
  transaction: Transaction,
): Promise<void> {
  if (!input.activity) return;
  await recordSuperAdminActivity(
    input.activity,
    {
      action: "user.create",
      target: { type: "user", id: userId, label },
      organization: { id: input.organizationId },
      details: {
        role: await activityRoleName(input.roleId),
        existing_account: existingAccount,
      },
    },
    transaction,
  );
}

export interface UpdateUserInput {
  name?: string;
  surname?: string;
  email?: string;
  /** Undefined leaves the role alone. A role is per organization: needs organizationId. */
  roleId?: number;
  /** The membership whose role roleId sets. */
  organizationId?: number;
}

/**
 * Update a user's details, and their role in one organization.
 *
 * Throws NotFoundException for an unknown id or a missing membership, and
 * ForbiddenException for a pure super admin (no membership), who has no
 * organization role to change.
 */
export async function updateUserDetails(
  userId: number,
  input: UpdateUserInput,
  t: (message: string) => string = identity,
  activity?: ActivityActor,
): Promise<any> {
  const user = await getUserByIdQuery(userId);
  if (!user) {
    throw new NotFoundException(t("User not found"), "user", userId);
  }
  const organizations = await getUserOrganizationsQuery(userId);
  if (organizations.length === 0) {
    throw new ForbiddenException(t("Super-admin user cannot be modified"));
  }

  const updates: string[] = [];
  const replacements: Record<string, unknown> = { userId };

  if (input.name !== undefined) {
    updates.push("name = :name");
    replacements.name = input.name;
  }
  if (input.surname !== undefined) {
    updates.push("surname = :surname");
    replacements.surname = input.surname;
  }
  let email = input.email;
  // An unchanged address is left as stored, so an old one does not block other edits.
  if (email !== undefined && email !== user.email) {
    email = typeof email === "string" ? email.trim() : "";
    if (!emailValidation(email)) {
      throw new ValidationException(t("Valid email is required"), "email");
    }
    // Not getUserByEmailQuery: with case variants stored it can answer with this user.
    const taken = await sequelize.query(
      "SELECT 1 FROM users WHERE LOWER(TRIM(email)) = LOWER(:email) AND id <> :userId LIMIT 1",
      { replacements: { email, userId }, type: QueryTypes.SELECT },
    );
    if (taken.length > 0) {
      throw new ConflictException(t("User with this email already exists"));
    }
  }
  if (email !== undefined) {
    updates.push("email = :email");
    replacements.email = email;
  }

  // The edit form sends the current role back; only a change is checked and saved.
  let roleChange: {
    organizationId: number;
    organizationName: string;
    roleId: number;
    fromRole: string;
  } | null = null;
  if (input.roleId !== undefined) {
    const membership = organizations.find((o) => o.organization_id === input.organizationId);
    if (!membership) {
      throw new NotFoundException(
        t("User is not a member of this organization"),
        "organization",
        input.organizationId,
      );
    }
    const checkedRoleId = Number(input.roleId);
    if (checkedRoleId !== membership.role_id) {
      // The same role check as an invite into that organization.
      if (
        !Number.isInteger(checkedRoleId) ||
        checkedRoleId <= 0 ||
        (await inviteRoleRefusal(membership.organization_id, null, checkedRoleId))
      ) {
        throw new ValidationException(t("Unknown role"), "roleId");
      }
      roleChange = {
        organizationId: membership.organization_id,
        organizationName: membership.organization_name,
        roleId: checkedRoleId,
        fromRole: membership.role_name,
      };
    }
  }

  if (updates.length === 0 && !roleChange) {
    throw new ValidationException(t("No fields to update"), "name");
  }

  const transaction = await sequelize.transaction();
  try {
    if (updates.length > 0) {
      await sequelize.query(
        `UPDATE users SET ${updates.join(", ")}, updated_at = NOW() WHERE id = :userId`,
        { replacements, transaction },
      );
    }
    if (roleChange) {
      // The same rule as an Admin changing roles inside the organization.
      if (await isLastAdminQuery(roleChange.organizationId, userId, transaction)) {
        throw new ConflictException(t("The organization must keep at least one Admin"));
      }
      await updateOrganizationMemberRoleQuery(
        roleChange.organizationId,
        userId,
        roleChange.roleId,
        transaction,
      );
    }
    if (activity) {
      await recordUserUpdated(
        activity,
        userId,
        user,
        { ...input, email },
        roleChange,
        organizations,
        transaction,
      );
    }
    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    throw error;
  }

  const [updated] = await sequelize.query(
    `SELECT u.id, u.name, u.surname, u.email, u.created_at, u.last_login
     FROM users u
     WHERE u.id = :userId`,
    { replacements: { userId }, type: QueryTypes.SELECT },
  );

  return { ...(updated as object), organizations: await getUserOrganizationsQuery(userId) };
}

/**
 * Record an update with the fields that actually changed. The edit form sends
 * every field back, so a save that changed nothing is not recorded.
 */
async function recordUserUpdated(
  activity: ActivityActor,
  userId: number,
  user: { name?: string | null; surname?: string | null; email?: string | null },
  input: UpdateUserInput,
  roleChange: {
    organizationId: number;
    organizationName: string;
    roleId: number;
    fromRole: string;
  } | null,
  organizations: { organization_id: number; organization_name: string }[],
  transaction: Transaction,
): Promise<void> {
  const changes: Record<string, unknown> = {};
  for (const field of ["name", "surname", "email"] as const) {
    if (input[field] !== undefined && input[field] !== (user[field] ?? "")) {
      changes[field] = { from: user[field] ?? null, to: input[field] };
    }
  }
  if (roleChange) {
    changes.role = {
      from: roleChange.fromRole,
      to: await activityRoleName(roleChange.roleId),
    };
  }
  if (Object.keys(changes).length === 0) return;

  // The role's organization, else the one the user was edited from.
  const context = roleChange
    ? { id: roleChange.organizationId, name: roleChange.organizationName }
    : organizations
        .filter((o) => o.organization_id === input.organizationId)
        .map((o) => ({ id: o.organization_id, name: o.organization_name }))[0];

  await recordSuperAdminActivity(
    activity,
    {
      action: "user.update",
      // The label is the user as they were before the change.
      target: { type: "user", id: userId, label: userLabel(user) },
      organization: context ?? null,
      details: { changes },
    },
    transaction,
  );
}

/**
 * Remove a user from one organization. The account is deleted only when it
 * was the user's last organization.
 */
export async function removeUserFromOrganization(
  organizationId: number,
  userId: number,
  t: (message: string) => string = identity,
  activity?: ActivityActor,
): Promise<{ removed: true; userId: number; accountDeleted: boolean }> {
  const transaction = await sequelize.transaction();
  try {
    // Read before the removal, which can delete the account (the actor's own too).
    const user = activity ? await getUserByIdQuery(userId, transaction) : null;
    const actor = activity && (await snapshotActivityActor(activity, transaction));
    if (await isLastAdminQuery(organizationId, userId, transaction)) {
      throw new ConflictException(t("The organization must keep at least one Admin"));
    }
    const { removed, accountDeleted } = await removeUserFromOrganizationQuery(
      userId,
      organizationId,
      transaction,
    );
    if (!removed) {
      throw new NotFoundException(t("User is not a member of this organization"), "user", userId);
    }
    if (actor) {
      await recordSuperAdminActivity(
        actor,
        {
          action: "user.remove_from_organization",
          target: { type: "user", id: userId, label: user ? userLabel(user) : null },
          organization: { id: organizationId },
          details: { account_deleted: accountDeleted },
        },
        transaction,
      );
    }
    await transaction.commit();
    return { removed: true, userId, accountDeleted };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

/**
 * Delete a user's account, from every organization they belong to.
 *
 * A pure super admin (no membership) is refused, which keeps at least one
 * super admin on the deployment: they can neither be deleted nor join an
 * organization.
 */
export async function removeUserById(
  userId: number,
  t: (message: string) => string = identity,
  activity?: ActivityActor,
): Promise<{ deleted: true; userId: number }> {
  const transaction = await sequelize.transaction();
  try {
    const user = await getUserByIdQuery(userId, transaction);
    if (!user) {
      throw new NotFoundException(t("User not found"), "user", userId);
    }
    const organizations = await getUserOrganizationsQuery(userId, transaction);
    if (organizations.length === 0) {
      throw new ForbiddenException(t("Super-admin user cannot be deleted"));
    }
    // In organization id order, so the Admin row locks are always taken in
    // the same order as any concurrent check.
    const organizationIds = organizations.map((o) => o.organization_id).sort((a, b) => a - b);
    for (const organizationId of organizationIds) {
      if (await isLastAdminQuery(organizationId, userId, transaction)) {
        throw new ConflictException(t("The organization must keep at least one Admin"));
      }
    }

    // Read before the delete: the actor may be deleting their own account.
    const actor = activity && (await snapshotActivityActor(activity, transaction));
    await deleteUserAccountQuery(userId, transaction);
    if (actor) {
      await recordSuperAdminActivity(
        actor,
        {
          action: "user.delete",
          target: { type: "user", id: userId, label: userLabel(user) },
          details: { organizations: organizations.map((o) => o.organization_name) },
        },
        transaction,
      );
    }
    await transaction.commit();
    return { deleted: true, userId };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export interface PasswordResetLinkResult {
  link: string;
  expiresAt: Date;
  /** The account's stored email and name, for the email the caller may send. */
  email: string;
  name: string;
  /** For the activity log's label. */
  surname: string | null;
}

/**
 * Create a single-use password reset link for another user, valid for
 * SUPER_ADMIN_RESET_LINK_LIFETIME_MS (seven days). It is the same token the
 * self-service "Forgot password" email carries, only longer lived. It works
 * once, a new link from here replaces earlier ones (a "Forgot password"
 * request does not, so the public form cannot cancel this link), and a
 * successful reset cancels any other link still outstanding.
 *
 * Refused for:
 * - the caller's own account: they change it in Settings → Password, which
 *   asks for the current one;
 * - another super admin: a link would let one super admin take over a peer's
 *   account and act under their name. A super admin who is locked out uses
 *   "Forgot password" on the login page.
 *
 * Email delivery is left to the caller (see the module comment).
 */
export async function createPasswordResetLink(
  targetUserId: number,
  callerUserId: number,
  t: (message: string) => string = identity,
): Promise<PasswordResetLinkResult> {
  if (targetUserId === callerUserId) {
    throw new ValidationException(
      t("You cannot create a reset link for your own account. Change your password in Settings."),
    );
  }
  const user = await getUserByIdQuery(targetUserId);
  if (!user) {
    throw new NotFoundException(t("User not found"), "user", targetUserId);
  }
  if (await isUserSuperAdmin(targetUserId)) {
    throw new ForbiddenException(t("You cannot create a reset link for another super admin"));
  }

  const { link, expiresAt } = await issuePasswordResetLink({
    name: user.name,
    email: user.email,
    lifetimeMs: SUPER_ADMIN_RESET_LINK_LIFETIME_MS,
    replaceEarlier: true,
  });
  return { link, expiresAt, email: user.email, name: user.name, surname: user.surname };
}
