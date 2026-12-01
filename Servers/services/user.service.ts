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
import { numberValidation } from "../domain.layer/validations/number.valid";
import { createNewUserQuery, getUserByEmailQuery } from "../utils/user.utils";
import { CheckedInvitation, markInvitationAcceptedQuery } from "../utils/invitation.utils";
import {
  addOrganizationMemberQuery,
  getUserOrganizationsQuery,
  UserOrganization,
} from "../utils/organizationMember.utils";
import { getSSOConfigQuery, isSSOFeatureEnabled } from "../utils/ssoConfig.utils";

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
