import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../../../env.vars", () => ({
  ENV_VARs: { URL: "http://localhost:3000" },
}));

vi.mock("../../../application/redux/store", () => ({
  store: {
    getState: vi.fn(),
    dispatch: vi.fn(),
  },
  persistor: { flush: vi.fn(() => Promise.resolve()) },
}));

const sessionClaims = {
  id: 1,
  roleName: "Admin",
  organizationId: 1,
  tenantId: "tenant-1",
  isSuperAdmin: false,
};

vi.mock("../../../application/redux/auth/authSlice", () => ({
  clearAuthState: vi.fn(() => ({ type: "auth/clearAuthState" })),
  setSession: vi.fn((claims: unknown) => ({ type: "auth/setSession", payload: claims })),
}));

vi.mock("../../../i18n/domTranslator", () => ({
  getLanguage: vi.fn(() => "en"),
  translateKey: vi.fn((key: string) => key),
}));

import { CanceledError, type AxiosError } from "axios";
import CustomAxios, { showAlert, setShowAlertCallback } from "../customAxios";
import { store } from "../../../application/redux/store";
import { queryClient } from "../../../application/config/queryClient";
import { translateKey } from "../../../i18n/domTranslator";

const mockStore = vi.mocked(store);

const DE: Record<string, string> = {
  "Error": "Fehler",
  "An error occurred. Please try again later":
    "Ein Fehler ist aufgetreten. Bitte versuchen Sie es später erneut",
};

describe("customAxios", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(translateKey).mockImplementation((key: string) => key);
    setShowAlertCallback(null as any);
    mockStore.getState.mockReturnValue({
      auth: { session: sessionClaims },
    } as any);
  });

  describe("request interceptor", () => {
    it("sends cookies with credentials and marks session requests without adding a Bearer header", async () => {
      expect(CustomAxios.defaults.withCredentials).toBe(true);
      const config = await (CustomAxios.interceptors.request as any).handlers[0].fulfilled({
        headers: {} as any,
        url: "/some-endpoint",
      });
      expect(config.headers.Authorization).toBeUndefined();
      expect(config._sentWithSession).toBe(true);
    });

    it("echoes the csrfToken cookie on state-changing requests", async () => {
      document.cookie = "csrfToken=test-csrf-123; path=/";
      const config = await (CustomAxios.interceptors.request as any).handlers[0].fulfilled({
        method: "post",
        headers: {} as any,
        url: "/some-endpoint",
      });
      expect(config.headers["x-csrf-token"]).toBe("test-csrf-123");
      document.cookie = "csrfToken=; Max-Age=0; path=/";
    });

    it("falls back to the session's CSRF token when the cookie is on another hostname", async () => {
      document.cookie = "csrfToken=; Max-Age=0; path=/";
      mockStore.getState.mockReturnValue({
        auth: { session: { ...sessionClaims, csrfToken: "from-session" } },
      } as any);
      const config = await (CustomAxios.interceptors.request as any).handlers[0].fulfilled({
        method: "post",
        headers: {} as any,
        url: "/some-endpoint",
      });
      expect(config.headers["x-csrf-token"]).toBe("from-session");
    });

    it("does not add Authorization header for reset-password endpoint", async () => {
      const config = await (CustomAxios.interceptors.request as any).handlers[0].fulfilled({
        headers: {} as any,
        url: "/users/reset-password",
      });
      expect(config.headers.Authorization).toBeUndefined();
    });

    it("does not add Authorization header for register endpoint", async () => {
      const config = await (CustomAxios.interceptors.request as any).handlers[0].fulfilled({
        headers: {} as any,
        url: "/users/register",
      });
      expect(config.headers.Authorization).toBeUndefined();
    });

    it("sends withCredentials on the shared instance for login endpoint", () => {
      expect(CustomAxios.defaults.withCredentials).toBe(true);
    });

    it("sends the user's local date, for days the server records for them", async () => {
      const config = await (CustomAxios.interceptors.request as any).handlers[0].fulfilled({
        headers: {} as any,
        url: "/ai-incident-managements/1",
      });
      expect(config.headers["X-Client-Date"]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  describe("showAlert / setShowAlertCallback", () => {
    it("does nothing when no callback is set", () => {
      setShowAlertCallback(null as any);
      expect(() => showAlert({ variant: "error", body: "test" })).not.toThrow();
    });

    it("calls the callback when set", () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);
      showAlert({ variant: "success", body: "Done" });
      expect(callback).toHaveBeenCalledWith({ variant: "success", body: "Done" });
    });
  });

  describe("response interceptor global error toast", () => {
    const rejected = (CustomAxios.interceptors.response as any).handlers[0].rejected;

    it("shows a translated error toast for HTTP 5xx responses", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = {
        config: { url: "/test" },
        response: { status: 500, data: { message: "Server error" } },
        message: "Internal Server Error",
      };

      await expect(rejected(error)).rejects.toEqual(error);
      expect(callback).toHaveBeenCalledWith({
        variant: "error",
        title: "Error",
        body: "An error occurred. Please try again later",
      });
    });

    it("shows a translated error toast for network errors", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = {
        config: { url: "/test" },
        response: undefined,
        request: {},
        message: "Network Error",
      };

      await expect(rejected(error)).rejects.toEqual(error);
      expect(callback).toHaveBeenCalledWith({
        variant: "error",
        title: "Error",
        body: "An error occurred. Please try again later",
      });
    });

    it("translates the toast body when the active language is not English", async () => {
      vi.mocked(translateKey).mockImplementation((key: string) => DE[key] ?? key);
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = {
        config: { url: "/test" },
        response: { status: 503, data: {} },
        message: "Service Unavailable",
      };

      await expect(rejected(error)).rejects.toEqual(error);
      expect(callback).toHaveBeenCalledWith({
        variant: "error",
        title: "Fehler",
        body: "Ein Fehler ist aufgetreten. Bitte versuchen Sie es später erneut",
      });
    });

    it("shows a translated toast with the envelope detail for 4xx client errors", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);

      // Standardized 4xx envelope: reason phrase in `message`, detail in `data`
      const error = {
        config: { url: "/test" },
        response: { status: 400, data: { message: "Bad Request", data: "Name is required" } },
        message: "Bad Request",
      };

      await expect(rejected(error)).rejects.toEqual(error);
      expect(callback).toHaveBeenCalledWith({
        variant: "error",
        title: "Error",
        body: "Name is required",
      });
    });

    it("reads the JSON error body of a download request (Blob) for the toast", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);
      const body = new Blob([JSON.stringify({ message: "Bad Request", data: "Bad filter" })], {
        type: "application/json",
      });
      const error = {
        config: { url: "/audit-ledger/export", responseType: "blob" },
        response: { status: 400, data: body },
        message: "Bad Request",
      };

      await expect(rejected(error)).rejects.toBeDefined();
      expect(callback).toHaveBeenCalledWith({
        variant: "error",
        title: "Error",
        body: "Bad filter",
      });
    });

    it("falls back to the top-level message for legacy raw 4xx bodies", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = {
        config: { url: "/test" },
        response: { status: 409, data: { message: "Already exists" } },
        message: "Conflict",
      };

      await expect(rejected(error)).rejects.toEqual(error);
      expect(callback).toHaveBeenCalledWith({
        variant: "error",
        title: "Error",
        body: "Already exists",
      });
    });

    it("does not show a toast for the custom fields options_in_use 409 (the page asks where to move answers)", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = {
        config: { url: "/custom-fields/definitions/5" },
        response: {
          status: 409,
          data: {
            message: "Conflict",
            data: { message: "Some removed options are in use.", code: "options_in_use" },
          },
        },
        message: "Conflict",
      };

      await expect(rejected(error)).rejects.toEqual(error);
      expect(callback).not.toHaveBeenCalled();
    });

    it("leaves only a 409 on POST create-ai-app to the modal", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);
      const failure = (method: string, status: number) => ({
        config: { url: "/v1/projects/5/create-ai-app", method },
        response: { status, data: { message: "Failed", data: "Name taken" } },
        message: "Failed",
      });

      const taken = failure("post", 409);
      await expect(rejected(taken)).rejects.toEqual(taken);
      expect(callback).not.toHaveBeenCalled();

      for (const other of [failure("post", 400), failure("get", 409)]) {
        await expect(rejected(other)).rejects.toEqual(other);
      }
      expect(callback).toHaveBeenCalledTimes(2);
    });

    it("does not show a toast when the request opted out with suppressGlobalErrorToast", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);

      for (const status of [409, 400, 500]) {
        const error = {
          config: { url: "/ai-incident-managements/42", suppressGlobalErrorToast: true },
          response: { status, data: { message: "Conflict", data: { code: "CONFLICT" } } },
          message: "Failed",
        };
        await expect(rejected(error)).rejects.toEqual(error);
      }
      expect(callback).not.toHaveBeenCalled();
    });

    it.each(["/modelInventory", "/vendors", "/policies", "/tasks?page=1", "/training"])(
      "still toasts a list GET %s that did not opt out (other screens rely on the toast)",
      async (url) => {
        const callback = vi.fn();
        setShowAlertCallback(callback);

        const error = {
          config: { url, method: "get" },
          response: { status: 500, data: { message: "Server error" } },
          message: "Internal Server Error",
        };

        await expect(rejected(error)).rejects.toEqual(error);
        expect(callback).toHaveBeenCalledWith({
          variant: "error",
          title: "Error",
          body: "An error occurred. Please try again later",
        });
      },
    );

    it("does not toast a list GET that opted out with suppressGlobalErrorToast", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = {
        config: { url: "/vendors", method: "get", suppressGlobalErrorToast: true },
        response: { status: 500, data: { message: "Server error" } },
        message: "Internal Server Error",
      };

      await expect(rejected(error)).rejects.toEqual(error);
      expect(callback).not.toHaveBeenCalled();
    });

    it("still toasts the same incident 409 when the request did not opt out", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = {
        config: { url: "/ai-incident-managements/42" },
        response: {
          status: 409,
          data: { message: "Conflict", data: { message: "Changed", code: "CONFLICT" } },
        },
        message: "Conflict",
      };

      await expect(rejected(error)).rejects.toEqual(error);
      expect(callback).toHaveBeenCalled();
    });

    it("does not show a toast for 404 (callers handle it as empty state)", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = {
        config: { url: "/test" },
        response: { status: 404, data: { message: "Not Found", data: "Resource not found" } },
        message: "Not Found",
      };

      await expect(rejected(error)).rejects.toEqual(error);
      expect(callback).not.toHaveBeenCalled();
    });

    it("matches the 403 org-mismatch logout flow on the envelope `data` detail", async () => {
      vi.useFakeTimers();
      // performLogout assigns window.location.href, which jsdom cannot navigate.
      const originalLocation = window.location;
      Object.defineProperty(window, "location", {
        configurable: true,
        writable: true,
        value: { href: "", assign: vi.fn() },
      });
      mockStore.getState.mockReturnValue({ auth: { session: sessionClaims } } as any);
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = {
        config: { url: "/test", headers: {} },
        response: {
          status: 403,
          data: { message: "Forbidden", data: "User does not belong to this organization" },
        },
        message: "Forbidden",
      };

      await expect(rejected(error)).rejects.toThrow("User does not belong to this organization");
      expect(callback).toHaveBeenCalledWith({
        variant: "info",
        title: "Access Denied",
        body: "Please login again to continue.",
      });
      // Let the scheduled logout finish, so the next test starts logged in.
      await vi.runAllTimersAsync();
      vi.useRealTimers();
      Object.defineProperty(window, "location", {
        configurable: true,
        writable: true,
        value: originalLocation,
      });
    });

    it("logs out on the auth middleware's 401 to a session request (account deleted)", async () => {
      vi.useFakeTimers();
      const originalLocation = window.location;
      Object.defineProperty(window, "location", {
        configurable: true,
        writable: true,
        value: { href: "", assign: vi.fn() },
      });
      mockStore.getState.mockReturnValue({ auth: { session: sessionClaims } } as any);
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = {
        config: { url: "/test", headers: {}, _sentWithSession: true },
        response: {
          status: 401,
          data: { message: "Unauthorized", data: { message: "Unauthorized **" } },
        },
        message: "Unauthorized",
      };

      await expect(rejected(error)).rejects.toThrow("Unauthorized **");
      expect(callback).toHaveBeenCalledTimes(1);
      expect(callback).toHaveBeenCalledWith({
        variant: "info",
        title: "Access Denied",
        body: "Please login again to continue.",
      });
      await vi.runAllTimersAsync();
      vi.useRealTimers();
      Object.defineProperty(window, "location", {
        configurable: true,
        writable: true,
        value: originalLocation,
      });
    });

    it("keeps the session on a 401 to a request sent with an emailed link's token", async () => {
      mockStore.getState.mockReturnValue({ auth: { session: sessionClaims } } as any);
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = {
        config: { url: "/users/reset-password", headers: {} },
        response: {
          status: 401,
          data: { message: "Unauthorized", data: { message: "Unauthorized **" } },
        },
        message: "Unauthorized",
      };

      await expect(rejected(error)).rejects.toEqual(error);
      expect(callback).not.toHaveBeenCalledWith(
        expect.objectContaining({ title: "Access Denied" }),
      );
    });

    // Hooks that abort in-flight requests on cleanup (the assessment hooks do)
    // reject with a CanceledError that carries no response. That is the caller
    // walking away, not a failure — it must not reach the user as an error toast.
    it("does not show a toast when the request was canceled", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = new CanceledError("canceled");
      (error as AxiosError).config = { url: "/test" } as AxiosError["config"];

      await expect(rejected(error)).rejects.toEqual(error);
      expect(callback).not.toHaveBeenCalled();
    });

    it("does not show a toast when the request was aborted via AbortSignal", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);

      const error = {
        config: { url: "/test" },
        response: undefined,
        code: "ERR_CANCELED",
        message: "canceled",
      };

      await expect(rejected(error)).rejects.toEqual(error);
      expect(callback).not.toHaveBeenCalled();
    });
  });

  describe("forced logout clears the query cache", () => {
    const rejected = (CustomAxios.interceptors.response as any).handlers[0].rejected;
    const originalLocation = window.location;
    const mockAssign = vi.fn();

    beforeEach(() => {
      queryClient.setQueryData(["projects"], [{ id: 1, name: "Previous user's project" }]);
      // A forced logout loads /login as a new page, which jsdom cannot do.
      mockAssign.mockClear();
      Object.defineProperty(window, "location", {
        configurable: true,
        writable: true,
        value: { href: "", assign: mockAssign },
      });
      mockStore.getState.mockReturnValue({ auth: { session: sessionClaims } } as any);
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      queryClient.clear();
      Object.defineProperty(window, "location", {
        configurable: true,
        writable: true,
        value: originalLocation,
      });
    });

    it("clears auth and the cache when a 403 org mismatch logs the user out", async () => {
      vi.useFakeTimers();

      const error = {
        config: { url: "/test", headers: {} },
        response: {
          status: 403,
          data: { message: "Forbidden", data: "User does not belong to this organization" },
        },
        message: "Forbidden",
      };

      await expect(rejected(error)).rejects.toThrow("User does not belong to this organization");
      // Nothing is cleared until the scheduled logout runs.
      expect(queryClient.getQueryData(["projects"])).toBeDefined();

      await vi.advanceTimersByTimeAsync(1000);

      expect(mockStore.dispatch).toHaveBeenCalledWith({ type: "auth/clearAuthState" });
      expect(queryClient.getQueryData(["projects"])).toBeUndefined();
      expect(mockAssign).toHaveBeenCalledWith("/login");
    });

    it.each([
      [401, "Invalid refresh token"],
      [400, "Refresh token is required"],
    ])("shows no toast when the refresh itself is rejected with %i", async (status, detail) => {
      // The request that ran the refresh ends the session and reloads; the
      // refresh call's own error is not news to the user.
      const alert = vi.fn();
      setShowAlertCallback(alert);
      const error = {
        config: { url: "/users/refresh-token", headers: {} },
        response: { status, data: { message: "Error", data: detail } },
        message: detail,
      };

      await expect(rejected(error)).rejects.toBe(error);

      expect(alert).not.toHaveBeenCalled();
      setShowAlertCallback(null as any);
    });

    it("ignores a 403 that arrives after the session was already cleared", async () => {
      vi.useFakeTimers();
      const alert = vi.fn();
      setShowAlertCallback(alert);
      mockStore.getState.mockReturnValue({ auth: { session: null } } as any);
      const error = {
        config: { url: "/test", headers: {} },
        response: {
          status: 403,
          data: { message: "Forbidden", data: "User does not belong to this organization" },
        },
        message: "Forbidden",
      };

      await expect(rejected(error)).rejects.toThrow("User does not belong to this organization");
      await vi.advanceTimersByTimeAsync(1000);

      expect(alert).not.toHaveBeenCalled();
      expect(mockAssign).not.toHaveBeenCalled();
      setShowAlertCallback(null as any);
    });

    it("logs out once when several requests fail with the 403 at the same time", async () => {
      vi.useFakeTimers();
      const alert = vi.fn();
      setShowAlertCallback(alert);
      const error = () => ({
        config: { url: "/test", headers: {} },
        response: {
          status: 403,
          data: { message: "Forbidden", data: "User does not belong to this organization" },
        },
        message: "Forbidden",
      });

      await Promise.allSettled([rejected(error()), rejected(error()), rejected(error())]);
      await vi.advanceTimersByTimeAsync(1000);

      expect(alert).toHaveBeenCalledTimes(1);
      const logouts = mockStore.dispatch.mock.calls.filter(
        ([action]: any[]) => action?.type === "auth/clearAuthState",
      );
      expect(logouts).toHaveLength(1);
      setShowAlertCallback(null as any);
    });

    it("clears auth and the cache when the token refresh is rejected with 406", async () => {
      vi.useFakeTimers();
      const refreshError = { isAxiosError: true, response: { status: 406 }, message: "Expired" };
      const postSpy = vi.spyOn(CustomAxios, "post").mockRejectedValueOnce(refreshError);

      const error = {
        config: { url: "/test", headers: {} },
        response: { status: 406, data: { message: "Not Acceptable" } },
        message: "Not Acceptable",
      };

      await expect(rejected(error)).rejects.toBe(refreshError);

      expect(postSpy).toHaveBeenCalledWith(
        "/users/refresh-token",
        {},
        { withCredentials: true, suppressGlobalErrorToast: false },
      );
      // The "Session Expired" message stays on screen briefly first.
      expect(mockAssign).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1500);
      expect(mockStore.dispatch).toHaveBeenCalledWith({ type: "auth/clearAuthState" });
      expect(queryClient.getQueryData(["projects"])).toBeUndefined();
      // A full page load, so app-level state does not outlive the session.
      expect(mockAssign).toHaveBeenCalledWith("/login");
    });

    it.each([
      [401, "Invalid refresh token"],
      [400, "Refresh token is required"],
    ])("ends the session when the refresh is rejected with %i", async (status, detail) => {
      vi.useFakeTimers();
      const alert = vi.fn();
      setShowAlertCallback(alert);
      const refreshError = {
        isAxiosError: true,
        response: { status, data: { message: "Error", data: detail } },
        message: detail,
      };
      vi.spyOn(CustomAxios, "post").mockRejectedValueOnce(refreshError);
      const error = {
        config: { url: "/test", headers: {} },
        response: { status: 406, data: { message: "Not Acceptable" } },
        message: "Not Acceptable",
      };

      await expect(rejected(error)).rejects.toBe(refreshError);

      // Told why before the reload, which waits so the message can be read.
      expect(alert).toHaveBeenCalledWith(expect.objectContaining({ title: "Session Expired" }));
      // The token is dropped at once, so retries in the meantime cannot start
      // another refresh; only the reload waits.
      expect(mockStore.dispatch).toHaveBeenCalledWith({ type: "auth/clearAuthState" });
      expect(mockAssign).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1500);
      expect(mockStore.dispatch).toHaveBeenCalledWith({ type: "auth/clearAuthState" });
      expect(queryClient.getQueryData(["projects"])).toBeUndefined();
      expect(mockAssign).toHaveBeenCalledWith("/login");
      setShowAlertCallback(null as any);
    });

    it("keeps the session when the refresh gets a CSRF 403", async () => {
      // The refresh endpoint's only 403 is the CSRF check, which says nothing
      // about whether the refresh token is still valid.
      vi.useFakeTimers();
      const refreshError = {
        isAxiosError: true,
        response: {
          status: 403,
          data: { message: "Forbidden", data: "CSRF token missing or invalid" },
        },
        message: "Forbidden",
      };
      vi.spyOn(CustomAxios, "post").mockRejectedValueOnce(refreshError);
      const error = {
        config: { url: "/test", headers: {} },
        response: { status: 406, data: { message: "Not Acceptable" } },
        message: "Not Acceptable",
      };

      await expect(rejected(error)).rejects.toBe(refreshError);
      await vi.advanceTimersByTimeAsync(1500);

      expect(mockStore.dispatch).not.toHaveBeenCalledWith({ type: "auth/clearAuthState" });
      expect(mockAssign).not.toHaveBeenCalled();
    });

    it.each([
      "Zugriff nicht erlaubt",
      "Benutzer gehört nicht zu dieser Organisation",
      "Accès non autorisé",
    ])("logs out on the translated 403 %p", async (detail) => {
      vi.useFakeTimers();
      const error = {
        config: { url: "/test", headers: {} },
        response: { status: 403, data: { message: "Forbidden", data: detail } },
        message: "Forbidden",
      };

      await expect(rejected(error)).rejects.toThrow(detail);
      await vi.advanceTimersByTimeAsync(1000);

      expect(mockStore.dispatch).toHaveBeenCalledWith({ type: "auth/clearAuthState" });
      expect(mockAssign).toHaveBeenCalledWith("/login");
    });

    it("keeps the cache when the token refresh fails for another reason", async () => {
      const refreshError = { isAxiosError: true, response: { status: 500 }, message: "Boom" };
      vi.spyOn(CustomAxios, "post").mockRejectedValueOnce(refreshError);

      const error = {
        config: { url: "/test", headers: {} },
        response: { status: 406, data: { message: "Not Acceptable" } },
        message: "Not Acceptable",
      };

      await expect(rejected(error)).rejects.toBe(refreshError);

      expect(mockStore.dispatch).not.toHaveBeenCalled();
      expect(queryClient.getQueryData(["projects"])).toBeDefined();
    });

    describe("refresh for another organization", () => {
      const retried = vi.fn(async (config: any) => ({
        data: "retried",
        status: 200,
        statusText: "OK",
        headers: {},
        config,
      }));
      const expiredRequest = () => ({
        config: { url: "/test", headers: {}, adapter: retried },
        response: { status: 406, data: { message: "Not Acceptable" } },
        message: "Not Acceptable",
      });

      beforeEach(() => {
        retried.mockClear();
        mockStore.getState.mockReturnValue({
          auth: { session: { ...sessionClaims, id: 7, organizationId: 4 } },
        } as any);
      });

      it("refreshes the cookie and retries the request without a Bearer header when unchanged", async () => {
        const refreshed = { ...sessionClaims, id: 7, organizationId: 4 };
        vi.spyOn(CustomAxios, "post").mockResolvedValueOnce({
          status: 200,
          data: { data: { token: "new-jwt", organizationId: 4 } },
        });
        vi.spyOn(CustomAxios, "get").mockResolvedValueOnce({
          status: 200,
          data: { data: refreshed },
        });

        const response = await rejected(expiredRequest());

        expect(response.data).toBe("retried");
        expect(retried.mock.calls[0][0].headers?.Authorization).toBeUndefined();
        expect(mockStore.dispatch).toHaveBeenCalledWith({
          type: "auth/setSession",
          payload: refreshed,
        });
        expect(mockAssign).not.toHaveBeenCalled();
      });

      it("reloads into the new organization after a login in another tab", async () => {
        vi.useFakeTimers();
        const alert = vi.fn();
        setShowAlertCallback(alert);
        const refreshed = { ...sessionClaims, id: 7, organizationId: 5 };
        vi.spyOn(CustomAxios, "post").mockResolvedValueOnce({
          status: 200,
          data: { data: { token: "new-jwt", organizationId: 5 } },
        });
        vi.spyOn(CustomAxios, "get").mockResolvedValueOnce({
          status: 200,
          data: { data: refreshed },
        });

        await expect(rejected(expiredRequest())).rejects.toThrow(
          "Session moved to another organization",
        );

        // This tab's screens are the old organization's: no retry, and the
        // cached responses go with them.
        expect(retried).not.toHaveBeenCalled();
        expect(queryClient.getQueryData(["projects"])).toBeUndefined();
        expect(mockStore.dispatch).toHaveBeenCalledWith({
          type: "auth/setSession",
          payload: refreshed,
        });
        expect(alert).toHaveBeenCalledWith(
          expect.objectContaining({ title: "Organization changed" }),
        );
        expect(mockAssign).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1500);
        expect(mockAssign).toHaveBeenCalledWith("/");
        setShowAlertCallback(null as any);
      });

      it("reloads as the new user after another user logs in to the same organization in another tab", async () => {
        vi.useFakeTimers();
        const alert = vi.fn();
        setShowAlertCallback(alert);
        const refreshed = { ...sessionClaims, id: 8, organizationId: 4 };
        vi.spyOn(CustomAxios, "post").mockResolvedValueOnce({
          status: 200,
          data: { data: { token: "new-jwt", organizationId: 4 } },
        });
        vi.spyOn(CustomAxios, "get").mockResolvedValueOnce({
          status: 200,
          data: { data: refreshed },
        });

        await expect(rejected(expiredRequest())).rejects.toThrow(
          "Session moved to another account",
        );

        // The organization matches, but the screens and cache are the
        // previous user's: no retry as someone else.
        expect(retried).not.toHaveBeenCalled();
        expect(queryClient.getQueryData(["projects"])).toBeUndefined();
        expect(alert).toHaveBeenCalledWith(expect.objectContaining({ title: "Account changed" }));
        await vi.advanceTimersByTimeAsync(1500);
        expect(mockAssign).toHaveBeenCalledWith("/");
        setShowAlertCallback(null as any);
      });

      it("treats a pure super admin's refresh (no organization) as unchanged", async () => {
        const refreshed = {
          ...sessionClaims,
          id: 7,
          roleName: "SuperAdmin",
          organizationId: null,
          tenantId: null,
          isSuperAdmin: true,
        };
        mockStore.getState.mockReturnValue({ auth: { session: refreshed } } as any);
        vi.spyOn(CustomAxios, "post").mockResolvedValueOnce({
          status: 200,
          data: { data: { token: "new-jwt", organizationId: null } },
        });
        vi.spyOn(CustomAxios, "get").mockResolvedValueOnce({
          status: 200,
          data: { data: refreshed },
        });

        const response = await rejected(expiredRequest());

        expect(response.data).toBe("retried");
        expect(mockAssign).not.toHaveBeenCalled();
      });

      it.each([
        "/users/login/select-organization",
        "/users/register",
        "/users/reset-password",
        "/users/invitations/accept",
      ])("leaves a 406 from %s (its own token expired) to the page", async (url) => {
        const post = vi.spyOn(CustomAxios, "post");
        const error = {
          config: { url, headers: {}, adapter: retried },
          response: { status: 406, data: { message: "Token expired" } },
          message: "Token expired",
        };

        // Another tab's refresh cookie must not start a session here.
        await expect(rejected(error)).rejects.toBe(error);

        expect(post).not.toHaveBeenCalled();
        expect(retried).not.toHaveBeenCalled();
        expect(mockStore.dispatch).not.toHaveBeenCalled();
        expect(mockAssign).not.toHaveBeenCalled();
      });
    });
  });

  describe("after the session was cleared", () => {
    const rejected = (CustomAxios.interceptors.response as any).handlers[0].rejected;
    const requestFulfilled = (CustomAxios.interceptors.request as any).handlers[0].fulfilled;
    const loggedOut = () => mockStore.getState.mockReturnValue({ auth: { session: null } } as any);
    // The auth middleware's answer to a request without a token.
    const tokenNotFound = (detail = "Token not found") => ({
      config: { url: "/projects", headers: {} },
      response: { status: 400, data: { message: "Bad Request", data: { message: detail } } },
      message: "Request failed with status code 400",
    });

    it.each(["Token not found", "Token nicht gefunden", "Jeton introuvable"])(
      "shows no toast for the auth middleware's '%s' when there is no token",
      async (detail) => {
        // A query refetching as the cache is cleared on logout goes out with no token.
        loggedOut();
        const callback = vi.fn();
        setShowAlertCallback(callback);
        const error = tokenNotFound(detail);

        await expect(rejected(error)).rejects.toBe(error);
        expect(callback).not.toHaveBeenCalled();
      },
    );

    describe("on a page load, before the session is known", () => {
      const claims = { ...sessionClaims, csrfToken: "csrf-1" };
      const expiredSessionCheck = (adapter?: unknown) => ({
        config: {
          url: "/v1/auth/session",
          headers: {},
          suppressGlobalErrorToast: true,
          adapter,
        },
        response: { status: 406, data: { message: "Not Acceptable" } },
        message: "Not Acceptable",
      });

      it("refreshes an expired access token instead of signing the user out", async () => {
        loggedOut();
        const post = vi
          .spyOn(CustomAxios, "post")
          .mockResolvedValueOnce({ status: 200, data: { data: { token: "new" } } });
        vi.spyOn(CustomAxios, "get").mockResolvedValueOnce({
          status: 200,
          data: { data: claims },
        });
        const retried = vi.fn(async (config: any) => ({
          data: { data: claims },
          status: 200,
          statusText: "OK",
          headers: {},
          config,
        }));

        const response = await rejected(expiredSessionCheck(retried));

        expect(post).toHaveBeenCalledTimes(1);
        expect(response.data.data).toEqual(claims);
      });

      it("shows no toast when the refresh fails too", async () => {
        loggedOut();
        const refreshError = { isAxiosError: true, response: { status: 401 }, message: "Invalid" };
        const post = vi.spyOn(CustomAxios, "post").mockRejectedValueOnce(refreshError);
        const callback = vi.fn();
        setShowAlertCallback(callback);

        await expect(rejected(expiredSessionCheck())).rejects.toBe(refreshError);

        expect(post.mock.calls[0][2]).toMatchObject({ suppressGlobalErrorToast: true });
        expect(callback).not.toHaveBeenCalled();
      });
    });

    it("still shows the 'Token not found' toast while signed in", async () => {
      const callback = vi.fn();
      setShowAlertCallback(callback);
      const error = tokenNotFound();

      await expect(rejected(error)).rejects.toBe(error);
      expect(callback).toHaveBeenCalledWith({
        variant: "error",
        title: "Error",
        body: "Token not found",
      });
    });

    it("still shows other 4xx errors when there is no token (public pages)", async () => {
      loggedOut();
      const callback = vi.fn();
      setShowAlertCallback(callback);
      const error = {
        config: { url: "/users/forgot-password", headers: {} },
        response: { status: 400, data: { message: "Bad Request", data: "Email is required" } },
        message: "Bad Request",
      };

      await expect(rejected(error)).rejects.toBe(error);
      expect(callback).toHaveBeenCalledWith({
        variant: "error",
        title: "Error",
        body: "Email is required",
      });
    });

    it.each(["/users/register", "/users/reset-password"])(
      "still shows 'Token not found' from %s, which checks its own link token",
      async (url) => {
        loggedOut();
        const callback = vi.fn();
        setShowAlertCallback(callback);
        const error = { ...tokenNotFound(), config: { url, headers: {} } };

        await expect(rejected(error)).rejects.toBe(error);
        expect(callback).toHaveBeenCalled();
      },
    );

    it("shows no toast for a request sent with the session token that fails after logout", async () => {
      const config = await requestFulfilled({ headers: {} as any, url: "/projects" });
      loggedOut();
      const callback = vi.fn();
      setShowAlertCallback(callback);
      const error = {
        config,
        response: { status: 500, data: { message: "Internal Server Error" } },
        message: "Internal Server Error",
      };

      await expect(rejected(error)).rejects.toBe(error);
      expect(callback).not.toHaveBeenCalled();
    });

    it("does not refresh the token for a 406 that lands after logout", async () => {
      const config = await requestFulfilled({ headers: {} as any, url: "/projects" });
      loggedOut();
      const callback = vi.fn();
      setShowAlertCallback(callback);
      const postSpy = vi.spyOn(CustomAxios, "post");
      const error = {
        config,
        response: { status: 406, data: { message: "Not Acceptable" } },
        message: "Not Acceptable",
      };

      await expect(rejected(error)).rejects.toBe(error);
      expect(postSpy).not.toHaveBeenCalled();
      expect(callback).not.toHaveBeenCalled();
      postSpy.mockRestore();
    });

    it("still shows errors for requests sent while signed out", async () => {
      loggedOut();
      const config = await requestFulfilled({ headers: {} as any, url: "/users/check/exists" });
      const callback = vi.fn();
      setShowAlertCallback(callback);
      const error = { config, response: undefined, request: {}, message: "Network Error" };

      await expect(rejected(error)).rejects.toBe(error);
      expect(callback).toHaveBeenCalled();
    });
  });
});
