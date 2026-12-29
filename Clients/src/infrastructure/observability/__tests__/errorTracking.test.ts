import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sentryMocks = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  flush: vi.fn().mockResolvedValue(true),
}));

vi.mock("@sentry/react", () => sentryMocks);

type ErrorTrackingModule = typeof import("../errorTracking");
let loaded: ErrorTrackingModule | undefined;

async function loadModule(): Promise<ErrorTrackingModule> {
  loaded = await import("../errorTracking");
  return loaded;
}

afterEach(() => {
  loaded?.resetErrorTrackingForTests();
  loaded = undefined;
});

describe("errorTracking", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    sentryMocks.flush.mockResolvedValue(true);
  });

  it("is a strict no-op without a DSN and does not load or call the SDK", async () => {
    const mod = await loadModule();
    await expect(mod.initErrorTracking("")).resolves.toBe(false);
    mod.captureError(new Error("boom"));
    mod.captureMessage("also boom");
    await mod.flushErrorTracking();
    expect(sentryMocks.init).not.toHaveBeenCalled();
    expect(sentryMocks.captureException).not.toHaveBeenCalled();
    expect(sentryMocks.captureMessage).not.toHaveBeenCalled();
    expect(mod.isErrorTrackingEnabled()).toBe(false);
  });

  it("initializes once with errors-only and data collection disabled", async () => {
    const mod = await loadModule();
    const [a, b] = await Promise.all([
      mod.initErrorTracking("https://public@localhost:18000/1"),
      mod.initErrorTracking("https://public@localhost:18000/1"),
    ]);
    expect(a).toBe(true);
    expect(b).toBe(true);
    expect(sentryMocks.init).toHaveBeenCalledTimes(1);
    const options = sentryMocks.init.mock.calls[0][0];
    expect(options.tracesSampleRate).toBe(0);
    expect(options.maxBreadcrumbs).toBe(0);
    expect(options.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    });
  });

  it("redacts PII, tokens, URL secrets and filenames without mutating the error", async () => {
    const mod = await loadModule();
    await mod.initErrorTracking("https://public@localhost:18000/1");
    const original = new Error(
      "Login failed for jane@example.com Bearer abc.def.ghi from https://app.test/x?token=secret123 file report.pdf",
    );
    const originalMessage = original.message;
    mod.captureError(original, {
      componentStack: "in <Thing> at jane@example.com",
      token: "Bearer secret-token-value",
    });

    expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);
    const [sentError, context] = sentryMocks.captureException.mock.calls[0];
    expect(sentError).not.toBe(original);
    expect(original.message).toBe(originalMessage);
    expect(sentError.message).toContain("[EMAIL]");
    expect(sentError.message).toContain("Bearer [TOKEN]");
    expect(sentError.message).toContain("[FILE]");
    expect(sentError.message).not.toContain("secret123");
    expect(JSON.stringify(context)).not.toContain("jane@example.com");
    expect(JSON.stringify(context)).not.toContain("secret-token-value");
  });

  it("strips request query data, user fields, breadcrumbs and frame locals in beforeSend", async () => {
    const mod = await loadModule();
    await mod.initErrorTracking("https://public@localhost:18000/1");
    const beforeSend = sentryMocks.init.mock.calls[0][0].beforeSend;
    const result = beforeSend({
      message: "contact bob@example.org",
      user: { email: "bob@example.org", id: "123" },
      request: {
        url: "https://app.test/risk?organization=42&token=abc",
        headers: { Authorization: "Bearer secret" },
      },
      breadcrumbs: [{ message: "private breadcrumb" }],
      exception: {
        values: [
          {
            value: "failed for bob@example.org",
            stacktrace: { frames: [{ filename: "app.js?token=x", vars: { password: "pw" } }] },
          },
        ],
      },
    });
    expect(result.user).toBeUndefined();
    expect(result.breadcrumbs).toBeUndefined();
    expect(result.request).toEqual({ url: "https://app.test/risk" });
    expect(result.exception.values[0].stacktrace.frames[0].vars).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain("bob@example.org");
  });

  it("stringifies non-Error objects instead of forwarding enumerable fields", async () => {
    const mod = await loadModule();
    await mod.initErrorTracking("https://public@localhost:18000/1");
    mod.captureError({ password: "super-secret" });
    expect(sentryMocks.captureException.mock.calls[0][0]).toBe("[object Object]");
  });

  it("sends sanitized messages and flushes", async () => {
    const mod = await loadModule();
    await mod.initErrorTracking("https://public@localhost:18000/1");
    mod.captureMessage("Export failed for user@example.com", { component: "Reporting" });
    expect(sentryMocks.captureMessage).toHaveBeenCalledWith(
      expect.stringContaining("[EMAIL]"),
      expect.objectContaining({ level: "error" }),
    );
    expect(sentryMocks.captureMessage.mock.calls[0][0]).not.toContain("user@example.com");
    await expect(mod.flushErrorTracking()).resolves.toBe(true);
    expect(sentryMocks.flush).toHaveBeenCalled();
  });

  it("reports enforced CSP violations but ignores report-only events", async () => {
    const mod = await loadModule();
    await mod.initErrorTracking("https://public@localhost:18000/1");

    const reportOnly = new Event("securitypolicyviolation");
    Object.assign(reportOnly, { disposition: "report", violatedDirective: "img-src" });
    window.dispatchEvent(reportOnly);
    expect(sentryMocks.captureMessage).not.toHaveBeenCalled();

    const enforced = new Event("securitypolicyviolation");
    Object.assign(enforced, {
      disposition: "enforce",
      violatedDirective: "script-src",
      blockedURI: "https://evil.test/a.js?token=private",
      sourceFile: "https://evil.test/a.js",
    });
    window.dispatchEvent(enforced);
    expect(sentryMocks.captureMessage).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(sentryMocks.captureMessage.mock.calls[0])).not.toContain("token=private");
  });
});
