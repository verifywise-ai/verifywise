import { X509Certificate, createHash } from "crypto";
import { readFileSync } from "fs";
import { join } from "path";

const mockAcquireByCode = jest.fn();
const mockGetAuthCodeUrl = jest.fn();
const mockAcquireByClientCredential = jest.fn();
const mockCtor = jest.fn();

jest.mock("@azure/msal-node", () => {
  class ClientAuthError extends Error {
    errorCode: string;
    constructor(code: string, message?: string) {
      super(message);
      this.errorCode = code;
    }
  }
  class ServerError extends Error {
    errorCode: string;
    errorMessage: string;
    status?: number;
    constructor(code: string, message: string, status?: number) {
      super(message);
      this.errorCode = code;
      this.errorMessage = message;
      this.status = status;
    }
  }
  return {
    ClientAuthError,
    ServerError,
    ClientAuthErrorCodes: { nonceMismatch: "nonce_mismatch" },
    ConfidentialClientApplication: jest.fn().mockImplementation((config: unknown) => {
      mockCtor(config);
      return {
        acquireTokenByCode: mockAcquireByCode,
        getAuthCodeUrl: mockGetAuthCodeUrl,
        acquireTokenByClientCredential: mockAcquireByClientCredential,
      };
    }),
  };
});

const mockResolve = jest.fn();
jest.mock("../../../database/db", () => ({ sequelize: {} }));
jest.mock("../credentials.service", () => ({
  ...jest.requireActual("../credentials.service"),
  resolveCredentials: (orgId: number) => mockResolve(orgId),
}));

import { ClientAuthError, ServerError as RealServerError } from "@azure/msal-node";
import {
  MicrosoftAuthError,
  buildAdminConsentUrl,
  buildSignInUrl,
  evictAppToken,
  getAppToken,
  verifyAdminSignIn,
} from "../microsoftAuth";

// The mocked module's classes take (code, message, status); the real types differ.
const ServerError = RealServerError as unknown as new (
  code: string,
  message: string,
  status?: number,
) => Error;

// Public throwaway certificate (no key); the private key below is a placeholder string.
const CERT = `-----BEGIN CERTIFICATE-----
MIIC/zCCAeegAwIBAgIUAuPj/nQDHL58u/ChKLSJ8QGOLqswDQYJKoZIhvcNAQEL
BQAwDzENMAsGA1UEAwwEdGVzdDAeFw0yNjEyMTIyMjE2NTNaFw0zNjEyMDkyMjE2
NTNaMA8xDTALBgNVBAMMBHRlc3QwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEK
AoIBAQCo4BEobcIJLq54kUp8915kDSNgmSAchwseJ0U5/RgrcPoWWQqU85nDTcB8
7l0Gqgigk8pJg0kQnkc5zVWIHTOzrFncJ1jWdkQzNWu+xSoT/1glUhgpmmcjVq98
GNu+VbeE6Ft82Sa26zetr7ay9NSSA5MddbwtaZ/b9qeWnsPPWIfPWnF+RpXSkQlw
gnfFCUwhjjIDWleZj4dpJcviotu177qc97l6qfErO1I/5Gx63s+G2pUtsqEtCdSX
urmVIC4zEeuArP6qlLQNcIoVKYoU/OsCzPxpYdw4U7E/sN2Z8/ULIThMGZ5sAikr
ARh3KpAYOnDUsfWbsqz0G9oxctrbAgMBAAGjUzBRMB0GA1UdDgQWBBSL6+DvGqVT
QdLta2aZIdlUfb9vNDAfBgNVHSMEGDAWgBSL6+DvGqVTQdLta2aZIdlUfb9vNDAP
BgNVHRMBAf8EBTADAQH/MA0GCSqGSIb3DQEBCwUAA4IBAQCh6Gt7Z9C48rxwP+85
VEyM5F0FGlK4/C2LReXsOgz88G5P+vZysWYzXJQgbPXUAKQAf1tP+YCgEtpSrZ+Y
JSZzA2LzPAVv0/JJ2p7Cu8c0KTbI4LFUnhTBAi8l1Pzt73UyGwIXrLk6bX+k++qZ
eGEmAJsnPS48rrU4H+c8B7hGhOUtV1tAdQ3Zu/pW2rwKvCe7qJo9z5tHwT9bcv+q
8bO41/LxNNWoBG3SwCUb8CtfCfWtV4Za6LbsS+afQXtRpJG+M0az0U7pe8tl/xQo
TeTFSPnTpAxf0NuWSnOGWFcPRlFjcceoNVJDiWu5ZH+fslIucLAyQKRcx078zFjk
pWol
-----END CERTIFICATE-----`;
const KEY = "placeholder-private-key";
const THUMBPRINT = createHash("sha256").update(new X509Certificate(CERT).raw).digest("hex");

const TENANT = "11111111-2222-3333-4444-555555555555";
const GLOBAL_ADMIN = "62e90394-69f5-4237-9190-012177145e10";
const PRIV_ROLE_ADMIN = "e8611ab8-c189-46e8-94e1-60213ab1f814";
const CODE = "auth-code-secret-1";
const VERIFIER = "verifier-secret-1";
const NONCE = "nonce-value-1";
const REDIRECT = "https://app.example.test/callback";
const ORG = 7;

function signIn(claims: Record<string, unknown>) {
  mockAcquireByCode.mockResolvedValueOnce({
    idTokenClaims: {
      nonce: NONCE,
      tid: TENANT,
      wids: [GLOBAL_ADMIN],
      preferred_username: "admin@contoso.test",
      ...claims,
    },
  });
}
const run = () =>
  verifyAdminSignIn({
    orgId: ORG,
    code: CODE,
    codeVerifier: VERIFIER,
    nonce: NONCE,
    redirectUri: REDIRECT,
  });
const failure = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as MicrosoftAuthError;
  }
  throw new Error("expected a rejection");
};

beforeEach(() => {
  jest.clearAllMocks();
  mockResolve.mockResolvedValue({
    clientId: "client-1",
    certificate: CERT,
    privateKey: KEY,
    source: "deployment",
  });
});

describe("verifyAdminSignIn", () => {
  it("accepts a Global Administrator and returns tenant and email", async () => {
    signIn({});
    await expect(run()).resolves.toEqual({ tenantId: TENANT, email: "admin@contoso.test" });
    signIn({ tid: "ABCDEF00-2222-3333-4444-555555555555" });
    await expect(run()).resolves.toMatchObject({
      tenantId: "abcdef00-2222-3333-4444-555555555555",
    });
  });

  it("accepts a Privileged Role Administrator", async () => {
    signIn({ wids: ["x", PRIV_ROLE_ADMIN] });
    await expect(run()).resolves.toMatchObject({ tenantId: TENANT });
  });

  it("returns a null email when the token has none", async () => {
    signIn({ preferred_username: undefined });
    await expect(run()).resolves.toEqual({ tenantId: TENANT, email: null });
  });

  it.each([[["a-different-role"]], [undefined], ["not-an-array"], [[]]])(
    "rejects wids %p as not_admin",
    async (wids) => {
      signIn({ wids });
      expect((await failure(run())).code).toBe("not_admin");
    },
  );

  it("rejects a wrong nonce in the token as nonce_mismatch", async () => {
    signIn({ nonce: "other" });
    expect((await failure(run())).code).toBe("nonce_mismatch");
  });

  it("maps MSAL's own nonce mismatch to nonce_mismatch", async () => {
    mockAcquireByCode.mockRejectedValueOnce(new ClientAuthError("nonce_mismatch", "x"));
    expect((await failure(run())).code).toBe("nonce_mismatch");
  });

  it.each([
    [undefined],
    ["not-a-uuid"],
    ["9188040d-6c67-4c5b-b112-36a304b66dad"],
    ["11111111-2222-3333-4444-555555555555/../x"],
  ])("rejects tid %p as no_tenant", async (tid) => {
    signIn({ tid });
    expect((await failure(run())).code).toBe("no_tenant");
  });

  it("uses the organizations authority, certificate credentials and no secret", async () => {
    signIn({});
    await run();
    const config = mockCtor.mock.calls[0][0];
    expect(config.auth.authority).toBe("https://login.microsoftonline.com/organizations");
    expect(config.auth.clientId).toBe("client-1");
    expect(config.auth.clientSecret).toBeUndefined();
    expect(config.auth.clientCertificate).toEqual({
      thumbprintSha256: THUMBPRINT,
      privateKey: KEY,
    });
    expect(mockAcquireByCode).toHaveBeenCalledWith({
      code: CODE,
      codeVerifier: VERIFIER,
      nonce: NONCE,
      redirectUri: REDIRECT,
      scopes: ["openid", "profile"],
    });
  });

  it("returns exchange_failed with a fixed message that leaks nothing", async () => {
    mockAcquireByCode.mockRejectedValueOnce(
      new ServerError("invalid_grant", `AADSTS70000 ${CODE} ${VERIFIER} ${NONCE}`),
    );
    const err = await failure(run());
    expect(err.code).toBe("exchange_failed");
    expect((err as { cause?: unknown }).cause).toBeUndefined();
    for (const secret of [CODE, VERIFIER, NONCE, KEY, "AADSTS"]) {
      expect(err.message).not.toContain(secret);
    }
  });

  it("returns exchange_failed when MSAL returns nothing", async () => {
    mockAcquireByCode.mockResolvedValueOnce(null);
    expect((await failure(run())).code).toBe("exchange_failed");
  });

  it("throws a typed error with a fixed message when credentials are missing", async () => {
    mockResolve.mockResolvedValue(null);
    const err = await failure(run());
    expect(err).toBeInstanceOf(MicrosoftAuthError);
    expect(err.code).toBe("not_configured");
    expect(mockAcquireByCode).not.toHaveBeenCalled();
  });

  it("reads the credentials of the organization that signs in", async () => {
    signIn({});
    await run();
    expect(mockResolve).toHaveBeenCalledWith(ORG);
  });
});

describe("transient Microsoft failures", () => {
  const T = "aaaaaaaa-0000-0000-0000-0000000000f1";
  const networkError = (httpStatus?: number) =>
    Object.assign(new Error("net detail secret"), { name: "NetworkError", httpStatus });

  it.each([
    ["a network error", () => networkError()],
    ["a network error with a 502", () => networkError(502)],
    ["a network error with a 429", () => networkError(429)],
    ["a server error with status 503", () => new ServerError("x", "d", 503)],
    ["a server error with status 429", () => new ServerError("x", "d", 429)],
  ])("maps %s to unavailable in getAppToken", async (_n, make) => {
    mockAcquireByClientCredential.mockRejectedValueOnce(make());
    const err = await failure(getAppToken(ORG, T));
    expect(err.code).toBe("unavailable");
    expect(err.message).not.toContain("secret");
  });

  it.each([
    ["a network error with a 400", () => networkError(400)],
    ["a server error with status 400", () => new ServerError("invalid_client", "d", 400)],
    ["a server error without status", () => new ServerError("invalid_client", "d")],
  ])("keeps %s as exchange_failed", async (_n, make) => {
    mockAcquireByClientCredential.mockRejectedValueOnce(make());
    expect((await failure(getAppToken(ORG, T))).code).toBe("exchange_failed");
  });

  it("maps a transient failure in the sign-in code exchange to unavailable", async () => {
    mockAcquireByCode.mockRejectedValueOnce(new ServerError("x", "d", 500));
    expect((await failure(run())).code).toBe("unavailable");
    mockAcquireByCode.mockRejectedValueOnce(networkError());
    expect((await failure(run())).code).toBe("unavailable");
  });

  it("keeps a rejected code as exchange_failed", async () => {
    mockAcquireByCode.mockRejectedValueOnce(new ServerError("invalid_grant", "d", 400));
    expect((await failure(run())).code).toBe("exchange_failed");
  });
});

describe("buildSignInUrl failures", () => {
  const args = { orgId: ORG, state: "s", nonce: "n", codeChallenge: "c", redirectUri: REDIRECT };

  it("reports a transient failure as unavailable", async () => {
    mockGetAuthCodeUrl.mockRejectedValueOnce(new ServerError("x", "d", 503));
    expect((await failure(buildSignInUrl(args))).code).toBe("unavailable");
  });

  it("reports any other failure as exchange_failed without provider text", async () => {
    mockGetAuthCodeUrl.mockRejectedValueOnce(new Error("provider-text-secret"));
    const err = await failure(buildSignInUrl(args));
    expect(err).toBeInstanceOf(MicrosoftAuthError);
    expect(err.code).toBe("exchange_failed");
    expect(err.message).not.toContain("provider-text-secret");
    expect((err as { cause?: unknown }).cause).toBeUndefined();
  });
});

describe("buildSignInUrl", () => {
  it("asks MSAL for a PKCE URL on organizations with select_account", async () => {
    mockGetAuthCodeUrl.mockResolvedValueOnce("https://login.microsoftonline.com/x");
    const url = await buildSignInUrl({
      orgId: ORG,
      state: "s",
      nonce: "n",
      codeChallenge: "c",
      redirectUri: REDIRECT,
    });
    expect(url).toBe("https://login.microsoftonline.com/x");
    expect(mockCtor.mock.calls[0][0].auth.authority).toBe(
      "https://login.microsoftonline.com/organizations",
    );
    expect(mockGetAuthCodeUrl).toHaveBeenCalledWith({
      scopes: ["openid", "profile"],
      redirectUri: REDIRECT,
      state: "s",
      nonce: "n",
      codeChallenge: "c",
      codeChallengeMethod: "S256",
      prompt: "select_account",
    });
  });
});

describe("buildAdminConsentUrl", () => {
  it("puts the exact tenant in the path and requests the Graph default scope", async () => {
    const url = new URL(
      await buildAdminConsentUrl({
        orgId: ORG,
        tenantId: TENANT,
        state: "st",
        redirectUri: REDIRECT,
      }),
    );
    expect(url.origin).toBe("https://login.microsoftonline.com");
    expect(url.pathname).toBe(`/${TENANT}/v2.0/adminconsent`);
    expect(url.searchParams.get("client_id")).toBe("client-1");
    expect(url.searchParams.get("scope")).toBe("https://graph.microsoft.com/.default");
    expect(url.searchParams.get("state")).toBe("st");
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT);
  });

  it("refuses a tenant that is not a UUID", async () => {
    const err = await failure(
      buildAdminConsentUrl({ orgId: ORG, tenantId: "../evil", state: "s", redirectUri: REDIRECT }),
    );
    expect(err).toBeInstanceOf(MicrosoftAuthError);
  });

  it("uses the organization's own client ID in the consent URL when env credentials also exist", async () => {
    const saved = { ...process.env };
    try {
      Object.assign(process.env, {
        COPILOT_USAGE_CLIENT_ID: "client-env",
        COPILOT_USAGE_CERTIFICATE: CERT,
        COPILOT_USAGE_PRIVATE_KEY: KEY,
      });
      mockResolve.mockResolvedValue({
        clientId: "client-org",
        certificate: CERT,
        privateKey: KEY,
        source: "organization",
      });
      const url = new URL(
        await buildAdminConsentUrl({
          orgId: ORG,
          tenantId: TENANT,
          state: "st",
          redirectUri: REDIRECT,
        }),
      );
      expect(url.searchParams.get("client_id")).toBe("client-org");
      expect(mockResolve).toHaveBeenCalledWith(ORG);

      mockGetAuthCodeUrl.mockResolvedValueOnce("https://login.microsoftonline.com/x");
      await buildSignInUrl({
        orgId: ORG,
        state: "s",
        nonce: "n",
        codeChallenge: "c",
        redirectUri: REDIRECT,
      });
      expect(mockCtor.mock.calls[0][0].auth.clientId).toBe("client-org");
    } finally {
      process.env = saved;
    }
  });

  it("not_configured when the organization has no credentials", async () => {
    mockResolve.mockResolvedValue(null);
    const err = await failure(
      buildAdminConsentUrl({ orgId: ORG, tenantId: TENANT, state: "s", redirectUri: REDIRECT }),
    );
    expect(err).toBeInstanceOf(MicrosoftAuthError);
    expect(err.code).toBe("not_configured");
    expect(err.message).toBe("Add a Microsoft app registration before you connect");
    expect((await failure(getAppToken(ORG, TENANT))).code).toBe("not_configured");
    const signInArgs = {
      orgId: ORG,
      state: "s",
      nonce: "n",
      codeChallenge: "c",
      redirectUri: REDIRECT,
    };
    expect((await failure(buildSignInUrl(signInArgs))).code).toBe("not_configured");
  });

  it("not_configured when the stored credentials cannot be read", async () => {
    mockResolve.mockRejectedValue(new Error("Unsupported state or unable to authenticate data"));
    const err = await failure(getAppToken(ORG, TENANT));
    expect(err.code).toBe("not_configured");
    expect(err.message).not.toContain("Unsupported");
  });
});

describe("getAppToken", () => {
  const T1 = "aaaaaaaa-0000-0000-0000-000000000001";
  const T2 = "aaaaaaaa-0000-0000-0000-000000000002";

  it("uses the tenant authority and the cache by default", async () => {
    mockAcquireByClientCredential.mockResolvedValue({ accessToken: "tok-1" });
    await expect(getAppToken(ORG, T1)).resolves.toBe("tok-1");
    const call = mockCtor.mock.calls.find((c) => c[0].auth.authority.endsWith(T1))!;
    expect(call[0].auth.clientSecret).toBeUndefined();
    expect(mockAcquireByClientCredential).toHaveBeenLastCalledWith({
      scopes: ["https://graph.microsoft.com/.default"],
      skipCache: false,
    });
  });

  it("reuses the application per tenant so MSAL's cache works", async () => {
    mockAcquireByClientCredential.mockResolvedValue({ accessToken: "t" });
    await getAppToken(ORG, T2);
    await getAppToken(ORG, T2);
    expect(mockCtor.mock.calls.filter((c) => c[0].auth.authority.endsWith(T2))).toHaveLength(1);
  });

  it("builds a new application after eviction, whatever the case of the tenant id", async () => {
    const tenant = "aaaaaaaa-0000-0000-0000-000000000003";
    mockAcquireByClientCredential.mockResolvedValue({ accessToken: "t" });
    const built = () =>
      mockCtor.mock.calls.filter((c) => c[0].auth.authority.endsWith(tenant)).length;
    await getAppToken(ORG, tenant);
    await getAppToken(ORG, tenant.toUpperCase());
    expect(built()).toBe(1);
    evictAppToken(tenant.toUpperCase());
    await getAppToken(ORG, tenant);
    expect(built()).toBe(2);
  });

  it("caches tokens per client ID and tenant", async () => {
    const tenant = "aaaaaaaa-0000-0000-0000-000000000004";
    const other = "aaaaaaaa-0000-0000-0000-000000000005";
    const as = (clientId: string) => ({
      clientId,
      certificate: CERT,
      privateKey: KEY,
      source: "organization",
    });
    mockResolve.mockImplementation(async (orgId: number) => as(`client-${orgId}`));
    mockAcquireByClientCredential.mockResolvedValue({ accessToken: "t" });
    const built = (clientId: string, t: string) =>
      mockCtor.mock.calls.filter(
        (c) => c[0].auth.clientId === clientId && c[0].auth.authority.endsWith(t),
      ).length;

    await getAppToken(1, tenant);
    await getAppToken(1, tenant);
    await getAppToken(2, tenant);
    await getAppToken(1, other);
    expect([
      built("client-1", tenant),
      built("client-2", tenant),
      built("client-1", other),
    ]).toEqual([1, 1, 1]);

    // Evicting the tenant forgets every client of it, and no other tenant's.
    evictAppToken(tenant);
    await getAppToken(1, tenant);
    await getAppToken(2, tenant);
    await getAppToken(1, other);
    expect([
      built("client-1", tenant),
      built("client-2", tenant),
      built("client-1", other),
    ]).toEqual([2, 2, 1]);
  });

  it("builds a new client when the certificate changes under the same client ID", async () => {
    const tenant = "aaaaaaaa-0000-0000-0000-000000000006";
    const other = readFileSync(join(__dirname, "fixtures", "test-app.cert.pem"), "utf8");
    const as = (certificate: string) => ({
      clientId: "client-1",
      certificate,
      privateKey: KEY,
      source: "organization",
    });
    mockAcquireByClientCredential.mockResolvedValue({ accessToken: "t" });
    const built = () =>
      mockCtor.mock.calls.filter((c) => c[0].auth.authority.endsWith(tenant)).map((c) => c[0]);

    mockResolve.mockResolvedValue(as(CERT));
    await getAppToken(ORG, tenant);
    await getAppToken(ORG, tenant);
    expect(built()).toHaveLength(1);

    // Replaced without this process evicting anything, as in the sync worker.
    mockResolve.mockResolvedValue(as(other));
    await getAppToken(ORG, tenant);
    expect(built()).toHaveLength(2);
    expect(built()[1].auth.clientCertificate.thumbprintSha256).toBe(
      createHash("sha256").update(new X509Certificate(other).raw).digest("hex"),
    );
  });

  it("skips the cache when fresh is set", async () => {
    mockAcquireByClientCredential.mockResolvedValue({ accessToken: "t" });
    await getAppToken(ORG, T1, { fresh: true });
    expect(mockAcquireByClientCredential).toHaveBeenLastCalledWith({
      scopes: ["https://graph.microsoft.com/.default"],
      skipCache: true,
    });
  });

  it("maps a missing service principal to consent_missing without leaking text", async () => {
    mockAcquireByClientCredential.mockRejectedValueOnce(
      new ServerError("invalid_client", "AADSTS7000229 secret-detail"),
    );
    const err = await failure(getAppToken(ORG, T1));
    expect(err.code).toBe("consent_missing");
    expect(err.message).not.toContain("secret-detail");
    expect((err as { cause?: unknown }).cause).toBeUndefined();
  });

  it("maps other failures to exchange_failed", async () => {
    mockAcquireByClientCredential.mockRejectedValueOnce(new Error("boom tok-secret"));
    const err = await failure(getAppToken(ORG, T1));
    expect(err.code).toBe("exchange_failed");
    expect(err.message).not.toContain("tok-secret");
  });

  it("refuses a tenant that is not a UUID", async () => {
    expect((await failure(getAppToken(ORG, "x/../y"))).code).toBe("no_tenant");
  });
});
