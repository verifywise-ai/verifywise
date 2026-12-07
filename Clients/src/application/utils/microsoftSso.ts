/**
 * Microsoft (Entra ID) sign-in. The state, nonce and PKCE values are shared
 * with every provider and live in `ssoAttempt.ts`; this file keeps the
 * Microsoft-specific names and the authorize URL.
 */

import {
  SSO_STORAGE_KEYS,
  base64UrlEncode,
  clearSsoAttempt,
  consumeSsoAttempt,
  createCodeChallenge,
  randomUrlSafeString,
  startSsoAttempt,
  type SsoAttempt,
} from "./ssoAttempt";

export const MICROSOFT_SSO_CALLBACK_PATH = "/auth/microsoft/callback";

export const MICROSOFT_SSO_SCOPES = "openid profile email User.Read";

export const MICROSOFT_SSO_STORAGE_KEYS = SSO_STORAGE_KEYS.AzureAD;

export type MicrosoftSsoAttempt = SsoAttempt;

export { base64UrlEncode, randomUrlSafeString, createCodeChallenge };

/** Creates the values for a new sign-in and stores them, replacing any earlier attempt's. */
export function startMicrosoftSsoAttempt(
  organizationId: number,
  storage: Storage = sessionStorage,
): MicrosoftSsoAttempt {
  return startSsoAttempt("AzureAD", organizationId, storage);
}

/** Removes a stored attempt. */
export function clearMicrosoftSsoAttempt(storage: Storage = sessionStorage): void {
  clearSsoAttempt("AzureAD", storage);
}

/**
 * Reads the stored attempt and removes it, so it can be used once whatever
 * the outcome. Returns null when any value is missing.
 */
export function consumeMicrosoftSsoAttempt(
  storage: Storage = sessionStorage,
): MicrosoftSsoAttempt | null {
  return consumeSsoAttempt("AzureAD", undefined, storage);
}

/** The Entra ID v2.0 authorize URL for an authorization code request with PKCE. */
export function buildMicrosoftAuthorizeUrl({
  tenantId,
  clientId,
  redirectUri,
  state,
  nonce,
  codeChallenge,
}: {
  tenantId: string;
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
}): string {
  return (
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/authorize?` +
    `client_id=${encodeURIComponent(clientId)}&response_type=code` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=${encodeURIComponent(MICROSOFT_SSO_SCOPES)}` +
    `&response_mode=query` +
    `&state=${encodeURIComponent(state)}` +
    `&nonce=${encodeURIComponent(nonce)}` +
    `&code_challenge=${encodeURIComponent(codeChallenge)}` +
    `&code_challenge_method=S256`
  );
}

export const MICROSOFT_SSO_MESSAGES = {
  unverified: "This sign-in could not be verified. Please start it again.",
  cancelled: "Sign-in was cancelled.",
  unavailable: "Microsoft sign-in is temporarily unavailable. Please try again later.",
  misconfigured:
    "Microsoft sign-in is not set up correctly for this organization. Contact your administrator.",
  failed: "Microsoft sign-in failed. Please try again.",
} as const;

const MICROSOFT_ERROR_MESSAGES: Record<string, string> = {
  access_denied: MICROSOFT_SSO_MESSAGES.cancelled,
  temporarily_unavailable: MICROSOFT_SSO_MESSAGES.unavailable,
  server_error: MICROSOFT_SSO_MESSAGES.unavailable,
  invalid_client: MICROSOFT_SSO_MESSAGES.misconfigured,
  invalid_request: MICROSOFT_SSO_MESSAGES.misconfigured,
  invalid_resource: MICROSOFT_SSO_MESSAGES.misconfigured,
  invalid_scope: MICROSOFT_SSO_MESSAGES.misconfigured,
  unauthorized_client: MICROSOFT_SSO_MESSAGES.misconfigured,
  unsupported_response_type: MICROSOFT_SSO_MESSAGES.misconfigured,
};

/**
 * A fixed sentence for the `error` code Microsoft returned. The free-text
 * `error_description` from the URL is never shown: anyone can put text in a
 * link to the callback page.
 */
export function microsoftErrorMessage(errorCode: string | null): string {
  if (errorCode && Object.prototype.hasOwnProperty.call(MICROSOFT_ERROR_MESSAGES, errorCode)) {
    return MICROSOFT_ERROR_MESSAGES[errorCode];
  }
  return MICROSOFT_SSO_MESSAGES.failed;
}
