/**
 * A real OpenID Connect provider (oidc-provider) on 127.0.0.1 for tests of
 * the OIDC client service. One confidential client, PKCE required, RS256
 * keys generated at start, and a single test account whose claims each test
 * sets with `setClaims`. `authorize` drives the authorize endpoint through
 * the login and consent interaction and returns the authorization code.
 *
 * The OIDC service only talks to loopback when OUTBOUND_ALLOW_LOOPBACK=true,
 * so tests that use this provider set that flag.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { generateKeyPairSync, randomUUID, createHash, randomBytes } from "node:crypto";
import Provider, { type Configuration as ProviderConfiguration } from "oidc-provider";

export const TEST_CLIENT_ID = "vw-test-client";
export const TEST_CLIENT_SECRET = "vw-test-client-secret-0123456789abcdef";
export const TEST_REDIRECT_URI = "http://localhost:5173/auth/oidc/callback";
export const TEST_ACCOUNT_ID = "okta-user-0001";

export type TestClaims = Record<string, unknown>;

export interface AuthorizeParams {
  state: string;
  nonce: string;
  codeChallenge: string;
  scope?: string;
}

export interface OidcTestProvider {
  /** Issuer URL, without a trailing slash. */
  issuer: string;
  setClaims(claims: TestClaims): void;
  /** Claims that replace `setClaims` values in user-info responses only. */
  setUserInfoOverrides(overrides: TestClaims): void;
  /** Swap the signing key: later ID tokens are signed with a new key and the JWKS lists only it. */
  rotateSigningKey(): void;
  /** While on, the JWKS endpoint lists an unrelated key instead of the signing key. */
  serveDecoyJwks(on: boolean): void;
  /** How many discovery documents the provider has served. */
  discoveryRequests(): number;
  authorize(params: AuthorizeParams): Promise<string>;
  close(): Promise<void>;
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

function newSigningJwk() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return { ...privateKey.export({ format: "jwk" }), kid: randomUUID(), alg: "RS256", use: "sig" };
}

export interface OidcTestProviderOptions {
  /**
   * oidc-provider's default (true) puts scope claims only in user-info, not
   * in the ID token. The default here (false) puts them in the ID token.
   */
  conformIdTokenClaims?: boolean;
}

export async function startOidcTestProvider(
  options: OidcTestProviderOptions = {},
): Promise<OidcTestProvider> {
  let claims: TestClaims = {};
  let userInfoOverrides: TestClaims = {};
  let provider: Provider;
  let decoyJwks = false;
  let discoveries = 0;
  const decoyKey = (({ kty, n, e, kid, alg, use }) => ({ kty, n, e, kid, alg, use }))(
    newSigningJwk(),
  );
  const server: Server = createServer((req, res) => {
    if (req.url === "/.well-known/openid-configuration") discoveries += 1;
    if (decoyJwks && req.url === "/jwks") {
      res.setHeader("content-type", "application/jwk-set+json");
      res.end(JSON.stringify({ keys: [decoyKey] }));
      return;
    }
    const match = /^\/interaction\/([^/?]+)/.exec(req.url ?? "");
    if (match) {
      completeInteraction(req, res).catch((err) => {
        res.statusCode = 500;
        res.end(String(err));
      });
      return;
    }
    provider.callback()(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const issuer = `http://127.0.0.1:${port}`;

  const configuration = (): ProviderConfiguration => ({
    clients: [
      {
        client_id: TEST_CLIENT_ID,
        client_secret: TEST_CLIENT_SECRET,
        redirect_uris: [TEST_REDIRECT_URI],
        grant_types: ["authorization_code"],
        response_types: ["code"],
      },
    ],
    pkce: { required: () => true },
    conformIdTokenClaims: options.conformIdTokenClaims ?? false,
    claims: {
      openid: ["sub"],
      email: ["email", "email_verified"],
      profile: ["name", "given_name", "family_name", "groups"],
    },
    features: { devInteractions: { enabled: false } },
    // Explicit lifetimes keep oidc-provider from printing a notice per default.
    ttl: {
      AccessToken: 600,
      AuthorizationCode: 60,
      IdToken: 600,
      Interaction: 600,
      Grant: 600,
      Session: 600,
    },
    cookies: { keys: ["oidc-test-provider-cookie-key"] },
    async findAccount(_ctx, id) {
      return {
        accountId: id,
        async claims(use: string) {
          return { sub: id, ...claims, ...(use === "userinfo" ? userInfoOverrides : {}) };
        },
      };
    },
  });

  const build = () => {
    // The only construction warning is about the in-memory adapter, which is
    // exactly what a test provider wants.
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      provider = new Provider(issuer, { ...configuration(), jwks: { keys: [newSigningJwk()] } });
    } finally {
      console.warn = warn;
    }
  };
  build();

  // Signs the test account in and grants every requested scope.
  async function completeInteraction(
    req: Parameters<Provider["interactionDetails"]>[0],
    res: Parameters<Provider["interactionDetails"]>[1],
  ) {
    const details = await provider.interactionDetails(req, res);
    const grant = new provider.Grant({
      accountId: TEST_ACCOUNT_ID,
      clientId: String(details.params.client_id),
    });
    grant.addOIDCScope(String(details.params.scope));
    const grantId = await grant.save();
    await provider.interactionFinished(
      req,
      res,
      { login: { accountId: TEST_ACCOUNT_ID }, consent: { grantId } },
      { mergeWithLastSubmission: false },
    );
  }

  async function authorize(params: AuthorizeParams): Promise<string> {
    const url = new URL(`${issuer}/auth`);
    url.search = new URLSearchParams({
      client_id: TEST_CLIENT_ID,
      redirect_uri: TEST_REDIRECT_URI,
      response_type: "code",
      scope: params.scope ?? "openid email profile",
      state: params.state,
      nonce: params.nonce,
      code_challenge: params.codeChallenge,
      code_challenge_method: "S256",
    }).toString();

    const jar = new Map<string, string>();
    let next = url.toString();
    for (let hop = 0; hop < 10; hop += 1) {
      const res = await fetch(next, {
        redirect: "manual",
        headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
      });
      for (const cookie of res.headers.getSetCookie()) {
        const [pair] = cookie.split(";");
        const eq = pair.indexOf("=");
        jar.set(pair.slice(0, eq), pair.slice(eq + 1));
      }
      const location = res.headers.get("location");
      if (!location) {
        throw new Error(`Test provider stopped at HTTP ${res.status}: ${await res.text()}`);
      }
      const target = new URL(location, next);
      if (target.href.startsWith(TEST_REDIRECT_URI)) {
        const code = target.searchParams.get("code");
        if (!code) throw new Error(`No code in the redirect: ${target.search}`);
        return code;
      }
      next = target.href;
    }
    throw new Error("Test provider redirected too many times");
  }

  return {
    issuer,
    setClaims(next) {
      claims = next;
    },
    setUserInfoOverrides(next) {
      userInfoOverrides = next;
    },
    rotateSigningKey: build,
    serveDecoyJwks(on) {
      decoyJwks = on;
    },
    discoveryRequests: () => discoveries,
    authorize,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeAllConnections();
      }),
  };
}
