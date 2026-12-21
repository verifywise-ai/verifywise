/**
 * @fileoverview JWT Authentication Middleware
 *
 * Provides comprehensive JWT token validation and user authentication for protected routes.
 * Implements multi-layered security checks including token verification, expiration validation,
 * role validation, and multi-tenant organization isolation.
 *
 * Security Layers:
 * 1. Token presence validation
 * 2. JWT signature verification
 * 3. Token expiration check
 * 4. Payload structure validation
 * 5. Organization membership verification
 * 6. Role consistency validation
 *
 * Multi-Tenancy:
 * Uses shared-schema multi-tenancy with organization_id for tenant isolation.
 * All tenant data is in the public schema with organization_id column.
 *
 * Features:
 * - Bearer token extraction from Authorization header
 * - Comprehensive token payload validation
 * - Multi-tenant organization isolation via organizationId
 * - Role-based access control integration
 * - AsyncLocalStorage context propagation
 * - Detailed error responses for debugging
 *
 * @module middleware/auth
 */

import { NextFunction, Request, Response } from "express";
import { getTokenPayload } from "../utils/jwt.utils";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { getUserByIdQuery } from "../utils/user.utils";
import { asyncLocalStorage, readClientDateHeader } from "../utils/context/context";
import { getTenantHash } from "../tools/getTenantHash";
import { getRoleNameById } from "../utils/roleMap";
import {
  getActiveApiTokenByHashQuery,
  hashApiToken,
  touchApiTokenLastUsedQuery,
} from "../utils/tokens.utils";
import { rlsEnforcement } from "./rls.middleware";
import { isUserSuperAdmin } from "../utils/superAdmin.utils";
import { ACCESS_COOKIE_NAME } from "../utils/auth.utils";
import { activeGrantForAccessToken } from "../mcp/oauth";
import { touchGrantLastUsedQuery } from "../utils/mcpOAuth.utils";

interface AuthenticateOptions {
  /**
   * Also accept MCP access tokens (`type: "mcp_access"`, issued by the OAuth
   * flow in mcp/oauth.ts). Only the /api/mcp router sets this, so those tokens
   * reach nothing else.
   */
  acceptMcpAccessTokens: boolean;
}

/**
 * Express middleware for JWT authentication and authorization
 *
 * Validates JWT tokens and enforces multi-tenant organization isolation.
 * Attaches user information to request object for downstream route handlers.
 *
 * @async
 * @param {Request} req - Express request object
 * @param {Response} res - Express response object
 * @param {NextFunction} next - Express next middleware function
 * @returns {Promise<void|Response>} Continues to next middleware or returns error response
 *
 * @security
 * - Validates JWT signature using secret key
 * - Checks token expiration timestamp
 * - Verifies user belongs to claimed organization
 * - Validates role hasn't changed since token issuance
 * - Prevents token reuse across organizations
 *
 * @validation_flow
 * 1. Extract Bearer token from Authorization header
 * 2. Verify JWT signature and decode payload
 * 3. Check token expiration
 * 4. Validate payload structure (id, roleName, organizationId)
 * 5. Verify organization membership in database
 * 6. Validate role consistency with current user role
 * 7. Attach user context to request
 * 8. Initialize AsyncLocalStorage for request tracing
 *
 * @example
 * // Protect a route with authentication
 * app.get('/api/protected', authenticateJWT, (req, res) => {
 *   console.log(`User ${req.userId} from org ${req.organizationId}`);
 *   // req.userId, req.role, req.organizationId, req.tenantHash available
 * });
 *
 * @example
 * // Make authenticated request
 * fetch('/api/protected', {
 *   headers: {
 *     'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...'
 *   }
 * });
 */
async function authenticate(
  { acceptMcpAccessTokens }: AuthenticateOptions,
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void | Response> {
  // Test bypass: integration tests may inject mock auth context via
  // createTestApp({ bypassAuth: true }). Only active in test environment.
  // It ends in rlsEnforcement like a real sign-in, so the RLS-enforced test
  // run scopes these requests too (a pass-through while the flag is off).
  if (process.env.NODE_ENV === "test" && req.testBypassAuth === true) {
    return asyncLocalStorage.run(
      {
        userId: req.userId ?? 1,
        organizationId: req.organizationId ?? 1,
        clientDate: readClientDateHeader(req.headers),
      },
      () => {
        rlsEnforcement(req, res, next);
      },
    );
  }

  // Prefer an explicit Bearer header (API clients, API tokens, MCP); fall
  // back to the httpOnly access_token cookie set for browser sessions.
  const bearerToken = req.headers.authorization?.split(" ")[1];
  const cookieToken =
    typeof req.cookies?.[ACCESS_COOKIE_NAME] === "string" &&
    req.cookies[ACCESS_COOKIE_NAME].length > 0
      ? req.cookies[ACCESS_COOKIE_NAME]
      : undefined;
  const token = bearerToken || cookieToken;

  if (!token) {
    return res.status(400).json(
      STATUS_CODE[400]({
        message: req.t!("Token not found"),
      }),
    );
  }

  try {
    // Verify JWT signature and decode payload
    const decoded = getTokenPayload(token);

    if (!decoded)
      return res.status(401).json(
        STATUS_CODE[401]({
          message: req.t!("Unauthorized **"),
        }),
      );

    const isMcpAccessToken = acceptMcpAccessTokens && decoded.type === "mcp_access";

    // Check token expiration. An expired MCP access token is a 401, which is
    // what tells an OAuth client to use its refresh token.
    if (decoded.expire < Date.now()) {
      if (isMcpAccessToken) {
        return res.status(401).json(STATUS_CODE[401]({ message: req.t!("Token expired") }));
      }
      return res.status(406).json(STATUS_CODE[406]({ message: req.t!("Token expired") }));
    }

    // Validate payload structure
    if (
      !decoded.id ||
      typeof decoded.id !== "number" ||
      decoded.id <= 0 ||
      !decoded.roleName ||
      typeof decoded.roleName !== "string"
    ) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid token")));
    }

    // Ambient cookie auth is only for browser session JWTs. API tokens and
    // MCP access tokens must always be presented explicitly in a header.
    if (!bearerToken && cookieToken && decoded.type !== undefined) {
      return res.status(401).json(STATUS_CODE[401]({ message: req.t!("Unauthorized **") }));
    }

    // Session JWTs have no `type` claim. Any other typed token signed with
    // the same secret (the organization-selection token issued between
    // password check and org choice) is not an access token.
    if (decoded.type !== undefined && decoded.type !== "api_token" && !isMcpAccessToken) {
      return res.status(401).json(STATUS_CODE[401]({ message: req.t!("Unauthorized **") }));
    }

    // MCP access tokens are revocable through their grant, the connection the
    // user allowed, and are valid only for this deployment's MCP server.
    let mcpGrantId: number | null = null;
    if (isMcpAccessToken) {
      const grant = await activeGrantForAccessToken(decoded);
      if (!grant) {
        return res.status(401).json(
          STATUS_CODE[401]({
            message: req.t!("API token is invalid or has been revoked"),
          }),
        );
      }
      mcpGrantId = grant.id;
    }

    // API tokens carry a `type: "api_token"` claim and must additionally exist
    // as an active row in the api_tokens table. This is what makes them
    // revocable: a correctly-signed, unexpired JWT is still rejected once its
    // row is revoked or deleted. Session JWTs have no `type` claim and skip
    // this database round-trip entirely.
    let apiTokenRowId: number | null = null;
    if (decoded.type === "api_token") {
      const tokenHash = await hashApiToken(token);
      const tokenRow = await getActiveApiTokenByHashQuery(decoded.organizationId, tokenHash);
      if (!tokenRow) {
        return res.status(401).json(
          STATUS_CODE[401]({
            message: req.t!("API token is invalid or has been revoked"),
          }),
        );
      }
      apiTokenRowId = tokenRow.id;
    }

    // A token without an organization is a pure SuperAdmin's (no
    // memberships). Everyone else's token names the organization chosen at
    // login, and is valid only while they are still a member of it.
    const isPureSuperAdminToken =
      decoded.organizationId === null || decoded.organizationId === undefined;
    const user = isPureSuperAdminToken
      ? await getUserByIdQuery(decoded.id)
      : await getUserByIdQuery(decoded.id, null, decoded.organizationId);
    if (!user) {
      // A correctly-signed, unexpired token can still reference a user that no
      // longer exists (deleted account, or a token minted against a different
      // database): 401. An existing user removed from the organization: 403.
      if (!isPureSuperAdminToken && (await getUserByIdQuery(decoded.id))) {
        return res
          .status(403)
          .json(STATUS_CODE[403](req.t!("User does not belong to this organization")));
      }
      return res.status(401).json(
        STATUS_CODE[401]({
          message: req.t!("Unauthorized **"),
        }),
      );
    }

    if (isPureSuperAdminToken) {
      // Superadmin is the super_admins row, never the missing organization.
      if (!(await isUserSuperAdmin(decoded.id))) {
        return res.status(403).json(STATUS_CODE[403](req.t!("Not allowed to access")));
      }
      req.userId = decoded.id;
      req.role = decoded.roleName;
      req.isSuperAdmin = true;
    } else {
      // Validate the role in this organization hasn't changed since the token
      // was issued. The expected role name is sourced live from the roles
      // table (cached, TTL 60s, invalidated on role CRUD) so adding/renaming a
      // role doesn't need a code change.
      const expectedRoleName = await getRoleNameById(user.role_id!);
      if (decoded.roleName !== expectedRoleName) {
        return res.status(403).json(STATUS_CODE[403](req.t!("Not allowed to access")));
      }

      req.userId = decoded.id;
      req.role = decoded.roleName;
      req.organizationId = decoded.organizationId;
      // tenantHash is the cache-key seed derived from organizationId.
      req.tenantHash = getTenantHash(decoded.organizationId);
      // Elected SuperAdmin overlay: checked per request so grants/revokes
      // take effect without a token refresh.
      req.isSuperAdmin = await isUserSuperAdmin(decoded.id);
    }
    req.authMethod = apiTokenRowId !== null ? "api_token" : "session";
    // For the MCP call log (mcp/callLog.ts): which connection or token it was.
    if (mcpGrantId !== null) req.mcpGrantId = mcpGrantId;
    if (apiTokenRowId !== null) req.apiTokenId = apiTokenRowId;

    // Record API token usage on the fully-authenticated path. Best-effort:
    // a failure to update last_used_at must not block an otherwise valid
    // request.
    if (apiTokenRowId !== null) {
      try {
        await touchApiTokenLastUsedQuery(apiTokenRowId, decoded.organizationId);
      } catch {
        // swallow — usage tracking is non-critical
      }
    }
    if (mcpGrantId !== null) {
      try {
        await touchGrantLastUsedQuery(mcpGrantId);
      } catch {
        // swallow — usage tracking is non-critical
      }
    }

    // Initialize AsyncLocalStorage context for request tracing
    asyncLocalStorage.run(
      {
        userId: decoded.id,
        organizationId: req.organizationId ?? 0,
        // The browser's local date, for days recorded for this user.
        clientDate: readClientDateHeader(req.headers),
      },
      () => {
        // RLS Phase 2 (flag-gated, OFF by default): when
        // RLS_ENFORCEMENT_ENABLED=true, establishes the per-request
        // transaction + SET LOCAL app.current_org before the request
        // reaches any route handler. Pass-through otherwise.
        rlsEnforcement(req, res, next);
      },
    );
  } catch (error) {
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

const authenticateJWT = (req: Request, res: Response, next: NextFunction) =>
  authenticate({ acceptMcpAccessTokens: false }, req, res, next);

/** authenticateJWT for /api/mcp: also accepts the access tokens of the MCP OAuth flow. */
export const authenticateJWTForMcp = (req: Request, res: Response, next: NextFunction) =>
  authenticate({ acceptMcpAccessTokens: true }, req, res, next);

export default authenticateJWT;
