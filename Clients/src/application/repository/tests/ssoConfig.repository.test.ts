import { apiServices } from "../../../infrastructure/api/networkServices";

vi.mock("../../../infrastructure/api/networkServices", () => ({
  apiServices: {
    get: vi.fn(),
    put: vi.fn(),
    post: vi.fn(),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
});

describe("ssoConfig.repository", () => {
  describe("GetSsoFeatureEnabled", () => {
    it("returns true when the backend reports the feature enabled", async () => {
      vi.mocked(apiServices.get).mockResolvedValue({
        status: 200,
        statusText: "OK",
        data: { data: { enabled: true } },
      });
      const { GetSsoFeatureEnabled } = await import("../ssoConfig.repository");

      const result = await GetSsoFeatureEnabled();

      expect(apiServices.get).toHaveBeenCalledWith("ssoConfig/feature");
      expect(result).toBe(true);
    });

    it("returns false when the backend reports the feature disabled", async () => {
      vi.mocked(apiServices.get).mockResolvedValue({
        status: 200,
        statusText: "OK",
        data: { data: { enabled: false } },
      });
      const { GetSsoFeatureEnabled } = await import("../ssoConfig.repository");

      const result = await GetSsoFeatureEnabled();

      expect(result).toBe(false);
    });

    it("falls back to response.data when data.data is absent", async () => {
      vi.mocked(apiServices.get).mockResolvedValue({
        status: 200,
        statusText: "OK",
        data: { enabled: true },
      });
      const { GetSsoFeatureEnabled } = await import("../ssoConfig.repository");

      const result = await GetSsoFeatureEnabled();

      expect(result).toBe(true);
    });

    it("returns false and swallows errors when the request fails", async () => {
      vi.mocked(apiServices.get).mockRejectedValue(new Error("network error"));
      const { GetSsoFeatureEnabled } = await import("../ssoConfig.repository");

      const result = await GetSsoFeatureEnabled();

      expect(result).toBe(false);
    });

    it("caches the promise and only calls the API once across multiple calls", async () => {
      vi.mocked(apiServices.get).mockResolvedValue({
        status: 200,
        statusText: "OK",
        data: { data: { enabled: true } },
      });
      const { GetSsoFeatureEnabled } = await import("../ssoConfig.repository");

      await GetSsoFeatureEnabled();
      await GetSsoFeatureEnabled();

      expect(apiServices.get).toHaveBeenCalledTimes(1);
    });
  });

  describe("GetSsoConfig", () => {
    it("makes a get request with signal and responseType", async () => {
      vi.mocked(apiServices.get).mockResolvedValue({
        status: 200,
        statusText: "OK",
        data: { enabled: true },
      });
      const { GetSsoConfig } = await import("../ssoConfig.repository");
      const signal = new AbortController().signal;

      const result = await GetSsoConfig({ routeUrl: "ssoConfig/1", signal });

      expect(apiServices.get).toHaveBeenCalledWith("ssoConfig/1", {
        signal,
        responseType: "json",
      });
      expect(result).toEqual({ status: 200, statusText: "OK", data: { enabled: true } });
    });
  });

  describe("UpdateSsoConfig", () => {
    it("makes a put request with the body and returns response data", async () => {
      vi.mocked(apiServices.put).mockResolvedValue({
        status: 200,
        statusText: "OK",
        data: { updated: true },
      });
      const { UpdateSsoConfig } = await import("../ssoConfig.repository");

      const result = await UpdateSsoConfig({ routeUrl: "ssoConfig/1", body: { enabled: true } });

      expect(apiServices.put).toHaveBeenCalledWith("ssoConfig/1", { enabled: true }, {});
      expect(result).toEqual({ updated: true });
    });

    it("passes the toast suppression option through", async () => {
      vi.mocked(apiServices.put).mockResolvedValue({ status: 200, statusText: "OK", data: {} });
      const { UpdateSsoConfig } = await import("../ssoConfig.repository");

      await UpdateSsoConfig(
        { routeUrl: "ssoConfig/1", body: { enabled: true } },
        { suppressGlobalErrorToast: true },
      );

      expect(apiServices.put).toHaveBeenCalledWith(
        "ssoConfig/1",
        { enabled: true },
        { suppressGlobalErrorToast: true },
      );
    });
  });

  describe("ToggleSsoStatus", () => {
    it("makes a put request with the body and returns response data", async () => {
      vi.mocked(apiServices.put).mockResolvedValue({
        status: 200,
        statusText: "OK",
        data: { enabled: false },
      });
      const { ToggleSsoStatus } = await import("../ssoConfig.repository");

      const result = await ToggleSsoStatus({
        routeUrl: "ssoConfig/1/toggle",
        body: { enabled: false },
      });

      expect(apiServices.put).toHaveBeenCalledWith("ssoConfig/1/toggle", { enabled: false }, {});
      expect(result).toEqual({ enabled: false });
    });
  });

  describe("CheckSsoStatus", () => {
    it("makes a get request with the default provider when none is given", async () => {
      vi.mocked(apiServices.get).mockResolvedValue({
        status: 200,
        statusText: "OK",
        data: { data: { isEnabled: true, hasConfig: true } },
      });
      const { CheckSsoStatus } = await import("../ssoConfig.repository");

      const result = await CheckSsoStatus();

      expect(apiServices.get).toHaveBeenCalledWith("ssoConfig/check-status?provider=AzureAD");
      expect(result).toEqual({ isEnabled: true, hasConfig: true });
    });

    it("includes organizationId in the query when provided", async () => {
      vi.mocked(apiServices.get).mockResolvedValue({
        status: 200,
        statusText: "OK",
        data: { data: { isEnabled: false, hasConfig: false } },
      });
      const { CheckSsoStatus } = await import("../ssoConfig.repository");

      await CheckSsoStatus(42, "Okta");

      expect(apiServices.get).toHaveBeenCalledWith(
        "ssoConfig/check-status?provider=Okta&organizationId=42",
      );
    });

    it("falls back to response.data when data.data is absent", async () => {
      vi.mocked(apiServices.get).mockResolvedValue({
        status: 200,
        statusText: "OK",
        data: { isEnabled: true, hasConfig: true },
      });
      const { CheckSsoStatus } = await import("../ssoConfig.repository");

      const result = await CheckSsoStatus();

      expect(result).toEqual({ isEnabled: true, hasConfig: true });
    });
  });

  describe("GetSsoLoginMode", () => {
    it("reads the login mode without a global error toast", async () => {
      const mode = { mode: "discover", legacyOrganizations: [{ id: 1, name: "Org" }] };
      vi.mocked(apiServices.get).mockResolvedValue({
        status: 200,
        statusText: "OK",
        data: { data: mode },
      });
      const { GetSsoLoginMode } = await import("../ssoConfig.repository");

      const result = await GetSsoLoginMode();

      expect(apiServices.get).toHaveBeenCalledWith("ssoConfig/login-mode", {
        suppressGlobalErrorToast: true,
      });
      expect(result).toEqual(mode);
    });
  });

  describe("DiscoverSso", () => {
    it("posts the email and returns the match", async () => {
      const match = {
        found: true,
        organizationId: 4,
        providers: { AzureAD: { tenantId: "t", clientId: "c" } },
      };
      vi.mocked(apiServices.post).mockResolvedValue({
        status: 200,
        statusText: "OK",
        data: { data: match },
      });
      const { DiscoverSso } = await import("../ssoConfig.repository");

      const result = await DiscoverSso("jane@acme.com");

      expect(apiServices.post).toHaveBeenCalledWith(
        "ssoConfig/discover",
        { email: "jane@acme.com" },
        { suppressGlobalErrorToast: true },
      );
      expect(result).toEqual(match);
    });
  });

  describe("SendSsoOptions", () => {
    it("posts the email", async () => {
      vi.mocked(apiServices.post).mockResolvedValue({ status: 200, statusText: "OK", data: {} });
      const { SendSsoOptions } = await import("../ssoConfig.repository");

      await SendSsoOptions("jane@acme.com");

      expect(apiServices.post).toHaveBeenCalledWith(
        "ssoConfig/send-options",
        { email: "jane@acme.com" },
        { suppressGlobalErrorToast: true },
      );
    });
  });
});
