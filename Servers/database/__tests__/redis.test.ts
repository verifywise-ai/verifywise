import { beforeEach, describe, expect, it, jest } from "@jest/globals";

type Listener = (...args: unknown[]) => void;
type FakeClient = {
  options: Record<string, unknown>;
  status: string;
  listeners: Record<string, Listener[]>;
  on: jest.Mock;
  emit: (event: string, ...args: unknown[]) => void;
  call: jest.Mock;
  quit: jest.Mock;
};
const mockCreated: FakeClient[] = [];

jest.mock("ioredis", () => {
  return jest.fn().mockImplementation((_url: unknown, options: unknown) => {
    const client: FakeClient = {
      options: options as Record<string, unknown>,
      status: "connecting",
      listeners: {},
      on: jest.fn((event: string, listener: Listener) => {
        (client.listeners[event] ??= []).push(listener);
        return client;
      }),
      emit: (event, ...args) => (client.listeners[event] ?? []).forEach((l) => l(...args)),
      call: jest.fn(async () => "OK"),
      quit: jest.fn(async () => "OK"),
    };
    mockCreated.push(client);
    return client;
  });
});

const mockLogger = { error: jest.fn(), info: jest.fn(), warn: jest.fn() };
jest.mock("../../utils/logger/fileLogger", () => mockLogger);

describe("rate limit Redis connection", () => {
  let redis: typeof import("../redis");

  beforeEach(() => {
    mockCreated.length = 0;
    jest.clearAllMocks();
    jest.isolateModules(() => {
      redis = require("../redis");
    });
  });

  const rateLimitClient = (): FakeClient => {
    redis.getRateLimitRedis();
    return mockCreated[1];
  };

  it("opens no connection until the first call", () => {
    // Only the shared client exists after import.
    expect(mockCreated).toHaveLength(1);
    expect(mockCreated[0].options).toEqual({ maxRetriesPerRequest: null });
  });

  it("bounds every command, unlike the shared client", () => {
    const client = rateLimitClient();

    expect(mockCreated).toHaveLength(2);
    expect(client.options).toMatchObject({
      maxRetriesPerRequest: 1,
      commandTimeout: redis.RATE_LIMIT_REDIS_COMMAND_TIMEOUT_MS,
    });
    // The offline queue stays on so the store's startup script load waits for
    // the first connect; the timeout still bounds it.
    expect(client.options.enableOfflineQueue).toBeUndefined();
  });

  it("returns the same connection on every call", () => {
    expect(redis.getRateLimitRedis()).toBe(redis.getRateLimitRedis());
    expect(mockCreated).toHaveLength(2);
  });

  it("queues commands sent before the first connect", async () => {
    const client = rateLimitClient();

    await expect(redis.sendRateLimitCommand("SCRIPT", ["LOAD", "x"])).resolves.toBe("OK");
    expect(client.call).toHaveBeenCalledWith("SCRIPT", ["LOAD", "x"]);
  });

  it("fails at once while a connection that was up is down", async () => {
    const client = rateLimitClient();
    client.status = "ready";
    client.emit("ready");
    await expect(redis.sendRateLimitCommand("EVALSHA", ["sha"])).resolves.toBe("OK");

    client.status = "reconnecting";
    await expect(redis.sendRateLimitCommand("EVALSHA", ["sha"])).rejects.toThrow(
      "Rate limit Redis connection is reconnecting",
    );
    expect(client.call).toHaveBeenCalledTimes(1);

    client.status = "ready";
    client.emit("ready");
    await expect(redis.sendRateLimitCommand("EVALSHA", ["sha"])).resolves.toBe("OK");
  });

  it("logs one error per outage and the recovery", () => {
    const client = rateLimitClient();

    client.emit("error", new Error("ECONNREFUSED"));
    client.emit("error", new Error("ECONNREFUSED"));
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "Rate limit Redis connection error: ECONNREFUSED",
    );

    client.emit("ready");
    expect(mockLogger.info).toHaveBeenCalledWith("Rate limit Redis connection restored");

    client.emit("error", new Error("ETIMEDOUT"));
    expect(mockLogger.error).toHaveBeenCalledTimes(2);
  });

  it("logs the error code when the message is empty, as for a refused connect", () => {
    const client = rateLimitClient();
    const refused = Object.assign(new AggregateError([], ""), { code: "ECONNREFUSED" });

    client.emit("error", refused);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "Rate limit Redis connection error: ECONNREFUSED",
    );
  });

  it("closes the connection once, and opens a new one afterwards", async () => {
    const first = rateLimitClient();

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
