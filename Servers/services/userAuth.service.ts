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
import {
  ClientAuthError,
  ClientAuthErrorCodes,
  ConfidentialClientApplication,
  ServerError,
} from "@azure/msal-node";
import { Transaction, UniqueConstraintError } from "sequelize";
import { sequelize } from "../database/db";
import { runInSavepoint } from "../config/changeHistory.config";
import type {
  OidcConfigData,
  SSOProvider,
  SsoRoleName,
} from "../domain.layer/interfaces/i.ssoConfig";
import { UserModel } from "../domain.layer/models/user/user.model";
import { ValidationException } from "../domain.layer/exceptions/custom.exception";
import {
  createNewUserQuery,
  getUserByEmailQuery,
  getUserByIdQuery,
  getUserBySsoIdentityQuery,
  isLastAdminQuery,
  resetPasswordQuery,
  updateUserByIdQuery,
} from "../utils/user.utils";
import {
  addOrganizationMemberQuery,
  getUserOrganizationsQuery,
  updateOrganizationMemberRoleQuery,
  UserOrganization,
} from "../utils/organizationMember.utils";
import { getPendingInvitationQuery, markInvitationAcceptedQuery } from "../utils/invitation.utils";
import {
  getAzureADConfigForLoginQuery,
  getOidcConfigForLoginQuery,
} from "../utils/ssoConfig.utils";
import { OidcError, OidcErrorCode, OidcIdentity, redeemOidcCode } from "./oidc.service";
import { resolveMappedRole } from "./oidcConfig.service";
import { isUserSuperAdmin } from "../utils/superAdmin.utils";
import { getRoleNameById } from "../utils/roleMap";
import { getRefreshTokenPayload, getTokenPayload } from "../utils/jwt.utils";
import {
  findRefreshToken,
  revokeAllUserTokens,
  revokeRefreshTokenByHash,
  revokeTokenFamily,
} from "../utils/refreshToken.utils";
import { consumeOneTimeToken, revokeUnconsumedOneTimeTokens } from "../utils/oneTimeToken.utils";
import logger, { logStructured } from "../utils/logger/fileLogger";
import { logEvent } from "../utils/logger/dbLogger";

const fileName = "userAuth.service.ts";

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
    // Passed through raw (possibly undefined) exactly as the old controller
    // did, so the re-minted JWT payload is byte-identical.
    organizationId: decoded.organizationId,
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

const SSO_ROLE_MAP = new Map<string, number>([
  ["Admin", 1],
  ["Reviewer", 2],
  ["Editor", 3],
  ["Auditor", 4],
]);

// RFC 7636 §4.1: 43 to 128 characters of [A-Z] / [a-z] / [0-9] / "-" / "." / "_" / "~".
const PKCE_CODE_VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;
// The client sends 32 random bytes, base64url encoded (43 characters).
const SSO_NONCE_PATTERN = /^[A-Za-z0-9\-._~]{16,128}$/;

/**
 * Issues the session tokens for the signed-in user; returns the access token.
 * SSO sign-in calls it inside its transaction, before the commit, and passes
 * that transaction: a first sign-in has just created the user there, so the
 * refresh token row must be written in the same transaction.
 */
export type IssueOrganizationTokens = (
  session: {
    id: number;
    email: string;
    roleName: string;
    organizationId: number;
  },
  transaction: Transaction,
) => Promise<string>;

type SsoSignedIn = {
  status: "logged_in";
  accessToken: string;
  email: string;
  electedSuperAdmin: boolean;
};

/**
 * Creates an SSO-only account (no password) and its membership of the
 * organization, inside the sign-in transaction.
 */
async function createSsoAccount(
  profile: { name: string; surname: string; email: string },
  identity: { provider: SSOProvider; userId: string; issuer?: string },
  membership: { organizationId: number; roleId: number },
  transaction: Transaction,
): Promise<UserModel> {
  const userModel = await UserModel.createNewUser(
    profile.name,
    profile.surname,
    profile.email,
    null,
    identity.provider,
    identity.userId,
    identity.issuer,
  );
  await userModel.validateUserData?.();
  return createNewUserQuery(userModel, membership, transaction);
}

/**
 * Joins an existing SSO account that is not yet a member to the
 * organization through its pending, unexpired invitation, with the invited
 * role. Returns the role the session carries, or null when the account may
 * not join (refuse the sign-in).
 */
async function joinThroughInvitation(
  user: UserModel,
  organizationId: number,
  transaction: Transaction,
): Promise<{ roleName: string; joined: boolean } | null> {
  const invitation = await getPendingInvitationQuery(organizationId, user.email, transaction);
  const accepted =
    invitation && invitation.expires_at_ms > Date.now()
      ? await markInvitationAcceptedQuery(
          organizationId,
          {
            id: invitation.id,
            roleId: invitation.role_id,
            expiresAtMs: invitation.expires_at_ms,
          },
          transaction,
        )
      : 0;
  if (accepted > 0) {
    await addOrganizationMemberQuery(organizationId, user.id!, invitation!.role_id, transaction);
  }
  // Read back the role the session carries. This also covers two
  // sign-ins racing (each with its own code): the second waits on the
  // first one's accept, finds the invitation taken, and then sees the
  // membership the first one added.
  const joined = (await getUserOrganizationsQuery(user.id!, transaction)).find(
    (o) => o.organization_id === organizationId,
  );
  return joined ? { roleName: joined.role_name, joined: accepted > 0 } : null;
}

/** Sign-in transactions that have committed: a rollback after that throws. */
const committedTransactions = new WeakSet<Transaction>();

/**
 * Rolls a failed sign-in back. After the commit there is nothing to undo, and
 * a rollback would throw and replace the error that got us here, so it is
 * skipped; a failing rollback never masks the original error either.
 */
async function rollbackSsoSignIn(transaction: Transaction, functionName: string): Promise<void> {
  if (committedTransactions.has(transaction)) return;
  try {
    await transaction.rollback();
  } catch (rollbackError) {
    logStructured(
      "error",
      `${functionName}: the rollback of the sign-in failed: ${(rollbackError as Error).message}`,
      functionName,
      fileName,
    );
  }
}

/**
 * Issues the session inside the sign-in transaction, commits it, then
 * records the sign-in (last login, and the join when there was one).
 */
async function completeSsoSignIn(
  signIn: {
    user: UserModel;
    organizationId: number;
    roleName: string;
    joinedThroughInvitation: boolean;
    functionName: string;
  },
  issueTokens: IssueOrganizationTokens,
  transaction: Transaction,
): Promise<SsoSignedIn> {
  const { user, organizationId, roleName, joinedThroughInvitation, functionName } = signIn;
  const accessToken = await issueTokens(
    {
      id: user.id!,
      email: user.email,
      roleName,
      organizationId,
    },
    transaction,
  );

  await transaction.commit();
  committedTransactions.add(transaction);

  // Surface the sign-in in the team settings table. Outside the
  // transaction and guarded, so a failure cannot roll the login back.
  try {
    await updateUserByIdQuery(user.id!, { last_login: new Date() });
  } catch (lastLoginError) {
    logger.error(`❌ Failed to persist last_login in ${functionName}:`, lastLoginError);
  }

  if (joinedThroughInvitation) {
    await logEvent(
      "Create",
      `Existing user ${user.email} joined organization ${organizationId} through SSO`,
      user.id!,
      organizationId,
    );
  }

  const electedSuperAdmin = await isUserSuperAdmin(user.id!);

  return { status: "logged_in", accessToken, email: user.email, electedSuperAdmin };
}

export interface MicrosoftLoginParams {
  code?: string;
  organizationId?: number;
  redirectUri?: string;
  codeVerifier?: unknown;
  nonce?: unknown;
}

export type MicrosoftLoginResult =
  | { status: "missing_code" }
  | { status: "missing_organization_id" }
  | { status: "missing_redirect_uri" }
  | { status: "invalid_code_verifier" }
  | { status: "invalid_nonce" }
  | { status: "nonce_mismatch" }
  | { status: "token_acquisition_failed" }
  | { status: "graph_fetch_failed" }
  | { status: "no_email" }
  | { status: "membership_refused" }
  | { status: "super_admin_identity_mismatch" }
  | SsoSignedIn;

/**
 * Microsoft SSO login: redeems the authorization code (PKCE verifier and
 * OIDC nonce bound to the sign-in attempt), reads the profile from Microsoft
 * Graph, then signs the user in to the organization — provisioning a new
 * account just-in-time, joining an existing SSO account through a pending
 * invitation, or syncing the member's role from the IdP claim. A member who
 * is a super admin signs in only on the Microsoft identity their account was
 * created with. The transaction spans the whole flow; the caller's
 * `issueTokens` runs inside it, before the commit, and sets the session
 * cookies. The transaction is rolled back on every refusal and on any thrown
 * error.
 */
export async function loginWithMicrosoft(
  params: MicrosoftLoginParams,
  issueTokens: IssueOrganizationTokens,
): Promise<MicrosoftLoginResult> {
  const { code, organizationId, redirectUri, codeVerifier, nonce } = params;
  const transaction = await sequelize.transaction();

  try {
    if (!code) {
      await transaction.rollback();
      return { status: "missing_code" };
    }
    if (!organizationId || isNaN(Number(organizationId))) {
      await transaction.rollback();
      return { status: "missing_organization_id" };
    }
    if (!redirectUri) {
      await transaction.rollback();
      return { status: "missing_redirect_uri" };
    }
    // PKCE and the OIDC nonce bind the code to the browser that started the
    // sign-in: without them a code from another sign-in (an attacker's) could
    // be redeemed here and sign the victim into the attacker's account.
    if (typeof codeVerifier !== "string" || !PKCE_CODE_VERIFIER_PATTERN.test(codeVerifier)) {
      await transaction.rollback();
      return { status: "invalid_code_verifier" };
    }
    if (typeof nonce !== "string" || !SSO_NONCE_PATTERN.test(nonce)) {
      await transaction.rollback();
      return { status: "invalid_nonce" };
    }

    const azureADConfig = await getAzureADConfigForLoginQuery(Number(organizationId), transaction);

    const cca = new ConfidentialClientApplication({
      auth: {
        clientId: azureADConfig.client_id,
        authority: `https://login.microsoftonline.com/${azureADConfig.tenant_id}`,
        clientSecret: azureADConfig.client_secret,
      },
    });

    const nonceMismatch = async (): Promise<MicrosoftLoginResult> => {
      await transaction.rollback();
      logStructured(
        "error",
        "Microsoft SSO id token nonce does not match the sign-in attempt",
        "loginUserWithMicrosoft",
        fileName,
      );
      return { status: "nonce_mismatch" };
    };

    let tokenResponse: Awaited<ReturnType<typeof cca.acquireTokenByCode>>;
    try {
      // With `nonce` set, msal requires the id token's nonce claim to be
      // present and equal, and throws nonce_mismatch otherwise. Microsoft
      // checks the verifier against the code_challenge and answers
      // invalid_grant (a ServerError) when it differs.
      tokenResponse = await cca.acquireTokenByCode({
        code,
        scopes: ["openid", "profile", "email", "User.Read"],
        redirectUri,
        codeVerifier,
        nonce,
      });
    } catch (error) {
      if (
        error instanceof ClientAuthError &&
        error.errorCode === ClientAuthErrorCodes.nonceMismatch
      ) {
        return await nonceMismatch();
      }
      if (error instanceof ServerError) {
        await transaction.rollback();
        // Enough to diagnose an organization's Entra ID setup (the AADSTS
        // code and text are in errorMessage). Never the request values.
        const details = {
          organizationId: Number(organizationId),
          errorCode: error.errorCode,
          errorNo: error.errorNo,
          subError: error.subError,
          status: error.status,
          correlationId: error.correlationId,
          errorMessage: error.errorMessage,
        };
        logStructured(
          "error",
          `Microsoft refused the authorization code: ${JSON.stringify(details)}`,
          "loginUserWithMicrosoft",
          fileName,
        );
        logger.error(
          "❌ Microsoft refused the authorization code in loginUserWithMicrosoft:",
          details,
        );
        return { status: "token_acquisition_failed" };
      }
      throw error;
    }
    // msal has already compared the nonce; checked here as well so the
    // binding does not rest on a library default.
    const idTokenNonce = (tokenResponse?.idTokenClaims as { nonce?: unknown } | undefined)?.nonce;
    if (tokenResponse && idTokenNonce !== nonce) {
      return await nonceMismatch();
    }
    if (!tokenResponse) {
      await transaction.rollback();
      logStructured(
        "error",
        "failed to acquire token from Microsoft",
        "loginUserWithMicrosoft",
        fileName,
      );
      return { status: "token_acquisition_failed" };
    }

    const userInfoResponse = await fetch("https://graph.microsoft.com/v1.0/me", {
      headers: { Authorization: `Bearer ${tokenResponse.accessToken}` },
    });
    if (!userInfoResponse.ok) {
      await transaction.rollback();
      return { status: "graph_fetch_failed" };
    }
    const userInfo = (await userInfoResponse.json()) as {
      id: string;
      mail?: string;
      userPrincipalName?: string;
      givenName?: string;
      surname?: string;
      displayName?: string;
    };

    const email = userInfo.mail || userInfo.userPrincipalName;
    if (!email) {
      await transaction.rollback();
      return { status: "no_email" };
    }

    const roleClaim = ((tokenResponse.idTokenClaims as Record<string, any>)?.roles ?? [])[0] as
      string | undefined;
    const roleName = roleClaim && SSO_ROLE_MAP.has(roleClaim) ? roleClaim : "Editor";
    const roleId = SSO_ROLE_MAP.get(roleName)!;

    let joinedThroughInvitation = false;
    // The role the session carries: the SSO role, except on a join.
    let sessionRoleName = roleName;
    let user = await getUserByEmailQuery(email);
    if (!user) {
      user = await createSsoAccount(
        {
          name: userInfo.givenName || userInfo.displayName || "User",
          surname: userInfo.surname || userInfo.givenName || userInfo.displayName || "User",
          email,
        },
        { provider: "AzureAD", userId: userInfo.id },
        { organizationId: Number(organizationId), roleId },
        transaction,
      );
    } else {
      // An existing account signs in through this organization's SSO only if
      // it is already a member, or joins it with a pending invitation. The
      // address alone does not prove the account: this organization's admins
      // configure its Microsoft tenant and can give any user any address. So
      // only the Microsoft identity the account was created with (SSO only,
      // which has no password to accept with) joins here, never a pure super
      // admin, and with the invited role.
      const organizations = await getUserOrganizationsQuery(user.id!, transaction);
      const membership = organizations.find((o) => o.organization_id === Number(organizationId));
      const sameIdentity =
        user.sso_provider === "AzureAD" && !!user.sso_user_id && user.sso_user_id === userInfo.id;
      if (!membership) {
        const joined =
          organizations.length > 0 && sameIdentity
            ? await joinThroughInvitation(user, Number(organizationId), transaction)
            : null;
        if (!joined) {
          await transaction.rollback();
          logStructured(
            "warn",
            `Microsoft sign-in refused for user ${user.id}: not a member of organization ${organizationId} and no valid invitation`,
            "loginUserWithMicrosoft",
            fileName,
          );
          return { status: "membership_refused" };
        }
        joinedThroughInvitation = joined.joined;
        sessionRoleName = joined.roleName;
      } else {
        // Super admin rights follow the account into every request, so the
        // email alone never signs one in: only the Microsoft identity the
        // account was created with.
        if (!sameIdentity && (await isUserSuperAdmin(user.id!))) {
          await transaction.rollback();
          logStructured(
            "warn",
            `Microsoft sign-in refused for super admin user ${user.id}: the account is not linked to this Microsoft identity`,
            "loginUserWithMicrosoft",
            fileName,
          );
          return { status: "super_admin_identity_mismatch" };
        }
        if (membership.role_id !== roleId) {
          await updateOrganizationMemberRoleQuery(
            Number(organizationId),
            user.id!,
            roleId,
            transaction,
          );
        }
      }
    }

    return await completeSsoSignIn(
      {
        user,
        organizationId: Number(organizationId),
        roleName: sessionRoleName,
        joinedThroughInvitation,
        functionName: "loginUserWithMicrosoft",
      },
      issueTokens,
      transaction,
    );
  } catch (error) {
    await rollbackSsoSignIn(transaction, "loginUserWithMicrosoft");
    throw error;
  }
}

export interface OidcLoginParams {
  code?: string;
  state?: unknown;
  organizationId?: number;
  redirectUri?: string;
  codeVerifier?: unknown;
  nonce?: unknown;
  /** The `iss` parameter of the authorization response (RFC 9207), if any. */
  iss?: unknown;
}

export type OidcLoginResult =
  | {
      status:
        | "missing_code"
        | "missing_organization_id"
        | "missing_redirect_uri"
        | "invalid_code_verifier"
        | "invalid_nonce"
        | "invalid_state"
        | "not_configured";
    }
  | {
      status:
        "token_acquisition_failed" | "token_validation_failed" | "no_email" | "email_not_verified";
    }
  | { status: "account_not_linked" | "membership_refused" }
  | SsoSignedIn;

const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
};

/** OidcError codes as the sign-in reports them: configuration detail stays in the log. */
const OIDC_LOGIN_ERRORS: Record<
  OidcErrorCode,
  "token_acquisition_failed" | "token_validation_failed" | "no_email" | "email_not_verified"
> = {
  discovery_failed: "token_acquisition_failed",
  issuer_mismatch: "token_acquisition_failed",
  token_acquisition_failed: "token_acquisition_failed",
  token_validation_failed: "token_validation_failed",
  no_email: "no_email",
  email_not_verified: "email_not_verified",
};

const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * OpenID Connect login: redeems the authorization code with the
 * organization's provider (PKCE verifier, state and nonce bound to the
 * sign-in attempt), then signs the user in to the organization.
 *
 * Identity is the provider's (issuer, sub) pair, never the email:
 * - a matched account signs in (its stored email is kept), joining the
 *   organization only through a pending invitation;
 * - with no match, a new email gets an SSO-only account (the invited role
 *   when an invitation is pending, else the mapped role, else the default);
 * - with no match, an email that already has an account is refused
 *   (`account_not_linked`), whatever kind of account it is.
 *
 * A member's role follows the mapped groups at every sign-in, except that
 * the organization's last Admin is never demoted. The code is redeemed
 * before the transaction opens; `issueTokens` runs inside it, before the
 * commit.
 */
export async function loginWithOidc(
  params: OidcLoginParams,
  issueTokens: IssueOrganizationTokens,
): Promise<OidcLoginResult> {
  const { code, state, organizationId, redirectUri, codeVerifier, nonce, iss } = params;

  if (typeof code !== "string" || !code) return { status: "missing_code" };
  if (!organizationId || isNaN(Number(organizationId))) {
    return { status: "missing_organization_id" };
  }
  if (typeof redirectUri !== "string" || !redirectUri) return { status: "missing_redirect_uri" };
  if (typeof codeVerifier !== "string" || !PKCE_CODE_VERIFIER_PATTERN.test(codeVerifier)) {
    return { status: "invalid_code_verifier" };
  }
  if (typeof nonce !== "string" || !SSO_NONCE_PATTERN.test(nonce)) {
    return { status: "invalid_nonce" };
  }
  if (typeof state !== "string" || !SSO_NONCE_PATTERN.test(state)) {
    return { status: "invalid_state" };
  }
  const orgId = Number(organizationId);
  if (iss !== undefined && iss !== null && (typeof iss !== "string" || !isHttpUrl(iss))) {
    logStructured(
      "error",
      `OpenID Connect sign-in for organization ${orgId} refused: the callback's iss parameter is not a URL`,
      "loginWithOidc",
      fileName,
    );
    return { status: "token_acquisition_failed" };
  }

  const config = await getOidcConfigForLoginQuery(orgId);
  if (!config) return { status: "not_configured" };

  let identity: OidcIdentity;
  try {
    identity = await redeemOidcCode(config, {
      code,
      state,
      nonce,
      codeVerifier,
      redirectUri,
      ...(typeof iss === "string" ? { iss } : {}),
    });
  } catch (error) {
    if (!(error instanceof OidcError)) throw error;
    logStructured(
      "error",
      `OpenID Connect sign-in for organization ${orgId} failed: ${error.code}${error.reason ? ` (${error.reason})` : ""}`,
      "loginWithOidc",
      fileName,
    );
    return { status: OIDC_LOGIN_ERRORS[error.code] };
  }

  const mappedRole = resolveMappedRole(identity.groups, config.role_mappings);
  const transaction = await sequelize.transaction();
  try {
    let user = await getUserBySsoIdentityQuery(identity.issuer, identity.sub, transaction);
    let roleName: string | undefined;
    let joinedThroughInvitation = false;

    if (!user) {
      // Email alone never reaches an existing account: a password account,
      // a Microsoft account or another provider identity is refused.
      if (await getUserByEmailQuery(identity.email)) {
        await transaction.rollback();
        logStructured(
          "warn",
          `OpenID Connect sign-in refused for organization ${orgId}: an account with this email exists and is not linked to this identity`,
          "loginWithOidc",
          fileName,
        );
        return { status: "account_not_linked" };
      }
      const created = await createOidcAccount(identity, config, mappedRole, orgId, transaction);
      if (created === "conflict") {
        // A concurrent sign-in created the account first. Its identity
        // signs in as a returning account; another identity's email is
        // refused like any existing account.
        user = await getUserBySsoIdentityQuery(identity.issuer, identity.sub, transaction);
        if (!user) {
          await transaction.rollback();
          logStructured(
            "warn",
            `OpenID Connect sign-in refused for organization ${orgId}: a concurrent sign-in created an account with this email for another identity`,
            "loginWithOidc",
            fileName,
          );
          return { status: "account_not_linked" };
        }
      } else {
        user = created;
        roleName = (await getUserOrganizationsQuery(user.id!, transaction)).find(
          (o) => o.organization_id === orgId,
        )?.role_name;
        if (!roleName) throw new Error("The new account has no membership of the organization");
      }
    }

    if (roleName === undefined) {
      if (!sameEmail(user.email, identity.email)) {
        logStructured(
          "warn",
          `OpenID Connect sign-in for user ${user.id}: the provider sent another email than the stored one; the stored email is kept`,
          "loginWithOidc",
          fileName,
        );
      }
      const organizations = await getUserOrganizationsQuery(user.id!, transaction);
      const membership = organizations.find((o) => o.organization_id === orgId);
      if (!membership) {
        // The exact (issuer, sub) match proves the account, so one with no
        // membership at all (a pure super admin) joins like any other.
        const joined = await joinThroughInvitation(user, orgId, transaction);
        if (!joined) {
          await transaction.rollback();
          logStructured(
            "warn",
            `OpenID Connect sign-in refused for user ${user.id}: not a member of organization ${orgId} and no valid invitation`,
            "loginWithOidc",
            fileName,
          );
          return { status: "membership_refused" };
        }
        joinedThroughInvitation = joined.joined;
        roleName = joined.roleName;
      } else {
        roleName = await applyMappedRole(user.id!, orgId, membership, mappedRole, transaction);
      }
    }

    return await completeSsoSignIn(
      {
        user,
        organizationId: orgId,
        roleName,
        joinedThroughInvitation,
        functionName: "loginWithOidc",
      },
      issueTokens,
      transaction,
    );
  } catch (error) {
    await rollbackSsoSignIn(transaction, "loginWithOidc");
    throw error;
  }
}

/** A name the account validation accepts: at least 2 characters after trimming. */
const usableName = (...candidates: Array<string | undefined>): string =>
  candidates.map((c) => c?.trim() ?? "").find((c) => c.length >= 2) ?? "User";

/**
 * The trimmed email and names a new OpenID Connect account is created with.
 * Providers may send one-letter names or placeholders such as "-", which the
 * account validation refuses, so each name falls through to the next usable
 * candidate: first name from given name, full name, email local part;
 * surname from family name, then the last word of a full name of two or
 * more words; "User" when nothing fits.
 */
export function oidcProfile(identity: OidcIdentity): {
  name: string;
  surname: string;
  email: string;
} {
  const email = identity.email.trim();
  const words = identity.name?.trim().split(/\s+/) ?? [];
  return {
    name: usableName(identity.givenName, identity.name, email.split("@")[0]),
    surname: usableName(
      identity.familyName,
      words.length >= 2 ? words[words.length - 1] : undefined,
    ),
    email,
  };
}

/**
 * Creates the SSO-only account of a new OpenID Connect identity, accepting
 * the email's pending invitation when there is one (its role wins on this
 * sign-in). Runs in a savepoint: when a concurrent sign-in commits the same
 * identity or email first, the insert hits a unique index, everything here
 * is undone and "conflict" is returned, leaving the transaction usable.
 */
async function createOidcAccount(
  identity: OidcIdentity,
  config: OidcConfigData,
  mappedRole: SsoRoleName | null,
  organizationId: number,
  transaction: Transaction,
): Promise<UserModel | "conflict"> {
  try {
    return await runInSavepoint(
      async () => {
        const profile = oidcProfile(identity);
        const invitation = await getPendingInvitationQuery(
          organizationId,
          profile.email,
          transaction,
        );
        const accepted =
          invitation && invitation.expires_at_ms > Date.now()
            ? await markInvitationAcceptedQuery(
                organizationId,
                {
                  id: invitation.id,
                  roleId: invitation.role_id,
                  expiresAtMs: invitation.expires_at_ms,
                },
                transaction,
              )
            : 0;
        const roleId =
          accepted > 0
            ? invitation!.role_id
            : (SSO_ROLE_MAP.get(mappedRole ?? config.default_role) ?? SSO_ROLE_MAP.get("Editor")!);
        return createSsoAccount(
          profile,
          { provider: "OIDC", userId: identity.sub, issuer: identity.issuer },
          { organizationId, roleId },
          transaction,
        );
      },
      transaction,
      "oidc_account",
    );
  } catch (error) {
    if (error instanceof UniqueConstraintError) return "conflict";
    throw error;
  }
}

/**
 * Applies the role the user's groups map to, at every sign-in. No mapped
 * group keeps the member's role; the organization's last Admin is never
 * demoted (the role is kept and a warning logged). Returns the role the
 * session carries.
 */
async function applyMappedRole(
  userId: number,
  organizationId: number,
  membership: UserOrganization,
  mappedRole: SsoRoleName | null,
  transaction: Transaction,
): Promise<string> {
  if (!mappedRole) return membership.role_name;
  const mappedRoleId = SSO_ROLE_MAP.get(mappedRole)!;
  if (membership.role_id === mappedRoleId) return membership.role_name;
  if (mappedRole !== "Admin" && (await isLastAdminQuery(organizationId, userId, transaction))) {
    logStructured(
      "warn",
      `OpenID Connect groups map user ${userId} to ${mappedRole}, but they are the last Admin of organization ${organizationId}; the role is kept`,
      "loginWithOidc",
      fileName,
    );
    return membership.role_name;
  }
  await updateOrganizationMemberRoleQuery(organizationId, userId, mappedRoleId, transaction);
  return mappedRole;
}

export type ResetPasswordWithTokenResult =
  | { status: "reset"; user: UserModel }
  | { status: "token_already_used" }
  | { status: "user_not_found" };

/**
 * Token-based password reset: rebuilds the user model from the stored user,
 * validates and hashes the new password, then — in one transaction — consumes
 * the one-time link, cancels every other outstanding reset link, updates the
 * password by the canonical stored email and revokes every session. The
 * transaction is rolled back on a used link and on any thrown error
 * (ValidationException / BusinessLogicException from the model propagate to
 * the caller).
 */
export async function resetPasswordWithToken(params: {
  email: string;
  newPassword: string;
  oneTimeToken: string;
}): Promise<ResetPasswordWithTokenResult> {
  const { email, newPassword, oneTimeToken } = params;
  const transaction = await sequelize.transaction();

  try {
    const _user = (await getUserByEmailQuery(email)) as UserModel;
    const user = await UserModel.createNewUser(
      _user.name,
      _user.surname,
      _user.email,
      _user.password_hash,
    );

    if (user) {
      await user.updatePassword(newPassword);

      const consumed = await consumeOneTimeToken(oneTimeToken, "password_reset", transaction);
      if (!consumed) {
        await transaction.rollback();
        return { status: "token_already_used" };
      }

      // The link that was just used is consumed; cancel every other reset link
      // still outstanding for this account (an earlier email, a super-admin
      // link shared in chat), so none of them outlives the new password.
      await revokeUnconsumedOneTimeTokens(_user.email, "password_reset", transaction);

      // Update by the canonical stored email, not the raw request email. The
      // lookup above (getUserByEmailQuery) is case-insensitive, but
      // resetPasswordQuery's UPDATE matches `email` exactly. If the stored value
      // differs in case or whitespace from what the user typed, passing the
      // request email would match zero rows and silently leave the password
      // unchanged. _user.email is the value actually in the database.
      const updatedUser = (await resetPasswordQuery(
        _user.email,
        user.password_hash,
        transaction,
      )) as UserModel;

      // Invalidate every existing session: a password reset must log the
      // user out everywhere (revokes all unexpired refresh tokens).
      await revokeAllUserTokens(_user.id!, transaction);

      await transaction.commit();
      return { status: "reset", user: updatedUser };
    }

    await transaction.rollback();
    return { status: "user_not_found" };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export type ChangePasswordForUserResult =
  { status: "changed"; user: UserModel } | { status: "user_not_found" };

/**
 * Authenticated password change: verifies the current password and hashes the
 * new one on the model (updatePassword throws ValidationException /
 * BusinessLogicException on refusal), then persists the hash and closes the
 * user's other sessions in the same transaction. The session of
 * currentRefreshToken stays signed in; without a live token of this user, every
 * session is closed. Rolled back on any thrown error.
 */
export async function changePasswordForUser(params: {
  id: number;
  currentPassword: string;
  newPassword: string;
  currentRefreshToken?: string;
}): Promise<ChangePasswordForUserResult> {
  const { id, currentPassword, newPassword, currentRefreshToken } = params;
  const transaction = await sequelize.transaction();

  try {
    const user = await getUserByIdQuery(id);

    if (!user) {
      await transaction.rollback();
      return { status: "user_not_found" };
    }

    // updatePassword checks the current password only when given one; here it is required.
    // An account without a password (SSO) has nothing to match.
    if (typeof currentPassword !== "string" || !currentPassword || !user.password_hash) {
      throw new ValidationException("Current password is incorrect", "currentPassword");
    }

    await user.updatePassword(newPassword, currentPassword);

    const updatedUser = (await resetPasswordQuery(
      user.email,
      user.password_hash,
      transaction,
    )) as UserModel;

    const current = currentRefreshToken ? await findRefreshToken(currentRefreshToken) : null;
    const keep = current && current.user_id === user.id && !current.revoked_at;
    await revokeAllUserTokens(user.id!, transaction, keep ? current.family_id : null);

    await transaction.commit();
    return { status: "changed", user: updatedUser };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}
