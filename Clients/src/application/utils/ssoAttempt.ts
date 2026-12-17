/**
 * Single sign-on attempts, for every provider: the values that bind an
 * authorization code to the browser that started the sign-in.
 *
 * - `state` goes in the authorize request and comes back with the code; the
 *   callback page refuses a code whose state it did not issue (login CSRF).
 *   The check is made in the browser: the server only receives the state
 *   the browser sends it.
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
 * Each provider has its own keys, so one provider's attempt can never answer
 * another provider's callback.
 */

export type SsoProvider = "AzureAD" | "OIDC";

export const SSO_STORAGE_KEYS = {
  AzureAD: {
    organizationId: "sso_organization_id",
    state: "sso_state",
    nonce: "sso_nonce",
    codeVerifier: "sso_code_verifier",
  },
  OIDC: {
    organizationId: "sso_oidc_organization_id",
    state: "sso_oidc_state",
    nonce: "sso_oidc_nonce",
    codeVerifier: "sso_oidc_code_verifier",
  },
} as const;

export interface SsoAttempt {
  organizationId: string;
  state: string;
  nonce: string;
  codeVerifier: string;
}

const FIELDS: (keyof SsoAttempt)[] = ["organizationId", "state", "nonce", "codeVerifier"];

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
export function startSsoAttempt(
  provider: SsoProvider,
  organizationId: number,
  storage: Storage = sessionStorage,
): SsoAttempt {
  const attempt: SsoAttempt = {
    organizationId: String(organizationId),
    state: randomUrlSafeString(),
    nonce: randomUrlSafeString(),
    codeVerifier: randomUrlSafeString(),
  };
  FIELDS.forEach((field) => {
    storage.setItem(SSO_STORAGE_KEYS[provider][field], attempt[field]);
  });
  return attempt;
}

/** Removes a provider's stored attempt. */
export function clearSsoAttempt(provider: SsoProvider, storage: Storage = sessionStorage): void {
  Object.values(SSO_STORAGE_KEYS[provider]).forEach((key) => {
    try {
      storage.removeItem(key);
    } catch {
      // Storage unavailable: nothing to clear.
    }
  });
}

/**
 * Reads the provider's stored attempt and removes it, so it can be used once
 * whatever the outcome. Returns null when any value is missing. When
 * `returnedState` is given (even as null or empty) the attempt is returned
 * only if it equals the stored state.
 */
export function consumeSsoAttempt(
  provider: SsoProvider,
  returnedState?: string | null,
  storage: Storage = sessionStorage,
): SsoAttempt | null {
  const keys = SSO_STORAGE_KEYS[provider];
  let attempt: Partial<SsoAttempt> = {};
  try {
    FIELDS.forEach((field) => {
      attempt[field] = storage.getItem(keys[field]) ?? undefined;
    });
  } catch {
    attempt = {};
  } finally {
    clearSsoAttempt(provider, storage);
  }
  const { organizationId, state, nonce, codeVerifier } = attempt;
  if (!organizationId || !state || !nonce || !codeVerifier) return null;
  if (returnedState !== undefined && returnedState !== state) return null;
  return { organizationId, state, nonce, codeVerifier };
}

/** True when the endpoint may be opened in the sign-in popup (see buildOidcAuthorizeUrl). */
/** The organization whose single sign-on last succeeded in this browser (login page shortcut). */
export const SSO_LAST_ORG_STORAGE_KEY = "vw_sso_last_org";

export function isSafeAuthorizationEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))
    );
  } catch {
    return false;
  }
}

/** The authorize URL for an OpenID Connect authorization code request with PKCE. */
export function buildOidcAuthorizeUrl({
  authorizationEndpoint,
  clientId,
  redirectUri,
  scopes,
  state,
  nonce,
  codeChallenge,
}: {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  scopes: string;
  state: string;
  nonce: string;
  codeChallenge: string;
}): string {
  const url = new URL(authorizationEndpoint);
  // The URL is opened in a popup: a javascript: or data: address from a
  // hostile provider would run in this origin.
  if (!isSafeAuthorizationEndpoint(authorizationEndpoint)) {
    throw new Error("The authorization endpoint must use https");
  }
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", scopes);
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export const OIDC_SSO_CALLBACK_PATH = "/auth/oidc/callback";

export const SSO_MESSAGES = {
  unverified: "This sign-in could not be verified. Please start it again.",
  cancelled: "Sign-in was cancelled.",
  unavailable: "Sign-in is temporarily unavailable. Please try again later.",
  misconfigured:
    "Sign-in is not set up correctly for this organization. Contact your administrator.",
  failed: "Sign-in failed. Please try again.",
} as const;

const SSO_ERROR_MESSAGES: Record<string, string> = {
  access_denied: SSO_MESSAGES.cancelled,
  temporarily_unavailable: SSO_MESSAGES.unavailable,
  server_error: SSO_MESSAGES.unavailable,
  invalid_client: SSO_MESSAGES.misconfigured,
  invalid_request: SSO_MESSAGES.misconfigured,
  invalid_scope: SSO_MESSAGES.misconfigured,
  unauthorized_client: SSO_MESSAGES.misconfigured,
  unsupported_response_type: SSO_MESSAGES.misconfigured,
};

/**
 * A fixed sentence for the `error` code the provider returned. The free-text
 * `error_description` from the URL is never shown: anyone can put text in a
 * link to the callback page.
 */
export function ssoErrorMessage(errorCode: string | null): string {
  if (errorCode && Object.prototype.hasOwnProperty.call(SSO_ERROR_MESSAGES, errorCode)) {
    return SSO_ERROR_MESSAGES[errorCode];
  }
  return SSO_MESSAGES.failed;
}
