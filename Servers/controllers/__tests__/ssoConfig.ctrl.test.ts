import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request, Response } from "express";

jest.mock("../../utils/ssoConfig.utils", () => ({
  MASKED_SECRET: "********",
  isSSOFeatureEnabled: jest.fn(),
  getSSOConfigQuery: jest.fn(),
  saveSSOConfigQuery: jest.fn(),
  setSSOEnabledQuery: jest.fn(),
}));
jest.mock("../../utils/secretEncryption.utils", () => ({
  decryptSecret: jest.fn((v: string) => `dec(${v})`),
}));
jest.mock("../../services/oidcConfig.service", () => ({
  validateOidcConfigInput: jest.fn(),
  sameIssuer: jest.fn(() => true),
}));
jest.mock("../../services/oidc.service", () => ({
  ...(jest.requireActual("../../services/oidc.service") as object),
  normalizeIssuerUrl: jest.fn((v: string) => v),
  discoverOidc: jest.fn(),
  getOidcLoginMetadata: jest.fn(),
}));
jest.mock("../../services/ssoLoginOptions.service", () => ({
  ...(jest.requireActual("../../services/ssoLoginOptions.service") as object),
  discoverSsoOrganization: jest.fn(),
  getSsoLoginMode: jest.fn(),
  sendSsoSignInOptions: jest.fn(),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn() },
  logStructured: jest.fn(),
}));
jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (data: any) => ({ message: "OK", data }),
    201: (data: any) => ({ message: "Created", data }),
    400: (data: any) => ({ message: "Bad Request", data }),
    404: (data: any) => ({ message: "Not Found", data }),
    500: (data: any) => ({ message: "Internal Server Error", data }),
  },
}));

// The caller holds every permission; the role rule is tested against the database.
jest.mock("../../utils/rolePermissions.utils", () => ({
  invalidateRolePermissionsCache: jest.fn(),
  requestEffectivePermissions: jest.fn(async () => ({ has: () => true })),
}));

import {
  checkSSOStatus,
  discoverSSO,
  enableSSO,
  getSSOConfig,
  getSSOLoginMode,
  saveSSOConfig,
  sendSSOOptions,
} from "../ssoConfig.ctrl";
import { getSSOConfigQuery, saveSSOConfigQuery } from "../../utils/ssoConfig.utils";
import {
  discoverSsoOrganization,
  getSsoLoginMode,
  sendSsoSignInOptions,
} from "../../services/ssoLoginOptions.service";
import { decryptSecret } from "../../utils/secretEncryption.utils";
import { validateOidcConfigInput } from "../../services/oidcConfig.service";
import {
  OidcError,
  discoverOidc,
  getOidcLoginMetadata,
  normalizeIssuerUrl,
} from "../../services/oidc.service";
import { UnsafeOutboundUrlError } from "../../utils/safeOutboundUrl";

const mockGetConfig = getSSOConfigQuery as jest.MockedFunction<typeof getSSOConfigQuery>;
const mockSaveConfig = saveSSOConfigQuery as jest.MockedFunction<typeof saveSSOConfigQuery>;

const mockValidate = validateOidcConfigInput as jest.Mock<any>;
const mockDiscover = discoverOidc as jest.Mock<any>;
const mockMetadata = getOidcLoginMetadata as jest.Mock<any>;
const mockNormalize = normalizeIssuerUrl as jest.Mock<any>;
const mockDiscoverOrg = discoverSsoOrganization as jest.Mock<any>;
const mockLoginMode = getSsoLoginMode as jest.Mock<any>;

function createReq(overrides?: Partial<Request>): Request {
  return {
    organizationId: 1,
    query: { provider: "AzureAD" },
    body: {},
    t: jest.fn((key: string) => key),
    ...overrides,
  } as any;
}

function createRes(): any {
  const res: any = {};
  res.status = jest.fn<any>().mockReturnValue(res);
  res.json = jest.fn<any>().mockReturnValue(res);
  return res;
}

// getSSOConfigQuery/saveSSOConfigQuery run raw sequelize.query() under the
// hood, so at runtime they resolve to plain objects, not Sequelize model
// instances with a .toJSON() method. These POJOs are what the mocks below
// simulate (regression test for #4219).
const rawRow = {
  id: 1,
  organization_id: 1,
  provider: "AzureAD",
  is_enabled: false,
  config_data: {
    client_id: "client-1",
    client_secret: "top-secret",
    tenant_id: "tenant-1",
  },
};

describe("ssoConfig.ctrl", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("getSSOConfig", () => {
    it("does not crash on a plain-object row and masks the secret", async () => {
      mockGetConfig.mockResolvedValue(rawRow as any);

      const req = createReq();
      const res = createRes();

      await getSSOConfig(req, res as Response);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: {
          ...rawRow,
          config_data: { ...rawRow.config_data, client_secret: "********" },
        },
      });
    });

    it("returns 404 when no config exists", async () => {
      mockGetConfig.mockResolvedValue(undefined);

      const req = createReq();
      const res = createRes();

      await getSSOConfig(req, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
    });
  });

  describe("saveSSOConfig", () => {
    it("does not crash on a plain-object row and masks the secret", async () => {
      mockSaveConfig.mockResolvedValue(rawRow as any);

      const req = createReq({ body: rawRow.config_data });
      const res = createRes();

      await saveSSOConfig(req, res as Response);

      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        message: "Created",
        data: {
          ...rawRow,
          config_data: { ...rawRow.config_data, client_secret: "********" },
        },
      });
    });
  });

  describe("OIDC", () => {
    const oidcBody = {
      issuer_url: "https://acme.okta.com/oauth2/default/",
      client_id: "cid",
      client_secret: "********",
      default_role: "Editor",
    };
    const validated = {
      issuer_url: "https://acme.okta.com/oauth2/default/",
      client_id: "cid",
      client_secret: "dec(enc-secret)",
      default_role: "Editor",
    };
    const storedRow = {
      id: 7,
      organization_id: 1,
      provider: "OIDC",
      is_enabled: true,
      config_data: { ...validated, client_secret: "enc-secret" },
    };
    const oidcReq = (o: Partial<Request> = {}) =>
      createReq({ query: { provider: "OIDC" }, body: oidcBody, ...o });

    beforeEach(() => {
      mockValidate.mockReset();
      mockDiscover.mockReset();
      mockMetadata.mockReset();
      mockNormalize.mockReset();
      mockNormalize.mockImplementation((v: string) => v.replace(/\/+$/, ""));
      mockDiscover.mockResolvedValue({});
      mockGetConfig.mockReset();
      mockSaveConfig.mockReset();
    });

    describe("saveSSOConfig", () => {
      it("saves a new config, stores the normalized issuer and responds masked with 200", async () => {
        mockGetConfig.mockResolvedValue(undefined);
        mockValidate.mockReturnValue({
          ok: true,
          config: { ...validated, client_secret: "typed-secret" },
        });
        mockSaveConfig.mockResolvedValue({
          ...storedRow,
          config_data: { ...validated, client_secret: "enc" },
        } as any);
        const res = createRes();
        await saveSSOConfig(oidcReq({ body: { ...oidcBody, client_secret: "typed-secret" } }), res);
        expect(mockValidate).toHaveBeenCalledWith(expect.anything(), undefined);
        expect(mockDiscover).toHaveBeenCalledWith(
          "https://acme.okta.com/oauth2/default",
          "cid",
          "typed-secret",
        );
        expect(mockSaveConfig).toHaveBeenCalledWith(
          1,
          "OIDC",
          expect.objectContaining({ issuer_url: "https://acme.okta.com/oauth2/default" }),
        );
        expect(res.status).toHaveBeenCalledWith(200);
        const body = JSON.stringify(res.json.mock.calls[0][0]);
        expect(body).not.toContain("typed-secret");
        expect(body).toContain("********");
      });

      it("re-saves with the masked secret: passes the existing decrypted config, re-runs discovery", async () => {
        mockGetConfig.mockResolvedValue(storedRow as any);
        mockValidate.mockReturnValue({ ok: true, config: validated });
        mockSaveConfig.mockResolvedValue(storedRow as any);
        const res = createRes();
        await saveSSOConfig(oidcReq(), res);
        expect(mockValidate).toHaveBeenCalledWith(
          oidcBody,
          expect.objectContaining({ client_secret: "dec(enc-secret)" }),
        );
        expect(mockDiscover).toHaveBeenCalledWith(
          "https://acme.okta.com/oauth2/default",
          "cid",
          "dec(enc-secret)",
        );
        expect(res.status).toHaveBeenCalledWith(200);
        const body = JSON.stringify(res.json.mock.calls[0][0]);
        expect(body).not.toContain("enc-secret");
        expect(body).not.toContain("dec(");
      });

      it("returns 400 when validation fails and does not discover or save", async () => {
        mockGetConfig.mockResolvedValue(undefined);
        mockValidate.mockReturnValue({ ok: false, message: "client_secret is required" });
        const res = createRes();
        await saveSSOConfig(oidcReq(), res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(mockDiscover).not.toHaveBeenCalled();
        expect(mockSaveConfig).not.toHaveBeenCalled();
      });

      it("returns 400 for an unsafe issuer URL from normalization", async () => {
        mockGetConfig.mockResolvedValue(undefined);
        mockValidate.mockReturnValue({ ok: true, config: validated });
        mockNormalize.mockImplementation(() => {
          throw new UnsafeOutboundUrlError("nope", "invalid_protocol" as any);
        });
        const res = createRes();
        await saveSSOConfig(oidcReq(), res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(mockSaveConfig).not.toHaveBeenCalled();
      });

      it.each([
        [
          "UnsafeOutboundUrlError",
          () => new UnsafeOutboundUrlError("blocked", "private_address" as any),
        ],
        ["discovery_failed", () => new OidcError("discovery_failed")],
        ["issuer_mismatch", () => new OidcError("issuer_mismatch")],
      ])("returns 400 and saves nothing when discovery throws %s", async (_n, make) => {
        mockGetConfig.mockResolvedValue(undefined);
        mockValidate.mockReturnValue({ ok: true, config: validated });
        mockDiscover.mockRejectedValue(make());
        const res = createRes();
        await saveSSOConfig(oidcReq(), res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(mockSaveConfig).not.toHaveBeenCalled();
      });

      it("rethrows an unexpected discovery error as 500", async () => {
        mockGetConfig.mockResolvedValue(undefined);
        mockValidate.mockReturnValue({ ok: true, config: validated });
        mockDiscover.mockRejectedValue(new Error("boom"));
        const res = createRes();
        await saveSSOConfig(oidcReq(), res);
        expect(res.status).toHaveBeenCalledWith(500);
      });

      it("passes the validator's key and vars to req.t for a limit failure", async () => {
        mockGetConfig.mockResolvedValue(undefined);
        mockValidate.mockReturnValue({
          ok: false,
          message: "display_name must be at most {max} characters",
          vars: { max: 40 },
        });
        const req = oidcReq();
        const res = createRes();
        await saveSSOConfig(req, res);
        expect(req.t).toHaveBeenCalledWith("display_name must be at most {max} characters", {
          max: 40,
        });
        expect(res.status).toHaveBeenCalledWith(400);
      });

      it("returns 400 for an unsupported provider", async () => {
        const res = createRes();
        await saveSSOConfig(oidcReq({ query: { provider: "Okta" } as any }), res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(mockSaveConfig).not.toHaveBeenCalled();
      });
    });

    describe("getSSOConfig", () => {
      it("masks the secret and returns 404 when missing", async () => {
        mockGetConfig.mockResolvedValue(storedRow as any);
        const res = createRes();
        await getSSOConfig(oidcReq(), res);
        expect(res.status).toHaveBeenCalledWith(200);
        const body = JSON.stringify(res.json.mock.calls[0][0]);
        expect(body).not.toContain("enc-secret");
        expect(body).toContain("********");

        mockGetConfig.mockResolvedValue(undefined);
        const res2 = createRes();
        await getSSOConfig(oidcReq(), res2);
        expect(res2.status).toHaveBeenCalledWith(404);
      });

      it("returns 400 for provider=Okta", async () => {
        const res = createRes();
        await getSSOConfig(oidcReq({ query: { provider: "Okta" } as any }), res);
        expect(res.status).toHaveBeenCalledWith(400);
      });
    });

    describe("enableSSO", () => {
      it("accepts provider=OIDC", async () => {
        const res = createRes();
        await enableSSO(oidcReq(), res);
        expect(res.status).toHaveBeenCalledWith(200);
      });
    });

    describe("checkSSOStatus", () => {
      const statusReq = (query: Record<string, string>) => createReq({ query } as any);

      it("returns the login metadata for an enabled org", async () => {
        mockGetConfig.mockResolvedValue(storedRow as any);
        mockMetadata.mockResolvedValue({
          authorizationEndpoint: "https://acme.okta.com/oauth2/v1/authorize",
          clientId: "cid",
          scopes: "openid email profile",
          displayName: "Okta",
        });
        const res = createRes();
        await checkSSOStatus(statusReq({ provider: "OIDC", organizationId: "1" }), res);
        expect(mockMetadata).toHaveBeenCalledWith(
          expect.objectContaining({ client_secret: "dec(enc-secret)" }),
        );
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({
          message: "OK",
          data: {
            isEnabled: true,
            hasConfig: true,
            organizationId: 1,
            authorizationEndpoint: "https://acme.okta.com/oauth2/v1/authorize",
            clientId: "cid",
            scopes: "openid email profile",
            displayName: "Okta",
          },
        });
        expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain("secret");
      });

      it("answers a disabled org config like a missing one, without discovery", async () => {
        mockGetConfig.mockResolvedValue({ ...storedRow, is_enabled: false } as any);
        const res = createRes();
        await checkSSOStatus(statusReq({ provider: "OIDC", organizationId: "1" }), res);
        expect(res.json).toHaveBeenCalledWith({
          message: "OK",
          data: { isEnabled: false, hasConfig: false },
        });
        expect(mockMetadata).not.toHaveBeenCalled();
      });

      it.each([
        ["OidcError", () => new OidcError("discovery_failed")],
        [
          "UnsafeOutboundUrlError",
          () => new UnsafeOutboundUrlError("blocked", "private_address" as any),
        ],
      ])("maps a %s from discovery to a 200 discovery_failed", async (_n, make) => {
        mockGetConfig.mockResolvedValue(storedRow as any);
        mockMetadata.mockRejectedValue(make());
        const res = createRes();
        await checkSSOStatus(statusReq({ provider: "OIDC", organizationId: "1" }), res);
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({
          message: "OK",
          data: { isEnabled: false, hasConfig: true, error: "discovery_failed" },
        });
      });

      it("maps a decryption failure to a 200 discovery_failed", async () => {
        mockGetConfig.mockResolvedValue(storedRow as any);
        (decryptSecret as jest.Mock<any>).mockImplementationOnce(() => {
          throw new Error("bad key");
        });
        const res = createRes();
        await checkSSOStatus(statusReq({ provider: "OIDC", organizationId: "1" }), res);
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({
          message: "OK",
          data: { isEnabled: false, hasConfig: true, error: "discovery_failed" },
        });
        expect(mockMetadata).not.toHaveBeenCalled();
      });

      it("does not leak the error message on a 500", async () => {
        mockGetConfig.mockResolvedValue(storedRow as any);
        mockMetadata.mockRejectedValue(new Error("secret-internal-detail"));
        const res = createRes();
        await checkSSOStatus(statusReq({ provider: "OIDC", organizationId: "1" }), res);
        expect(res.status).toHaveBeenCalledWith(500);
        expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain("secret-internal-detail");
      });

      it.each([{ provider: "OIDC" }, { provider: "AzureAD" }, { organizationId: "abc" }])(
        "answers not enabled without a usable organizationId and reads no config (%o)",
        async (query) => {
          const res = createRes();
          await checkSSOStatus(statusReq(query), res);
          expect(res.status).toHaveBeenCalledWith(200);
          expect(res.json).toHaveBeenCalledWith({
            message: "OK",
            data: { isEnabled: false, hasConfig: false },
          });
          expect(mockGetConfig).not.toHaveBeenCalled();
        },
      );

      it("keeps the Azure AD fields for an enabled org", async () => {
        mockGetConfig.mockResolvedValue({ ...rawRow, is_enabled: true } as any);
        const res = createRes();
        await checkSSOStatus(statusReq({ provider: "AzureAD", organizationId: "1" }), res);
        expect(mockGetConfig).toHaveBeenCalledWith(1, "AzureAD");
        expect(res.json).toHaveBeenCalledWith({
          message: "OK",
          data: {
            isEnabled: true,
            hasConfig: true,
            organizationId: 1,
            tenantId: "tenant-1",
            clientId: "client-1",
          },
        });
        expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain("top-secret");
      });

      it("returns 400 for provider=Okta", async () => {
        const res = createRes();
        await checkSSOStatus(statusReq({ provider: "Okta" }), res);
        expect(res.status).toHaveBeenCalledWith(400);
      });
    });

    describe("discoverSSO", () => {
      it("passes the email through and answers 200 with the result", async () => {
        const result = { found: true, organizationId: 1, providers: { AzureAD: {} } };
        mockDiscoverOrg.mockResolvedValue(result);
        const res = createRes();
        await discoverSSO(createReq({ body: { email: "jane@acme.example" } }), res);
        expect(mockDiscoverOrg).toHaveBeenCalledWith("jane@acme.example");
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({ message: "OK", data: result });
      });

      it.each([undefined, null, 42, ["a@b.c"], { email: "a@b.c" }])(
        "answers found:false for a non-string email (%p) without a lookup",
        async (email) => {
          const res = createRes();
          await discoverSSO(createReq({ body: { email } }), res);
          expect(mockDiscoverOrg).not.toHaveBeenCalled();
          expect(res.status).toHaveBeenCalledWith(200);
          expect(res.json).toHaveBeenCalledWith({ message: "OK", data: { found: false } });
        },
      );

      it("answers found:false without a body", async () => {
        const res = createRes();
        await discoverSSO(createReq({ body: undefined }), res);
        expect(res.json).toHaveBeenCalledWith({ message: "OK", data: { found: false } });
      });

      it("does not leak the error message on a 500", async () => {
        mockDiscoverOrg.mockRejectedValue(new Error("secret-internal-detail"));
        const res = createRes();
        await discoverSSO(createReq({ body: { email: "jane@acme.example" } }), res);
        expect(res.status).toHaveBeenCalledWith(500);
        expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain("secret-internal-detail");
      });
    });

    describe("sendSSOOptions", () => {
      const mockSend = sendSsoSignInOptions as jest.Mock<any>;

      it.each(["sent", "none", "capped"])(
        "answers 200 {} before the service resolves (%s)",
        async (outcome) => {
          let resolve!: (v: string) => void;
          mockSend.mockReturnValue(new Promise((r) => (resolve = r)));
          const res = createRes();
          sendSSOOptions(createReq({ body: { email: "jane@acme.example" } }), res);
          expect(res.status).toHaveBeenCalledWith(200);
          expect(res.json).toHaveBeenCalledWith({ message: "OK", data: {} });
          expect(mockSend).not.toHaveBeenCalled();
          await new Promise((r) => setImmediate(r));
          expect(mockSend).toHaveBeenCalledWith("jane@acme.example");
          resolve(outcome);
        },
      );

      it("answers 200 {} and sends nothing for a non-string email", async () => {
        const res = createRes();
        sendSSOOptions(createReq({ body: { email: 42 } }), res);
        await new Promise((r) => setImmediate(r));
        expect(res.json).toHaveBeenCalledWith({ message: "OK", data: {} });
        expect(mockSend).not.toHaveBeenCalled();
      });

      it("answers 200 {} even when sending fails", async () => {
        mockSend.mockRejectedValue(new Error("smtp down"));
        const res = createRes();
        sendSSOOptions(createReq({ body: { email: "jane@acme.example" } }), res);
        await new Promise((r) => setImmediate(r));
        expect(res.status).toHaveBeenCalledTimes(1);
        expect(res.status).toHaveBeenCalledWith(200);
      });
    });

    describe("getSSOLoginMode", () => {
      it("answers 200 with the login mode", async () => {
        const mode = { mode: "discover", legacyOrganizations: [{ id: 2, name: "Beta" }] };
        mockLoginMode.mockResolvedValue(mode);
        const res = createRes();
        await getSSOLoginMode(createReq(), res);
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({ message: "OK", data: mode });
      });

      it("does not leak the error message on a 500", async () => {
        mockLoginMode.mockRejectedValue(new Error("secret-internal-detail"));
        const res = createRes();
        await getSSOLoginMode(createReq(), res);
        expect(res.status).toHaveBeenCalledWith(500);
        expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain("secret-internal-detail");
      });
    });
  });
});
