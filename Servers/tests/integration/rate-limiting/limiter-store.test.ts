/**
 * Rate-limiter verification suite — store contract, and shared state.
 *
 * Every limiter's counts live in a store. In production that is Redis
 * (rate-limit-redis on the connection from database/redis.ts); in explicit dev/test
 * it is express-rate-limit's in-process MemoryStore.
 *
 * This file does two jobs.
 *
 * 1. It pins the behaviour a rate-limit store must have, written against the `Store`
 *    interface and run against both stores. Where the two differ the difference is
 *    asserted, not skipped, with the reason it does not matter.
 *
 * 2. It proves what the Redis store is for: two backend processes share one count
 *    per client, and a count survives a restart. The same tests against
 *    MemoryStore show why it is limited to dev/test.
 *
 * Needs the Redis at REDIS_URL (CI runs a redis:7 service for this suite).
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { MemoryStore, Options, Store } from "express-rate-limit";
import { RedisReply, RedisStore } from "rate-limit-redis";

jest.mock("../../../utils/logger/fileLogger", () => ({
  warn: jest.fn(),
  info: jest.fn(),
  error: jest.fn(),
}));

import { closeRateLimitRedis, sendRateLimitCommand } from "../../../database/redis";
import {
  BackendProcess,
  createLimitedApp,
  deleteRedisKeys,
  expectLimitedResponse,
  freezeClock,
  get,
  requireRedis,
  startBackendProcess,
  uniqueRunId,
} from "./helpers";

const RUN_ID = uniqueRunId();

beforeAll(async () => {
  await requireRedis();
});

afterAll(async () => {
  await deleteRedisKeys(`rl:${RUN_ID}:*`);
  await closeRateLimitRedis();
});

/**
 * One store under the contract, with the clock it keeps time by.
 *
 * MemoryStore computes windows from Date.now(), so a frozen, hand-advanced clock
 * rolls a minute-long window instantly. Redis expires keys on its own clock, which
 * Jest cannot move, so the Redis case uses a one-second window and real waits.
 */
interface StoreCase {
  name: string;
  create: () => Store;
  windowMs: number;
  /** Called before a test that measures time. */
  startClock: () => void;
  /** Lets `ms` pass, as the store sees it. */
  passTime: (ms: number) => Promise<void>;
  /** How far a reported resetTime may be from the exact value. */
  resetToleranceMs: number;
  /** Whether decrement stops at zero (see the decrement test). */
  decrementFloorsAtZero: boolean;
  /** Whether the store can clear every key at once. */
  hasResetAll: boolean;
}

let redisStoreCount = 0;

const STORES: StoreCase[] = [
  {
    name: "MemoryStore",
    create: () => new MemoryStore(),
    windowMs: 60_000,
    startClock: freezeClock,
    passTime: async (ms) => {
      jest.setSystemTime(Date.now() + ms);
    },
    resetToleranceMs: 0,
    decrementFloorsAtZero: true,
    hasResetAll: true,
  },
  {
    name: "RedisStore",
    // A prefix of its own per store, so no test sees another's counts.
    create: () =>
      new RedisStore({
        prefix: `rl:${RUN_ID}:contract-${++redisStoreCount}:`,
        sendCommand: (command: string, ...args: string[]) =>
          sendRateLimitCommand(command, args) as Promise<RedisReply>,
      }),
    windowMs: 1000,
    startClock: () => {},
    passTime: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    // resetTime is the client's Date.now() plus Redis's PTTL, so it carries the
    // round trip.
    resetToleranceMs: 50,
    decrementFloorsAtZero: false,
    hasResetAll: false,
  },
];

const expectNear = (actual: number | undefined, expected: number, tolerance: number) => {
  expect(actual).toBeDefined();
  expect(Math.abs((actual as number) - expected)).toBeLessThanOrEqual(tolerance);
};

describe.each(STORES)("$name satisfies the rate-limit store contract", (storeCase) => {
  const { create, windowMs, startClock, passTime, resetToleranceMs } = storeCase;
  let store: Store;

  beforeEach(async () => {
    store = create();
    await store.init?.({ windowMs } as Options);
  });

  afterEach(async () => {
    await store.shutdown?.();
    jest.useRealTimers();
  });

  it("counts hits for a key monotonically from one", async () => {
    expect((await store.increment("client-a")).totalHits).toBe(1);
    expect((await store.increment("client-a")).totalHits).toBe(2);
    expect((await store.increment("client-a")).totalHits).toBe(3);
  });

  it("counts each key independently", async () => {
    await store.increment("client-a");
    await store.increment("client-a");

    // The whole premise of per-client limiting: one client's spend must not
    // appear in another's budget.
    expect((await store.increment("client-b")).totalHits).toBe(1);
    expect((await store.increment("client-a")).totalHits).toBe(3);
  });

  it("reports a resetTime one window ahead and holds it steady within the window", async () => {
    startClock();
    const start = Date.now();

    const first = await store.increment("client-a");
    expectNear(first.resetTime?.getTime(), start + windowMs, resetToleranceMs);

    // A later hit in the same window must not push the reset further out — a
    // sliding reset would let a persistent attacker lock a shared IP out forever.
    await passTime(windowMs / 2);
    const second = await store.increment("client-a");
    expectNear(second.resetTime?.getTime(), first.resetTime!.getTime(), resetToleranceMs);
  });

  it("starts a fresh count once the window has elapsed", async () => {
    startClock();
    await store.increment("client-a");
    await store.increment("client-a");

    await passTime(windowMs + 100);

    const afterWindow = await store.increment("client-a");
    expect(afterWindow.totalHits).toBe(1);
  });

  if (storeCase.decrementFloorsAtZero) {
    it("gives a hit back on decrement without going negative", async () => {
      // decrement is what skipFailedRequests / skipSuccessfulRequests rely on; an
      // underflow there would hand a client an unbounded budget.
      await store.increment("client-a");
      await store.decrement("client-a");
      await store.decrement("client-a");
      await store.decrement("client-a");

      expect((await store.increment("client-a")).totalHits).toBe(1);
    });
  } else {
    it("gives a hit back on decrement, with no floor at zero", async () => {
      // rate-limit-redis decrements with a plain DECR, so extra decrements go
      // below zero. express-rate-limit only decrements for skipFailedRequests,
      // skipSuccessfulRequests or requestWasSuccessful, and createRateLimiter
      // sets none of them (RateLimitConfig has no field for them). Asserted so
      // that adding one of those options meets this first.
      await store.increment("client-a");
      await store.increment("client-a");
      await store.decrement("client-a");
      expect((await store.increment("client-a")).totalHits).toBe(2);

      await store.decrement("client-a");
      await store.decrement("client-a");
      await store.decrement("client-a");
      expect((await store.increment("client-a")).totalHits).toBe(0);
    });
  }

  it("clears exactly one key on resetKey", async () => {
    await store.increment("client-a");
    await store.increment("client-b");

    await store.resetKey("client-a");

    expect((await store.increment("client-a")).totalHits).toBe(1);
    expect((await store.increment("client-b")).totalHits).toBe(2);
  });

  if (storeCase.hasResetAll) {
    it("clears every key on resetAll", async () => {
      await store.increment("client-a");
      await store.increment("client-b");

      await store.resetAll?.();

      expect((await store.increment("client-a")).totalHits).toBe(1);
      expect((await store.increment("client-b")).totalHits).toBe(1);
    });
  } else {
    it("has no resetAll: keys expire with their window instead", () => {
      // Nothing in the app calls resetAll; express-rate-limit treats it as optional.
      expect(store.resetAll).toBeUndefined();
    });
  }
});

/**
 * What the shared store buys. Each BackendProcess is a fresh copy of the rate limit
 * middleware and of database/redis: its own Redis connection, its own in-memory
 * stores. Two of them share nothing but Redis — like two replicas behind a load
 * balancer, or one process before and after a restart.
 *
 * Every test builds authLimiter's PRODUCTION config (5 per 15 minutes) with the
 * process's own createRateLimiter, so the store is whichever RATE_LIMIT_STORE
 * selected and the key prefix is the real `rl:auth:`. Each test clears its client's
 * key before and after, because Redis counts outlive the test process.
 */
describe("shared state across processes", () => {
  const started: BackendProcess[] = [];
  const closers: Array<() => Promise<void>> = [];

  const start = (store: "redis" | "memory") => {
    const backend = startBackendProcess(store);
    started.push(backend);
    return backend;
  };

  /** The production authLimiter of `backend`, mounted on a test app. */
  const authApp = (backend: BackendProcess) => {
    const config = backend.limiters.buildRateLimitConfigs(false).auth;
    const limiter = backend.limiters.createRateLimiter(config);
    const limited = createLimitedApp(limiter);
    closers.push(limited.close);
    return { config, limiter, limited };
  };

  afterEach(async () => {
    await Promise.all(closers.splice(0).map((close) => close()));
    await Promise.all(started.splice(0).map((backend) => backend.stop()));
  });

  describe("on the Redis store", () => {
    it("selects Redis when RATE_LIMIT_STORE=redis", () => {
      expect(start("redis").limiters.RATE_LIMIT_STORE_KIND).toBe("redis");
    });

    it("shares one count between two replicas", async () => {
      const CLIENT = "203.0.113.77";
      const one = authApp(start("redis"));
      const two = authApp(start("redis"));
      await one.limiter.resetKey(CLIENT);

      try {
        expect(one.config.maxRequests).toBe(5);
        // Alternate between the replicas, as a load balancer would.
        const statuses: number[] = [];
        for (let n = 0; n < one.config.maxRequests; n++) {
          const replica = n % 2 === 0 ? one : two;
          statuses.push((await get(replica.limited, CLIENT)).status);
        }
        expect(statuses).toEqual([200, 200, 200, 200, 200]);

        // Five attempts in total, not five per replica: both now refuse.
        for (const replica of [one, two]) {
          expectLimitedResponse(await get(replica.limited, CLIENT), {
            limit: 5,
            windowMinutes: 15,
            message: one.config.message,
          });
        }
      } finally {
        await one.limiter.resetKey(CLIENT);
      }
    });

    it("keeps a client's count across a restart", async () => {
      const CLIENT = "203.0.113.78";
      const before = start("redis");
      const first = authApp(before);
      await first.limiter.resetKey(CLIENT);

      try {
        for (let n = 0; n < first.config.maxRequests; n++) {
          expect((await get(first.limited, CLIENT)).status).toBe(200);
        }
        const refused = await get(first.limited, CLIENT);
        expect(refused.status).toBe(429);
        const resetBefore = Number(refused.headers["ratelimit-reset"]);

        // The restart: the process closes its connection and goes away; a new one
        // starts with a new connection and new limiters.
        await first.limited.close();
        await before.stop();
        const after = start("redis");
        const second = authApp(after);

        const res = await get(second.limited, CLIENT);
        expectLimitedResponse(res, {
          limit: 5,
          windowMinutes: 15,
          message: first.config.message,
        });
        // Same window, not a fresh one: the reset did not move out.
        expect(Number(res.headers["ratelimit-reset"])).toBeLessThanOrEqual(resetBefore);
      } finally {
        await first.limiter.resetKey(CLIENT);
      }
    });
  });

  describe("on the in-memory store (dev/test only)", () => {
    it("keeps counts per process: a second replica has its own five", async () => {
      const CLIENT = "203.0.113.79";
      const one = authApp(start("memory"));
      const two = authApp(start("memory"));

      for (let n = 0; n < one.config.maxRequests; n++) {
        expect((await get(one.limited, CLIENT)).status).toBe(200);
      }
      expect((await get(one.limited, CLIENT)).status).toBe(429);

      const onReplicaTwo = await get(two.limited, CLIENT);
      expect(onReplicaTwo.status).toBe(200);
      expect(onReplicaTwo.headers["ratelimit-remaining"]).toBe(String(one.config.maxRequests - 1));
    });

    it("forgets every count on restart", async () => {
      const CLIENT = "203.0.113.80";
      const before = start("memory");
      const first = authApp(before);

      for (let n = 0; n < first.config.maxRequests; n++) {
        expect((await get(first.limited, CLIENT)).status).toBe(200);
      }
      expect((await get(first.limited, CLIENT)).status).toBe(429);

      await before.stop();
      const second = authApp(start("memory"));

      const res = await get(second.limited, CLIENT);
      expect(res.status).toBe(200);
      expect(res.headers["ratelimit-remaining"]).toBe(String(first.config.maxRequests - 1));
    });
  });
});
