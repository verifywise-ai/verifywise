import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../utils/ssoConfig.utils", () => ({
  getSSOConfigQuery: jest.fn(),
}));
jest.mock("../../utils/ssoDomain.utils", () => ({
  ...(jest.requireActual("../../utils/ssoDomain.utils") as object),
  findVerifiedDomainOrganizationQuery: jest.fn(),
  organizationsWithoutVerifiedDomainQuery: jest.fn(),
  getSoleOrganizationIdQuery: jest.fn(),
}));
jest.mock("../../utils/secretEncryption.utils", () => ({
  decryptSecret: jest.fn((v: string) => `dec(${v})`),
}));
jest.mock("../oidc.service", () => ({
  ...(jest.requireActual("../oidc.service") as object),
  getOidcLoginMetadata: jest.fn(),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn() },
  logStructured: jest.fn(),
}));

import {
  buildSsoProviders,
  discoverSsoOrganization,
  getSsoLoginMode,
} from "../ssoLoginOptions.service";
import { getSSOConfigQuery } from "../../utils/ssoConfig.utils";
import {
  findVerifiedDomainOrganizationQuery,
  getSoleOrganizationIdQuery,
  organizationsWithoutVerifiedDomainQuery,
} from "../../utils/ssoDomain.utils";
import { getOidcLoginMetadata, OidcError } from "../oidc.service";
import { logStructured } from "../../utils/logger/fileLogger";

const mockGetConfig = getSSOConfigQuery as jest.Mock<any>;
const mockFindDomain = findVerifiedDomainOrganizationQuery as jest.Mock<any>;
const mockLegacy = organizationsWithoutVerifiedDomainQuery as jest.Mock<any>;
const mockSole = getSoleOrganizationIdQuery as jest.Mock<any>;
const mockMetadata = getOidcLoginMetadata as jest.Mock<any>;

const azureRow = {
  id: 1,
  organization_id: 7,
  provider: "AzureAD",
  is_enabled: true,
  config_data: { client_id: "azure-client", client_secret: "enc", tenant_id: "tenant-1" },
};
const oidcRow = {
  id: 2,
  organization_id: 7,
  provider: "OIDC",
  is_enabled: true,
  config_data: {
    issuer_url: "https://acme.okta.com",
    client_id: "oidc-client",
    client_secret: "enc-oidc",
  },
};
const metadata = {
  authorizationEndpoint: "https://acme.okta.com/oauth2/v1/authorize",
  clientId: "oidc-client",
  scopes: "openid email profile",
  displayName: "Okta",
};

/** Answers getSSOConfigQuery(orgId, provider) from the given rows. */
function configsAre(rows: { AzureAD?: object; OIDC?: object }) {
  mockGetConfig.mockImplementation(
    async (_org: unknown, provider: unknown) => rows[provider as "AzureAD" | "OIDC"],
  );
}

describe("ssoLoginOptions.service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetConfig.mockResolvedValue(undefined);
  });

  describe("buildSsoProviders", () => {
    it("returns only Azure AD when only Azure AD is enabled", async () => {
      configsAre({ AzureAD: azureRow });
      await expect(buildSsoProviders(7)).resolves.toEqual({
        AzureAD: { tenantId: "tenant-1", clientId: "azure-client" },
      });
      expect(mockMetadata).not.toHaveBeenCalled();
    });

    it("returns only OpenID Connect when only it is enabled, with the decrypted secret", async () => {
      configsAre({ OIDC: oidcRow });
      mockMetadata.mockResolvedValue(metadata);
      await expect(buildSsoProviders(7)).resolves.toEqual({ OIDC: metadata });
      expect(mockMetadata).toHaveBeenCalledWith(
        expect.objectContaining({ client_secret: "dec(enc-oidc)" }),
      );
    });

    it("omits OpenID Connect when discovery fails and logs it", async () => {
      configsAre({ AzureAD: azureRow, OIDC: oidcRow });
      mockMetadata.mockRejectedValue(new OidcError("discovery_failed"));
      await expect(buildSsoProviders(7)).resolves.toEqual({
        AzureAD: { tenantId: "tenant-1", clientId: "azure-client" },
      });
      expect(logStructured).toHaveBeenCalledWith(
        "error",
        "OpenID Connect discovery failed for organization 7",
        expect.any(String),
        expect.any(String),
      );
    });

    it("ignores a disabled configuration", async () => {
      configsAre({
        AzureAD: { ...azureRow, is_enabled: false },
        OIDC: { ...oidcRow, is_enabled: false },
      });
      await expect(buildSsoProviders(7)).resolves.toEqual({});
      expect(mockMetadata).not.toHaveBeenCalled();
    });

    it("rethrows an unexpected error", async () => {
      configsAre({ OIDC: oidcRow });
      mockMetadata.mockRejectedValue(new Error("boom"));
      await expect(buildSsoProviders(7)).rejects.toThrow("boom");
    });
  });

  describe("discoverSsoOrganization", () => {
    it("finds the organization from a padded, mixed-case, non-ASCII email", async () => {
      mockFindDomain.mockResolvedValue(7);
      configsAre({ AzureAD: azureRow });
      await expect(discoverSsoOrganization(" Jane@Bücher.DE ")).resolves.toEqual({
        found: true,
        organizationId: 7,
        providers: { AzureAD: { tenantId: "tenant-1", clientId: "azure-client" } },
      });
      expect(mockFindDomain).toHaveBeenCalledWith("xn--bcher-kva.de");
      expect(mockGetConfig).toHaveBeenCalledWith(7, "AzureAD");
    });

    it("answers an unknown domain and a known domain with SSO off with the same body", async () => {
      mockFindDomain.mockResolvedValue(null);
      const unknown = await discoverSsoOrganization("jane@unknown.example");

      mockFindDomain.mockResolvedValue(7);
      configsAre({ AzureAD: { ...azureRow, is_enabled: false } });
      const ssoOff = await discoverSsoOrganization("jane@acme.example");

      expect(unknown).toEqual({ found: false });
      expect(JSON.stringify(ssoOff)).toBe(JSON.stringify(unknown));
    });

    it("answers found:false for an OpenID Connect-only organization whose discovery fails", async () => {
      mockFindDomain.mockResolvedValue(7);
      configsAre({ OIDC: oidcRow });
      mockMetadata.mockRejectedValue(new OidcError("discovery_failed"));
      expect(JSON.stringify(await discoverSsoOrganization("jane@acme.example"))).toBe(
        JSON.stringify({ found: false }),
      );
    });

    it("leaves out a provider that throws unexpectedly and keeps the rest", async () => {
      mockFindDomain.mockResolvedValue(7);
      configsAre({ AzureAD: azureRow, OIDC: oidcRow });
      mockMetadata.mockRejectedValue(new Error("socket hang up"));
      await expect(discoverSsoOrganization("jane@acme.example")).resolves.toEqual({
        found: true,
        organizationId: 7,
        providers: { AzureAD: { tenantId: "tenant-1", clientId: "azure-client" } },
      });
      expect(logStructured).toHaveBeenCalledWith(
        "error",
        "SSO provider OIDC unavailable for organization 7",
        expect.any(String),
        expect.any(String),
      );
    });

    it("answers found:false when the only provider throws unexpectedly", async () => {
      mockFindDomain.mockResolvedValue(7);
      configsAre({ OIDC: oidcRow });
      mockMetadata.mockRejectedValue(new Error("socket hang up"));
      expect(JSON.stringify(await discoverSsoOrganization("jane@acme.example"))).toBe(
        JSON.stringify({ found: false }),
      );
    });

    it("answers found:false when reading the configuration fails after a match", async () => {
      mockFindDomain.mockResolvedValue(7);
      mockGetConfig.mockRejectedValue(new Error("connection terminated"));
      expect(JSON.stringify(await discoverSsoOrganization("jane@acme.example"))).toBe(
        JSON.stringify({ found: false }),
      );
    });

    it.each(["", "not-an-email", "jane@", "@", "a".repeat(400) + "@acme.example"])(
      "answers found:false without a lookup for malformed input %#",
      async (email) => {
        expect(JSON.stringify(await discoverSsoOrganization(email))).toBe(
          JSON.stringify({ found: false }),
        );
        expect(mockFindDomain).not.toHaveBeenCalled();
      },
    );
  });

  describe("getSsoLoginMode", () => {
    it("answers single with the providers when there is one organization", async () => {
      mockSole.mockResolvedValue(7);
      configsAre({ AzureAD: azureRow });
      await expect(getSsoLoginMode()).resolves.toEqual({
        mode: "single",
        organizationId: 7,
        providers: { AzureAD: { tenantId: "tenant-1", clientId: "azure-client" } },
      });
      expect(mockLegacy).not.toHaveBeenCalled();
    });

    it("answers single with no providers when that organization has no SSO", async () => {
      mockSole.mockResolvedValue(7);
      await expect(getSsoLoginMode()).resolves.toEqual({
        mode: "single",
        organizationId: 7,
        providers: {},
      });
    });

    it("answers discover with the legacy organizations when there are several", async () => {
      mockSole.mockResolvedValue(null);
      mockLegacy.mockResolvedValue([{ id: 3, name: "Beta" }]);
      await expect(getSsoLoginMode()).resolves.toEqual({
        mode: "discover",
        legacyOrganizations: [{ id: 3, name: "Beta" }],
      });
      expect(mockGetConfig).not.toHaveBeenCalled();
    });
  });
});
