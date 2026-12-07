import {
  buildOidcAuthorizeUrl,
  clearSsoAttempt,
  consumeSsoAttempt,
  startSsoAttempt,
} from "../ssoAttempt";

describe("ssoAttempt", () => {
  beforeEach(() => sessionStorage.clear());

  describe("buildOidcAuthorizeUrl", () => {
    const base = {
      clientId: "client 1",
      redirectUri: "https://app.example.com/auth/oidc/callback",
      scopes: "openid email profile groups",
      state: "the-state",
      nonce: "the-nonce",
      codeChallenge: "the-challenge",
    };

    it("sends a code request with PKCE, the scopes, state and nonce", () => {
      const url = new URL(
        buildOidcAuthorizeUrl({
          ...base,
          authorizationEndpoint: "https://x.okta.com/oauth2/v1/authorize",
        }),
      );
      expect(url.origin + url.pathname).toBe("https://x.okta.com/oauth2/v1/authorize");
      expect(url.searchParams.get("response_type")).toBe("code");
      expect(url.searchParams.get("client_id")).toBe("client 1");
      expect(url.searchParams.get("redirect_uri")).toBe(base.redirectUri);
      expect(url.searchParams.get("scope")).toBe("openid email profile groups");
      expect(url.searchParams.get("state")).toBe("the-state");
      expect(url.searchParams.get("nonce")).toBe("the-nonce");
      expect(url.searchParams.get("code_challenge")).toBe("the-challenge");
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    });

    it.each(["javascript:alert(1)", "data:text/html,x", "http://idp.example.com/authorize"])(
      "refuses %s",
      (authorizationEndpoint) => {
        expect(() => buildOidcAuthorizeUrl({ ...base, authorizationEndpoint })).toThrow();
      },
    );

    it("allows http on localhost", () => {
      const url = new URL(
        buildOidcAuthorizeUrl({ ...base, authorizationEndpoint: "http://localhost:9000/auth" }),
      );
      expect(url.origin).toBe("http://localhost:9000");
    });

    it("keeps the query of an https endpoint", () => {
      const url = new URL(
        buildOidcAuthorizeUrl({
          ...base,
          authorizationEndpoint: "https://x.okta.com/oauth2/default/v1/authorize?foo=1",
        }),
      );
      expect(url.searchParams.get("foo")).toBe("1");
      expect(url.pathname).toBe("/oauth2/default/v1/authorize");
    });

    it("keeps a query string the endpoint already has", () => {
      const url = new URL(
        buildOidcAuthorizeUrl({
          ...base,
          authorizationEndpoint: "https://idp.example.com/authorize?tenant=abc",
        }),
      );
      expect(url.searchParams.get("tenant")).toBe("abc");
      expect(url.searchParams.get("response_type")).toBe("code");
      expect(url.search.match(/\?/g)).toHaveLength(1);
    });
  });

  describe("attempts", () => {
    it("round-trips an attempt for a provider when the state matches, then removes it", () => {
      const attempt = startSsoAttempt("OIDC", 7);
      expect(attempt.organizationId).toBe("7");
      const consumed = consumeSsoAttempt("OIDC", attempt.state);
      expect(consumed).toEqual(attempt);
      expect(consumeSsoAttempt("OIDC", attempt.state)).toBeNull();
    });

    it("refuses a state mismatch and removes the attempt", () => {
      const attempt = startSsoAttempt("OIDC", 7);
      expect(consumeSsoAttempt("OIDC", "attacker-state")).toBeNull();
      expect(consumeSsoAttempt("OIDC", attempt.state)).toBeNull();
    });

    it("refuses a missing state", () => {
      startSsoAttempt("OIDC", 7);
      expect(consumeSsoAttempt("OIDC", null)).toBeNull();
    });

    it("keeps providers apart", () => {
      const microsoft = startSsoAttempt("AzureAD", 1);
      const oidc = startSsoAttempt("OIDC", 2);
      expect(oidc.state).not.toBe(microsoft.state);
      expect(consumeSsoAttempt("OIDC", microsoft.state)).toBeNull();
      expect(consumeSsoAttempt("AzureAD", microsoft.state)?.organizationId).toBe("1");
    });

    it("clears one provider's attempt only", () => {
      const microsoft = startSsoAttempt("AzureAD", 1);
      const oidc = startSsoAttempt("OIDC", 2);
      clearSsoAttempt("OIDC");
      expect(consumeSsoAttempt("OIDC", oidc.state)).toBeNull();
      expect(consumeSsoAttempt("AzureAD", microsoft.state)).not.toBeNull();
    });
  });
});
