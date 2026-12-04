import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock the @sentry/react module boundary.
const sentryMocks = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

vi.mock("@sentry/react", () => sentryMocks);

async function importFresh() {
  // Fresh module state per test (module keeps its own `enabled` flag).
  vi.resetModules();
  return await import("../errorTracking");
}

describe("errorTracking", () => {
  beforeEach(() => {
    sentryMocks.init.mockReset();
    sentryMocks.captureException.mockReset();
    sentryMocks.captureMessage.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("initErrorTracking", () => {
    it("is a strict no-op without a DSN", async () => {
      const mod = await importFresh();

      mod.initErrorTracking();

      expect(sentryMocks.init).not.toHaveBeenCalled();
      expect(mod.isErrorTrackingEnabled()).toBe(false);

      // capture* must be no-ops too
      mod.captureError(new Error("boom"));
      mod.captureMessage("boom");
      expect(sentryMocks.captureException).not.toHaveBeenCalled();
      expect(sentryMocks.captureMessage).not.toHaveBeenCalled();
    });

    it("initializes with errors-only options when a DSN is set", async () => {
      vi.stubEnv("VITE_SENTRY_DSN", "https://key@glitchtip.example.com/1");
      const mod = await importFresh();

      mod.initErrorTracking();

      expect(sentryMocks.init).toHaveBeenCalledTimes(1);
      const options = sentryMocks.init.mock.calls[0][0];
      expect(options.dsn).toBe("https://key@glitchtip.example.com/1");
      expect(options.tracesSampleRate).toBe(0);
      expect(options.dataCollection).toEqual({
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
      });
      expect(mod.isErrorTrackingEnabled()).toBe(true);
    });

    it("never throws when the SDK throws during init and stays disabled", async () => {
      vi.stubEnv("VITE_SENTRY_DSN", "https://key@glitchtip.example.com/1");
      sentryMocks.init.mockImplementation(() => {
        throw new Error("SDK exploded");
      });
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const mod = await importFresh();

      expect(() => mod.initErrorTracking()).not.toThrow();
      expect(consoleSpy).toHaveBeenCalledTimes(1);
      expect(mod.isErrorTrackingEnabled()).toBe(false);

      consoleSpy.mockRestore();
    });
  });

  describe("captureError", () => {
    beforeEach(() => {
      vi.stubEnv("VITE_SENTRY_DSN", "https://key@glitchtip.example.com/1");
    });

    it("redacts email and token from message and stack without mutating the original", async () => {
      const mod = await importFresh();
      mod.initErrorTracking();

      const original = new Error("Upload failed for john.doe@email.com (Bearer abc123secret)");
      original.stack = "Error: file report.pdf\n    at Object.foo (app.js:1:1) Bearer abc123secret";

      mod.captureError(original);

      expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);
      const sent = sentryMocks.captureException.mock.calls[0][0] as Error;
      expect(sent).toBeInstanceOf(Error);
      expect(sent.message).toContain("[EMAIL]");
      expect(sent.message).toContain("Bearer [TOKEN]");
      expect(sent.message).not.toContain("john.doe@email.com");
      expect(sent.stack).toContain("[FILE]");
      expect(sent.stack).not.toContain("abc123secret");

      // Original untouched
      expect(original.message).toBe("Upload failed for john.doe@email.com (Bearer abc123secret)");
      expect(original.stack).toContain("report.pdf");
    });

    it("sanitizes context string values while keeping numbers as-is", async () => {
      const mod = await importFresh();
      mod.initErrorTracking();

      mod.captureError(new Error("boom"), {
        widgetId: "sales-report",
        owner: "jane@example.com",
        retries: 3,
      });

      const options = sentryMocks.captureException.mock.calls[0][1] as {
        extra: Record<string, unknown>;
      };
      expect(options.extra.owner).toBe("[EMAIL]");
      expect(options.extra.widgetId).toBe("sales-report");
      expect(options.extra.retries).toBe(3);
    });

    it("sanitizes string errors", async () => {
      const mod = await importFresh();
      mod.initErrorTracking();

      mod.captureError("failure by user@x.com");

      expect(sentryMocks.captureException).toHaveBeenCalledWith("failure by [EMAIL]", {
        extra: undefined,
      });
    });

    it("never throws when the SDK throws during capture", async () => {
      const mod = await importFresh();
      mod.initErrorTracking();
      sentryMocks.captureException.mockImplementation(() => {
        throw new Error("SDK exploded");
      });

      expect(() => mod.captureError(new Error("boom"))).not.toThrow();
    });
  });

  describe("captureMessage", () => {
    beforeEach(() => {
      vi.stubEnv("VITE_SENTRY_DSN", "https://key@glitchtip.example.com/1");
    });

    it("sanitizes the message before sending", async () => {
      const mod = await importFresh();
      mod.initErrorTracking();

      mod.captureMessage("[FileUpload] failed for john@x.com");

      expect(sentryMocks.captureMessage).toHaveBeenCalledWith("[FileUpload] failed for [EMAIL]");
    });

    it("never throws when the SDK throws", async () => {
      const mod = await importFresh();
      mod.initErrorTracking();
      sentryMocks.captureMessage.mockImplementation(() => {
        throw new Error("SDK exploded");
      });

      expect(() => mod.captureMessage("boom")).not.toThrow();
    });
  });
});
