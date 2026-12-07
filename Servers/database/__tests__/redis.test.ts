import { beforeEach, describe, expect, it, jest } from "@jest/globals";

type FakeClient = { options: Record<string, unknown>; quit: jest.Mock };
const mockCreated: FakeClient[] = [];

jest.mock("ioredis", () => {
  return jest.fn().mockImplementation((_url: unknown, options: unknown) => {
    const client: FakeClient = {
      options: options as Record<string, unknown>,
      quit: jest.fn(async () => "OK"),
    };
    mockCreated.push(client);
    return client;
  });
});

describe("rate limit Redis connection", () => {
  let redis: typeof import("../redis");

  beforeEach(() => {
    mockCreated.length = 0;
    jest.isolateModules(() => {
      redis = require("../redis");
    });
  });

  it("opens no connection until the first call", () => {
    // Only the shared client exists after import.
    expect(mockCreated).toHaveLength(1);
    expect(mockCreated[0].options).toEqual({ maxRetriesPerRequest: null });
  });

  it("bounds every command, unlike the shared client", () => {
    redis.getRateLimitRedis();

    expect(mockCreated).toHaveLength(2);
    expect(mockCreated[1].options).toMatchObject({
      maxRetriesPerRequest: 1,
      commandTimeout: redis.RATE_LIMIT_REDIS_COMMAND_TIMEOUT_MS,
    });
    // The offline queue stays on so the store's startup script load waits for
    // the first connect; the timeout still bounds it.
    expect(mockCreated[1].options.enableOfflineQueue).toBeUndefined();
  });

  it("returns the same connection on every call", () => {
    expect(redis.getRateLimitRedis()).toBe(redis.getRateLimitRedis());
    expect(mockCreated).toHaveLength(2);
  });

  it("closes the connection once, and opens a new one afterwards", async () => {
    const first = redis.getRateLimitRedis() as unknown as FakeClient;

    await redis.closeRateLimitRedis();
    await redis.closeRateLimitRedis();
    expect(first.quit).toHaveBeenCalledTimes(1);

    expect(redis.getRateLimitRedis()).not.toBe(first);
  });

  it("does nothing on close when no connection was opened", async () => {
    await expect(redis.closeRateLimitRedis()).resolves.toBeUndefined();
    expect(mockCreated).toHaveLength(1);
  });
});
