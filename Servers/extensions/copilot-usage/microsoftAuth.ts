import { X509Certificate } from "crypto";
import {
  ClientAuthError,
  ClientAuthErrorCodes,
  ConfidentialClientApplication,
  ServerError,
} from "@azure/msal-node";
import { logStructured } from "../../utils/logger/fileLogger";
import {
  ADMIN_ROLE_IDS,
  GRAPH_DEFAULT_SCOPE,
  MICROSOFT_LOGIN_HOST,
  PERSONAL_ACCOUNT_TENANT_ID,
} from "./copilotUsage.constants";
import {
  certificateThumbprint,
  resolveCredentials,
  type CopilotCredentials,
} from "./credentials.service";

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
  not_configured: "Add a Microsoft app registration before you connect",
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

/**
 * The organization's Microsoft app credentials (its own registration, else the deployment's).
 * Missing, or stored but unreadable (for example after ENCRYPTION_KEY changed), they are
 * not_configured: the reason is logged, never the stored text.
 */
async function credentialsOf(orgId: number): Promise<CopilotCredentials> {
  let credentials: CopilotCredentials | null;
  try {
    credentials = await resolveCredentials(orgId);
  } catch {
    logStructured(
      "error",
      `Copilot usage credentials of organization ${orgId} could not be read`,
      "credentialsOf",
      "microsoftAuth.ts",
    );
    throw new MicrosoftAuthError("not_configured");
  }
  if (!credentials) throw new MicrosoftAuthError("not_configured");
  return credentials;
}

/** MSAL's thumbprintSha256 of the certificate; not_configured when it does not parse. */
function thumbprintOf(creds: CopilotCredentials): string {
  try {
    return certificateThumbprint(new X509Certificate(creds.certificate));
  } catch {
    throw new MicrosoftAuthError("not_configured");
  }
}

export function createApplication(
  creds: CopilotCredentials,
  tenant: string,
): ConfidentialClientApplication {
  const thumbprintSha256 = thumbprintOf(creds);
  return new ConfidentialClientApplication({
    auth: {
      clientId: creds.clientId,
      authority: authority(tenant),
      clientCertificate: { thumbprintSha256, privateKey: creds.privateKey },
    },
  });
}

/**
 * Keyed by `${clientId}|${thumbprint}|${tenant}`: organizations may sign in with different app
 * registrations, and a certificate replaced under the same client ID gets a new client even in
 * a process that never saw the disconnect (the sync worker evicts nothing).
 */
const appTokenClients = new Map<string, ConfidentialClientApplication>();

/**
 * Forgets every client of a tenant and the tokens they cached, once the tenant is
 * disconnected, whichever app registration they were built with.
 */
export function evictAppToken(tenantId: string): void {
  const suffix = `|${tenantId.toLowerCase()}`;
  for (const key of [...appTokenClients.keys()]) {
    if (key.endsWith(suffix)) appTokenClients.delete(key);
  }
}

/** Sign-in URL for any work or school account (PKCE; nonce and state are the caller's). */
export async function buildSignInUrl(p: {
  orgId: number;
  state: string;
  nonce: string;
  codeChallenge: string;
  redirectUri: string;
}): Promise<string> {
  const cca = createApplication(await credentialsOf(p.orgId), "organizations");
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
  orgId: number;
  code: string;
  codeVerifier: string;
  nonce: string;
  redirectUri: string;
}): Promise<{ tenantId: string; email: string | null }> {
  const cca = createApplication(await credentialsOf(p.orgId), "organizations");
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
export async function buildAdminConsentUrl(p: {
  orgId: number;
  tenantId: string;
  state: string;
  redirectUri: string;
}): Promise<string> {
  const tenant = requireTenantId(p.tenantId);
  const { clientId } = await credentialsOf(p.orgId);
  const query = new URLSearchParams({
    client_id: clientId,
    scope: GRAPH_DEFAULT_SCOPE,
    redirect_uri: p.redirectUri,
    state: p.state,
  });
  return `${authority(tenant)}/v2.0/adminconsent?${query.toString()}`;
}

/**
 * App-only Graph token for one organization, with its app registration. Cached by MSAL;
 * `fresh` bypasses the cache so a check after consent sees the new roles.
 */
export async function getAppToken(
  orgId: number,
  tenantId: string,
  options: { fresh?: boolean } = {},
): Promise<string> {
  const tenant = requireTenantId(tenantId);
  const credentials = await credentialsOf(orgId);
  const cacheKey = `${credentials.clientId}|${thumbprintOf(credentials)}|${tenant}`;
  let cca = appTokenClients.get(cacheKey);
  if (!cca) {
    cca = createApplication(credentials, tenant);
    appTokenClients.set(cacheKey, cca);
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
