import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import {
  OidcError,
  clientSecretAuth,
  discoverOidc,
  getOidcLoginMetadata,
  invalidateOidcDiscovery,
  normalizeIssuerUrl,
  redeemOidcCode,
} from "../oidc.service";
import { UnsafeOutboundUrlError } from "../../utils/safeOutboundUrl";
import type { OidcConfigData } from "../../domain.layer/interfaces/i.ssoConfig";
import {
  TEST_ACCOUNT_ID,
  TEST_CLIENT_ID,
  TEST_CLIENT_SECRET,
  TEST_REDIRECT_URI,
  pkcePair,
  startOidcTestProvider,
  type OidcTestProvider,
} from "../../tests/helpers/oidcTestProvider";

const VERIFIED_USER = {
  email: "ada@example.com",
  email_verified: true,
  given_name: "Ada",
  family_name: "Lovelace",
  name: "Ada Lovelace",
  groups: ["vw-admins"],
};

const random = () => randomBytes(16).toString("base64url");

/** Serves one discovery document at `<path>/.well-known/openid-configuration`. */
async function startDiscoveryStub(
  path: string,
  issuerFor: (origin: string) => string,
  authorizationEndpoint?: string,
): Promise<{ origin: string; server: Server }> {
  let origin = "";
  const server = createServer((req, res) => {
    if (req.url !== `${path}/.well-known/openid-configuration`) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        issuer: issuerFor(origin),
        authorization_endpoint: authorizationEndpoint ?? `${origin}${path}/authorize`,
        token_endpoint: `${origin}${path}/token`,
        jwks_uri: `${origin}${path}/keys`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { origin, server };
}

const closeServer = (server: Server) =>
  new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });

async function expectOidcError(promise: Promise<unknown>, code: OidcError["code"]) {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(OidcError);
  expect((err as OidcError).code).toBe(code);
}

describe("oidc.service", () => {
  const previousLoopback = process.env.OUTBOUND_ALLOW_LOOPBACK;
  let provider: OidcTestProvider;
  let config: OidcConfigData;

  beforeAll(async () => {
    process.env.OUTBOUND_ALLOW_LOOPBACK = "true";
    provider = await startOidcTestProvider();
  });

  afterAll(async () => {
    await provider.close();
    if (previousLoopback === undefined) delete process.env.OUTBOUND_ALLOW_LOOPBACK;
    else process.env.OUTBOUND_ALLOW_LOOPBACK = previousLoopback;
  });

  beforeEach(() => {
    invalidateOidcDiscovery(provider.issuer);
    provider.setClaims(VERIFIED_USER);
    provider.serveDecoyJwks(false);
    provider.setUserInfoOverrides({});
    config = {
      issuer_url: provider.issuer,
      client_id: TEST_CLIENT_ID,
      client_secret: TEST_CLIENT_SECRET,
      default_role: "Editor",
    };
  });

  /** Runs the browser part of the flow and returns what the callback would post. */
  async function signIn(scope?: string) {
    const state = random();
    const nonce = random();
    const { verifier, challenge } = pkcePair();
    const code = await provider.authorize({ state, nonce, codeChallenge: challenge, scope });
    // The test provider advertises RFC 9207 and redirects with iss, as a browser would see.
    return {
      code,
      state,
      nonce,
      codeVerifier: verifier,
      redirectUri: TEST_REDIRECT_URI,
      iss: provider.issuer,
    };
  }

  describe("clientSecretAuth", () => {
    const BOTH = {
      issuer: "https://x.okta.com",
      token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
    };
    const authFor = (clientId: string, secret: string, as: Record<string, unknown> = BOTH) => {
      const headers = new Headers();
      const body = new URLSearchParams();
      clientSecretAuth(secret)(as as never, { client_id: clientId } as never, body, headers);
      const header = headers.get("authorization");
      return {
        basic: header ? Buffer.from(header.replace(/^Basic /, ""), "base64").toString() : null,
        body,
      };
    };

    it("sends an unreserved-only secret raw, so Okta reads a `_` as written", () => {
      expect(authFor("0oa1AbC", "a1_B2-c3.d4~e5").basic).toBe("0oa1AbC:a1_B2-c3.d4~e5");
    });

    it("keeps RFC 6749 form-encoding for a secret with other characters", () => {
      expect(authFor("client", "p@ss word:1").basic).toBe("client:p%40ss+word%3A1");
    });

    it("uses client_secret_post when the provider lists only that method", () => {
      const { basic, body } = authFor("client", "s_1", {
        issuer: "https://x.example",
        token_endpoint_auth_methods_supported: ["client_secret_post"],
      });
      expect(basic).toBeNull();
      expect(body.get("client_secret")).toBe("s_1");
    });
  });

  describe("normalizeIssuerUrl", () => {
    it("strips one trailing slash and keeps the path", () => {
      expect(normalizeIssuerUrl("https://x.okta.com/oauth2/default/")).toBe(
        "https://x.okta.com/oauth2/default",
      );
      expect(normalizeIssuerUrl("https://x.okta.com/oauth2/default")).toBe(
        "https://x.okta.com/oauth2/default",
      );
      expect(normalizeIssuerUrl("https://x.okta.com/")).toBe("https://x.okta.com");
    });

    it("refuses http for a non-loopback host", () => {
      expect(() => normalizeIssuerUrl("http://example.com")).toThrow(UnsafeOutboundUrlError);
    });

    it("refuses loopback http when OUTBOUND_ALLOW_LOOPBACK is off", () => {
      process.env.OUTBOUND_ALLOW_LOOPBACK = "false";
      try {
        expect(() => normalizeIssuerUrl(provider.issuer)).toThrow(UnsafeOutboundUrlError);
      } finally {
        process.env.OUTBOUND_ALLOW_LOOPBACK = "true";
      }
    });

    it("refuses a query string or fragment", () => {
      expect(() => normalizeIssuerUrl("https://x.okta.com/oauth2/default?a=1")).toThrow(
        UnsafeOutboundUrlError,
      );
      expect(() => normalizeIssuerUrl("https://x.okta.com/oauth2/default#a")).toThrow(
        UnsafeOutboundUrlError,
      );
    });
  });

  describe("discoverOidc", () => {
    it("discovers the provider when the issuer is typed with a trailing slash", async () => {
      const discovered = await discoverOidc(
        `${provider.issuer}/`,
        TEST_CLIENT_ID,
        TEST_CLIENT_SECRET,
      );
      expect(discovered.serverMetadata().issuer).toBe(provider.issuer);
    });

    it("caches per issuer and client, and refreshes after invalidation", async () => {
      const first = await discoverOidc(provider.issuer, TEST_CLIENT_ID, TEST_CLIENT_SECRET);
      const again = await discoverOidc(`${provider.issuer}/`, TEST_CLIENT_ID, TEST_CLIENT_SECRET);
      expect(again).toBe(first);
      invalidateOidcDiscovery(provider.issuer);
      const fresh = await discoverOidc(provider.issuer, TEST_CLIENT_ID, TEST_CLIENT_SECRET);
      expect(fresh).not.toBe(first);
    });

    it("accepts an issuer with a path, typed with or without a trailing slash", async () => {
      const stub = await startDiscoveryStub("/oauth2/default", (o) => `${o}/oauth2/default/`);
      try {
        for (const typed of [`${stub.origin}/oauth2/default`, `${stub.origin}/oauth2/default/`]) {
          invalidateOidcDiscovery(typed);
          const discovered = await discoverOidc(typed, TEST_CLIENT_ID, TEST_CLIENT_SECRET);
          expect(discovered.serverMetadata().authorization_endpoint).toBe(
            `${stub.origin}/oauth2/default/authorize`,
          );
        }
      } finally {
        await closeServer(stub.server);
      }
    });

    it("refuses a discovery document whose issuer differs", async () => {
      const stub = await startDiscoveryStub("", () => "https://other.example.com");
      try {
        await expectOidcError(
          discoverOidc(stub.origin, TEST_CLIENT_ID, TEST_CLIENT_SECRET),
          "issuer_mismatch",
        );
      } finally {
        await closeServer(stub.server);
      }
    });

    it("refuses an issuer that differs by more than one trailing slash", async () => {
      const stub = await startDiscoveryStub("/oauth2", (o) => `${o}/oauth2/default`);
      try {
        await expectOidcError(
          discoverOidc(`${stub.origin}/oauth2`, TEST_CLIENT_ID, TEST_CLIENT_SECRET),
          "issuer_mismatch",
        );
      } finally {
        await closeServer(stub.server);
      }
    });

    it("reports an unreachable provider as discovery_failed", async () => {
      const stub = await startDiscoveryStub("", (o) => o);
      const { origin } = stub;
      await closeServer(stub.server);
      await expectOidcError(
        discoverOidc(origin, TEST_CLIENT_ID, TEST_CLIENT_SECRET),
        "discovery_failed",
      );
    });
  });

  describe("getOidcLoginMetadata", () => {
    it("returns the authorize endpoint, client id, default scopes and label", async () => {
      await expect(getOidcLoginMetadata(config)).resolves.toEqual({
        authorizationEndpoint: `${provider.issuer}/auth`,
        clientId: TEST_CLIENT_ID,
        scopes: "openid email profile",
        displayName: "SSO",
      });
    });

    it("adds configured scopes to the defaults and uses the configured label", async () => {
      const metadata = await getOidcLoginMetadata({
        ...config,
        scopes: "groups profile",
        display_name: "Okta",
      });
      expect(metadata.scopes).toBe("openid email profile groups");
      expect(metadata.displayName).toBe("Okta");
    });
  });

  describe("getOidcLoginMetadata with a broken issuer", () => {
    const startCountingStub = async (healthy: () => boolean) => {
      const hits = { count: 0 };
      let origin = "";
      const server = createServer((req, res) => {
        hits.count += 1;
        if (!healthy() || req.url !== "/.well-known/openid-configuration") {
          res.statusCode = 503;
          res.end();
          return;
        }
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify({
            issuer: origin,
            authorization_endpoint: `${origin}/authorize`,
            token_endpoint: `${origin}/token`,
            jwks_uri: `${origin}/keys`,
            response_types_supported: ["code"],
            subject_types_supported: ["public"],
            id_token_signing_alg_values_supported: ["RS256"],
          }),
        );
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      return { origin, server, hits };
    };

    it("makes one outbound attempt for two failing lookups within the window", async () => {
      const stub = await startCountingStub(() => false);
      try {
        const broken = { ...config, issuer_url: stub.origin };
        await expectOidcError(getOidcLoginMetadata(broken), "discovery_failed");
        const hitsAfterFirst = stub.hits.count;
        expect(hitsAfterFirst).toBeGreaterThan(0);
        await expectOidcError(getOidcLoginMetadata(broken), "discovery_failed");
        expect(stub.hits.count).toBe(hitsAfterFirst);
      } finally {
        await closeServer(stub.server);
      }
    });

    it("does not let a remembered failure block a successful discovery on save", async () => {
      let healthy = false;
      const stub = await startCountingStub(() => healthy);
      try {
        const target = { ...config, issuer_url: stub.origin };
        await expectOidcError(getOidcLoginMetadata(target), "discovery_failed");
        healthy = true;
        await discoverOidc(stub.origin, target.client_id, target.client_secret);
        await expect(getOidcLoginMetadata(target)).resolves.toMatchObject({
          authorizationEndpoint: `${stub.origin}/authorize`,
        });
      } finally {
        await closeServer(stub.server);
      }
    });
  });

  describe("getOidcLoginMetadata with an unsafe authorization endpoint", () => {
    it.each(["javascript:alert(1)", "data:text/html,x", "http://idp.example.com/authorize"])(
      "refuses %s with discovery_failed",
      async (endpoint) => {
        const { origin, server } = await startDiscoveryStub("", (o) => o, endpoint);
        try {
          await expectOidcError(
            getOidcLoginMetadata({ ...config, issuer_url: origin }),
            "discovery_failed",
          );
        } finally {
          await closeServer(server);
        }
      },
    );
  });

  describe("redeemOidcCode", () => {
    it("redeems a code and returns the verified identity", async () => {
      const identity = await redeemOidcCode(config, await signIn());
      expect(identity).toEqual({
        issuer: provider.issuer,
        sub: TEST_ACCOUNT_ID,
        email: "ada@example.com",
        emailVerified: true,
        givenName: "Ada",
        familyName: "Lovelace",
        name: "Ada Lovelace",
        groups: ["vw-admins"],
      });
    });

    it("treats a single string groups claim as one group", async () => {
      provider.setClaims({ ...VERIFIED_USER, groups: "vw-admins" });
      const identity = await redeemOidcCode(config, await signIn());
      expect(identity.groups).toEqual(["vw-admins"]);
    });

    it("returns no groups when the claim is missing", async () => {
      const { groups: _groups, ...withoutGroups } = VERIFIED_USER;
      provider.setClaims(withoutGroups);
      const identity = await redeemOidcCode(config, await signIn());
      expect(identity.groups).toEqual([]);
    });

    it("reports a provider that is down as discovery_failed", async () => {
      const stub = await startDiscoveryStub("", (o) => o);
      await closeServer(stub.server);
      await expectOidcError(
        redeemOidcCode({ ...config, issuer_url: stub.origin }, await signIn()),
        "discovery_failed",
      );
    });

    it("refuses a wrong nonce", async () => {
      const params = await signIn();
      await expectOidcError(
        redeemOidcCode(config, { ...params, nonce: random() }),
        "token_validation_failed",
      );
    });

    it("refuses a wrong client secret", async () => {
      const params = await signIn();
      await expectOidcError(
        redeemOidcCode({ ...config, client_secret: "not-the-secret" }, params),
        "token_acquisition_failed",
      );
    });

    it("refuses a wrong PKCE verifier", async () => {
      const params = await signIn();
      await expectOidcError(
        redeemOidcCode(config, { ...params, codeVerifier: pkcePair().verifier }),
        "token_acquisition_failed",
      );
    });

    it("refuses a code redeemed a second time", async () => {
      const params = await signIn();
      await redeemOidcCode(config, params);
      await expectOidcError(redeemOidcCode(config, params), "token_acquisition_failed");
    });

    it("refreshes discovery once when the provider rotated its signing key", async () => {
      // Caches discovery and the provider's current keys.
      await redeemOidcCode(config, await signIn());
      provider.rotateSigningKey();
      const discoveriesBefore = provider.discoveryRequests();
      const identity = await redeemOidcCode(config, await signIn());
      expect(identity.sub).toBe(TEST_ACCOUNT_ID);
      expect(provider.discoveryRequests()).toBe(discoveriesBefore + 1);
    });

    it("refuses cleanly when the keys still do not match after one refresh", async () => {
      const params = await signIn();
      provider.serveDecoyJwks(true);
      const discoveriesBefore = provider.discoveryRequests();
      await expectOidcError(redeemOidcCode(config, params), "token_validation_failed");
      // The first discovery plus exactly one refresh.
      expect(provider.discoveryRequests()).toBe(discoveriesBefore + 2);
    });

    it("refuses an identity without an email", async () => {
      const { email: _email, ...withoutEmail } = VERIFIED_USER;
      provider.setClaims(withoutEmail);
      await expectOidcError(redeemOidcCode(config, await signIn()), "no_email");
    });

    it("refuses email_verified false", async () => {
      provider.setClaims({ ...VERIFIED_USER, email_verified: false });
      await expectOidcError(redeemOidcCode(config, await signIn()), "email_not_verified");
    });

    it("refuses user-info email_verified that belongs to a different email", async () => {
      const { email_verified: _verified, ...withoutVerified } = VERIFIED_USER;
      provider.setClaims(withoutVerified);
      provider.setUserInfoOverrides({ email: "someone.else@example.com", email_verified: true });
      await expectOidcError(redeemOidcCode(config, await signIn()), "email_not_verified");
    });

    it("accepts user-info email_verified for the same email as the ID token", async () => {
      const { email_verified: _verified, ...withoutVerified } = VERIFIED_USER;
      provider.setClaims(withoutVerified);
      provider.setUserInfoOverrides({ email: VERIFIED_USER.email, email_verified: true });
      const identity = await redeemOidcCode(config, await signIn());
      expect(identity.email).toBe(VERIFIED_USER.email);
      expect(identity.emailVerified).toBe(true);
    });

    it("accepts email_verified sent as the string true", async () => {
      provider.setClaims({ ...VERIFIED_USER, email_verified: "true" });
      const identity = await redeemOidcCode(config, await signIn());
      expect(identity.emailVerified).toBe(true);
    });

    it.each(["false", "yes"])("refuses email_verified sent as the string %s", async (value) => {
      provider.setClaims({ ...VERIFIED_USER, email_verified: value });
      await expectOidcError(redeemOidcCode(config, await signIn()), "email_not_verified");
    });

    it("refuses a callback without iss from a provider that advertises it", async () => {
      const { iss: _iss, ...withoutIss } = await signIn();
      await expectOidcError(redeemOidcCode(config, withoutIss), "token_validation_failed");
    });

    it("refuses an absent email_verified", async () => {
      const { email_verified: _verified, ...withoutVerified } = VERIFIED_USER;
      provider.setClaims(withoutVerified);
      await expectOidcError(redeemOidcCode(config, await signIn()), "email_not_verified");
    });
  });

  describe("claims only in user-info", () => {
    let userInfoProvider: OidcTestProvider;

    beforeAll(async () => {
      userInfoProvider = await startOidcTestProvider({ conformIdTokenClaims: true });
      userInfoProvider.setClaims(VERIFIED_USER);
    });

    afterAll(() => userInfoProvider.close());

    it("reads email and groups from the user-info endpoint", async () => {
      const state = random();
      const nonce = random();
      const { verifier, challenge } = pkcePair();
      const code = await userInfoProvider.authorize({ state, nonce, codeChallenge: challenge });
      const identity = await redeemOidcCode(
        { ...config, issuer_url: userInfoProvider.issuer },
        {
          code,
          state,
          nonce,
          codeVerifier: verifier,
          redirectUri: TEST_REDIRECT_URI,
          iss: userInfoProvider.issuer,
        },
      );
      expect(identity.email).toBe("ada@example.com");
      expect(identity.emailVerified).toBe(true);
      expect(identity.groups).toEqual(["vw-admins"]);
    });
  });
});
