/**
 * Error-tracking wiring tests (#4618 item 4). The SDK is mocked at the
 * module boundary; the redaction pass uses the real redact.ts so a payload
 * that leaks a secret here fails here.
 */
jest.mock("@sentry/node", () => ({
  init: jest.fn(),
  captureException: jest.fn(),
  close: jest.fn().mockResolvedValue(true),
}));

const ORIGINAL_ENV = process.env;

// Fresh module state per test: `enabled` is module-level by design. The mock
// factory re-runs on every resetModules, so the Sentry mocks must be grabbed
// from the same registry generation as the module under test.
function loadModule() {
  const mod = require("../errorTracking") as typeof import("../errorTracking");
  const sentry = require("@sentry/node") as {
    init: jest.Mock;
    captureException: jest.Mock;
    close: jest.Mock;
  };
  return {
    mod,
    mockInit: sentry.init,
    mockCaptureException: sentry.captureException,
    mockClose: sentry.close,
  };
}

describe("observability/errorTracking", () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    process.env = { ...ORIGINAL_ENV };
    delete process.env.SENTRY_DSN;
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  it("is a strict no-op without SENTRY_DSN", () => {
    const { mod, mockInit, mockCaptureException } = loadModule();

    mod.initErrorTracking();
    mod.captureError(new Error("boom"));

    expect(mockInit).not.toHaveBeenCalled();
    expect(mod.isErrorTrackingEnabled()).toBe(false);
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it("initializes the SDK errors-only with PII off when SENTRY_DSN is set", () => {
    process.env.SENTRY_DSN = "https://key@glitchtip.local/2";
    process.env.NODE_ENV = "production";
    const { mod, mockInit } = loadModule();

    mod.initErrorTracking();

    expect(mockInit).toHaveBeenCalledWith({
      dsn: "https://key@glitchtip.local/2",
      environment: "production",
      tracesSampleRate: 0,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
      },
    });
    expect(mod.isErrorTrackingEnabled()).toBe(true);
  });

  it("survives an SDK init failure and stays disabled", () => {
    process.env.SENTRY_DSN = "not-a-dsn";
    const { mod, mockInit, mockCaptureException } = loadModule();
    mockInit.mockImplementationOnce(() => {
      throw new Error("bad dsn");
    });
    const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    expect(() => mod.initErrorTracking()).not.toThrow();
    expect(mod.isErrorTrackingEnabled()).toBe(false);
    mod.captureError(new Error("boom"));
    expect(mockCaptureException).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  describe("captureError (enabled)", () => {
    function loadEnabled() {
      process.env.SENTRY_DSN = "https://key@glitchtip.local/2";
      const loaded = loadModule();
      loaded.mod.initErrorTracking();
      return loaded;
    }

    it("redacts secrets from the message and stack before sending", () => {
      const { mod, mockCaptureException } = loadEnabled();
      const error = new Error("login failed: password=hunter2 for user");
      error.stack = "Error: password=hunter2\n    at login (auth.ts:1:1)";

      mod.captureError(error);

      expect(mockCaptureException).toHaveBeenCalledTimes(1);
      const [sent] = mockCaptureException.mock.calls[0];
      expect(sent).toBeInstanceOf(Error);
      expect(sent.message).not.toContain("hunter2");
      expect(sent.stack).not.toContain("hunter2");
      expect(sent.stack).toContain("at login (auth.ts:1:1)");
      // The caller's error object is not mutated.
      expect(error.message).toContain("hunter2");
    });

    it("passes context as extra with string values redacted and numbers kept", () => {
      const { mod, mockCaptureException } = loadEnabled();

      mod.captureError(new Error("boom"), {
        functionName: "getUser",
        organizationId: 42,
        description: "token=ghp_abcdefghijklmnopqrstuvwxyz0123456789 leaked",
      });

      const [, options] = mockCaptureException.mock.calls[0];
      expect(options.extra.functionName).toBe("getUser");
      expect(options.extra.organizationId).toBe(42);
      expect(options.extra.description).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123456789");
    });

    it("stringifies non-Error values", () => {
      const { mod, mockCaptureException } = loadEnabled();

      mod.captureError("plain string failure");

      const [sent] = mockCaptureException.mock.calls[0];
      expect(sent).toBeInstanceOf(Error);
      expect(sent.message).toBe("plain string failure");
    });

    it("never throws when the SDK capture fails, and reports it once", () => {
      const { mod, mockCaptureException } = loadEnabled();
      mockCaptureException.mockImplementation(() => {
        throw new Error("sdk down");
      });
      const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});

      expect(() => mod.captureError(new Error("a"))).not.toThrow();
      expect(() => mod.captureError(new Error("b"))).not.toThrow();
      expect(consoleSpy).toHaveBeenCalledTimes(1);
      consoleSpy.mockRestore();
    });
  });

  describe("shutdownErrorTracking", () => {
    it("flushes the SDK when enabled and no-ops when disabled", async () => {
      const disabled = loadModule();
      await disabled.mod.shutdownErrorTracking();
      expect(disabled.mockClose).not.toHaveBeenCalled();

      jest.resetModules();
      process.env.SENTRY_DSN = "https://key@glitchtip.local/2";
      const enabled = loadModule();
      enabled.mod.initErrorTracking();
      await enabled.mod.shutdownErrorTracking();
      expect(enabled.mockClose).toHaveBeenCalledWith(2000);
    });
  });
});
