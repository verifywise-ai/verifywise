import { X509Certificate } from "crypto";
import {
  ClientAuthError,
  ClientAuthErrorCodes,
  ConfidentialClientApplication,
  ServerError,
} from "@azure/msal-node";
import { getCopilotUsageEnv } from "./copilotUsage.availability";
import {
  ADMIN_ROLE_IDS,
  GRAPH_DEFAULT_SCOPE,
  MICROSOFT_LOGIN_HOST,
  PERSONAL_ACCOUNT_TENANT_ID,
} from "./copilotUsage.constants";

export type MicrosoftAuthErrorCode =
  | "not_admin"
  | "nonce_mismatch"
  | "no_tenant"
  | "exchange_failed"
  | "consent_missing"
  | "not_configured"
  | "unavailable";

const MESSAGES: Record<MicrosoftAuthErrorCode, string> = {
  not_admin: "The signed-in user is not a Global Administrator or Privileged Role Administrator",
  nonce_mismatch: "The sign-in response does not match the sign-in attempt",
  no_tenant: "The sign-in did not identify a Microsoft 365 organization",
  exchange_failed: "Microsoft did not accept the request",
  consent_missing: "The organization has not granted the app its permissions",
  not_configured: "Microsoft credentials are not configured on this deployment",
  unavailable: "Microsoft is temporarily unavailable",
};

/** Typed failure with a fixed message: never carries a code, token, nonce, key or provider text. */
export class MicrosoftAuthError extends Error {
  readonly code: MicrosoftAuthErrorCode;
  constructor(code: MicrosoftAuthErrorCode) {
    super(MESSAGES[code]);
    this.name = "MicrosoftAuthError";
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGN_IN_SCOPES = ["openid", "profile"];
// AADSTS7000229: the app has no service principal in the tenant (no consent yet).
const CONSENT_MISSING_MARKERS = ["AADSTS7000229", "AADSTS700016"];

/**
 * Whether MSAL's failure is an outage rather than a refusal: a network failure
 * (NetworkError, not exported by msal-node, so matched by name; httpStatus is
 * unset when no response arrived) or a ServerError answered with 5xx or 429.
 */
function isTransient(error: unknown): boolean {
  if (error instanceof ServerError) {
    return typeof error.status === "number" && (error.status >= 500 || error.status === 429);
  }
  if ((error as { name?: unknown } | null)?.name === "NetworkError") {
    const status = (error as { httpStatus?: unknown }).httpStatus;
    return typeof status !== "number" || status >= 500 || status === 429;
  }
  return false;
}

function isTenantId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    UUID.test(value) &&
    value.toLowerCase() !== PERSONAL_ACCOUNT_TENANT_ID
  );
}

/** The tenant id in lower case, the form it is compared and stored in. */
function requireTenantId(value: unknown): string {
  if (!isTenantId(value)) throw new MicrosoftAuthError("no_tenant");
  return value.toLowerCase();
}

function authority(tenant: string): string {
  return `https://${MICROSOFT_LOGIN_HOST}/${tenant}`;
}

function createApplication(tenant: string): ConfidentialClientApplication {
  const env = getCopilotUsageEnv();
  if (!env) throw new MicrosoftAuthError("not_configured");
  let thumbprintSha256: string;
  try {
    thumbprintSha256 = new X509Certificate(env.certificate).fingerprint256
      .replace(/:/g, "")
      .toLowerCase();
  } catch {
    throw new MicrosoftAuthError("not_configured");
  }
  return new ConfidentialClientApplication({
    auth: {
      clientId: env.clientId,
      authority: authority(tenant),
      clientCertificate: { thumbprintSha256, privateKey: env.privateKey },
    },
  });
}

const appTokenClients = new Map<string, ConfidentialClientApplication>();

/** Forgets a tenant's client and the tokens it cached, once the tenant is disconnected. */
export function evictAppToken(tenantId: string): void {
  appTokenClients.delete(tenantId.toLowerCase());
}

/** Sign-in URL for any work or school account (PKCE; nonce and state are the caller's). */
export async function buildSignInUrl(p: {
  state: string;
  nonce: string;
  codeChallenge: string;
  redirectUri: string;
}): Promise<string> {
  const cca = createApplication("organizations");
  try {
    return await cca.getAuthCodeUrl({
      scopes: SIGN_IN_SCOPES,
      redirectUri: p.redirectUri,
      state: p.state,
      nonce: p.nonce,
      codeChallenge: p.codeChallenge,
      codeChallengeMethod: "S256",
      prompt: "select_account",
    });
  } catch (error) {
    throw new MicrosoftAuthError(isTransient(error) ? "unavailable" : "exchange_failed");
  }
}

/**
 * Exchanges the sign-in code and proves the user is an administrator who can
 * grant consent. The tenant comes only from the validated ID token.
 */
export async function verifyAdminSignIn(p: {
  code: string;
  codeVerifier: string;
  nonce: string;
  redirectUri: string;
}): Promise<{ tenantId: string; email: string | null }> {
  const cca = createApplication("organizations");
  let result: Awaited<ReturnType<typeof cca.acquireTokenByCode>>;
  try {
    result = await cca.acquireTokenByCode({
      code: p.code,
      codeVerifier: p.codeVerifier,
      nonce: p.nonce,
      redirectUri: p.redirectUri,
      scopes: SIGN_IN_SCOPES,
    });
  } catch (error) {
    if (
      error instanceof ClientAuthError &&
      error.errorCode === ClientAuthErrorCodes.nonceMismatch
    ) {
      throw new MicrosoftAuthError("nonce_mismatch");
    }
    throw new MicrosoftAuthError(isTransient(error) ? "unavailable" : "exchange_failed");
  }
  if (!result?.idTokenClaims) throw new MicrosoftAuthError("exchange_failed");
  const claims = result.idTokenClaims as {
    nonce?: unknown;
    tid?: unknown;
    wids?: unknown;
    preferred_username?: unknown;
    email?: unknown;
  };

  // MSAL has compared the nonce already; checked again so the binding does not
  // rest on a library default.
  if (claims.nonce !== p.nonce) throw new MicrosoftAuthError("nonce_mismatch");
  const tenantId = requireTenantId(claims.tid);
  const wids = Array.isArray(claims.wids) ? claims.wids : [];
  if (!wids.some((id) => typeof id === "string" && ADMIN_ROLE_IDS.includes(id.toLowerCase()))) {
    throw new MicrosoftAuthError("not_admin");
  }
  const email =
    typeof claims.preferred_username === "string"
      ? claims.preferred_username
      : typeof claims.email === "string"
        ? claims.email
        : null;
  return { tenantId, email };
}

/** Admin consent URL for one organization; the tenant is validated before it enters the path. */
export function buildAdminConsentUrl(p: {
  tenantId: string;
  state: string;
  redirectUri: string;
}): string {
  const tenant = requireTenantId(p.tenantId);
  const env = getCopilotUsageEnv();
  if (!env) throw new MicrosoftAuthError("not_configured");
  const query = new URLSearchParams({
    client_id: env.clientId,
    scope: GRAPH_DEFAULT_SCOPE,
    redirect_uri: p.redirectUri,
    state: p.state,
  });
  return `${authority(tenant)}/v2.0/adminconsent?${query.toString()}`;
}

/**
 * App-only Graph token for one organization. Cached by MSAL; `fresh` bypasses
 * the cache so a check after consent sees the new roles.
 */
export async function getAppToken(
  tenantId: string,
  options: { fresh?: boolean } = {},
): Promise<string> {
  const tenant = requireTenantId(tenantId);
  let cca = appTokenClients.get(tenant);
  if (!cca) {
    cca = createApplication(tenant);
    appTokenClients.set(tenant, cca);
  }
  try {
    const result = await cca.acquireTokenByClientCredential({
      scopes: [GRAPH_DEFAULT_SCOPE],
      skipCache: options.fresh === true,
    });
    if (!result?.accessToken) throw new MicrosoftAuthError("exchange_failed");
    return result.accessToken;
  } catch (error) {
    if (error instanceof MicrosoftAuthError) throw error;
    const text = (error as { errorMessage?: unknown } | null)?.errorMessage;
    if (typeof text === "string" && CONSENT_MISSING_MARKERS.some((m) => text.includes(m))) {
      throw new MicrosoftAuthError("consent_missing");
    }
    throw new MicrosoftAuthError(isTransient(error) ? "unavailable" : "exchange_failed");
  }
}
