import crypto from "crypto";
import { Response } from "express";
import { Transaction } from "sequelize";
import { generateToken, generateRefreshToken, THIRTY_DAYS_MS } from "./jwt.utils";
import { storeRefreshToken } from "./refreshToken.utils";
import { generateCsrfToken } from "../middleware/csrf.middleware";
import { sessionCookieSecurity } from "./sessionCookie.utils";
import { getTenantHash } from "../tools/getTenantHash";

export const ACCESS_COOKIE_NAME = "access_token";

export interface UserTokenData {
  id: number;
  email: string;
  roleName: string;
  organizationId: number | null;
}

export interface AuthTokenResult {
  accessToken: string;
  refreshToken: string;
  /** Rotation family the refresh token belongs to. */
  familyId: string;
}

/**
 * Generates access and refresh tokens, persists the refresh token hash,
 * and sets the refresh token cookie.
 *
 * Token payload includes organizationId for tenant isolation, and tenantId,
 * the organization's public trust center hash.
 * With shared-schema multi-tenancy, we use organization_id directly
 * in database queries instead of tenant hash schemas.
 *
 * Pass `familyId` when rotating an existing session so reuse detection
 * can revoke the whole family on theft; omit it to start a new family
 * (fresh login).
 *
 * @param userData - User data for token generation
 * @param res - Express response object for setting cookies
 * @param familyId - Optional existing rotation family id
 * @param transaction - Optional open transaction to store the refresh token in,
 *   needed when the user row was created in it and is not committed yet
 * @returns Object containing both tokens and the family id
 */
export async function generateUserTokens(
  userData: UserTokenData,
  res: Response,
  familyId?: string,
  transaction?: Transaction,
): Promise<AuthTokenResult> {
  const tokenPayload = {
    id: userData.id,
    email: userData.email,
    roleName: userData.roleName,
    organizationId: userData.organizationId,
    // The organization's public trust center hash: the client builds the
    // trust center preview URL and loads the company logo with it.
    tenantId: userData.organizationId ? getTenantHash(userData.organizationId) : null,
  };

  const accessToken = generateToken(tokenPayload) as string;
  const refreshToken = generateRefreshToken(tokenPayload) as string;
  const family = familyId ?? crypto.randomUUID();
  const refreshExpiresAt = new Date(Date.now() + THIRTY_DAYS_MS);

  // Persist the token hash so refresh/logout/reuse-detection can verify it.
  await storeRefreshToken({
    userId: userData.id,
    organizationId: userData.organizationId,
    token: refreshToken,
    familyId: family,
    expiresAt: refreshExpiresAt,
    transaction,
  });

  const { secure, sameSite } = sessionCookieSecurity(res);

  // Set access token as an httpOnly cookie so browser JS never needs to store
  // or attach it. Scoped to / so it reaches every /api route. The JWT inside
  // still expires after an hour; the cookie outlives it on purpose, so an
  // expired token reaches the auth middleware and gets the 406 that makes the
  // client refresh. A cookie dropped at the same moment would be answered
  // "Token not found" (400), which never refreshes.
  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    path: "/",
    expires: refreshExpiresAt,
    secure,
    sameSite,
  });

  // Set refresh token as httpOnly cookie
  res.cookie("refresh_token", refreshToken, {
    httpOnly: true,
    path: "/api/users",
    expires: refreshExpiresAt, // 30 days
    secure,
    sameSite,
  });

  // Double-submit-cookie CSRF token for cookie-authenticated flows.
  generateCsrfToken(res);

  return {
    accessToken,
    refreshToken,
    familyId: family,
  };
}
