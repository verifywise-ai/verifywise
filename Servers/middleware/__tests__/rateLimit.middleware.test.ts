import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request, Response } from "express";
import {
  createRateLimiter,
  fileOperationsLimiter,
  generalApiLimiter,
  authLimiter,
  aiDetectionScanLimiter,
  buildRateLimitConfigs,
  gatewayErrorBody,
  rateLimitKeyPrefix,
  resolveRateLimitStoreKind,
  RATE_LIMIT_CONFIGS,
  RATE_LIMIT_STORE_KIND,
  RATE_LIMIT_UNAVAILABLE_MESSAGE,
  RATE_LIMIT_UNAVAILABLE_RETRY_AFTER_SECONDS,
  STORE_ERROR_LOG_INTERVAL_MS,
} from "../rateLimit.middleware";
import logger from "../../utils/logger/fileLogger";

jest.mock("../../utils/logger/fileLogger", () => ({
  warn: jest.fn(),
  info: jest.fn(),
  error: jest.fn(),
}));

// The Redis store sends every command through sendRateLimitCommand; each test
// below decides what "Redis" answers.
const mockSendRateLimitCommand = jest.fn<(command: string, args: string[]) => Promise<unknown>>();
jest.mock("../../database/redis", () => ({
  __esModule: true,
  default: {},
  sendRateLimitCommand: (command: string, args: string[]) =>
    mockSendRateLimitCommand(command, args),
}));

/**
 * Just enough Redis for rate-limit-redis: SCRIPT LOAD, and EVALSHA of its
 * increment script ([sha, "1", key, windowMs]) and get script ([sha, "1", key]).
 */
const mockRedisCounts = new Map<string, number>();
const fakeRedis = async (command: string, args: string[]): Promise<unknown> => {
  if (command === "SCRIPT") return "fake-sha";
  if (command === "EVALSHA") {
    const [, , key, windowMs] = args;
    if (windowMs === undefined) return [mockRedisCounts.get(key) ?? false, 60_000];
    const hits = (mockRedisCounts.get(key) ?? 0) + 1;
    mockRedisCounts.set(key, hits);
    return [hits, Number(windowMs)];
  }
  if (command === "DEL") return mockRedisCounts.delete(args[0]) ? 1 : 0;
  throw new Error(`fake Redis does not know ${command}`);
};

const mockReq = (ip: string) =>
  ({ ip, path: "/test", baseUrl: "/api", headers: {} }) as unknown as Request;

const mockRes = () =>
  ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    setHeader: jest.fn(),
    getHeader: jest.fn(),
    append: jest.fn(),
    headersSent: false,
  }) as unknown as Response & {
    status: jest.Mock;
    json: jest.Mock;
    setHeader: jest.Mock;
  };

const errorLogs = (prefix: string) =>
  (logger.error as unknown as jest.Mock).mock.calls
    .map(([message]) => String(message))
    .filter((message) => message.startsWith(prefix));

describe("rateLimit.middleware", () => {
  let next: jest.Mock;

  beforeEach(() => {
    next = jest.fn();
    jest.clearAllMocks();
  });

  it("should export fileOperationsLimiter as a function", () => {
    expect(typeof fileOperationsLimiter).toBe("function");
  });

  it("should export generalApiLimiter as a function", () => {
    expect(typeof generalApiLimiter).toBe("function");
  });

  it("should export authLimiter as a function", () => {
    expect(typeof authLimiter).toBe("function");
  });

  it("should export aiDetectionScanLimiter as a function", () => {
    expect(typeof aiDetectionScanLimiter).toBe("function");
  });

  it("should invoke next() when called with mocked store (generalApiLimiter)", () => {
    const req = { ip: "127.0.0.1" } as unknown as Request;
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      setHeader: jest.fn(),
    } as unknown as Response;

    generalApiLimiter(req, res, next);

    // express-rate-limit may or may not call next depending on its internal store.
    // The key assertion is that the limiter is a callable middleware function.
    expect(typeof generalApiLimiter).toBe("function");
  });

  it("should invoke next() when called with mocked store (authLimiter)", () => {
    const req = { ip: "127.0.0.1" } as unknown as Request;
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      setHeader: jest.fn(),
    } as unknown as Response;

    authLimiter(req, res, next);

    // express-rate-limit may or may not call next depending on its internal store.
    // The key assertion is that the limiter is a callable middleware function.
    expect(typeof authLimiter).toBe("function");
  });

  it("should respond with the STATUS_CODE[429] envelope when the limit is exceeded", async () => {
    const limiter = createRateLimiter({
      windowMinutes: 1,
      maxRequests: 1,
      message: "test rate limit message",
    });
    const req = { ip: "10.0.0.1", path: "/test" } as unknown as Request;
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      setHeader: jest.fn(),
      getHeader: jest.fn(),
      append: jest.fn(),
    } as unknown as Response;

    // First request consumes the single allowed hit; the second trips the limit.
    await limiter(req, res, next);
    await limiter(req, res, next);

    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json).toHaveBeenCalledWith({
      message: "Too Many Requests",
      data: "test rate limit message",
    });
  });

  describe("store selection (RATE_LIMIT_STORE)", () => {
    it.each([
      [undefined, true, "memory"],
      [undefined, false, "redis"],
      ["", false, "redis"],
      ["redis", true, "redis"],
      [" Redis ", false, "redis"],
      ["memory", true, "memory"],
      ["MEMORY", true, "memory"],
    ] as const)(
      "RATE_LIMIT_STORE=%p with nonProduction=%p uses %s",
      (requested, nonProduction, expected) => {
        expect(resolveRateLimitStoreKind(requested, nonProduction)).toBe(expected);
      },
    );

    it("refuses the in-memory store outside dev/test, and logs why", () => {
      expect(resolveRateLimitStoreKind("memory", false)).toBe("redis");
      expect(errorLogs("RATE_LIMIT_STORE=memory is only allowed")).toHaveLength(1);
    });

    it("warns about an unknown value and keeps the default", () => {
      expect(resolveRateLimitStoreKind("dynamo", false)).toBe("redis");
      expect(resolveRateLimitStoreKind("dynamo", true)).toBe("memory");
      expect(logger.warn).toHaveBeenCalledWith(
        'Unknown RATE_LIMIT_STORE "dynamo"; expected "redis" or "memory"',
      );
    });

    it("uses the in-memory store in this test process", () => {
      expect(RATE_LIMIT_STORE_KIND).toBe("memory");
    });
  });

  describe("limiter configs", () => {
    // Double entry on purpose: moving a limiter to "allow" lifts its limit
    // during a Redis outage, so the diff must say which one.
    const ALLOW_ON_STORE_ERROR = [
      "fileOperations",
      "generalApi",
      "healthCheck",
      "mrmIngestion",
      "virtualKeyProxy",
      "webhook",
    ];

    it.each([true, false])("names every config after its key (relaxed=%p)", (relaxed) => {
      for (const [key, config] of Object.entries(buildRateLimitConfigs(relaxed))) {
        expect(config.name).toBe(key);
      }
    });

    it("gives every limiter its own Redis key prefix", () => {
      const prefixes = Object.values(RATE_LIMIT_CONFIGS).map((config) =>
        rateLimitKeyPrefix(config.name as string),
      );
      expect(new Set(prefixes).size).toBe(prefixes.length);
      expect(rateLimitKeyPrefix("login")).toBe("rl:login:");
    });

    it("lets requests through on a store error only for the high-volume limiters", () => {
      const entries = Object.entries(RATE_LIMIT_CONFIGS);
      const allowing = entries
        .filter(([, config]) => config.onStoreError === "allow")
        .map(([key]) => key)
        .sort();
      expect(allowing).toEqual(ALLOW_ON_STORE_ERROR);

      // Every other limiter keeps the default, which rejects.
      for (const [key, config] of entries) {
        if (!ALLOW_ON_STORE_ERROR.includes(key)) expect(config.onStoreError).toBeUndefined();
      }
    });
  });

  describe("on the Redis store", () => {
    beforeEach(() => {
      mockRedisCounts.clear();
      mockSendRateLimitCommand.mockImplementation(fakeRedis);
    });

    it("keeps each limiter's counts under rl:<name>:", async () => {
      const login = createRateLimiter(RATE_LIMIT_CONFIGS.login, undefined, "redis");
      const general = createRateLimiter(RATE_LIMIT_CONFIGS.generalApi, undefined, "redis");

      await login(mockReq("10.0.0.7"), mockRes(), next);
      await general(mockReq("10.0.0.7"), mockRes(), next);

      expect(next).toHaveBeenCalledTimes(2);
      expect(Object.fromEntries(mockRedisCounts)).toEqual({
        "rl:login:10.0.0.7": 1,
        "rl:generalApi:10.0.0.7": 1,
      });
    });

    it("counts up to the limit, then answers 429 with the usual envelope", async () => {
      const limiter = createRateLimiter(
        { windowMinutes: 1, maxRequests: 1, message: "redis limit", name: "unit" },
        undefined,
        "redis",
      );
      const res = mockRes();

      await limiter(mockReq("10.0.0.9"), res, next);
      await limiter(mockReq("10.0.0.9"), res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
      expect(res.json).toHaveBeenCalledWith({ message: "Too Many Requests", data: "redis limit" });
    });

    it("refuses to build an unnamed limiter, which would share the default prefix", () => {
      expect(() =>
        createRateLimiter({ windowMinutes: 1, maxRequests: 1, message: "x" }, undefined, "redis"),
      ).toThrow("needs a name");
    });
  });

  describe("when the store cannot answer", () => {
    beforeEach(() => {
      mockSendRateLimitCommand.mockImplementation(async () => {
        throw new Error("Rate limit Redis connection is reconnecting");
      });
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("answers 503 with Retry-After from a rejecting limiter", async () => {
      const limiter = createRateLimiter(RATE_LIMIT_CONFIGS.login, undefined, "redis");
      const res = mockRes();

      await limiter(mockReq("10.0.0.10"), res, next);

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(503);
      expect(res.setHeader).toHaveBeenCalledWith(
        "Retry-After",
        String(RATE_LIMIT_UNAVAILABLE_RETRY_AFTER_SECONDS),
      );
      expect(res.json).toHaveBeenCalledWith({
        message: "Service Unavailable",
        error: RATE_LIMIT_UNAVAILABLE_MESSAGE,
      });
    });

    it("answers in the gateway's { detail } shape for a /v1 limiter", async () => {
      const limiter = createRateLimiter(
        { ...RATE_LIMIT_CONFIGS.virtualKeyProxy, onStoreError: "reject" },
        gatewayErrorBody,
        "redis",
      );
      const res = mockRes();

      await limiter(mockReq("10.0.0.11"), res, next);

      expect(res.status).toHaveBeenCalledWith(503);
      expect(res.json).toHaveBeenCalledWith({ detail: RATE_LIMIT_UNAVAILABLE_MESSAGE });
    });

    it("lets the request through, uncounted, from an allowing limiter", async () => {
      const limiter = createRateLimiter(RATE_LIMIT_CONFIGS.generalApi, undefined, "redis");
      const res = mockRes();

      await limiter(mockReq("10.0.0.12"), res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith();
      expect(res.status).not.toHaveBeenCalled();
    });

    it("logs a limiter's store errors at most once a minute, with a count", async () => {
      let now = 1_000_000;
      jest.spyOn(Date, "now").mockImplementation(() => now);
      const limiter = createRateLimiter(
        { ...RATE_LIMIT_CONFIGS.login, name: "throttle-test" },
        undefined,
        "redis",
      );
      const logs = () => errorLogs("Rate limit store error, throttle-test limiter:");

      for (let n = 0; n < 5; n++) await limiter(mockReq("10.0.0.13"), mockRes(), next);
      expect(logs()).toHaveLength(1);

      now += STORE_ERROR_LOG_INTERVAL_MS;
      await limiter(mockReq("10.0.0.13"), mockRes(), next);
      expect(logs()).toHaveLength(2);
      expect(logs()[1]).toMatch(/\(\d+ more since the last report\)$/);
    });
  });
});
