/**
 * @fileoverview User Service
 *
 * Business logic for user provisioning and invitation acceptance, extracted
 * from controllers/user.ctrl.ts. Services never touch req/res: refusals are
 * reported as discriminated result objects and invalid input as typed
 * exceptions, which the controller maps to the exact HTTP responses.
 *
 * @module services/user
 */

import bcrypt from "bcrypt";
import { Transaction, UniqueConstraintError } from "sequelize";
import { sequelize } from "../database/db";
import {
  ValidationException,
  ConflictException,
} from "../domain.layer/exceptions/custom.exception";
import { UserModel } from "../domain.layer/models/user/user.model";
import { UserPreferencesModel } from "../domain.layer/models/userPreferences/userPreferences.model";
import { numberValidation } from "../domain.layer/validations/number.valid";
import { SlackNotificationRoutingType } from "../domain.layer/enums/slack.enum";
import { UserDateFormat } from "../domain.layer/enums/user-preferences.enum";
import { IUserPreferences, UserLanguage } from "../domain.layer/interfaces/i.userPreferences";
import {
  checkUserExistsQuery,
  createNewUserQuery,
  deleteUserProfilePhotoQuery,
  getAssessmentsForProject,
  getControlCategoriesForProject,
  getControlForControlCategory,
  getQuestionsForSubTopic,
  getSubControlForControl,
  getSubTopicsForTopic,
  getTopicsForAssessment,
  getUserByEmailQuery,
  getUserByIdQuery,
  getUserProfilePhotoQuery,
  getUserProjects,
  isLastAdminQuery,
  removeUserFromOrganizationQuery,
  updateUserByIdQuery,
  uploadUserProfilePhotoQuery,
} from "../utils/user.utils";
import {
  createNewUserPreferencesQuery,
  getPreferencesByUserQuery,
  updateUserPreferencesByIdQuery,
} from "../utils/userPreference.utils";
import { uploadFile } from "../utils/fileUpload.utils";
import type { UploadedFile } from "../utils/question.utils";
import { getRoleByIdQuery } from "../utils/role.utils";
import { CheckedInvitation, markInvitationAcceptedQuery } from "../utils/invitation.utils";
import {
  addOrganizationMemberQuery,
  getUserOrganizationsQuery,
  updateOrganizationMemberRoleQuery,
  UserOrganization,
} from "../utils/organizationMember.utils";
import { getSSOConfigQuery, isSSOFeatureEnabled } from "../utils/ssoConfig.utils";
import { sendSlackNotification } from "./slack/slackNotificationService";
import { sendMemberRoleChangedEditorToAdminNotification } from "./userNotification/projectNotifications";
import { logFailure } from "../utils/logger/logHelper";

const fileName = "user.service.ts";

export interface ProvisionNewUserInput {
  name: string;
  surname: string;
  email: string;
  password: string;
  roleId: number;
  organizationId: number;
}

/**
 * Creates a user inside the caller's transaction: refuses a duplicate email,
 * validates the input and the model, then inserts the user and their
 * membership. Throws ConflictException / ValidationException on refusal.
 */
export async function provisionNewUser(
  body: ProvisionNewUserInput,
  transaction: Transaction,
): Promise<UserModel> {
  const { name, surname, email, password, roleId, organizationId } = body;

  // Check if user already exists
  const existingUser = await getUserByEmailQuery(email);
  if (existingUser) {
    throw new ConflictException("User with this email already exists");
  }

  if (!numberValidation(roleId, 1)) {
    throw new ValidationException("Invalid role_id", "role_id", roleId);
  }
  if (!numberValidation(organizationId, 1)) {
    throw new ValidationException("Invalid organization_id", "organization_id", organizationId);
  }

  // Create user using the enhanced UserModel method
  const userModel = await UserModel.createNewUser(name, surname, email, password);

  // Validate user data before saving
  await userModel.validateUserData();

  // Check email uniqueness
  const isEmailUnique = await UserModel.validateEmailUniqueness(email);
  if (!isEmailUnique) {
    throw new ConflictException("Email already exists");
  }

  const user = (await createNewUserQuery(
    userModel,
    { organizationId, roleId },
    transaction,
  )) as UserModel;
  return user;
}

export type RegisterUserFromInvitationResult =
  | { status: "created"; user: UserModel }
  | { status: "duplicate_email" }
  | { status: "email_not_unique" }
  | { status: "invitation_not_accepted" }
  | { status: "creation_failed" };

/**
 * Registers a user from a checked invitation link: creates the user and marks
 * the invitation accepted in one transaction, so a link works once. The
 * transaction is committed on success and rolled back on every refusal or
 * error; ValidationException / BusinessLogicException from the model
 * propagate to the caller.
 */
export async function registerUserFromInvitation(
  body: ProvisionNewUserInput & { invitation: CheckedInvitation },
): Promise<RegisterUserFromInvitationResult> {
  const { name, surname, email, password, roleId, organizationId, invitation } = body;
  const transaction = await sequelize.transaction();

  try {
    // Check for existing user
    const existingUser = await getUserByEmailQuery(email);
    if (existingUser) {
      await transaction.rollback();
      return { status: "duplicate_email" };
    }

    if (!numberValidation(roleId, 1)) {
      throw new ValidationException("Invalid role_id", "role_id", roleId);
    }
    if (!numberValidation(organizationId, 1)) {
      throw new ValidationException("Invalid organization_id", "organization_id", organizationId);
    }

    // Create user model with automatic password hashing
    const userModel = await UserModel.createNewUser(name, surname, email, password);
    await userModel.validateUserData();

    // Double-check email uniqueness
    const isEmailUnique = await UserModel.validateEmailUniqueness(email);
    if (!isEmailUnique) {
      await transaction.rollback();
      return { status: "email_not_unique" };
    }

    const user = (await createNewUserQuery(
      userModel,
      { organizationId, roleId },
      transaction,
    )) as UserModel;

    if (user) {
      // In the same transaction: a link works once, so if the invitation
      // cannot be marked accepted the user is not created either. No pending
      // row means it was revoked (or used) after the link was checked.
      const accepted = await markInvitationAcceptedQuery(organizationId, invitation, transaction);
      if (accepted === 0) {
        await transaction.rollback();
        return { status: "invitation_not_accepted" };
      }
      await transaction.commit();
      return { status: "created", user };
    }

    await transaction.rollback();
    return { status: "creation_failed" };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export type AcceptInvitationAsExistingUserResult =
  | { status: "joined"; user: UserModel; organization: UserOrganization }
  | { status: "sso_only"; microsoftSignIn: boolean }
  | { status: "invalid_credentials" }
  | { status: "super_admin" }
  | { status: "already_member" }
  | { status: "invitation_not_accepted" };

/**
 * Adds an existing user to the inviting organization with the invited role,
 * confirming the account with its own password and marking the invitation
 * accepted in the same transaction. Returns what the controller needs to
 * answer: refusals as result statuses, or the user and their new membership
 * on success (the caller issues the session).
 */
export async function acceptInvitationAsExistingUserService(params: {
  email: string;
  password: unknown;
  roleId: number;
  organizationId: number;
  invitation: CheckedInvitation;
}): Promise<AcceptInvitationAsExistingUserResult> {
  const { email, password, roleId, organizationId: orgId, invitation } = params;

  const user = await getUserByEmailQuery(email);
  const organizations = user ? await getUserOrganizationsQuery(user.id!) : [];
  // An account without a password signs in only through SSO, and accepts
  // the invitation there (loginUserWithMicrosoft). The link has already
  // proven the address, so its holder gets the account's answers here: a
  // pure super admin or a member is refused as below, anyone else is sent
  // to Microsoft sign-in, when this organization offers it.
  if (user && !user.password_hash) {
    if (organizations.length === 0) {
      return { status: "super_admin" };
    }
    if (organizations.some((o) => o.organization_id === orgId)) {
      return { status: "already_member" };
    }
    const microsoftSignIn =
      isSSOFeatureEnabled() && !!(await getSSOConfigQuery(orgId, "AzureAD"))?.is_enabled;
    return { status: "sso_only", microsoftSignIn };
  }
  // The same answer for an unknown address and a wrong password.
  const passwordIsMatched =
    !!user?.password_hash && (await bcrypt.compare(String(password ?? ""), user.password_hash));
  if (!user || !passwordIsMatched) {
    return { status: "invalid_credentials" };
  }

  // A pure SuperAdmin never joins an organization: that, and their account
  // never being deletable, keeps at least one SuperAdmin on the deployment.
  if (organizations.length === 0) {
    return { status: "super_admin" };
  }
  if (organizations.some((o) => o.organization_id === orgId)) {
    return { status: "already_member" };
  }

  const transaction = await sequelize.transaction();
  try {
    await addOrganizationMemberQuery(orgId, user.id!, Number(roleId), transaction);
    // A link works once: if the invitation cannot be marked accepted, the
    // membership is not added either.
    const accepted = await markInvitationAcceptedQuery(orgId, invitation, transaction);
    if (accepted === 0) {
      await transaction.rollback();
      return { status: "invitation_not_accepted" };
    }
    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    // Two submits at once (a double click): both pass the membership check
    // above, and the second insert hits the primary key once the first
    // commits.
    if (error instanceof UniqueConstraintError) {
      return { status: "already_member" };
    }
    throw error;
  }

  const joined = (await getUserOrganizationsQuery(user.id!)).find(
    (o) => o.organization_id === orgId,
  )!;
  return { status: "joined", user, organization: joined };
}

export type UpdateUserProfileResult =
  | { status: "not_found" }
  | { status: "forbidden_not_admin" }
  | { status: "forbidden_identity" }
  | { status: "forbidden_role_change" }
  | { status: "unknown_role" }
  | { status: "last_admin" }
  | { status: "updated"; user: UserModel; oldRoleId: number | undefined };

/**
 * Admin/self profile update: org-scoped lookup (a user in another
 * organization answers like a missing one), the authorization rules (only
 * Admins edit other users, only the user changes their own name/email, only
 * Admins change roles), assignable-role validation, the last-Admin guard,
 * then the profile and membership-role update in one transaction, and the
 * Slack notice after the commit. The transaction is rolled back on every
 * refusal and on any thrown error (ForeignKeyConstraintError from a role
 * deleted mid-flight propagates to the caller).
 */
export async function updateUserProfile(params: {
  id: number;
  name?: string;
  surname?: string;
  email?: string;
  roleId?: number;
  lastLogin?: Date;
  // The Admin-by-name decision is made in the controller (role-name checks
  // stay visible to the roleNameRoutes.permissions ratchet); the service
  // only consumes the resulting flag.
  actor: { userId: number; isPrivileged: boolean; organizationId: number };
}): Promise<UpdateUserProfileResult> {
  const { id, name, surname, email, roleId, lastLogin, actor } = params;
  const transaction = await sequelize.transaction();

  try {
    // A user in another organization answers like a missing one, so the
    // endpoint does not reveal which user ids exist.
    const user = await getUserByIdQuery(id, transaction, actor.organizationId);
    const isSelf = actor.userId === id;
    if (!user) {
      await transaction.rollback();
      return { status: "not_found" };
    }

    // Authorization: only Admins may edit other users.
    // Non-privileged users may only edit their own profile and may never
    // change a role (prevents privilege escalation via roleId in the body).
    const { isPrivileged } = actor;

    if (!isPrivileged && !isSelf) {
      await transaction.rollback();
      return { status: "forbidden_not_admin" };
    }

    // Name and email belong to the person, who may be a member of other
    // organizations too: only they change them. An Admin changes the role.
    const changesIdentity =
      (name !== undefined && name !== user.name) ||
      (surname !== undefined && surname !== user.surname) ||
      (email !== undefined && email !== user.email);
    if (!isSelf && changesIdentity) {
      await transaction.rollback();
      return { status: "forbidden_identity" };
    }

    if (!isPrivileged && roleId !== undefined && roleId !== user.role_id) {
      await transaction.rollback();
      return { status: "forbidden_role_change" };
    }

    // The requested role must exist and be assignable in the caller's
    // organization: a built-in role (organization_id NULL) or one of this
    // organization's own custom roles. Another organization's custom role
    // and SuperAdmin (granted only through the super_admins mapping) are
    // refused. All three cases get the same response so the endpoint does
    // not reveal which role ids exist in other organizations.
    if (roleId !== undefined && roleId !== user.role_id) {
      // Read from the database, not the role cache, so a role created or
      // deleted a moment ago is judged correctly. A built-in role has an
      // organization_id of exactly null; a row without the field is refused.
      const targetRole =
        Number.isInteger(roleId) && roleId > 0 ? await getRoleByIdQuery(roleId) : null;
      const isAssignable =
        !!targetRole &&
        targetRole.name !== "SuperAdmin" &&
        (targetRole.organization_id === null ||
          targetRole.organization_id === actor.organizationId);
      if (!isAssignable) {
        await transaction.rollback();
        return { status: "unknown_role" };
      }

      if (await isLastAdminQuery(actor.organizationId, id, transaction)) {
        await transaction.rollback();
        return { status: "last_admin" };
      }
    }

    // Capture the old role before updating (if roleId is being changed)
    const oldRoleId = user.role_id;

    await user.updateCurrentUser({ name, surname, email });
    await user.validateUserData();

    const updatedUser = (await updateUserByIdQuery(
      id,
      {
        name: user.name,
        surname: user.surname,
        last_login: lastLogin ?? user.last_login,
      },
      transaction,
    )) as UserModel;
    if (roleId !== undefined && roleId !== oldRoleId) {
      await updateOrganizationMemberRoleQuery(actor.organizationId, id, roleId, transaction);
    }
    updatedUser.role_id = roleId ?? oldRoleId;

    await transaction.commit();

    const actorUser = await getUserByIdQuery(actor.userId);
    const role = await getRoleByIdQuery(updatedUser.role_id!);

    await sendSlackNotification(
      {
        organizationId: actor.organizationId,
        userId: actorUser.id!,
        routingType: SlackNotificationRoutingType.MEMBERSHIP_AND_ROLES,
      },
      {
        title: `Membership update`,
        message: `${updatedUser.name} ${updatedUser.surname} is now *Project ${role?.name}* (added by ${actorUser.name} ${actorUser.surname}).`,
      },
    );

    return { status: "updated", user: updatedUser, oldRoleId };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export type UpdateMemberRoleResult =
  | { status: "super_admin_refused" }
  | { status: "target_not_found" }
  | { status: "actor_not_found" }
  | { status: "updated"; user: UserModel; oldRoleId: number | undefined };

/**
 * Admin role assignment (the legacy updateUserRole flow): refuses SuperAdmin,
 * loads the org-scoped target and the acting admin (a pure SuperAdmin has no
 * membership, so is never found), then applies the role on the model and the
 * membership in one transaction.
 */
export async function updateMemberRole(params: {
  id: string;
  newRoleId: number;
  currentUserId: number;
  organizationId: number;
}): Promise<UpdateMemberRoleResult> {
  const { id, newRoleId, currentUserId, organizationId } = params;
  const transaction = await sequelize.transaction();

  try {
    // Prevent role escalation to SuperAdmin
    if (newRoleId === 5) {
      await transaction.rollback();
      return { status: "super_admin_refused" };
    }

    // A pure SuperAdmin has no membership, so is never found here.
    const targetUser = await getUserByIdQuery(parseInt(id), transaction, organizationId);
    if (!targetUser) {
      await transaction.rollback();
      return { status: "target_not_found" };
    }

    const currentUser = await getUserByIdQuery(currentUserId, transaction, organizationId);
    if (!currentUser) {
      await transaction.rollback();
      return { status: "actor_not_found" };
    }

    // Capture the old role before updating
    const oldRoleId = targetUser.role_id;

    await targetUser.updateRole(newRoleId, currentUser);

    await updateOrganizationMemberRoleQuery(
      organizationId,
      targetUser.id!,
      targetUser.role_id!,
      transaction,
    );

    await transaction.commit();
    return { status: "updated", user: targetUser, oldRoleId };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

/**
 * Emails every project of a user promoted from Editor to Admin, per project
 * and fire-and-forget: failures are logged, never thrown, so they cannot
 * fail the update that triggered them.
 */
export async function notifyEditorToAdminRoleChange(params: {
  targetUserId: number;
  organizationId: number;
  actorId: number;
  logUserId: number;
  functionName: string;
}): Promise<void> {
  const { targetUserId, organizationId, actorId, logUserId, functionName } = params;
  // Get all projects where the user is a member
  try {
    const userProjects = await getUserProjects(targetUserId, organizationId);

    // Send notification for each project (fire-and-forget)
    for (const project of userProjects) {
      sendMemberRoleChangedEditorToAdminNotification({
        projectId: project.id!,
        projectName: project.project_title,
        actorId,
        userId: targetUserId,
        organizationId,
      }).catch(async (emailError) => {
        await logFailure({
          eventType: "Update",
          description: `Failed to send role changed notification for project ${project.id} to user ${targetUserId}`,
          functionName,
          fileName,
          error: emailError as Error,
          userId: logUserId,
          organizationId,
        });
      });
    }
  } catch (projectError) {
    // Log error but don't fail the user update
    await logFailure({
      eventType: "Update",
      description: `Failed to fetch user projects for role change notification: user ${targetUserId}`,
      functionName,
      fileName,
      error: projectError as Error,
      userId: logUserId,
      organizationId,
    });
  }
}

export type RemoveUserFromOrganizationResult =
  | { status: "not_found" }
  | { status: "demo_user" }
  | { status: "last_admin" }
  | {
      status: "removed";
      removed: boolean;
      accountDeleted: boolean;
      userEmail: string;
    };

/**
 * Removes a user from the caller's organization (the account goes too when
 * this was their last membership): org-scoped lookup (a user in another
 * organization answers like a missing one, which also covers a pure
 * SuperAdmin), demo-user guard, last-Admin guard, then the removal in one
 * transaction.
 */
export async function removeUserFromOrganization(params: {
  id: number;
  organizationId: number;
}): Promise<RemoveUserFromOrganizationResult> {
  const { id, organizationId } = params;
  const transaction = await sequelize.transaction();

  try {
    // A user in another organization answers like a missing one, so the
    // endpoint does not reveal which user ids exist. This also covers a pure
    // SuperAdmin (no membership), never removable from here.
    const user = await getUserByIdQuery(id, transaction, organizationId);
    if (!user) {
      await transaction.rollback();
      return { status: "not_found" };
    }

    if (user.isDemoUser()) {
      await transaction.rollback();
      return { status: "demo_user" };
    }

    if (await isLastAdminQuery(organizationId, id, transaction)) {
      await transaction.rollback();
      return { status: "last_admin" };
    }

    // Removes the user from this organization only; the account goes too
    // when this was their last membership.
    const { removed, accountDeleted } = await removeUserFromOrganizationQuery(
      id,
      organizationId,
      transaction,
    );
    await transaction.commit();

    return { status: "removed", removed, accountDeleted, userEmail: user.email };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

/**
 * The org-scoping lookup rule behind getUserById: a user in another
 * organization answers like a missing one, so the endpoint does not reveal
 * which user ids exist. A pure SuperAdmin (no organization) can only look
 * themselves up.
 */
export async function getUserByIdForRequest(params: {
  id: number;
  organizationId?: number;
  requesterUserId?: number;
}): Promise<UserModel | null> {
  const { id, organizationId, requesterUserId } = params;
  return organizationId !== undefined
    ? await getUserByIdQuery(id, null, organizationId)
    : id === requesterUserId
      ? await getUserByIdQuery(id)
      : null;
}

/** Whether any user exists at all (first-run check). */
export async function anyUserExists(): Promise<boolean> {
  return await checkUserExistsQuery();
}

export type GetUserPreferencesResult =
  | { status: "not_found" }
  | { status: "found"; preferences: IUserPreferences }
  | {
      status: "defaults";
      preferences: {
        date_format: UserDateFormat;
        language: string;
        theme: string;
        parallel_agents: boolean;
      };
    };

/**
 * The current user's preferences: the persisted row when one exists, safe
 * defaults otherwise, so the client can hydrate without an error.
 */
export async function getUserPreferences(userId: number): Promise<GetUserPreferencesResult> {
  const user = (await getUserByIdQuery(userId)) as UserModel;
  if (!user) {
    return { status: "not_found" };
  }

  const userPreference = await getPreferencesByUserQuery(userId);
  if (userPreference) {
    const preferences = userPreference.toJSON();
    return {
      status: "found",
      preferences: { ...preferences, parallel_agents: preferences.parallel_agents ?? false },
    };
  }

  return {
    status: "defaults",
    preferences: {
      date_format: UserDateFormat.DD_MM_YYYY_DASH,
      language: "en",
      theme: "light",
      parallel_agents: false,
    },
  };
}

export type PatchUserPreferencesResult =
  | { status: "not_found" }
  | { status: "saved"; preferences: UserPreferencesModel; created: boolean };

/**
 * Upserts the user's preferences for the given (authenticated) user id — a
 * user_id in the request body never reaches this. Creates a row when none
 * exists; updates the existing row otherwise. The model validates the values
 * (ValidationException propagates to the caller after the rollback).
 */
export async function patchUserPreferences(params: {
  userId: number;
  dateFormat?: UserDateFormat;
  language?: UserLanguage;
  parallelAgents?: boolean;
}): Promise<PatchUserPreferencesResult> {
  const { userId, dateFormat, language, parallelAgents } = params;
  const transaction = await sequelize.transaction();

  try {
    const user = (await getUserByIdQuery(userId)) as UserModel;
    if (!user) {
      await transaction.rollback();
      return { status: "not_found" };
    }

    const existing = await getPreferencesByUserQuery(userId);
    let saved: UserPreferencesModel;

    if (!existing) {
      saved = await UserPreferencesModel.createNewUserPreferences(
        userId,
        dateFormat ?? UserDateFormat.DD_MM_YYYY_DASH,
        language,
        parallelAgents,
      );
      await createNewUserPreferencesQuery(saved, transaction);
    } else {
      saved = new UserPreferencesModel(existing);
      await saved.updateUserPreferences({
        date_format: dateFormat,
        language,
        parallel_agents: parallelAgents,
      });
      await updateUserPreferencesByIdQuery(userId, saved, transaction);
    }

    await transaction.commit();
    return { status: "saved", preferences: saved, created: !existing };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export type UploadUserProfilePhotoResult =
  | { status: "not_found" }
  | { status: "no_file" }
  | { status: "file_upload_failed" }
  | { status: "persist_failed" }
  | {
      status: "uploaded";
      upload: NonNullable<Awaited<ReturnType<typeof uploadUserProfilePhotoQuery>>>;
    };

/**
 * Stores a profile photo: the file goes into the tenant files table and the
 * user's profile_photo_id is updated, in one transaction. A missing user and
 * another organization's answer alike (no id oracle).
 */
export async function uploadUserProfilePhotoForUser(params: {
  userId: number;
  organizationId: number;
  actorUserId: number;
  attachment?: UploadedFile;
}): Promise<UploadUserProfilePhotoResult> {
  const { userId, organizationId, actorUserId, attachment } = params;
  const transaction = await sequelize.transaction();

  try {
    // A missing user and another organization's answer alike (no id oracle).
    const user = await getUserByIdQuery(userId, null, organizationId);
    if (!user) {
      await transaction.rollback();
      return { status: "not_found" };
    }

    if (!attachment) {
      await transaction.rollback();
      return { status: "no_file" };
    }

    // Upload file to tenant-specific files table
    const file = await uploadFile(
      attachment,
      actorUserId,
      null,
      "AI trust center group",
      organizationId,
      transaction,
    );
    const fileId = file?.id || undefined;

    if (!fileId) {
      await transaction.rollback();
      return { status: "file_upload_failed" };
    }

    // Update user's profile_photo_id
    const upload = await uploadUserProfilePhotoQuery(userId, fileId, organizationId, transaction);

    if (upload) {
      await transaction.commit();
      return { status: "uploaded", upload };
    }

    await transaction.rollback();
    return { status: "persist_failed" };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export type GetUserProfilePhotoResult =
  | { status: "not_found" }
  | { status: "no_photo" }
  | { status: "found"; photo: NonNullable<Awaited<ReturnType<typeof getUserProfilePhotoQuery>>> };

/**
 * Reads a user's profile photo, org-scoped: a missing user and another
 * organization's answer alike (no id oracle).
 */
export async function getUserProfilePhotoForUser(params: {
  userId: number;
  organizationId: number;
}): Promise<GetUserProfilePhotoResult> {
  const { userId, organizationId } = params;

  // A missing user and another organization's answer alike (no id oracle).
  const user = await getUserByIdQuery(userId, null, organizationId);
  if (!user) {
    return { status: "not_found" };
  }

  const photo = await getUserProfilePhotoQuery(userId, organizationId);
  if (!photo) {
    return { status: "no_photo" };
  }

  return { status: "found", photo };
}

export type DeleteUserProfilePhotoResult =
  { status: "not_found" } | { status: "deleted" } | { status: "delete_failed" };

/**
 * Deletes a user's profile photo in one transaction, org-scoped: a missing
 * user and another organization's answer alike (no id oracle).
 */
export async function deleteUserProfilePhotoForUser(params: {
  userId: number;
  organizationId: number;
}): Promise<DeleteUserProfilePhotoResult> {
  const { userId, organizationId } = params;
  const transaction = await sequelize.transaction();

  try {
    // A missing user and another organization's answer alike (no id oracle).
    const user = await getUserByIdQuery(userId, null, organizationId);
    if (!user) {
      await transaction.rollback();
      return { status: "not_found" };
    }

    const isDeleted = await deleteUserProfilePhotoQuery(userId, organizationId, transaction);

    if (isDeleted) {
      await transaction.commit();
      return { status: "deleted" };
    }

    await transaction.rollback();
    return { status: "delete_failed" };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export interface UserProgress {
  assessmentsMetadata: Array<{
    projectId: number | undefined;
    totalAssessments: number;
    doneAssessments: number;
  }>;
  controlsMetadata: Array<{
    projectId: number | undefined;
    totalSubControls: number;
    doneSubControls: number;
  }>;
  allTotalAssessments: number;
  allDoneAssessments: number;
  allTotalSubControls: number;
  allDoneSubControls: number;
}

/**
 * Progress analytics for a user's projects: walks each project through its
 * control categories → controls → subcontrols (done when the subcontrol's
 * status is "Done") and its assessments → topics → subtopics → questions
 * (done when the question has an answer), per project and in total.
 */
export async function calculateUserProgress(
  userId: number,
  organizationId: number,
): Promise<UserProgress> {
  const userProjects = await getUserProjects(userId, organizationId);

  let assessmentsMetadata: UserProgress["assessmentsMetadata"] = [];
  let allTotalAssessments = 0;
  let allDoneAssessments = 0;

  let controlsMetadata: UserProgress["controlsMetadata"] = [];
  let allTotalSubControls = 0;
  let allDoneSubControls = 0;

  for (const userProject of userProjects) {
    let totalSubControls = 0;
    let doneSubControls = 0;
    const controlcategories = await getControlCategoriesForProject(userProject.id!);
    for (const controlcategory of controlcategories) {
      const controls = await getControlForControlCategory(controlcategory.id!);
      for (const control of controls) {
        const subControls = await getSubControlForControl(control.id!);
        for (const subControl of subControls) {
          totalSubControls++;
          if (subControl.status === "Done") {
            doneSubControls++;
          }
        }
      }
    }
    allTotalSubControls += totalSubControls;
    allDoneSubControls += doneSubControls;
    controlsMetadata.push({
      projectId: userProject.id,
      totalSubControls,
      doneSubControls,
    });

    let totalAssessments = 0;
    let doneAssessments = 0;
    const assessments = await getAssessmentsForProject(userProject.id!);
    for (const assessment of assessments) {
      const topics = await getTopicsForAssessment(assessment.id!);
      for (const topic of topics) {
        const subTopics = await getSubTopicsForTopic(topic.id!);
        for (const subTopic of subTopics) {
          const questions = await getQuestionsForSubTopic(subTopic.id!);
          for (const question of questions) {
            totalAssessments++;
            if (question.answer) {
              doneAssessments++;
            }
          }
        }
      }
    }
    allTotalAssessments += totalAssessments;
    allDoneAssessments += doneAssessments;
    assessmentsMetadata.push({
      projectId: userProject.id,
      totalAssessments,
      doneAssessments,
    });
  }

  return {
    assessmentsMetadata,
    controlsMetadata,
    allTotalAssessments,
    allDoneAssessments,
    allTotalSubControls,
    allDoneSubControls,
  };
}
