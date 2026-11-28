import {
  MICROSOFT_SSO_STORAGE_KEYS,
  base64UrlEncode,
  buildMicrosoftAuthorizeUrl,
  consumeMicrosoftSsoAttempt,
  createCodeChallenge,
  microsoftErrorMessage,
  randomUrlSafeString,
  startMicrosoftSsoAttempt,
} from "../microsoftSso";

const PKCE_ALPHABET = /^[A-Za-z0-9\-._~]+$/;

describe("microsoftSso", () => {
  beforeEach(() => sessionStorage.clear());

  it("derives the S256 challenge from the verifier (RFC 7636 appendix B)", async () => {
    await expect(createCodeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).resolves.toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  it("encodes base64url without padding", () => {
    expect(base64UrlEncode(new Uint8Array([251, 255, 254]))).toBe("-__-");
    expect(base64UrlEncode(new Uint8Array([1]))).toBe("AQ");
  });

  it("makes 43-character random values from the PKCE alphabet, different each time", () => {
    const a = randomUrlSafeString();
    const b = randomUrlSafeString();
    expect(a).toHaveLength(43);
    expect(a).toMatch(PKCE_ALPHABET);
    expect(a).not.toBe(b);
  });

  it("stores a new attempt, with distinct state, nonce and verifier", () => {
    const attempt = startMicrosoftSsoAttempt(7);
    expect(new Set([attempt.state, attempt.nonce, attempt.codeVerifier]).size).toBe(3);
    expect(sessionStorage.getItem(MICROSOFT_SSO_STORAGE_KEYS.organizationId)).toBe("7");
    expect(sessionStorage.getItem(MICROSOFT_SSO_STORAGE_KEYS.state)).toBe(attempt.state);
    expect(sessionStorage.getItem(MICROSOFT_SSO_STORAGE_KEYS.nonce)).toBe(attempt.nonce);
    expect(sessionStorage.getItem(MICROSOFT_SSO_STORAGE_KEYS.codeVerifier)).toBe(
      attempt.codeVerifier,
    );
  });

  it("returns a stored attempt once and clears it", () => {
    const attempt = startMicrosoftSsoAttempt(7);
    expect(consumeMicrosoftSsoAttempt()).toEqual(attempt);
    expect(consumeMicrosoftSsoAttempt()).toBeNull();
    Object.values(MICROSOFT_SSO_STORAGE_KEYS).forEach((key) =>
      expect(sessionStorage.getItem(key)).toBeNull(),
    );
  });

  it("treats a partial attempt as none, and still clears it", () => {
    startMicrosoftSsoAttempt(7);
    sessionStorage.removeItem(MICROSOFT_SSO_STORAGE_KEYS.codeVerifier);
    expect(consumeMicrosoftSsoAttempt()).toBeNull();
    expect(sessionStorage.getItem(MICROSOFT_SSO_STORAGE_KEYS.state)).toBeNull();
  });

  it("builds the authorize URL with state, nonce and an S256 challenge", () => {
    const url = new URL(
      buildMicrosoftAuthorizeUrl({
        tenantId: "tenant-123",
        clientId: "client-456",
        redirectUri: "https://app.example/auth/microsoft/callback",
        state: "the-state",
        nonce: "the-nonce",
        codeChallenge: "the-challenge",
      }),
    );
    expect(url.origin + url.pathname).toBe(
      "https://login.microsoftonline.com/tenant-123/oauth2/v2.0/authorize",
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "client-456",
      response_type: "code",
      redirect_uri: "https://app.example/auth/microsoft/callback",
      scope: "openid profile email User.Read",
      response_mode: "query",
      state: "the-state",
      nonce: "the-nonce",
      code_challenge: "the-challenge",
      code_challenge_method: "S256",
    });
  });

  it("maps Microsoft error codes to fixed sentences, and anything else to the generic one", () => {
    expect(microsoftErrorMessage("access_denied")).toBe("Sign-in was cancelled.");
    expect(microsoftErrorMessage("server_error")).toBe(
      "Microsoft sign-in is temporarily unavailable. Please try again later.",
    );
    expect(microsoftErrorMessage("invalid_client")).toBe(
      "Microsoft sign-in is not set up correctly for this organization. Contact your administrator.",
    );
    for (const code of [null, "", "made_up", "__proto__", "toString", "constructor"]) {
      expect(microsoftErrorMessage(code)).toBe("Microsoft sign-in failed. Please try again.");
    }
  });
});
