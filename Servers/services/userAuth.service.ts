/**
 * @fileoverview User Auth Service
 *
 * Authentication and session business logic extracted from
 * controllers/user.ctrl.ts: password login, organization selection, refresh
 * token rotation and logout. Services never touch req/res: outcomes are
 * reported as discriminated result objects, which the controller maps to the
 * exact HTTP responses. Anything that sets cookies on `res`
 * (generateUserTokens) stays in the controller.
 *
 * @module services/userAuth
 */

import bcrypt from "bcrypt";
import { sequelize } from "../database/db";
import { UserModel } from "../domain.layer/models/user/user.model";
import { getUserByEmailQuery, getUserByIdQuery, updateUserByIdQuery } from "../utils/user.utils";
import { getUserOrganizationsQuery, UserOrganization } from "../utils/organizationMember.utils";
import { isUserSuperAdmin } from "../utils/superAdmin.utils";
import { getRoleNameById } from "../utils/roleMap";
import { getRefreshTokenPayload, getTokenPayload } from "../utils/jwt.utils";
import {
  findRefreshToken,
  revokeRefreshTokenByHash,
  revokeTokenFamily,
} from "../utils/refreshToken.utils";
import logger from "../utils/logger/fileLogger";

export type LoginWithPasswordResult =
  | { status: "invalid_credentials" }
  | { status: "no_organization" }
  | { status: "super_admin"; user: UserModel }
  | {
      status: "organization_selection_required";
      user: UserModel;
      organizations: UserOrganization[];
    }
  | { status: "single_organization"; user: UserModel; organization: UserOrganization };

/**
 * Email/password login: verifies the password (with the bcrypt fallback),
 * persists the last login best-effort, then reports which session path
 * applies (pure SuperAdmin, organization selection, or straight into the
 * single organization). Token issuance is left to the caller. The caller
 * validates the input shape first.
 */
export async function loginWithPassword(
  email: string,
  password: string,
): Promise<LoginWithPasswordResult> {
  const userData = await getUserByEmailQuery(email);

  if (!userData) {
    return { status: "invalid_credentials" };
  }

  let user: UserModel;
  if (userData instanceof UserModel) {
    user = userData;
  } else {
    user = new UserModel();
    Object.assign(user, userData);
  }

  // Verify password with fallback for backwards compatibility
  let passwordIsMatched = false;
  try {
    passwordIsMatched = await user.comparePassword(password);
  } catch {
    passwordIsMatched = await bcrypt.compare(password, userData.password_hash);
  }

  if (!passwordIsMatched) {
    return { status: "invalid_credentials" };
  }

  user.updateLastLogin();
  // The team settings table surfaces last_login, so persist it. A
  // failure here must not block the login itself.
  try {
    await updateUserByIdQuery(user.id!, { last_login: user.last_login ?? new Date() });
  } catch (lastLoginError) {
    logger.error("❌ Failed to persist last_login in loginUser:", lastLoginError);
  }

  const organizations = await getUserOrganizationsQuery(user.id!);

  if (organizations.length === 0) {
    // Pure SuperAdmin: a super_admins row and no membership. Zero
    // memberships alone never means superadmin.
    if (!(await isUserSuperAdmin(user.id!))) {
      return { status: "no_organization" };
    }
    return { status: "super_admin", user };
  }

  if (organizations.length > 1) {
    // The organization is chosen once, here, and fixed for the session.
    return { status: "organization_selection_required", user, organizations };
  }

  return { status: "single_organization", user, organization: organizations[0] };
}

export interface OrganizationLoginFlags {
  onboardingStatus: string;
  isOrgCreator: boolean;
  electedSuperAdmin: boolean;
}

/**
 * The data a completed organization login answers with, next to the access
 * token: the setup-modal onboarding status, the org-creator flag and the
 * elected-SuperAdmin overlay.
 */
export async function getOrganizationLoginFlags(
  userId: number,
  organizationId: number,
): Promise<OrganizationLoginFlags> {
  // Get organization onboarding status for setup modal
  let onboardingStatus = "completed";
  const [orgResult] = await sequelize.query(
    `SELECT onboarding_status FROM organizations WHERE id = :orgId`,
    { replacements: { orgId: organizationId }, type: "SELECT" as any },
  );
  if (orgResult && (orgResult as any).onboarding_status) {
    onboardingStatus = (orgResult as any).onboarding_status;
  }

  // Check if user is the org creator (first Admin to join)
  const [creatorResult] = await sequelize.query(
    `SELECT user_id FROM organization_members
     WHERE organization_id = :orgId AND role_id = 1
     ORDER BY joined_at ASC, user_id ASC LIMIT 1`,
    { replacements: { orgId: organizationId }, type: "SELECT" as any },
  );
  const isOrgCreator = !!creatorResult && (creatorResult as any).user_id === userId;

  // Elected SuperAdmin overlay: normal user + row in super_admins.
  const electedSuperAdmin = await isUserSuperAdmin(userId);

  return { onboardingStatus, isOrgCreator, electedSuperAdmin };
}

export type ResolveLoginOrganizationResult =
  | { status: "invalid_token" }
  | { status: "token_expired" }
  | { status: "not_a_member" }
  | { status: "ok"; user: UserModel; organization: UserOrganization };

/**
 * Validates an organization-selection token and the chosen membership: the
 * token must be an unexpired organization_selection token for an existing
 * user, and the user must belong to the chosen organization.
 */
export async function resolveLoginOrganization(
  selectionToken: unknown,
  organizationId: unknown,
): Promise<ResolveLoginOrganizationResult> {
  const decoded = getTokenPayload(selectionToken);
  if (!decoded || decoded.type !== "organization_selection" || typeof decoded.id !== "number") {
    return { status: "invalid_token" };
  }
  if (decoded.expire < Date.now()) {
    return { status: "token_expired" };
  }

  const user = await getUserByIdQuery(decoded.id);
  if (!user) {
    return { status: "invalid_token" };
  }

  const organization = (await getUserOrganizationsQuery(user.id!)).find(
    (o) => o.organization_id === Number(organizationId),
  );
  if (!organization) {
    return { status: "not_a_member" };
  }

  return { status: "ok", user, organization };
}

export type RotateRefreshTokenResult =
  | { status: "invalid_token" }
  | { status: "token_expired" }
  | { status: "unknown_token" }
  | { status: "token_reuse"; userId: number }
  | { status: "stored_token_expired" }
  | { status: "session_revoked" }
  | {
      status: "rotated";
      userId: number;
      email: string;
      roleName: string;
      organizationId: number | null;
      familyId: string;
    };

/**
 * Validates the presented refresh token server-side, re-mints the role from
 * the current membership and rotates the token: the presented token is
 * revoked and the caller issues a new one in the same family. Reuse of a
 * rotated token, a lost membership or a lost super_admins row revokes the
 * whole family.
 */
export async function rotateRefreshToken(refreshToken: string): Promise<RotateRefreshTokenResult> {
  const decoded = getRefreshTokenPayload(refreshToken);

  if (!decoded) {
    return { status: "invalid_token" };
  }

  if (decoded.expire < Date.now()) {
    return { status: "token_expired" };
  }

  // Server-side validation: the token must exist and be unrevoked.
  const stored = await findRefreshToken(refreshToken);

  if (!stored) {
    return { status: "unknown_token" };
  }

  if (stored.revoked_at) {
    // Reuse of an already-rotated token = theft signal. Kill the family.
    await revokeTokenFamily(stored.family_id);
    return { status: "token_reuse", userId: stored.user_id };
  }

  if (new Date(stored.expires_at).getTime() < Date.now()) {
    return { status: "stored_token_expired" };
  }

  // Re-mint from the current membership, not the old token's claims: a
  // user removed from the organization gets no new token, and a role
  // changed since login takes effect. A token without an organization is a
  // pure SuperAdmin's, valid only while the super_admins row exists.
  let roleName: string;
  if (decoded.organizationId === null || decoded.organizationId === undefined) {
    if (!(await isUserSuperAdmin(decoded.id))) {
      await revokeTokenFamily(stored.family_id);
      return { status: "session_revoked" };
    }
    roleName = "SuperAdmin";
  } else {
    const member = await getUserByIdQuery(decoded.id, null, decoded.organizationId);
    const memberRoleName = member ? await getRoleNameById(member.role_id!) : undefined;
    if (!memberRoleName) {
      await revokeTokenFamily(stored.family_id);
      return { status: "session_revoked" };
    }
    roleName = memberRoleName;
  }

  // Rotate: revoke the presented token; the caller issues a new one in the
  // same family.
  await revokeRefreshTokenByHash(stored.token_hash);

  return {
    status: "rotated",
    userId: decoded.id,
    email: decoded.email,
    roleName,
    organizationId: decoded.organizationId ?? null,
    familyId: stored.family_id,
  };
}

/**
 * Revokes the presented refresh token server-side, if it is known. Only ever
 * revokes the token presented in the cookie, so it cannot be abused to log
 * out other users.
 */
export async function revokePresentedRefreshToken(refreshToken: string | undefined): Promise<void> {
  if (refreshToken) {
    const stored = await findRefreshToken(refreshToken);
    if (stored) {
      await revokeRefreshTokenByHash(stored.token_hash);
    }
  }
}
