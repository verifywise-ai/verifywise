/**
 * @fileoverview User Management Controller
 *
 * Handles all user-related operations including authentication, CRUD operations,
 * and user lifecycle management. This controller implements secure authentication
 * flows with JWT tokens, password hashing, and comprehensive validation.
 *
 * Key Features:
 * - User authentication (login, token refresh)
 * - Password management (reset, change, validation)
 * - User CRUD operations with transaction support
 * - Multi-tenant organization isolation
 * - Role-based access control integration
 * - Progress tracking and analytics
 *
 * Security Features:
 * - Bcrypt password hashing with automatic salt generation
 * - JWT access and refresh token generation
 * - HTTP-only cookie-based refresh token storage
 * - Constant-time password comparison via bcrypt
 * - Demo user protection from deletion
 * - Selective audit logging for critical operations
 *
 * @module controllers/user
 */

import { Request, Response } from "express";
import { getAllUsersQuery, getUserByEmailQuery } from "../utils/user.utils";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { generateMfaToken, generateOrganizationSelectionToken } from "../utils/jwt.utils";
import { UserModel } from "../domain.layer/models/user/user.model";
import {
  ValidationException,
  BusinessLogicException,
  ConflictException,
} from "../domain.layer/exceptions/custom.exception";
import { ForeignKeyConstraintError, Transaction } from "sequelize";
import logger, { logStructured } from "../utils/logger/fileLogger";
import { logEvent } from "../utils/logger/dbLogger";
import { ACCESS_COOKIE_NAME, generateUserTokens } from "../utils/auth.utils";
import { sessionCookieSecurity } from "../utils/sessionCookie.utils";
import { CSRF_COOKIE_NAME } from "../middleware/csrf.middleware";
import { isSSOFeatureEnabled } from "../utils/ssoConfig.utils";

import { translateError } from "../utils/i18n.utils";
import { getUserOrganizationsQuery, UserOrganization } from "../utils/organizationMember.utils";
import { isUserSuperAdmin } from "../utils/superAdmin.utils";
import { UserDateFormat } from "../domain.layer/enums/user-preferences.enum";
import { UserLanguage } from "../domain.layer/interfaces/i.userPreferences";
import {
  acceptInvitationAsExistingUserService,
  anyUserExists,
  calculateUserProgress,
  deleteUserProfilePhotoForUser,
  getUserByIdForRequest,
  getUserPreferences,
  getUserProfilePhotoForUser,
  notifyEditorToAdminRoleChange,
  patchUserPreferences,
  provisionNewUser,
  registerUserFromInvitation,
  removeUserFromOrganization,
  updateMemberRole,
  updateUserProfile,
  uploadUserProfilePhotoForUser,
} from "../services/user.service";
import {
  changePasswordForUser,
  getOrganizationLoginFlags,
  loginWithMicrosoft,
  loginWithOidc,
  type OidcLoginResult,
  loginWithPassword,
  resetPasswordWithToken,
  resolveLoginOrganization,
  revokePresentedRefreshToken,
  rotateRefreshToken,
} from "../services/userAuth.service";
import {
  confirmForcedMfaSetup,
  evaluateLoginMfa,
  startForcedMfaSetup,
  verifyMfaLogin,
} from "../services/mfa.service";
/**
 * Retrieves all users within the authenticated user's organization
 *
 * Returns a list of all users belonging to the organization specified in the request context.
 * Sensitive data (password hashes) are filtered out using toSafeJSON() method.
 *
 * @async
 * @param {Request} req - Express request with organizationId from auth middleware
 * @param {Response} res - Express response object
 * @returns {Promise<Response>} JSON array of users or appropriate status code
 *
 * @security
 * - Requires authentication (JWT middleware)
 * - Organization-scoped query (multi-tenant isolation)
 * - Sensitive data filtered from response
 *
 * @example
 * GET /api/users
 * Authorization: Bearer <jwt_token>
 *
 * Response 200:
 * {
 *   "code": 200,
 *   "data": [{ "id": 1, "email": "user@example.com", "name": "John", ... }]
 * }
 */
/**
 * Retrieves the currently authenticated user's preferences.
 *
 * Returns persisted date_format, language, and parallel_agents from
 * `user_preferences`. If no preferences row exists yet, returns safe defaults
 * so the client can hydrate without an error.
 *
 * @async
 * @param {Request} req - Express request with userId from JWT middleware
 * @param {Response} res - Express response object
 * @returns {Promise<Response>} User preferences or defaults
 */
async function getPreferencesForCurrentUser(req: Request, res: Response): Promise<any> {
  logStructured(
    "processing",
    "starting getPreferencesForCurrentUser",
    "getPreferencesForCurrentUser",
    "user.ctrl.ts",
  );

  try {
    const result = await getUserPreferences(req.userId!);

    if (result.status === "not_found") {
      return res.status(404).json(STATUS_CODE[404](req.t!("User not found")));
    }

    if (result.status === "found") {
      logStructured(
        "successful",
        `Preferences found for user ${req.userId}`,
        "getPreferencesForCurrentUser",
        "user.ctrl.ts",
      );
      return res.status(200).json(STATUS_CODE[200](result.preferences));
    }

    logStructured(
      "successful",
      `No preferences found for user ${req.userId}, returning defaults`,
      "getPreferencesForCurrentUser",
      "user.ctrl.ts",
    );
    return res.status(200).json(STATUS_CODE[200](result.preferences));
  } catch (error) {
    logStructured(
      "error",
      "failed to retrieve current user preferences",
      "getPreferencesForCurrentUser",
      "user.ctrl.ts",
    );
    logger.error("❌ Error in getPreferencesForCurrentUser:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Upserts the currently authenticated user's preferences.
 *
 * Persists `date_format`, `language`, and/or `parallel_agents` for
 * `req.userId`. Any `user_id` in the body is ignored so callers cannot write
 * another user's preferences. Creates a row when none exists; updates the
 * existing row otherwise.
 *
 * @async
 * @param {Request} req - Express request with userId from JWT middleware
 * @param {Response} res - Express response object
 * @returns {Promise<Response>} Saved preferences or a validation error
 */
async function patchPreferencesForCurrentUser(req: Request, res: Response): Promise<any> {
  const functionName = "patchPreferencesForCurrentUser";
  logStructured(
    "processing",
    "starting patchPreferencesForCurrentUser",
    functionName,
    "user.ctrl.ts",
  );

  const dateFormat = req.body?.date_format as UserDateFormat | undefined;
  const language = req.body?.language as UserLanguage | undefined;
  const hasParallelAgents = Object.prototype.hasOwnProperty.call(req.body ?? {}, "parallel_agents");
  const parallelAgents = hasParallelAgents
    ? (req.body.parallel_agents as boolean | undefined)
    : undefined;

  if (dateFormat === undefined && language === undefined && !hasParallelAgents) {
    logStructured(
      "error",
      "missing date_format, language, and parallel_agents in request body",
      functionName,
      "user.ctrl.ts",
    );
    return res
      .status(400)
      .json(
        STATUS_CODE[400](
          req.t!("At least one of date_format, language, or parallel_agents is required"),
        ),
      );
  }

  try {
    const result = await patchUserPreferences({
      userId: req.userId!,
      dateFormat,
      language,
      parallelAgents,
    });

    if (result.status === "not_found") {
      return res.status(404).json(STATUS_CODE[404](req.t!("User not found")));
    }

    const saved = result.preferences;

    logStructured(
      "successful",
      `Preferences upserted for user ${req.userId}`,
      functionName,
      "user.ctrl.ts",
    );
    await logEvent(
      result.created ? "Create" : "Update",
      `User preferences ${result.created ? "created" : "updated"} for user ${req.userId}`,
      req.userId!,
      req.organizationId!,
    );

    return res.status(200).json(
      STATUS_CODE[200]({
        ...saved.toJSON(),
        date_format: saved.date_format,
        language: saved.language,
        parallel_agents: saved.parallel_agents ?? false,
      }),
    );
  } catch (error) {
    if (error instanceof ValidationException) {
      logStructured("error", `validation failed: ${error.message}`, functionName, "user.ctrl.ts");
      return res.status(400).json(STATUS_CODE[400](translateError(req, error)));
    }

    logStructured(
      "error",
      "failed to upsert current user preferences",
      functionName,
      "user.ctrl.ts",
    );
    logger.error("❌ Error in patchPreferencesForCurrentUser:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

async function getAllUsers(req: Request, res: Response): Promise<any> {
  logStructured("processing", "starting getAllUsers", "getAllUsers", "user.ctrl.ts");
  logger.debug("🔍 Fetching all users");

  try {
    const users = (await getAllUsersQuery(req.organizationId!)) as UserModel[];

    if (users && users.length > 0) {
      logStructured("successful", `found ${users.length} users`, "getAllUsers", "user.ctrl.ts");
      return res.status(200).json(STATUS_CODE[200](users.map((user) => user.toSafeJSON())));
    }

    logStructured("successful", "no users found", "getAllUsers", "user.ctrl.ts");
    return res.status(204).json(STATUS_CODE[204](users));
  } catch (error) {
    logStructured("error", "failed to retrieve users", "getAllUsers", "user.ctrl.ts");
    logger.error("❌ Error in getAllUsers:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

async function getUserByEmail(req: Request, res: Response) {
  const email = Array.isArray(req.params.email) ? req.params.email[0] : req.params.email;
  logStructured("processing", `fetching user by email: ${email}`, "getUserByEmail", "user.ctrl.ts");
  logger.debug(`🔍 Looking up user with email: ${email}`);

  try {
    const user = (await getUserByEmailQuery(email)) as UserModel & {
      role_name: string;
    };

    if (user) {
      logStructured("successful", `user found: ${email}`, "getUserByEmail", "user.ctrl.ts");
      return res.status(200).json(STATUS_CODE[200](user.toSafeJSON()));
    }

    logStructured("successful", `no user found: ${email}`, "getUserByEmail", "user.ctrl.ts");
    return res.status(404).json(STATUS_CODE[404](user));
  } catch (error) {
    logStructured("error", `failed to fetch user: ${email}`, "getUserByEmail", "user.ctrl.ts");
    logger.error("❌ Error in getUserByEmail:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

async function getUserById(req: Request, res: Response) {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  logStructured("processing", `fetching user by ID: ${id}`, "getUserById", "user.ctrl.ts");
  logger.debug(`🔍 Looking up user with ID: ${id}`);

  try {
    const user = await getUserByIdForRequest({
      id,
      organizationId: req.organizationId,
      requesterUserId: req.userId,
    });
    if (!user) {
      logStructured("successful", `no user found: ID ${id}`, "getUserById", "user.ctrl.ts");
      return res.status(404).json(STATUS_CODE[404](req.t!("User not found")));
    }

    logStructured("successful", `user found: ID ${id}`, "getUserById", "user.ctrl.ts");
    return res.status(200).json(STATUS_CODE[200](user.toSafeJSON()));
  } catch (error) {
    logStructured("error", `failed to fetch user: ID ${id}`, "getUserById", "user.ctrl.ts");
    logger.error("❌ Error in getUserById:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

async function createNewUserWrapper(
  body: {
    name: string;
    surname: string;
    email: string;
    password: string;
    roleId: number;
    organizationId: number;
  },
  transaction: Transaction,
) {
  return provisionNewUser(body, transaction);
}

/**
 * Creates a new user with validation and transaction support
 *
 * Handles secure user registration with email uniqueness validation, password hashing,
 * and comprehensive error handling. Uses database transactions to ensure data consistency.
 *
 * @async
 * @param {Request} req - Express request with user data in body
 * @param {Response} res - Express response object
 * @returns {Promise<Response>} Created user object or error status
 *
 * @security
 * - Password automatically hashed by UserModel.createNewUser()
 * - Email uniqueness validated before creation
 * - Duplicate email detection with 409 Conflict response
 * - Database transaction ensures atomic operation
 * - Sensitive data filtered from response via toSafeJSON()
 *
 * @validation
 * - Email format and uniqueness
 * - Password strength requirements
 * - Required fields validation
 * - Role ID and organization ID validation
 *
 * @example
 * POST /api/users
 * {
 *   "name": "John",
 *   "surname": "Doe",
 *   "email": "john@example.com",
 *   "password": "SecurePassword123!",
 *   "roleId": 2,
 *   "organizationId": 1
 * }
 *
 * Response 201:
 * {
 *   "code": 201,
 *   "data": {
 *     "id": 10,
 *     "email": "john@example.com",
 *     "name": "John",
 *     "surname": "Doe"
 *   }
 * }
 */
async function createNewUser(req: Request, res: Response) {
  const { name, surname, email, password, roleId, organizationId } = req.body;

  logStructured(
    "processing",
    `starting user creation for ${email}`,
    "createNewUser",
    "user.ctrl.ts",
  );
  logger.debug(`🛠️ Creating user: ${email}`);

  try {
    const result = await registerUserFromInvitation({
      name,
      surname,
      email,
      password,
      roleId,
      organizationId,
      invitation: res.locals.invitation,
    });

    if (result.status === "duplicate_email") {
      logStructured("error", `user already exists: ${email}`, "createNewUser", "user.ctrl.ts");
      await logEvent(
        "Error",
        `Attempted to create duplicate user: ${email}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(409).json(STATUS_CODE[409](req.t!("User with this email already exists")));
    }

    if (result.status === "email_not_unique") {
      logStructured("error", `email not unique: ${email}`, "createNewUser", "user.ctrl.ts");
      await logEvent(
        "Error",
        `Email not unique during creation: ${email}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(409).json(STATUS_CODE[409](req.t!("Email already exists")));
    }

    if (result.status === "invitation_not_accepted") {
      return res
        .status(403)
        .json(
          STATUS_CODE[403](
            req.t!(
              "This invitation link is no longer valid. Use the most recent invitation email, or ask your administrator to resend it.",
            ),
          ),
        );
    }

    if (result.status === "created") {
      logStructured("successful", `user created: ${email}`, "createNewUser", "user.ctrl.ts");
      await logEvent("Create", `User created: ${email}`, req.userId!, req.organizationId!);
      return res.status(201).json(STATUS_CODE[201](result.user.toSafeJSON()));
    }

    logStructured("error", `failed to create user: ${email}`, "createNewUser", "user.ctrl.ts");
    await logEvent("Error", `User creation failed: ${email}`, req.userId!, req.organizationId!);
    return res.status(400).json(STATUS_CODE[400](req.t!("Failed to create user")));
  } catch (error) {
    if (error instanceof ConflictException) {
      return res.status(409).json(STATUS_CODE[409](translateError(req, error)));
    }

    if (error instanceof ValidationException) {
      logStructured(
        "error",
        `validation failed: ${error.message}`,
        "createNewUser",
        "user.ctrl.ts",
      );
      await logEvent(
        "Error",
        `Validation error during user creation: ${error.message}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(400).json(STATUS_CODE[400](translateError(req, error)));
    }

    if (error instanceof BusinessLogicException) {
      logStructured(
        "error",
        `business logic error: ${error.message}`,
        "createNewUser",
        "user.ctrl.ts",
      );
      await logEvent(
        "Error",
        `Business logic error during user creation: ${error.message}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }

    logStructured("error", `unexpected error: ${email}`, "createNewUser", "user.ctrl.ts");
    await logEvent(
      "Error",
      `Unexpected error during user creation: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("❌ Error in createNewUser:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Accepts an invitation as a user who already has an account: they confirm
 * it is theirs with their own password, join the inviting organization with
 * the invited role, and are logged in to it. The account itself is not
 * changed. registerJWT has checked the link and set the invited email, role
 * and organization on the body.
 *
 * @example
 * POST /api/users/invitations/accept
 * Authorization: Bearer <invite token>
 * { "email": "priya@x.io", "password": "...", "roleId": 3, "organizationId": 4 }
 *
 * Response 202: the same body as a single-organization login.
 */
async function acceptInvitationAsExistingUser(req: Request, res: Response): Promise<any> {
  const { email, password, roleId, organizationId } = req.body;
  const orgId = Number(organizationId);

  try {
    const result = await acceptInvitationAsExistingUserService({
      email,
      password,
      roleId,
      organizationId: orgId,
      invitation: res.locals.invitation,
    });

    if (result.status === "super_admin") {
      return res
        .status(409)
        .json(STATUS_CODE[409](req.t!("A super admin cannot join an organization")));
    }
    if (result.status === "already_member") {
      return res
        .status(409)
        .json(STATUS_CODE[409](req.t!("User is already a member of this organization")));
    }
    if (result.status === "sso_only") {
      const message = result.microsoftSignIn
        ? req.t!(
            "This account signs in with Microsoft. Sign in with Microsoft on this organization's login page to join it.",
          )
        : req.t!(
            "This account signs in with Microsoft, and this organization has no Microsoft sign-in. Ask its administrator to add you.",
          );
      return res.status(409).json(STATUS_CODE[409](message));
    }
    if (result.status === "invalid_credentials") {
      return res.status(401).json(STATUS_CODE[401](req.t!("Invalid email or password")));
    }
    if (result.status === "invitation_not_accepted") {
      return res
        .status(403)
        .json(
          STATUS_CODE[403](
            req.t!(
              "This invitation link is no longer valid. Use the most recent invitation email, or ask your administrator to resend it.",
            ),
          ),
        );
    }

    await logEvent(
      "Create",
      `Existing user ${result.user.email} joined organization ${orgId}`,
      result.user.id!,
      orgId,
    );
    // The join stands, but an account behind MFA gets no session here: the
    // password alone must never sign it in. It signs in on the login page.
    const mfaDecision = await evaluateLoginMfa(
      result.user,
      await getUserOrganizationsQuery(result.user.id!),
    );
    if (mfaDecision.action !== "continue") {
      return res.status(202).json(STATUS_CODE[202]({ requiresSignIn: true }));
    }
    return await completeOrganizationLogin(res, result.user, result.organization);
  } catch (error) {
    logger.error("❌ Error in acceptInvitationAsExistingUser:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/** Issues the session of a pure SuperAdmin (no organization). */
async function completeSuperAdminLogin(
  res: Response,
  user: UserModel,
  extra?: Record<string, unknown>,
): Promise<Response> {
  const { accessToken } = await generateUserTokens(
    { id: user.id!, email: user.email, roleName: "SuperAdmin", organizationId: null },
    res,
  );
  logStructured(
    "successful",
    `super-admin login successful for ${user.email}`,
    "loginUser",
    "user.ctrl.ts",
  );
  return res
    .status(202)
    .json(STATUS_CODE[202]({ token: accessToken, isSuperAdmin: true, ...extra }));
}

/**
 * Finishes a login once its MFA step has passed: a pure SuperAdmin gets their
 * session, a member of several organizations gets the selection step, and a
 * member of one is logged in to it. `extra` is added to the response body.
 */
async function continueLoginAfterMfa(
  req: Request,
  res: Response,
  user: UserModel,
  extra?: Record<string, unknown>,
): Promise<Response> {
  const organizations = await getUserOrganizationsQuery(user.id!);
  if (organizations.length === 0) {
    if (await isUserSuperAdmin(user.id!)) {
      return completeSuperAdminLogin(res, user, extra);
    }
    return res
      .status(403)
      .json(STATUS_CODE[403](req.t!("You are not a member of any organization")));
  }
  if (organizations.length > 1) {
    return res.status(202).json(
      STATUS_CODE[202]({
        requiresOrganizationSelection: true,
        organizations: organizations.map((o) => ({
          id: o.organization_id,
          name: o.organization_name,
          role_name: o.role_name,
        })),
        selectionToken: generateOrganizationSelectionToken({ id: user.id!, email: user.email }),
        ...extra,
      }),
    );
  }
  return completeOrganizationLogin(res, user, organizations[0], extra);
}

/**
 * Issues the session for one of the user's organizations: tokens scoped to
 * that organization and role, plus the setup-modal and SuperAdmin flags.
 */
async function completeOrganizationLogin(
  res: Response,
  user: UserModel,
  organization: UserOrganization,
  extra?: Record<string, unknown>,
): Promise<Response> {
  const orgId = organization.organization_id;
  const { accessToken } = await generateUserTokens(
    {
      id: user.id!,
      email: user.email,
      roleName: organization.role_name,
      organizationId: orgId,
    },
    res,
  );

  const { onboardingStatus, isOrgCreator, electedSuperAdmin } = await getOrganizationLoginFlags(
    user.id!,
    orgId,
  );

  logStructured(
    "successful",
    `login successful for ${user.email}`,
    "completeOrganizationLogin",
    "user.ctrl.ts",
  );

  return res.status(202).json(
    STATUS_CODE[202]({
      token: accessToken,
      onboarding_status: onboardingStatus,
      is_org_creator: isOrgCreator,
      isSuperAdmin: electedSuperAdmin,
      ...extra,
    }),
  );
}

/**
 * Authenticates a user with email and password credentials
 *
 * Implements secure login flow with bcrypt password verification and JWT token generation.
 * On successful authentication, generates both access token (returned in response) and
 * refresh token (set in HTTP-only cookie) for enhanced security.
 *
 * @async
 * @param {Request} req - Express request with email and password in body
 * @param {Response} res - Express response object
 * @returns {Promise<Response>} JWT access token or error status
 *
 * @security
 * - Password verified using bcrypt (constant-time comparison)
 * - Fallback password comparison for backwards compatibility
 * - Refresh token stored in HTTP-only cookie (Secure flag in production only)
 * - Cookie uses SameSite attribute and path restriction (/api/users)
 * - Access token returned in JSON response
 * - Last login timestamp persisted on successful authentication (failure is logged, login proceeds)
 * - Failed attempts logged for security monitoring
 *
 * @example
 * POST /api/users/login
 * {
 *   "email": "user@example.com",
 *   "password": "SecurePassword123!"
 * }
 *
 * Response 202, one organization (or a pure SuperAdmin):
 * {
 *   "code": 202,
 *   "data": {
 *     "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *   }
 * }
 *
 * Response 202, several organizations: no session yet; the client posts the
 * chosen organization to POST /api/users/login/select-organization.
 * {
 *   "code": 202,
 *   "data": {
 *     "requiresOrganizationSelection": true,
 *     "organizations": [{ "id": 4, "name": "Acme", "role_name": "Admin" }],
 *     "selectionToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *   }
 * }
 * Set-Cookie: refresh_token=<token>; Path=/api/users; HttpOnly; Secure (prod); SameSite=none (prod) or lax (dev)
 */
async function loginUser(req: Request, res: Response): Promise<any> {
  const { email, password } = req.body ?? {};

  // A missing or non-string email used to reach the SQL replacement map and
  // come back as a 500. Refuse it up front as a bad request.
  if (
    typeof email !== "string" ||
    email.trim() === "" ||
    typeof password !== "string" ||
    password === ""
  ) {
    // The values themselves are not logged: they may be malformed probes.
    logStructured(
      "error",
      "login refused: missing or malformed credentials",
      "loginUser",
      "user.ctrl.ts",
    );
    return res.status(400).json(STATUS_CODE[400](req.t!("Email and password are required")));
  }

  logStructured("processing", `attempting login for ${email}`, "loginUser", "user.ctrl.ts");
  logger.debug(`🔐 Login attempt for ${email}`);

  try {
    const result = await loginWithPassword(email, password);

    if (result.status === "invalid_credentials") {
      logStructured("error", `invalid credentials for ${email}`, "loginUser", "user.ctrl.ts");
      return res.status(401).json(STATUS_CODE[401](req.t!("Invalid email or password")));
    }

    if (result.status === "no_organization") {
      logStructured(
        "error",
        `login refused, no organization: ${email}`,
        "loginUser",
        "user.ctrl.ts",
      );
      return res
        .status(403)
        .json(STATUS_CODE[403](req.t!("You are not a member of any organization")));
    }

    // MFA is checked before any session is issued, a pure SuperAdmin's included.
    const loginOrganizations =
      result.status === "organization_selection_required"
        ? result.organizations
        : result.status === "single_organization"
          ? [result.organization]
          : [];
    const mfaDecision = await evaluateLoginMfa(result.user, loginOrganizations);
    if (mfaDecision.action === "challenge") {
      logStructured(
        "processing",
        `MFA challenge required for ${email}`,
        "loginUser",
        "user.ctrl.ts",
      );
      return res.status(202).json(
        STATUS_CODE[202]({
          requiresMfa: true,
          mfaToken: generateMfaToken({ id: result.user.id!, email }, "mfa_challenge"),
        }),
      );
    }
    if (mfaDecision.action === "setup_required") {
      logStructured("processing", `MFA setup required for ${email}`, "loginUser", "user.ctrl.ts");
      return res.status(202).json(
        STATUS_CODE[202]({
          requiresMfaSetup: true,
          mfaSetupToken: generateMfaToken({ id: result.user.id!, email }, "mfa_setup"),
        }),
      );
    }

    if (result.status === "super_admin") {
      return await completeSuperAdminLogin(res, result.user);
    }

    if (result.status === "organization_selection_required") {
      logStructured(
        "processing",
        `organization selection required for ${email}`,
        "loginUser",
        "user.ctrl.ts",
      );
      return res.status(202).json(
        STATUS_CODE[202]({
          requiresOrganizationSelection: true,
          organizations: result.organizations.map((o) => ({
            id: o.organization_id,
            name: o.organization_name,
            role_name: o.role_name,
          })),
          selectionToken: generateOrganizationSelectionToken({ id: result.user.id!, email }),
        }),
      );
    }

    return await completeOrganizationLogin(res, result.user, result.organization);
  } catch (error) {
    logStructured("error", `unexpected error during login: ${email}`, "loginUser", "user.ctrl.ts");
    logger.error("❌ Error in loginUser:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Completes a login that needed an organization choice.
 *
 * @example
 * POST /api/users/login/select-organization
 * { "selectionToken": "<from POST /api/users/login>", "organizationId": 4 }
 *
 * Response 202: the same body as a single-organization login.
 */
async function selectLoginOrganization(req: Request, res: Response): Promise<any> {
  const { selectionToken, organizationId } = req.body ?? {};

  try {
    const result = await resolveLoginOrganization(selectionToken, organizationId);

    if (result.status === "invalid_token") {
      return res.status(401).json(STATUS_CODE[401](req.t!("Invalid token")));
    }
    if (result.status === "token_expired") {
      return res.status(406).json(STATUS_CODE[406]({ message: req.t!("Token expired") }));
    }
    if (result.status === "not_a_member") {
      return res
        .status(403)
        .json(STATUS_CODE[403](req.t!("User does not belong to this organization")));
    }

    return await completeOrganizationLogin(res, result.user, result.organization);
  } catch (error) {
    logger.error("❌ Error in selectLoginOrganization:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Completes the TOTP / recovery-code step of a password login.
 *
 * @name post/login/mfa
 * @memberof module:controllers/user
 */
async function verifyLoginMfa(req: Request, res: Response): Promise<Response> {
  const { mfaToken, code } = req.body ?? {};
  try {
    const result = await verifyMfaLogin(mfaToken, code);
    if (result.status === "invalid_token") {
      return res.status(401).json(STATUS_CODE[401](req.t!("Invalid token")));
    }
    if (result.status === "token_expired") {
      return res.status(406).json(STATUS_CODE[406]({ message: req.t!("Token expired") }));
    }
    if (result.status === "invalid_code" || result.status === "not_enabled") {
      logStructured("error", "MFA login refused: invalid code", "verifyLoginMfa", "user.ctrl.ts");
      return res
        .status(401)
        .json(STATUS_CODE[401](req.t!("Invalid authentication code. Please try again.")));
    }

    return await continueLoginAfterMfa(req, res, result.user);
  } catch (error) {
    logger.error("❌ Error in verifyLoginMfa:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Starts forced TOTP enrollment when an Admin's MFA grace period has expired.
 *
 * @name post/login/mfa-setup/enroll
 * @memberof module:controllers/user
 */
async function startMfaSetup(req: Request, res: Response): Promise<Response> {
  const { mfaSetupToken } = req.body ?? {};
  try {
    const result = await startForcedMfaSetup(mfaSetupToken);
    if (result.status === "invalid_token" || result.status === "already_enabled") {
      return res.status(401).json(STATUS_CODE[401](req.t!("Invalid token")));
    }
    if (result.status === "token_expired") {
      return res.status(406).json(STATUS_CODE[406]({ message: req.t!("Token expired") }));
    }
    return res.status(200).json(STATUS_CODE[200](result));
  } catch (error) {
    logger.error("❌ Error in startMfaSetup:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Confirms forced TOTP enrollment and issues the session with one-time recovery codes.
 *
 * @name post/login/mfa-setup/verify
 * @memberof module:controllers/user
 */
async function confirmMfaSetup(req: Request, res: Response): Promise<Response> {
  const { mfaSetupToken, code } = req.body ?? {};
  try {
    const result = await confirmForcedMfaSetup(mfaSetupToken, code);
    if (result.status === "invalid_token") {
      return res.status(401).json(STATUS_CODE[401](req.t!("Invalid token")));
    }
    if (result.status === "token_expired") {
      return res.status(406).json(STATUS_CODE[406]({ message: req.t!("Token expired") }));
    }
    if (result.status === "not_pending") {
      return res
        .status(400)
        .json(STATUS_CODE[400](req.t!("No pending MFA enrollment. Start setup again.")));
    }
    if (result.status === "invalid_code") {
      return res
        .status(401)
        .json(STATUS_CODE[401](req.t!("Invalid authentication code. Please try again.")));
    }

    return await continueLoginAfterMfa(req, res, result.user, {
      recoveryCodes: result.recoveryCodes,
    });
  } catch (error) {
    logger.error("❌ Error in confirmMfaSetup:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

async function loginUserWithMicrosoft(req: Request, res: Response): Promise<any> {
  if (!isSSOFeatureEnabled()) {
    return res.status(404).json(STATUS_CODE[404](req.t!("SSO feature is not enabled")));
  }
  const { code, organizationId, redirectUri, codeVerifier, nonce } = req.body as {
    code?: string;
    organizationId?: number;
    redirectUri?: string;
    codeVerifier?: unknown;
    nonce?: unknown;
  };

  logStructured(
    "processing",
    "attempting Microsoft SSO login",
    "loginUserWithMicrosoft",
    "user.ctrl.ts",
  );

  try {
    const result = await loginWithMicrosoft(
      { code, organizationId, redirectUri, codeVerifier, nonce },
      async (session, transaction) => {
        const { accessToken } = await generateUserTokens(session, res, undefined, transaction);
        return accessToken;
      },
    );

    if (result.status === "missing_code") {
      return res.status(400).json(STATUS_CODE[400](req.t!("Authorization code is required")));
    }
    if (result.status === "missing_organization_id") {
      return res.status(400).json(STATUS_CODE[400](req.t!("organizationId is required")));
    }
    if (result.status === "missing_redirect_uri") {
      return res.status(400).json(STATUS_CODE[400](req.t!("redirectUri is required")));
    }
    if (result.status === "invalid_code_verifier") {
      return res
        .status(400)
        .json(STATUS_CODE[400](req.t!("A valid PKCE code verifier is required")));
    }
    if (result.status === "invalid_nonce") {
      return res.status(400).json(STATUS_CODE[400](req.t!("A valid sign-in nonce is required")));
    }
    if (result.status === "nonce_mismatch") {
      return res
        .status(401)
        .json(
          STATUS_CODE[401](
            req.t!("The Microsoft sign-in response does not match this sign-in attempt"),
          ),
        );
    }
    if (result.status === "token_acquisition_failed") {
      return res
        .status(401)
        .json(STATUS_CODE[401](req.t!("Failed to acquire token from Microsoft")));
    }
    if (result.status === "graph_fetch_failed") {
      return res
        .status(401)
        .json(STATUS_CODE[401](req.t!("Failed to fetch user profile from Microsoft Graph")));
    }
    if (result.status === "no_email") {
      return res
        .status(401)
        .json(STATUS_CODE[401](req.t!("Microsoft account did not return an email address")));
    }
    if (result.status === "membership_refused") {
      return res
        .status(403)
        .json(STATUS_CODE[403](req.t!("User does not belong to the selected organization")));
    }
    if (result.status === "super_admin_identity_mismatch") {
      return res
        .status(401)
        .json(
          STATUS_CODE[401](
            req.t!(
              "This account is not linked to this Microsoft identity. Sign in the way you did before.",
            ),
          ),
        );
    }

    logStructured(
      "successful",
      `Microsoft SSO login successful for ${result.email}`,
      "loginUserWithMicrosoft",
      "user.ctrl.ts",
    );
    return res
      .status(202)
      .json(
        STATUS_CODE[202]({ token: result.accessToken, isSuperAdmin: result.electedSuperAdmin }),
      );
  } catch (error) {
    logStructured(
      "error",
      "unexpected error during Microsoft SSO login",
      "loginUserWithMicrosoft",
      "user.ctrl.ts",
    );
    logger.error("❌ Error in loginUserWithMicrosoft:", error);
    return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
  }
}

async function loginUserWithOidc(req: Request, res: Response): Promise<any> {
  if (!isSSOFeatureEnabled()) {
    return res.status(404).json(STATUS_CODE[404](req.t!("SSO feature is not enabled")));
  }
  const { code, state, iss, organizationId, redirectUri, codeVerifier, nonce } = req.body as {
    code?: string;
    state?: unknown;
    iss?: unknown;
    organizationId?: number;
    redirectUri?: string;
    codeVerifier?: unknown;
    nonce?: unknown;
  };

  logStructured(
    "processing",
    "attempting OpenID Connect SSO login",
    "loginUserWithOidc",
    "user.ctrl.ts",
  );

  try {
    const result = await loginWithOidc(
      { code, state, iss, organizationId, redirectUri, codeVerifier, nonce },
      async (session, transaction) => {
        const { accessToken } = await generateUserTokens(session, res, undefined, transaction);
        return accessToken;
      },
    );

    const refusals: Record<
      Exclude<OidcLoginResult["status"], "logged_in">,
      [400 | 401 | 403 | 404, string]
    > = {
      missing_code: [400, "Authorization code is required"],
      missing_organization_id: [400, "organizationId is required"],
      missing_redirect_uri: [400, "redirectUri is required"],
      invalid_code_verifier: [400, "A valid PKCE code verifier is required"],
      invalid_nonce: [400, "A valid sign-in nonce is required"],
      invalid_state: [400, "A valid sign-in state is required"],
      not_configured: [404, "OpenID Connect sign-in is not set up for this organization"],
      token_acquisition_failed: [401, "Failed to acquire token from the identity provider"],
      token_validation_failed: [401, "The identity provider's ID token could not be validated"],
      no_email: [401, "The identity provider did not return an email address"],
      email_not_verified: [401, "The identity provider has not verified this email address"],
      account_not_linked: [
        401,
        "This account is not linked to this identity provider. Sign in the way you did before.",
      ],
      membership_refused: [403, "User does not belong to the selected organization"],
    };
    if (result.status !== "logged_in") {
      const [status, message] = refusals[result.status];
      return res.status(status).json(STATUS_CODE[status](req.t!(message)));
    }

    logStructured(
      "successful",
      `OpenID Connect SSO login successful for ${result.email}`,
      "loginUserWithOidc",
      "user.ctrl.ts",
    );
    return res
      .status(202)
      .json(
        STATUS_CODE[202]({ token: result.accessToken, isSuperAdmin: result.electedSuperAdmin }),
      );
  } catch (error) {
    logStructured(
      "error",
      "unexpected error during OpenID Connect SSO login",
      "loginUserWithOidc",
      "user.ctrl.ts",
    );
    logger.error("❌ Error in loginUserWithOidc:", error);
    return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
  }
}

/**
 * Generates a new access token using a valid refresh token
 *
 * Implements secure token refresh flow to obtain new access tokens without
 * requiring re-authentication. Validates refresh token from HTTP-only cookie
 * and issues new access token if valid.
 *
 * @async
 * @param {Request} req - Express request with refresh_token in cookies
 * @param {Response} res - Express response object
 * @returns {Promise<Response>} New access token or error status
 *
 * @security
 * - Refresh token retrieved from HTTP-only cookie
 * - Token signature verification using JWT secret
 * - Expiration validation before issuing new token
 * - Prevents token reuse after expiration
 * - Failed attempts logged for security monitoring
 *
 * @example
 * POST /api/users/refresh-token
 * Cookie: refresh_token=<refresh_token>
 *
 * Response 200:
 * {
 *   "code": 200,
 *   "data": {
 *     "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *   }
 * }
 */
async function refreshAccessToken(req: Request, res: Response): Promise<any> {
  logStructured("processing", "attempting token refresh", "refreshAccessToken", "user.ctrl.ts");
  logger.debug("🔁 Refresh token requested");

  try {
    const refreshToken = req.cookies.refresh_token;

    if (!refreshToken) {
      logStructured("error", "missing refresh token", "refreshAccessToken", "user.ctrl.ts");
      return res.status(400).json(STATUS_CODE[400](req.t!("Refresh token is required")));
    }

    const result = await rotateRefreshToken(refreshToken);

    if (result.status === "invalid_token") {
      logStructured("error", "invalid refresh token", "refreshAccessToken", "user.ctrl.ts");
      return res.status(401).json(STATUS_CODE[401](req.t!("Invalid refresh token")));
    }

    if (result.status === "token_expired") {
      logStructured("error", "refresh token expired", "refreshAccessToken", "user.ctrl.ts");
      return res.status(406).json(STATUS_CODE[406]({ message: req.t!("Token expired") }));
    }

    if (result.status === "unknown_token") {
      logStructured("error", "unknown refresh token", "refreshAccessToken", "user.ctrl.ts");
      return res.status(401).json(STATUS_CODE[401](req.t!("Invalid refresh token")));
    }

    if (result.status === "token_reuse") {
      // Reuse of an already-rotated token = theft signal. The family is
      // already revoked.
      logStructured(
        "error",
        `refresh token reuse detected for user ${result.userId}, revoking family`,
        "refreshAccessToken",
        "user.ctrl.ts",
      );
      return res.status(401).json(STATUS_CODE[401](req.t!("Invalid refresh token")));
    }

    if (result.status === "stored_token_expired") {
      logStructured("error", "stored refresh token expired", "refreshAccessToken", "user.ctrl.ts");
      return res.status(406).json(STATUS_CODE[406]({ message: req.t!("Token expired") }));
    }

    if (result.status === "session_revoked") {
      return res.status(401).json(STATUS_CODE[401](req.t!("Invalid refresh token")));
    }

    const { accessToken: newAccessToken } = await generateUserTokens(
      {
        id: result.userId,
        email: result.email,
        roleName: result.roleName,
        organizationId: result.organizationId,
      },
      res,
      result.familyId,
    );

    logStructured(
      "successful",
      `token refreshed for ${result.email}`,
      "refreshAccessToken",
      "user.ctrl.ts",
    );

    // The refresh cookie is shared by every tab. The organization tells a tab
    // that logged in elsewhere that this session now belongs to another org.
    return res.status(200).json(
      STATUS_CODE[200]({
        token: newAccessToken,
        // A legacy token with no organizationId claim answers null, not an
        // omitted key: the client compares this to its token's org with !==.
        organizationId: result.organizationId ?? null,
      }),
    );
  } catch (error) {
    logStructured(
      "error",
      "unexpected error during token refresh",
      "refreshAccessToken",
      "user.ctrl.ts",
    );
    logger.error("❌ Error in refreshAccessToken:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

async function resetPassword(req: Request, res: Response) {
  const { email, newPassword } = req.body;

  logStructured("processing", `resetting password for ${email}`, "resetPassword", "user.ctrl.ts");
  logger.debug(`🔁 Password reset requested for ${email}`);

  try {
    const result = await resetPasswordWithToken({
      email,
      newPassword,
      oneTimeToken: res.locals.oneTimeToken,
    });

    if (result.status === "token_already_used") {
      return res.status(401).json(
        STATUS_CODE[401]({
          message: req.t!("This password reset link has already been used or is invalid"),
        }),
      );
    }

    if (result.status === "user_not_found") {
      logStructured("error", `user not found: ${email}`, "resetPassword", "user.ctrl.ts");
      await logEvent(
        "Error",
        `Password reset failed — user not found: ${email}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(404).json(STATUS_CODE[404](req.t!("User not found")));
    }

    logStructured("successful", `password reset for ${email}`, "resetPassword", "user.ctrl.ts");
    await logEvent("Update", `Password reset for user: ${email}`, req.userId!, req.organizationId!);

    return res.status(202).json(STATUS_CODE[202](result.user.toSafeJSON()));
  } catch (error) {
    if (error instanceof ValidationException) {
      logStructured("error", `validation error: ${error.message}`, "resetPassword", "user.ctrl.ts");
      await logEvent(
        "Error",
        `Validation error during password reset: ${error.message}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(400).json(STATUS_CODE[400](translateError(req, error)));
    }

    if (error instanceof BusinessLogicException) {
      logStructured(
        "error",
        `business logic error: ${error.message}`,
        "resetPassword",
        "user.ctrl.ts",
      );
      await logEvent(
        "Error",
        `Business logic error during password reset: ${error.message}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }

    logStructured("error", `unexpected error for ${email}`, "resetPassword", "user.ctrl.ts");
    await logEvent(
      "Error",
      `Unexpected error during password reset for ${email}: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("❌ Error in resetPassword:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

async function updateUserById(req: Request, res: Response) {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  const { name, surname, email, roleId: roleIdRaw, last_login } = req.body;

  // The frontend may send the id as a string of digits. Anything else
  // (true, arrays, "0x2", " 2 ", "2e0", ...) becomes NaN and is refused as an
  // unknown role below; Number() alone would turn true into 1 (Admin).
  const roleId =
    roleIdRaw === undefined || roleIdRaw === null || roleIdRaw === ""
      ? undefined
      : typeof roleIdRaw === "number" || (typeof roleIdRaw === "string" && /^\d+$/.test(roleIdRaw))
        ? Number(roleIdRaw)
        : NaN;

  logStructured("processing", `updating user ID ${id}`, "updateUserById", "user.ctrl.ts");

  try {
    // Check permissions (if user context is available)
    const currentUserId = (req as any).user?.id;

    const result = await updateUserProfile({
      id,
      name,
      surname,
      email,
      roleId,
      lastLogin: last_login,
      actor: {
        userId: req.userId!,
        isPrivileged: req.role === "Admin",
        organizationId: req.organizationId!,
      },
    });

    if (result.status === "not_found") {
      logStructured("error", `user not found: ID ${id}`, "updateUserById", "user.ctrl.ts");
      return res.status(404).json(STATUS_CODE[404](req.t!("User not found")));
    }

    if (result.status === "forbidden_not_admin") {
      logStructured(
        "error",
        `non-admin user ${req.userId} attempted to update user ID ${id}`,
        "updateUserById",
        "user.ctrl.ts",
      );
      return res
        .status(403)
        .json(STATUS_CODE[403](req.t!("Forbidden: Only admins can update other users")));
    }

    if (result.status === "forbidden_identity") {
      logStructured(
        "error",
        `user ${req.userId} attempted to change the name or email of user ID ${id}`,
        "updateUserById",
        "user.ctrl.ts",
      );
      return res
        .status(403)
        .json(
          STATUS_CODE[403](req.t!("Forbidden: Only the user can change their own name or email")),
        );
    }

    if (result.status === "forbidden_role_change") {
      logStructured(
        "error",
        `user ${req.userId} attempted to change role of user ID ${id}`,
        "updateUserById",
        "user.ctrl.ts",
      );
      return res
        .status(403)
        .json(STATUS_CODE[403](req.t!("Forbidden: Only admins can change user roles")));
    }

    if (result.status === "unknown_role") {
      logStructured(
        "error",
        `unassignable role ID ${roleId} requested for user ID ${id}`,
        "updateUserById",
        "user.ctrl.ts",
      );
      return res.status(400).json(STATUS_CODE[400](req.t!("Unknown role")));
    }

    if (result.status === "last_admin") {
      logStructured(
        "error",
        `refused to change the role of the last Admin, user ID ${id}`,
        "updateUserById",
        "user.ctrl.ts",
      );
      return res
        .status(409)
        .json(STATUS_CODE[409](req.t!("The organization must keep at least one Admin")));
    }

    const updatedUser = result.user;

    logStructured("successful", `user updated: ID ${id}`, "updateUserById", "user.ctrl.ts");
    await logEvent(
      "Update",
      `User updated: ID ${id}, email: ${updatedUser.email}`,
      req.userId!,
      req.organizationId!,
    );

    // Convert to numbers explicitly for comparison
    const oldRoleIdNum = Number(result.oldRoleId);
    const newRoleIdNum = Number(roleId);

    if (newRoleIdNum === 1 && oldRoleIdNum === 3) {
      await notifyEditorToAdminRoleChange({
        targetUserId: id,
        organizationId: req.organizationId!,
        // Use currentUserId if available, otherwise use the user's own id
        actorId: currentUserId || id,
        logUserId: req.userId!,
        functionName: "updateUserById",
      });
    }

    return res.status(202).json(STATUS_CODE[202](updatedUser.toSafeJSON()));
  } catch (error) {
    // The role was deleted between the check above and the update.
    if (error instanceof ForeignKeyConstraintError) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Unknown role")));
    }

    if (error instanceof ValidationException) {
      logStructured(
        "error",
        `validation error: ${error.message}`,
        "updateUserById",
        "user.ctrl.ts",
      );
      await logEvent(
        "Error",
        `Validation error during update: ${error.message}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(400).json(STATUS_CODE[400](translateError(req, error)));
    }

    if (error instanceof BusinessLogicException) {
      logStructured(
        "error",
        `business logic error: ${error.message}`,
        "updateUserById",
        "user.ctrl.ts",
      );
      await logEvent(
        "Error",
        `Business logic error during update: ${error.message}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }

    logStructured("error", `unexpected error for user ID ${id}`, "updateUserById", "user.ctrl.ts");
    await logEvent(
      "Error",
      `Unexpected error during update for user ID ${id}: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("❌ Error in updateUserById:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

async function deleteUserById(req: Request, res: Response) {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  logStructured(
    "processing",
    `attempting to delete user ID ${id}`,
    "deleteUserById",
    "user.ctrl.ts",
  );
  logger.debug(`🗑️ Delete request for user ID ${id}`);

  try {
    const result = await removeUserFromOrganization({ id, organizationId: req.organizationId! });

    if (result.status === "not_found") {
      logStructured("error", `user not found: ID ${id}`, "deleteUserById", "user.ctrl.ts");
      return res.status(404).json(STATUS_CODE[404](req.t!("User not found")));
    }

    if (result.status === "demo_user") {
      logStructured(
        "error",
        `attempted to delete demo user ID ${id}`,
        "deleteUserById",
        "user.ctrl.ts",
      );
      await logEvent(
        "Error",
        `Blocked deletion of demo user ID ${id}`,
        req.userId!,
        req.organizationId!,
      );
      return res
        .status(403)
        .json(
          STATUS_CODE[403](
            req.t!(
              "Demo users cannot be deleted. Remove demo data from Management > Delete demo data",
            ),
          ),
        );
    }

    if (result.status === "last_admin") {
      logStructured(
        "error",
        `refused to delete the last Admin, user ID ${id}`,
        "deleteUserById",
        "user.ctrl.ts",
      );
      return res
        .status(409)
        .json(STATUS_CODE[409](req.t!("The organization must keep at least one Admin")));
    }

    const { removed, accountDeleted } = result;

    logStructured(
      "successful",
      `user removed from organization: ID ${id}${accountDeleted ? ", account deleted" : ""}`,
      "deleteUserById",
      "user.ctrl.ts",
    );
    await logEvent(
      "Delete",
      `User removed from organization: ID ${id}, email: ${result.userEmail}${accountDeleted ? " (account deleted)" : ""}`,
      req.userId!,
      req.organizationId!,
    );

    return res.status(202).json(STATUS_CODE[202](removed));
  } catch (error) {
    logStructured(
      "error",
      `unexpected error deleting user ID ${id}`,
      "deleteUserById",
      "user.ctrl.ts",
    );
    await logEvent(
      "Error",
      `Unexpected error during delete for user ID ${id}: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("❌ Error in deleteUserById:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Checks if any user exists in the database.
 *
 * @param {Request} req - Express request object.
 * @param {Response} res - Express response object.
 * @returns {Promise<Response>} A promise that resolves when the response is sent.
 */
async function checkUserExists(req: Request, res: Response): Promise<Response> {
  logStructured("processing", "checking if any user exists", "checkUserExists", "user.ctrl.ts");
  logger.debug("🔍 Checking for existing users");

  try {
    const userExists = await anyUserExists();

    logStructured(
      "successful",
      `user existence check: ${userExists}`,
      "checkUserExists",
      "user.ctrl.ts",
    );

    return res.status(200).json(userExists);
  } catch (error) {
    logStructured("error", "failed to check user existence", "checkUserExists", "user.ctrl.ts");
    logger.error("❌ Error in checkUserExists:", error);
    return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
  }
}

async function calculateProgress(req: Request, res: Response): Promise<Response> {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  logStructured(
    "processing",
    `calculating progress for user ID ${id}`,
    "calculateProgress",
    "user.ctrl.ts",
  );
  logger.debug(`📊 Starting progress calculation for user ID ${id}`);

  try {
    const progress = await calculateUserProgress(id, req.organizationId!);

    logStructured(
      "successful",
      `progress calculated for user ID ${id}`,
      "calculateProgress",
      "user.ctrl.ts",
    );

    return res.status(200).json({
      assessmentsMetadata: progress.assessmentsMetadata,
      controlsMetadata: progress.controlsMetadata,
      allTotalAssessments: progress.allTotalAssessments,
      allDoneAssessments: progress.allDoneAssessments,
      allTotalSubControls: progress.allTotalSubControls,
      allDoneSubControls: progress.allDoneSubControls,
    });
  } catch (error) {
    logStructured(
      "error",
      `failed to calculate progress for user ID ${id}`,
      "calculateProgress",
      "user.ctrl.ts",
    );
    logger.error("❌ Error in calculateProgress:", error);
    return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
  }
}

async function ChangePassword(req: Request, res: Response) {
  const { id, currentPassword, newPassword } = req.body;

  logStructured(
    "processing",
    `attempting password change for user ID ${id}`,
    "ChangePassword",
    "user.ctrl.ts",
  );
  logger.debug(`🔐 Password change requested for user ID ${id}`);

  try {
    const result = await changePasswordForUser({ id, currentPassword, newPassword });

    if (result.status === "user_not_found") {
      logStructured("error", `user not found: ID ${id}`, "ChangePassword", "user.ctrl.ts");
      await logEvent(
        "Error",
        `Password change failed — user not found: ID ${id}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(404).json(STATUS_CODE[404](req.t!("User not found")));
    }

    logStructured(
      "successful",
      `password changed for user ID ${id}`,
      "ChangePassword",
      "user.ctrl.ts",
    );
    await logEvent(
      "Update",
      `Password changed for user ID ${id}`,
      req.userId!,
      req.organizationId!,
    );

    return res.status(202).json({
      message: req.t!("Password updated successfully"),
      data: result.user.toSafeJSON(),
    });
  } catch (error) {
    if (error instanceof ValidationException) {
      logStructured(
        "error",
        `validation error: ${error.message}`,
        "ChangePassword",
        "user.ctrl.ts",
      );
      await logEvent(
        "Error",
        `Validation error during password change: ${error.message}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(400).json(STATUS_CODE[400](error.message));
    }

    if (error instanceof BusinessLogicException) {
      logStructured(
        "error",
        `business logic error: ${error.message}`,
        "ChangePassword",
        "user.ctrl.ts",
      );
      await logEvent(
        "Error",
        `Business logic error during password change: ${error.message}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(403).json(STATUS_CODE[403](error.message));
    }

    logStructured("error", `unexpected error for user ID ${id}`, "ChangePassword", "user.ctrl.ts");
    await logEvent(
      "Error",
      `Unexpected error during password change for user ID ${id}: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("❌ Error in ChangePassword:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

// New function to update user role
async function updateUserRole(req: Request, res: Response) {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { newRoleId: newRoleIdRaw } = req.body;

  // Normalize newRoleId from the request payload (frontend may send as string)
  const newRoleId = typeof newRoleIdRaw === "string" ? parseInt(newRoleIdRaw, 10) : newRoleIdRaw;

  const currentUserId = (req as any).user?.id;

  logStructured("processing", `updating role for user ID ${id}`, "updateUserRole", "user.ctrl.ts");
  logger.debug(`🔧 Role update requested for user ID ${id} by admin ID ${currentUserId}`);

  try {
    const result = await updateMemberRole({
      id,
      newRoleId,
      currentUserId,
      organizationId: req.organizationId!,
    });

    if (result.status === "super_admin_refused") {
      return res.status(403).json(STATUS_CODE[403](req.t!("Cannot assign SuperAdmin role")));
    }

    if (result.status === "target_not_found") {
      logStructured("error", `target user not found: ID ${id}`, "updateUserRole", "user.ctrl.ts");
      await logEvent(
        "Error",
        `Role update failed — target user not found: ID ${id}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(404).json(STATUS_CODE[404](req.t!("User not found")));
    }

    if (result.status === "actor_not_found") {
      logStructured(
        "error",
        `admin user not found: ID ${currentUserId}`,
        "updateUserRole",
        "user.ctrl.ts",
      );
      await logEvent(
        "Error",
        `Role update failed — admin user not found: ID ${currentUserId}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(404).json(STATUS_CODE[404](req.t!("Current user not found")));
    }

    const updatedUser = result.user;

    logStructured("successful", `role updated for user ID ${id}`, "updateUserRole", "user.ctrl.ts");
    await logEvent(
      "Update",
      `User role updated: ID ${id}, new role ID: ${newRoleId}, by admin ID: ${currentUserId}`,
      req.userId!,
      req.organizationId!,
    );

    // Send email notifications for role change from Editor (3) to Admin (1)
    if (result.oldRoleId === 3 && newRoleId === 1) {
      await notifyEditorToAdminRoleChange({
        targetUserId: parseInt(id),
        organizationId: req.organizationId!,
        actorId: currentUserId,
        logUserId: req.userId!,
        functionName: "updateUserRole",
      });
    }

    return res.status(202).json({
      message: req.t!("User role updated successfully"),
      data: updatedUser.toSafeJSON(),
    });
  } catch (error) {
    if (error instanceof ValidationException) {
      logStructured(
        "error",
        `validation error: ${error.message}`,
        "updateUserRole",
        "user.ctrl.ts",
      );
      await logEvent(
        "Error",
        `Validation error during role update: ${error.message}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(400).json(STATUS_CODE[400](error.message));
    }

    if (error instanceof BusinessLogicException) {
      logStructured(
        "error",
        `business logic error: ${error.message}`,
        "updateUserRole",
        "user.ctrl.ts",
      );
      await logEvent(
        "Error",
        `Business logic error during role update: ${error.message}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(403).json(STATUS_CODE[403](error.message));
    }

    logStructured("error", `unexpected error for user ID ${id}`, "updateUserRole", "user.ctrl.ts");
    await logEvent(
      "Error",
      `Unexpected error during role update for user ID ${id}: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("❌ Error in updateUserRole:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

async function uploadUserProfilePhoto(req: any, res: Response) {
  const userId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  const attachment = req.file;

  logStructured(
    "processing",
    `uploading profile photo for user ID ${userId}`,
    "uploadUserProfilePhoto",
    "user.ctrl.ts",
  );
  logger.debug(`📸 Uploading profile photo for user ID ${userId}`);

  try {
    const result = await uploadUserProfilePhotoForUser({
      userId,
      organizationId: req.organizationId!,
      actorUserId: req.userId!,
      attachment,
    });

    if (result.status === "not_found") {
      logStructured(
        "error",
        `access denied to user ID ${userId}`,
        "uploadUserProfilePhoto",
        "user.ctrl.ts",
      );
      return res.status(404).json(STATUS_CODE[404](req.t!("User not found")));
    }

    if (result.status === "no_file") {
      logStructured(
        "error",
        `no file provided for user ID ${userId}`,
        "uploadUserProfilePhoto",
        "user.ctrl.ts",
      );
      return res.status(400).json(
        STATUS_CODE[400]({
          message: req.t!("No file provided"),
        }),
      );
    }

    if (result.status === "file_upload_failed") {
      logStructured(
        "error",
        `file upload failed for user ID ${userId}`,
        "uploadUserProfilePhoto",
        "user.ctrl.ts",
      );
      return res.status(400).json(
        STATUS_CODE[400]({
          message: req.t!("File upload failed"),
        }),
      );
    }

    if (result.status === "persist_failed") {
      logStructured(
        "error",
        `failed to upload profile photo for user ID ${userId}`,
        "uploadUserProfilePhoto",
        "user.ctrl.ts",
      );
      await logEvent(
        "Error",
        `Failed to upload profile photo for user ID ${userId}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(500).json(
        STATUS_CODE[500]({
          message: req.t!("Failed to upload profile photo"),
        }),
      );
    }

    logStructured(
      "successful",
      `Profile photo uploaded for user ID ${userId}`,
      "uploadUserProfilePhoto",
      "user.ctrl.ts",
    );
    await logEvent(
      "Create",
      `Profile photo uploaded for user ID ${userId}`,
      req.userId!,
      req.organizationId!,
    );
    return res.status(200).json(
      STATUS_CODE[200]({
        message: req.t!("Profile photo uploaded successfully"),
        ...result.upload,
      }),
    );
  } catch (error) {
    logStructured(
      "error",
      `unexpected error uploading profile photo for user ID ${userId}`,
      "uploadUserProfilePhoto",
      "user.ctrl.ts",
    );
    await logEvent(
      "Error",
      `Unexpected error uploading profile photo for user ID ${userId}: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("❌ Error in uploadUserProfilePhoto:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

async function getUserProfilePhoto(req: Request, res: Response) {
  const userId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  logStructured(
    "processing",
    `fetching profile photo for user ID ${userId}`,
    "getUserProfilePhoto",
    "user.ctrl.ts",
  );
  logger.debug(`📸 Fetching profile photo for user ID ${userId}`);

  try {
    const result = await getUserProfilePhotoForUser({
      userId,
      organizationId: req.organizationId!,
    });

    if (result.status === "not_found") {
      logStructured(
        "error",
        `access denied to user ID ${userId}`,
        "getUserProfilePhoto",
        "user.ctrl.ts",
      );
      return res.status(404).json(STATUS_CODE[404](req.t!("User not found")));
    }

    if (result.status === "no_photo") {
      logStructured(
        "successful",
        `no profile photo for user ID ${userId}`,
        "getUserProfilePhoto",
        "user.ctrl.ts",
      );
      return res.status(200).json(
        STATUS_CODE[200]({
          message: req.t!("No profile photo"),
          photo: null,
        }),
      );
    }

    logStructured(
      "successful",
      `profile photo retrieved for user ID ${userId}`,
      "getUserProfilePhoto",
      "user.ctrl.ts",
    );
    return res.status(200).json(
      STATUS_CODE[200]({
        message: req.t!("Profile photo retrieved successfully"),
        photo: result.photo,
      }),
    );
  } catch (error) {
    logStructured(
      "error",
      `failed to retrieve profile photo for user ID ${userId}`,
      "getUserProfilePhoto",
      "user.ctrl.ts",
    );
    logger.error("❌ Error in getUserProfilePhoto:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

async function deleteUserProfilePhoto(req: Request, res: Response) {
  const userId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  logStructured(
    "processing",
    `deleting profile photo for user ID ${userId}`,
    "deleteUserProfilePhoto",
    "user.ctrl.ts",
  );
  logger.debug(`🗑️ Deleting profile photo for user ID ${userId}`);

  try {
    const result = await deleteUserProfilePhotoForUser({
      userId,
      organizationId: req.organizationId!,
    });

    if (result.status === "not_found") {
      logStructured(
        "error",
        `access denied to user ID ${userId}`,
        "deleteUserProfilePhoto",
        "user.ctrl.ts",
      );
      return res.status(404).json(STATUS_CODE[404](req.t!("User not found")));
    }

    if (result.status === "deleted") {
      logStructured(
        "successful",
        `profile photo deleted for user ID ${userId}`,
        "deleteUserProfilePhoto",
        "user.ctrl.ts",
      );
      await logEvent(
        "Delete",
        `Profile photo deleted for user ID ${userId}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(200).json(
        STATUS_CODE[200]({
          message: req.t!("Profile photo deleted successfully"),
        }),
      );
    }

    logStructured(
      "error",
      `failed to delete profile photo for user ID ${userId}`,
      "deleteUserProfilePhoto",
      "user.ctrl.ts",
    );
    await logEvent(
      "Error",
      `Failed to delete profile photo for user ID ${userId}`,
      req.userId!,
      req.organizationId!,
    );
    return res.status(500).json(
      STATUS_CODE[500]({
        message: req.t!("Failed to delete profile photo"),
      }),
    );
  } catch (error) {
    logStructured(
      "error",
      `unexpected error deleting profile photo for user ID ${userId}`,
      "deleteUserProfilePhoto",
      "user.ctrl.ts",
    );
    await logEvent(
      "Error",
      `Unexpected error deleting profile photo for user ID ${userId}: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("❌ Error in deleteUserProfilePhoto:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Logs out the current session.
 *
 * Revokes the presented refresh token server-side and clears the cookie.
 * No JWT authentication is required (the access token may already be
 * expired); the endpoint only ever revokes the token presented in the
 * cookie, so it cannot be abused to log out other users.
 */
async function logoutUser(req: Request, res: Response): Promise<any> {
  logStructured("processing", "logout requested", "logoutUser", "user.ctrl.ts");

  try {
    await revokePresentedRefreshToken(req.cookies.refresh_token);

    const { secure, sameSite } = sessionCookieSecurity(res);
    res.clearCookie(ACCESS_COOKIE_NAME, {
      httpOnly: true,
      path: "/",
      secure,
      sameSite,
    });
    res.clearCookie("refresh_token", {
      httpOnly: true,
      path: "/api/users",
      secure,
      sameSite,
    });
    res.clearCookie(CSRF_COOKIE_NAME, {
      httpOnly: false,
      path: "/",
      secure,
      sameSite,
    });

    logStructured("successful", "logout completed", "logoutUser", "user.ctrl.ts");
    return res.status(200).json(STATUS_CODE[200]({ message: req.t!("Logged out") }));
  } catch (error) {
    logStructured("error", "unexpected error during logout", "logoutUser", "user.ctrl.ts");
    logger.error("❌ Error in logoutUser:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Returns the authenticated browser session's claims (from `GET /api/v1/auth/session`).
 * The SPA calls this on load because the access token lives in an httpOnly
 * cookie that JavaScript cannot read.
 */
async function getAuthSession(req: Request, res: Response): Promise<Response> {
  const orgFlags =
    req.userId && req.organizationId
      ? await getOrganizationLoginFlags(req.userId, req.organizationId)
      : null;
  return res.status(200).json(
    STATUS_CODE[200]({
      id: req.userId,
      roleName: req.role,
      organizationId: req.organizationId ?? null,
      tenantId: req.tenantHash ?? null,
      isSuperAdmin: req.isSuperAdmin === true,
      onboardingStatus: orgFlags?.onboardingStatus ?? "completed",
      isOrgCreator: orgFlags?.isOrgCreator ?? false,
      // The page cannot read the csrfToken cookie when the API is on another
      // hostname. Other sites cannot read this response (CORS allowlist).
      csrfToken: req.cookies?.csrfToken ?? null,
    }),
  );
}

export {
  getAuthSession,
  getAllUsers,
  getUserByEmail,
  getUserById,
  getPreferencesForCurrentUser,
  patchPreferencesForCurrentUser,
  createNewUserWrapper,
  createNewUser,
  acceptInvitationAsExistingUser,
  loginUser,
  selectLoginOrganization,
  verifyLoginMfa,
  startMfaSetup,
  confirmMfaSetup,
  loginUserWithMicrosoft,
  loginUserWithOidc,
  resetPassword,
  updateUserById,
  deleteUserById,
  checkUserExists,
  calculateProgress,
  ChangePassword,
  refreshAccessToken,
  logoutUser,
  updateUserRole,
  uploadUserProfilePhoto,
  getUserProfilePhoto,
  deleteUserProfilePhoto,
};
