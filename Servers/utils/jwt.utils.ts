/**
 * @fileoverview JWT Token Management Utilities
 *
 * Provides functions for generating and validating JSON Web Tokens (JWT) used for
 * user authentication and session management. Implements both access and refresh
 * token patterns for enhanced security.
 *
 * Token Types:
 * - Access Token: Short-lived (1 hour) for API authentication
 * - Refresh Token: Long-lived (30 days) for obtaining new access tokens
 *
 * Security Features:
 * - Separate secrets for access and refresh tokens
 * - Token expiration validation
 * - Signature verification using HMAC-SHA256
 * - Automatic expiration timestamp injection
 *
 * @module utils/jwt
 */

import Jwt from "jsonwebtoken";
import { logStructuredError } from "./logger/fileLogger";

/**
 * Verifies and decodes an access token
 *
 * Validates the access token signature using JWT_SECRET.
 * Returns null if verification fails (invalid signature, malformed).
 * Note: Expiration must be checked separately using the returned expire timestamp.
 *
 * @param {string} token - JWT access token to verify
 * @returns {Object|null} Decoded token payload or null if invalid
 * @returns {number} returns.id - User ID
 * @returns {string} returns.email - User email
 * @returns {number} returns.expire - Expiration timestamp (must be checked by caller)
 *
 * @security
 * - Uses JWT_SECRET environment variable
 * - Verifies HMAC-SHA256 signature
 * - Caller must validate expire timestamp against Date.now()
 *
 * @example
 * const payload = getTokenPayload(accessToken);
 * if (payload && payload.expire > Date.now()) {
 *   console.log(`User ID: ${payload.id}`);
 * } else {
 *   console.error('Invalid or expired token');
 * }
 */
const getTokenPayload = (token: any): any => {
  try {
    // ignoreExpiration: expiry is enforced via the custom `expire` claim
    // below (preserves the established 406/401 semantics). The standard
    // `exp` claim is still present so any standard JWT library also
    // rejects expired tokens.
    return Jwt.verify(token, process.env.JWT_SECRET as string, {
      // Pin the algorithm so a token signed with a different alg (e.g.
      // alg-confusion / "none" downgrade attempts) is rejected outright.
      algorithms: ["HS256"],
      ignoreExpiration: true,
    }) as {
      id: number;
      email: string;
      expire: number;
    };
  } catch (error) {
    return null;
  }
};

/**
 * Verifies and decodes a refresh token
 *
 * Validates the refresh token signature using REFRESH_TOKEN_SECRET.
 * Returns null if verification fails (invalid signature, malformed).
 * Note: Expiration must be checked separately using the returned expire timestamp.
 *
 * @param {string} token - JWT refresh token to verify
 * @returns {Object|null} Decoded token payload or null if invalid
 * @returns {number} returns.id - User ID
 * @returns {string} returns.email - User email
 * @returns {number} returns.expire - Expiration timestamp (must be checked by caller)
 *
 * @security
 * - Uses REFRESH_TOKEN_SECRET environment variable
 * - Verifies HMAC-SHA256 signature
 * - Caller must validate expire timestamp against Date.now()
 * - Should only be used for refresh token operations
 *
 * @example
 * const payload = getRefreshTokenPayload(refreshToken);
 * if (payload && payload.expire > Date.now()) {
 *   // Generate new access token
 * } else {
 *   // Require re-authentication
 * }
 */
const getRefreshTokenPayload = (token: any): any => {
  try {
    return Jwt.verify(token, process.env.REFRESH_TOKEN_SECRET as string, {
      algorithms: ["HS256"],
      ignoreExpiration: true,
    }) as {
      id: number;
      email: string;
      expire: number;
    };
  } catch (error) {
    return null;
  }
};

// Token expiration constants
const ONE_HOUR_MS = 1 * 3600 * 1000;
const ORGANIZATION_SELECTION_LIFETIME_MS = 5 * 60 * 1000;
const MCP_AUTHORIZATION_REQUEST_LIFETIME_MS = 10 * 60 * 1000;
const MFA_CHALLENGE_LIFETIME_MS = 5 * 60 * 1000;
const MFA_SETUP_LIFETIME_MS = 10 * 60 * 1000;
const THIRTY_DAYS_MS = 1 * 3600 * 1000 * 24 * 30;
/**
 * How long an invitation link (and its stored expires_at) stays valid. Its own
 * value, not THIRTY_DAYS_MS: that also sets refresh and API token lifetimes.
 */
const INVITATION_LIFETIME_MS = 30 * 24 * 3600 * 1000;

/**
 * Internal helper: signs a JWT that expires at an absolute time (ms since
 * epoch). The custom `expire` claim and the standard `exp` claim both come
 * from that one value.
 */
const signTokenUntil = (
  payload: object,
  expireAtMs: number,
  secret: string,
): string | undefined => {
  try {
    return Jwt.sign(
      {
        ...payload,
        expire: expireAtMs,
        // Standard exp claim: any spec-compliant verifier now rejects expired
        // tokens even if it only checks the signature (defense in depth on
        // top of the custom `expire` checks in our middleware).
        exp: Math.floor(expireAtMs / 1000),
      },
      secret,
    );
  } catch (error) {
    logStructuredError("Failed to sign token", error, "signTokenUntil", "jwt.utils.ts");
    return undefined;
  }
};

/**
 * Internal helper to generate JWT tokens with configurable expiration and secret
 */
const signToken = (payload: object, expiresInMs: number, secret: string): string | undefined =>
  signTokenUntil(payload, Date.now() + expiresInMs, secret);

/**
 * Generates a short-lived JWT access token (1 hour)
 */
const generateToken = (payload: object) => {
  return signToken(payload, ONE_HOUR_MS, process.env.JWT_SECRET as string);
};

/**
 * Generates a JWT token that lives `expiresInMs`. Used for password-reset
 * links (one hour). Invitations use generateInviteTokenUntil, so the link
 * expires at its stored invitations.expires_at.
 */
const generateInviteToken = (payload: object, expiresInMs: number) => {
  return signToken(payload, expiresInMs, process.env.JWT_SECRET as string);
};

/**
 * An invitation token that expires exactly at `expiresAt`, so the link and the
 * stored invitations.expires_at are one instant.
 */
const generateInviteTokenUntil = (payload: object, expiresAt: Date) => {
  return signTokenUntil(payload, expiresAt.getTime(), process.env.JWT_SECRET as string);
};

/**
 * Generates a long-lived JWT refresh token (30 days)
 * Signed with REFRESH_TOKEN_SECRET for added security
 */
const generateRefreshToken = (payload: object) => {
  return signToken(payload, THIRTY_DAYS_MS, process.env.REFRESH_TOKEN_SECRET as string);
};

/**
 * Generates a JWT API token with configurable expiration
 * For programmatic API access by integrations and scripts.
 *
 * The token carries a `type: "api_token"` claim. The auth middleware uses this
 * claim to branch into a database-backed check against the api_tokens table, so
 * that API tokens can be revoked independently of their JWT expiry. Session
 * tokens have no `type` claim and skip that lookup.
 *
 * @param payload - Token payload (user info, organization, role, etc.)
 * @param expiresInDays - Optional expiration in days (default: 30 days)
 */
const generateApiToken = (payload: object, expiresInDays?: number) => {
  const expiresInMs = expiresInDays ? expiresInDays * 24 * 60 * 60 * 1000 : THIRTY_DAYS_MS;
  return signToken(
    { ...payload, type: "api_token" },
    expiresInMs,
    process.env.JWT_SECRET as string,
  );
};

/**
 * Generates the short-lived token a user with several organizations holds
 * between the password check and choosing an organization.
 *
 * It carries a `type: "organization_selection"` claim. The auth middleware
 * rejects every typed token other than an API token, so this one can only be
 * exchanged at the organization-selection endpoint, never used for access.
 */
const generateOrganizationSelectionToken = (payload: { id: number; email: string }) => {
  return signToken(
    { ...payload, type: "organization_selection" },
    ORGANIZATION_SELECTION_LIFETIME_MS,
    process.env.JWT_SECRET as string,
  );
};

/**
 * Generates the short-lived token that carries a user between password
 * verification and the TOTP / recovery-code step (`mfa_challenge`), or forced
 * enrollment when an Admin's MFA grace period has expired (`mfa_setup`).
 * `authenticateJWT` rejects both types, so neither can call protected APIs.
 */
const generateMfaToken = (
  payload: { id: number; email: string },
  type: "mfa_challenge" | "mfa_setup",
) => {
  return signToken(
    { ...payload, type },
    type === "mfa_challenge" ? MFA_CHALLENGE_LIFETIME_MS : MFA_SETUP_LIFETIME_MS,
    process.env.JWT_SECRET as string,
  );
};

/** How long a vendor portal session lasts. There is no refresh: the contact asks for a new code. */
export const VENDOR_PORTAL_SESSION_LIFETIME_MS = 2 * ONE_HOUR_MS;

/**
 * Generates the session token of a vendor contact in the vendor portal
 * (services/vendorAssessments/portalAccess.service.ts).
 *
 * It names one assessment and carries no user id or role, so `authenticateJWT`
 * refuses it; only `authenticateVendorPortal` accepts `type: "vendor_portal"`.
 * `invitation` ties it to the invitation link it was issued under, so a resent
 * or revoked link ends the session.
 */
const generateVendorPortalToken = (payload: {
  assessmentId: number;
  organizationId: number;
  contactRef: string;
  invitation: string;
}) => {
  return signToken(
    { ...payload, type: "vendor_portal" },
    VENDOR_PORTAL_SESSION_LIFETIME_MS,
    process.env.JWT_SECRET as string,
  );
};

/**
 * Generates the one-hour access token an MCP client gets through the OAuth
 * flow (mcp/oauth.ts).
 *
 * It carries a `type: "mcp_access"` claim, the grant it was issued under and
 * the MCP server it is for (`aud`). The auth middleware accepts this type only
 * where it is told to, on /api/mcp, so the token reaches nothing else.
 */
const generateMcpAccessToken = (payload: {
  id: number;
  email: string;
  roleName: string;
  organizationId: number | null;
  grantId: number;
  aud: string;
}) => {
  return signToken(
    { ...payload, type: "mcp_access" },
    ONE_HOUR_MS,
    process.env.JWT_SECRET as string,
  );
};

/**
 * Generates the token that carries an OAuth authorization request from the
 * authorize endpoint to the consent page and back. Its `type` claim keeps the
 * auth middleware from ever accepting it for access.
 */
const generateMcpAuthorizationRequestToken = (payload: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  resource: string;
}) => {
  return signToken(
    { ...payload, type: "mcp_authorization_request" },
    MCP_AUTHORIZATION_REQUEST_LIFETIME_MS,
    process.env.JWT_SECRET as string,
  );
};

export {
  getTokenPayload,
  generateVendorPortalToken,
  generateMcpAccessToken,
  generateMcpAuthorizationRequestToken,
  generateOrganizationSelectionToken,
  generateMfaToken,
  generateToken,
  generateInviteToken,
  generateInviteTokenUntil,
  getRefreshTokenPayload,
  generateRefreshToken,
  generateApiToken,
  INVITATION_LIFETIME_MS,
  ONE_HOUR_MS,
  THIRTY_DAYS_MS,
};
