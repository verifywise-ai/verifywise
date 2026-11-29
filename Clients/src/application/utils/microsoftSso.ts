/**
 * Microsoft (Entra ID) sign-in: the values that bind an authorization code to
 * the browser that started the sign-in.
 *
 * - `state` goes in the authorize request and comes back with the code; the
 *   callback page refuses a code whose state it did not issue (login CSRF).
 * - `nonce` goes in the authorize request and ends up in the id token; the
 *   server checks it after redeeming the code.
 * - the PKCE `code_verifier` stays here; only its S256 `code_challenge` goes
 *   in the authorize request, and the server redeems the code with the
 *   verifier, so a code issued to another sign-in cannot be redeemed.
 *
 * They are written to sessionStorage before the popup opens: a window opened
 * with `window.open` (without `noopener`) starts with a copy of the opener's
 * sessionStorage, which is how the callback page in the popup reads them.
 * Every value is used once; the callback removes them before checking.
 */

export const MICROSOFT_SSO_CALLBACK_PATH = "/auth/microsoft/callback";

export const MICROSOFT_SSO_SCOPES = "openid profile email User.Read";

export const MICROSOFT_SSO_STORAGE_KEYS = {
  organizationId: "sso_organization_id",
  state: "sso_state",
  nonce: "sso_nonce",
  codeVerifier: "sso_code_verifier",
} as const;

export interface MicrosoftSsoAttempt {
  organizationId: string;
  state: string;
  nonce: string;
  codeVerifier: string;
}

/** Bytes as base64url without padding (RFC 4648 §5). */
export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** `byteLength` random bytes as base64url; 32 bytes give 43 characters. */
export function randomUrlSafeString(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

/** The PKCE S256 challenge: base64url(SHA-256(verifier)) (RFC 7636 §4.2). */
export async function createCodeChallenge(codeVerifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
  return base64UrlEncode(new Uint8Array(digest));
}

/** Creates the values for a new sign-in and stores them, replacing any earlier attempt's. */
export function startMicrosoftSsoAttempt(
  organizationId: number,
  storage: Storage = sessionStorage,
): MicrosoftSsoAttempt {
  const attempt: MicrosoftSsoAttempt = {
    organizationId: String(organizationId),
    state: randomUrlSafeString(),
    nonce: randomUrlSafeString(),
    codeVerifier: randomUrlSafeString(),
  };
  (Object.keys(MICROSOFT_SSO_STORAGE_KEYS) as (keyof MicrosoftSsoAttempt)[]).forEach((field) => {
    storage.setItem(MICROSOFT_SSO_STORAGE_KEYS[field], attempt[field]);
  });
  return attempt;
}

/** Removes a stored attempt. */
export function clearMicrosoftSsoAttempt(storage: Storage = sessionStorage): void {
  Object.values(MICROSOFT_SSO_STORAGE_KEYS).forEach((key) => {
    try {
      storage.removeItem(key);
    } catch {
      // Storage unavailable: nothing to clear.
    }
  });
}

/**
 * Reads the stored attempt and removes it, so it can be used once whatever
 * the outcome. Returns null when any value is missing.
 */
export function consumeMicrosoftSsoAttempt(
  storage: Storage = sessionStorage,
): MicrosoftSsoAttempt | null {
  let attempt: Partial<MicrosoftSsoAttempt> = {};
  try {
    attempt = {
      organizationId: storage.getItem(MICROSOFT_SSO_STORAGE_KEYS.organizationId) ?? undefined,
      state: storage.getItem(MICROSOFT_SSO_STORAGE_KEYS.state) ?? undefined,
      nonce: storage.getItem(MICROSOFT_SSO_STORAGE_KEYS.nonce) ?? undefined,
      codeVerifier: storage.getItem(MICROSOFT_SSO_STORAGE_KEYS.codeVerifier) ?? undefined,
    };
  } catch {
    // Storage unavailable: treated as no attempt.
  } finally {
    clearMicrosoftSsoAttempt(storage);
  }
  const { organizationId, state, nonce, codeVerifier } = attempt;
  if (!organizationId || !state || !nonce || !codeVerifier) return null;
  return { organizationId, state, nonce, codeVerifier };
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
