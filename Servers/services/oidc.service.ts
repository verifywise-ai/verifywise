/**
 * OpenID Connect client: discovery, login metadata and authorization code
 * redemption with ID token validation. The only code that talks to an
 * organization's OpenID Connect provider.
 *
 * Every HTTP request (discovery, token, JWKS, user-info) goes through
 * `safeFetch` (SSRF policy, no redirects) via openid-client's `customFetch`.
 * The issuer must be https; loopback http is allowed only with
 * OUTBOUND_ALLOW_LOOPBACK=true (tests and local development).
 *
 * Nothing here logs or puts into an error message a token, an authorization
 * code, the client secret or a PKCE verifier. `OidcError.reason` carries only
 * the library's error code or the provider's OAuth error code.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import * as client from "openid-client";
import type { OidcConfigData } from "../domain.layer/interfaces/i.ssoConfig";
import { UnsafeOutboundUrlError, assertSafeOutboundUrl, safeFetch } from "../utils/safeOutboundUrl";

export interface OidcLoginMetadata {
  authorizationEndpoint: string;
  clientId: string;
  scopes: string;
  displayName: string;
}

export interface OidcIdentity {
  issuer: string;
  sub: string;
  email: string;
  emailVerified: boolean;
  givenName?: string;
  familyName?: string;
  name?: string;
  groups: string[];
}

export type OidcErrorCode =
  | "discovery_failed"
  | "issuer_mismatch"
  | "token_acquisition_failed"
  | "token_validation_failed"
  | "no_email"
  | "email_not_verified";

const ERROR_MESSAGES: Record<OidcErrorCode, string> = {
  discovery_failed: "The OpenID Connect provider's discovery document could not be loaded",
  issuer_mismatch: "The discovery document names a different issuer than the one configured",
  token_acquisition_failed: "The OpenID Connect provider did not issue tokens for this sign-in",
  token_validation_failed: "The ID token from the OpenID Connect provider failed validation",
  no_email: "The OpenID Connect provider did not send an email address",
  email_not_verified: "The OpenID Connect provider did not confirm the email address is verified",
};

export class OidcError extends Error {
  constructor(
    readonly code: OidcErrorCode,
    /** Library or OAuth error code, safe to log. */
    readonly reason?: string,
  ) {
    super(ERROR_MESSAGES[code]);
    this.name = "OidcError";
  }
}

export const DEFAULT_OIDC_SCOPES = "openid email profile";
export const DEFAULT_OIDC_DISPLAY_NAME = "SSO";
export const DEFAULT_OIDC_GROUPS_CLAIM = "groups";

const DISCOVERY_TTL_MS = 60 * 60 * 1000;
const HTTP_TIMEOUT_SECONDS = 10;
/** How long the unauthenticated login lookup remembers a failed discovery. */
const DISCOVERY_FAILURE_TTL_MS = 60 * 1000;

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "");
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "::1" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
  );
}

/**
 * Validates an issuer URL against the outbound policy and returns it with
 * at most one trailing slash removed. Requires https, except loopback http
 * when OUTBOUND_ALLOW_LOOPBACK=true. An issuer has no query or fragment.
 * Throws `UnsafeOutboundUrlError`.
 */
export function normalizeIssuerUrl(raw: string): string {
  assertSafeOutboundUrl(raw);
  const url = new URL(raw);
  if (url.search || url.hash) {
    throw new UnsafeOutboundUrlError(
      "The issuer URL must not have a query string or fragment",
      "invalid-url",
    );
  }
  const loopbackHttp =
    url.protocol === "http:" &&
    isLoopbackHost(url.hostname) &&
    process.env.OUTBOUND_ALLOW_LOOPBACK === "true";
  if (url.protocol !== "https:" && !loopbackHttp) {
    throw new UnsafeOutboundUrlError("The issuer URL must use https", "invalid-url");
  }
  return url.href.endsWith("/") ? url.href.slice(0, -1) : url.href;
}

/** Compares issuers ignoring one trailing slash on either side. */
function sameIssuer(a: string, b: string): boolean {
  const strip = (s: string) => (s.endsWith("/") ? s.slice(0, -1) : s);
  return strip(a) === strip(b);
}

/**
 * A redemption posts the single-use code once. When the ID token's key is
 * not in the cached JWKS, the retry replays the token response captured
 * here against freshly discovered keys instead of posting the code again.
 */
interface TokenExchange {
  tokenEndpoint?: string;
  response?: { status: number; headers: Array<[string, string]>; body: string };
}
const tokenExchange = new AsyncLocalStorage<TokenExchange>();

const outboundFetch: client.CustomFetch = async (url, options) => {
  const exchange = tokenExchange.getStore();
  const isTokenRequest =
    exchange?.tokenEndpoint !== undefined &&
    options.method === "POST" &&
    new URL(url).href === new URL(exchange.tokenEndpoint).href;
  if (!exchange || !isTokenRequest) {
    return safeFetch(url, options as RequestInit);
  }
  if (!exchange.response) {
    const res = await safeFetch(url, options as RequestInit);
    exchange.response = {
      status: res.status,
      headers: [...res.headers.entries()],
      body: await res.text(),
    };
  }
  const { status, headers, body } = exchange.response;
  return new Response(body, { status, headers });
};

/** RFC 3986 unreserved characters: form-encoding them changes nothing a decoder reads. */
const UNRESERVED_ONLY = /^[A-Za-z0-9\-._~]+$/;

/**
 * client_secret_basic. RFC 6749 §2.3.1 form-encodes the id and secret before
 * base64, which turns `-`, `_`, `.` and `~` into %-escapes; Okta does not
 * decode them and refuses a secret containing `_`. When both values are
 * unreserved-only, the raw and encoded forms decode to the same text, so they
 * are sent raw; anything else keeps the library's encoded form.
 */
function clientSecretBasic(secret: string): client.ClientAuth {
  const encoded = client.ClientSecretBasic(secret);
  return (as, metadata, body, headers) => {
    const clientId = metadata.client_id;
    if (UNRESERVED_ONLY.test(clientId) && UNRESERVED_ONLY.test(secret)) {
      const credentials = Buffer.from(`${clientId}:${secret}`).toString("base64");
      headers.set("authorization", `Basic ${credentials}`);
      return;
    }
    encoded(as, metadata, body, headers);
  };
}

/**
 * Picks client_secret_basic (the OpenID Connect default) unless the
 * provider lists only client_secret_post.
 */
export function clientSecretAuth(secret: string): client.ClientAuth {
  const basic = clientSecretBasic(secret);
  const post = client.ClientSecretPost(secret);
  return (as, metadata, body, headers) => {
    const methods = as.token_endpoint_auth_methods_supported;
    const usePost =
      Array.isArray(methods) &&
      !methods.includes("client_secret_basic") &&
      methods.includes("client_secret_post");
    (usePost ? post : basic)(as, metadata, body, headers);
  };
}

interface DiscoveryEntry {
  clientSecret: string;
  expiresAt: number;
  config: Promise<client.Configuration>;
}
const discoveryCache = new Map<string, DiscoveryEntry>();
const cacheKey = (issuer: string, clientId: string) => `${issuer}\n${clientId}`;

/**
 * Failed discoveries seen by the unauthenticated login lookup, per (issuer,
 * client id), so anonymous requests for an organization with a broken issuer
 * do not each make an outbound call. A later successful discovery (an Admin
 * saving the configuration) clears the entry.
 */
const discoveryFailures = new Map<string, { error: unknown; expiresAt: number }>();

async function performDiscovery(
  issuer: string,
  clientId: string,
  clientSecret: string,
): Promise<client.Configuration> {
  // Fetching the well-known URL directly skips the library's exact issuer
  // comparison, so the one below can ignore one trailing slash.
  let config: client.Configuration;
  try {
    config = await client.discovery(
      new URL(`${issuer}/.well-known/openid-configuration`),
      clientId,
      undefined,
      clientSecretAuth(clientSecret),
      {
        [client.customFetch]: outboundFetch,
        timeout: HTTP_TIMEOUT_SECONDS,
        // openid-client skips the signature check on ID tokens from the token
        // endpoint (TLS stands in for it); the design requires it, which
        // also makes a provider key rotation visible and recoverable.
        execute: [
          client.enableNonRepudiationChecks,
          ...(issuer.startsWith("http:") ? [client.allowInsecureRequests] : []),
        ],
      },
    );
  } catch (err) {
    if (err instanceof UnsafeOutboundUrlError) throw err;
    throw new OidcError("discovery_failed", errorReason(err));
  }
  const metadata = config.serverMetadata();
  if (!sameIssuer(metadata.issuer, issuer)) throw new OidcError("issuer_mismatch");
  if (!metadata.authorization_endpoint || !metadata.token_endpoint || !metadata.jwks_uri) {
    throw new OidcError("discovery_failed", "incomplete_metadata");
  }
  return config;
}

/**
 * Discovers the provider for an issuer and client, cached per (issuer,
 * client id) for an hour. A different client secret discovers again.
 * Throws `UnsafeOutboundUrlError` for a refused issuer URL and `OidcError`
 * (`discovery_failed`, `issuer_mismatch`) otherwise.
 */
export async function discoverOidc(
  issuerUrl: string,
  clientId: string,
  clientSecret: string,
): Promise<client.Configuration> {
  const issuer = normalizeIssuerUrl(issuerUrl);
  const key = cacheKey(issuer, clientId);
  const cached = discoveryCache.get(key);
  if (cached && cached.expiresAt > Date.now() && cached.clientSecret === clientSecret) {
    return cached.config;
  }
  const entry: DiscoveryEntry = {
    clientSecret,
    expiresAt: Date.now() + DISCOVERY_TTL_MS,
    config: performDiscovery(issuer, clientId, clientSecret),
  };
  discoveryCache.set(key, entry);
  entry.config.then(
    () => discoveryFailures.delete(key),
    () => {
      if (discoveryCache.get(key) === entry) discoveryCache.delete(key);
    },
  );
  return entry.config;
}

/** Drops every cached discovery for an issuer. Ignores an invalid URL. */
export function invalidateOidcDiscovery(issuerUrl: string): void {
  let issuer: string;
  try {
    issuer = normalizeIssuerUrl(issuerUrl);
  } catch {
    return;
  }
  for (const key of discoveryCache.keys()) {
    if (key.startsWith(`${issuer}\n`)) discoveryCache.delete(key);
  }
  for (const key of discoveryFailures.keys()) {
    if (key.startsWith(`${issuer}\n`)) discoveryFailures.delete(key);
  }
}

/** Default scopes plus any configured ones, without duplicates. */
function scopesFor(config: OidcConfigData): string {
  const scopes = new Set(DEFAULT_OIDC_SCOPES.split(" "));
  for (const scope of (config.scopes ?? "").split(/\s+/)) {
    if (scope) scopes.add(scope);
  }
  return [...scopes].join(" ");
}

/** What the browser needs to start a sign-in. Never includes the secret. */
export async function getOidcLoginMetadata(config: OidcConfigData): Promise<OidcLoginMetadata> {
  const failureKey = cacheKey(normalizeIssuerUrl(config.issuer_url), config.client_id);
  const failed = discoveryFailures.get(failureKey);
  if (failed && failed.expiresAt > Date.now()) throw failed.error;
  let discovered: client.Configuration;
  try {
    discovered = await discoverOidc(config.issuer_url, config.client_id, config.client_secret);
  } catch (err) {
    discoveryFailures.set(failureKey, {
      error: err,
      expiresAt: Date.now() + DISCOVERY_FAILURE_TTL_MS,
    });
    throw err;
  }
  // The browser opens this URL in a popup, so a provider must not be able to
  // hand out a javascript:, data: or plain http: address.
  const authorizationEndpoint = String(discovered.serverMetadata().authorization_endpoint);
  try {
    assertSafeOutboundUrl(authorizationEndpoint);
    const url = new URL(authorizationEndpoint);
    const loopbackHttp =
      url.protocol === "http:" &&
      isLoopbackHost(url.hostname) &&
      process.env.OUTBOUND_ALLOW_LOOPBACK === "true";
    if (url.protocol !== "https:" && !loopbackHttp) throw new Error("not https");
  } catch {
    throw new OidcError("discovery_failed");
  }
  return {
    authorizationEndpoint,
    clientId: config.client_id,
    scopes: scopesFor(config),
    displayName: config.display_name?.trim() || DEFAULT_OIDC_DISPLAY_NAME,
  };
}

function errorReason(err: unknown): string | undefined {
  if (err instanceof client.ResponseBodyError) return err.error;
  if (err instanceof client.AuthorizationResponseError) return err.error;
  const code = (err as { code?: unknown })?.code;
  return typeof code === "string" ? code : undefined;
}

/** A signature or key-selection failure that fresh keys may fix. */
function isKeyFailure(err: unknown): boolean {
  if (!(err instanceof client.ClientError)) return false;
  if (err.code === "OAUTH_KEY_SELECTION_FAILED") return true;
  const cause = (err as { cause?: unknown }).cause;
  return cause instanceof Error && /signature verification failed/i.test(cause.message);
}

/** Failures before a token response was received and accepted. */
function isAcquisitionFailure(err: unknown): boolean {
  if (
    err instanceof client.ResponseBodyError ||
    err instanceof client.AuthorizationResponseError ||
    err instanceof client.WWWAuthenticateChallengeError ||
    err instanceof UnsafeOutboundUrlError ||
    err instanceof TypeError
  ) {
    return true;
  }
  const code = errorReason(err);
  return code === "OAUTH_RESPONSE_IS_NOT_CONFORM" || code === "OAUTH_RESPONSE_IS_NOT_JSON";
}

function stringClaim(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** A groups claim may be one string or an array of strings. */
function groupsFrom(value: unknown): string[] | undefined {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.filter((g): g is string => typeof g === "string");
  return undefined;
}

async function exchangeCode(
  config: OidcConfigData,
  discovered: client.Configuration,
  callbackUrl: URL,
  p: { state: string; nonce: string; codeVerifier: string },
): Promise<OidcIdentity> {
  const exchange = tokenExchange.getStore();
  if (exchange) exchange.tokenEndpoint = discovered.serverMetadata().token_endpoint;

  const tokens = await client.authorizationCodeGrant(discovered, callbackUrl, {
    pkceCodeVerifier: p.codeVerifier,
    expectedNonce: p.nonce,
    expectedState: p.state,
    idTokenExpected: true,
  });
  const claims = tokens.claims();
  if (!claims) throw new OidcError("token_validation_failed", "no_id_token");

  const groupsClaim = config.groups_claim?.trim() || DEFAULT_OIDC_GROUPS_CLAIM;
  let email = stringClaim(claims.email);
  let emailVerified: unknown = claims.email_verified;
  let groups = groupsFrom(claims[groupsClaim]);
  let givenName = stringClaim(claims.given_name);
  let familyName = stringClaim(claims.family_name);
  let name = stringClaim(claims.name);

  const needsUserInfo = !email || emailVerified === undefined || groups === undefined;
  if (needsUserInfo && discovered.serverMetadata().userinfo_endpoint) {
    const userInfo = await client.fetchUserInfo(discovered, tokens.access_token, claims.sub);
    // email and email_verified are a pair from one source: user-info's
    // email_verified counts only for the email being returned. The library
    // already refuses user-info whose sub differs from the ID token's.
    const userInfoEmail = stringClaim(userInfo.email);
    if (!email) {
      email = userInfoEmail;
      emailVerified = userInfo.email_verified;
    } else if (emailVerified === undefined && userInfoEmail === email) {
      emailVerified = userInfo.email_verified;
    }
    groups ??= groupsFrom(userInfo[groupsClaim]);
    givenName ??= stringClaim(userInfo.given_name);
    familyName ??= stringClaim(userInfo.family_name);
    name ??= stringClaim(userInfo.name);
  }

  if (!email) throw new OidcError("no_email");
  if (!isTrueClaim(emailVerified)) throw new OidcError("email_not_verified");

  return {
    issuer: discovered.serverMetadata().issuer,
    sub: claims.sub,
    email,
    emailVerified: true,
    ...(givenName && { givenName }),
    ...(familyName && { familyName }),
    ...(name && { name }),
    groups: groups ?? [],
  };
}

/** Boolean true, or the string "true" some providers send (e.g. Cognito user-info). */
function isTrueClaim(value: unknown): boolean {
  return value === true || (typeof value === "string" && value.toLowerCase() === "true");
}

function toOidcError(err: unknown): unknown {
  if (err instanceof OidcError) return err;
  return new OidcError(
    isAcquisitionFailure(err) ? "token_acquisition_failed" : "token_validation_failed",
    errorReason(err),
  );
}

/**
 * Redeems an authorization code (PKCE) and returns the verified identity.
 * The ID token is checked for signature, issuer, audience, expiry and nonce.
 * Groups come from the configured groups claim; user-info fills in email,
 * email_verified and groups when the ID token lacks them. If the ID token's
 * key is unknown, discovery is refreshed once and the same token response is
 * validated again with the new keys (the code itself is single-use).
 *
 * `iss` is the authorization response's `iss` parameter, passed on only when
 * the callback received one. A provider that advertises RFC 9207 support
 * then has a callback without it refused by the library.
 */
export async function redeemOidcCode(
  config: OidcConfigData,
  p: {
    code: string;
    state: string;
    nonce: string;
    codeVerifier: string;
    redirectUri: string;
    iss?: string;
  },
): Promise<OidcIdentity> {
  const discover = async () => {
    try {
      return await discoverOidc(config.issuer_url, config.client_id, config.client_secret);
    } catch (err) {
      // During sign-in a refused issuer URL is a discovery failure, so every
      // failure here is an OidcError.
      if (err instanceof UnsafeOutboundUrlError) throw new OidcError("discovery_failed", err.code);
      throw err;
    }
  };
  const callbackUrlFor = () => {
    const url = new URL(p.redirectUri);
    url.searchParams.set("code", p.code);
    url.searchParams.set("state", p.state);
    // Only what the browser received: filling in the discovered issuer would
    // satisfy the library's RFC 9207 check without the provider having said it.
    if (p.iss) url.searchParams.set("iss", p.iss);
    return url;
  };

  return tokenExchange.run({}, async () => {
    const first = await discover();
    try {
      return await exchangeCode(config, first, callbackUrlFor(), p);
    } catch (err) {
      if (!isKeyFailure(err)) throw toOidcError(err);
    }
    invalidateOidcDiscovery(config.issuer_url);
    const refreshed = await discover();
    try {
      return await exchangeCode(config, refreshed, callbackUrlFor(), p);
    } catch (err) {
      throw toOidcError(err);
    }
  });
}
