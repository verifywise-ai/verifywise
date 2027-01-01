jest.setTimeout(120000);

/**
 * Webhook delivery end to end: from a committed change to the signed request
 * at a receiver on this machine, through PostgreSQL and a real Redis.
 *
 * `./setup` is imported last: it replaces BullMQ with mocks for the modules that
 * are loaded after it, which the queue and the worker then no longer are. Every key in
 * Redis gets a prefix of this run, so the queue of a running application is
 * never touched, and the connection goes through a proxy, which lets a test
 * take Redis away.
 */

const mockRedis = { prefix: `webhook-delivery-test-${process.pid}-${Date.now()}`, url: "" };

jest.mock("../../database/redisUrl", () => ({
  get REDIS_URL() {
    return mockRedis.url;
  },
}));
jest.mock("bullmq", () => {
  const actual = jest.requireActual("bullmq");
  return {
    ...actual,
    Queue: class extends actual.Queue {
      constructor(name: string, options: object) {
        super(name, { ...options, prefix: mockRedis.prefix });
      }
    },
    Worker: class extends actual.Worker {
      constructor(name: string, processor: unknown, options: object) {
        super(name, processor, { ...options, prefix: mockRedis.prefix });
      }
    },
  };
});
jest.mock("../../services/webhooks/webhookTurnedOff", () => ({ onWebhookTurnedOff: jest.fn() }));

import { Queue, Worker } from "bullmq";
import dns from "node:dns";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { QueryTypes } from "sequelize";
import { Webhook } from "standardwebhooks";
import { sequelize } from "../../database/db";
import { captureWebhookEvents } from "../../services/webhooks/captureWebhookEvents";
import { deliverWebhooks, sweepWebhooks } from "../../services/webhooks/deliverWebhooks";
import {
  closeWebhookQueue,
  nudgeWebhookDelivery,
  scheduleWebhookSweep,
  WEBHOOK_DELIVER_JOB,
  WEBHOOK_QUEUE,
  WEBHOOK_SWEEP_JOB,
  WEBHOOK_WAKE_JOB,
} from "../../services/webhooks/queue";
import { newWebhookSecret } from "../../services/webhooks/signWebhook";
import { newWebhookEventId } from "../../services/webhooks/webhookEvents";
import { onWebhookTurnedOff } from "../../services/webhooks/webhookTurnedOff";
import { createWebhookWorker } from "../../services/webhooks/worker";
import { asyncLocalStorage } from "../../utils/context/context";
import { encrypt } from "../../utils/encryption.utils";
import logger from "../../utils/logger/fileLogger";
import * as deliveryState from "../../utils/webhookDelivery.utils";
import { cleanupDatabase, createTestOrganization, createTestUser, turnWebhooksOn } from "./helpers";
import { createTestApp, testRequest } from "./setup";

const REAL_REDIS = new URL(process.env.REDIS_URL || "redis://localhost:6379/0");
const HEADER_VALUE = "extra-header-value";
const PATH_SECRET = "path-token";
const SECRETS = [newWebhookSecret(), newWebhookSecret()];
const [SECRET, OLD_SECRET] = SECRETS;

const rows = <T extends object = any>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });

/** Resolves once `check` gives something truthy. */
async function until<T>(what: string, check: () => T | Promise<T>, ms = 20_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`Waited too long: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

// ---- Redis behind a proxy ----

const proxied = new Set<net.Socket>();
let proxy: net.Server;
let proxyPort = 0;

const redisUp = async () => {
  proxy = net.createServer((socket) => {
    const upstream = net.connect(Number(REAL_REDIS.port) || 6379, REAL_REDIS.hostname);
    for (const [from, to] of [
      [socket, upstream],
      [upstream, socket],
    ]) {
      proxied.add(from);
      from.pipe(to);
      from.on("error", () => to.destroy());
      from.on("close", () => {
        proxied.delete(from);
        to.destroy();
      });
    }
  });
  await new Promise<void>((resolve) => proxy.listen(proxyPort, "127.0.0.1", resolve));
  proxyPort = (proxy.address() as AddressInfo).port;
  mockRedis.url = `redis://127.0.0.1:${proxyPort}${REAL_REDIS.pathname}`;
};
const redisDown = async () => {
  const closed = new Promise((resolve) => proxy.close(resolve));
  for (const socket of proxied) socket.destroy();
  await closed;
};

/** Looks at the queue past the proxy. */
let queue: Queue;

// ---- The receiver ----

interface Received {
  path: string;
  headers: Record<string, string>;
  body: string;
  at: number;
}
type Answer = (res: http.ServerResponse, request: Received) => void;

let receiver: http.Server;
let base: string;
let received: Received[];
/** How to answer, per path. 204 when nothing is set. */
let answers: Map<string, Answer>;
let open: Map<string, number>;
let mostOpen: Map<string, number>;

const status =
  (code: number): Answer =>
  (res) =>
    res.writeHead(code).end();
const never: Answer = () => undefined;
const at = (path: string) => received.filter((request) => request.path === path);

const startReceiver = async () => {
  received = [];
  answers = new Map();
  open = new Map();
  mostOpen = new Map();
  receiver = http.createServer((req, res) => {
    const path = req.url ?? "";
    // "/a1/x" counts for the whole process, organization "a" and endpoint "a1".
    const counted = ["all", path[1], path];
    for (const key of counted) {
      open.set(key, (open.get(key) ?? 0) + 1);
      mostOpen.set(key, Math.max(mostOpen.get(key) ?? 0, open.get(key)!));
    }
    let done = false;
    res.on("close", () => {
      if (done) return;
      done = true;
      for (const key of counted) open.set(key, open.get(key)! - 1);
    });
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const request: Received = {
        path,
        headers: req.headers as Record<string, string>,
        body: Buffer.concat(chunks).toString("utf8"),
        at: Date.now(),
      };
      received.push(request);
      res.setHeader("Connection", "close");
      const answer = answers.get(path);
      if (typeof answer === "function") answer(res, request);
      else status(204)(res, request);
    });
  });
  await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}`;
};
const stopReceiver = async () => {
  const closed = new Promise((resolve) => receiver.close(resolve));
  receiver.closeAllConnections();
  await closed;
};

// ---- Rows ----

let orgA: number;
let orgB: number;

async function addEndpoint(
  path: string,
  overrides: Partial<{
    org: number;
    url: string;
    types: string[];
    secret: string;
    previous: string | null;
    previousFor: number;
    headerValue: string;
  }> = {},
): Promise<number> {
  const [{ id }] = await rows<{ id: number }>(
    `INSERT INTO webhook_endpoints
       (organization_id, name, url, event_types, secret, previous_secret,
        previous_secret_expires_at, header_name, header_value, created_at)
     VALUES (:org, 'Receiver', :url, ARRAY[:types], :secret, :previous,
             now() + :previousFor * interval '1 second', 'X-Key', :headerValue,
             now() - interval '1 hour')
     RETURNING id`,
    {
      org: orgA,
      url: `${base}${path}`,
      types: ["task.created"],
      secret: encrypt(SECRET),
      previous: null,
      previousFor: 3600,
      headerValue: encrypt(HEADER_VALUE),
      ...overrides,
    },
  );
  return id;
}

/** Due deliveries, each of an event of its own. */
async function addDue(endpointId: number, count: number, org = orgA): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newWebhookEventId());
  await sequelize.query(
    `WITH events AS (
       INSERT INTO webhook_events
         (id, organization_id, event_type, record_type, record_id, source_tx, actor_type, body,
          occurred_at, fanned_out_at)
       SELECT e.id, :org, 'task.created', 'task', 1, e.id, 'system', '{"id":"' || e.id || '"}',
              now(), now()
         FROM unnest(ARRAY[:ids]) AS e(id)
       RETURNING id)
     INSERT INTO webhook_deliveries (organization_id, event_id, endpoint_id, next_attempt_at)
     SELECT :org, id, :endpointId, now() - interval '1 minute' FROM events`,
    { replacements: { org, ids, endpointId } },
  );
  return ids;
}

let nextRecord = 1;
/** A committed change, as a save makes it. */
const change = (org = orgA, action: "created" | "updated" = "created") =>
  sequelize.transaction((transaction) =>
    captureWebhookEvents(
      {
        entityType: "task",
        action,
        changes: [{ recordId: nextRecord++, fieldNames: ["Status"] }],
        actor: { userId: null, system: true },
        organizationId: org,
      },
      transaction,
    ),
  );

const deliveries = (org = orgA) =>
  rows(`SELECT * FROM webhook_deliveries WHERE organization_id = :org ORDER BY id`, { org });
const attempts = (org = orgA) =>
  rows(`SELECT * FROM webhook_attempts WHERE organization_id = :org ORDER BY id`, { org });
const allSucceeded = async (org = orgA) =>
  (await deliveries(org)).every((delivery) => delivery.status === "succeeded");

/**
 * As a request of an organization that does not exist: this keeps the code on
 * the app role when row-level security is on (rlsOwnerRouting.ts), and it finds
 * rows only if it binds each transaction to the right organization itself.
 */
const inNoOrg = <T>(work: () => T): T =>
  asyncLocalStorage.run({ organizationId: 999999 } as any, work);
const deliver = (org = orgA, shouldStop?: () => boolean) =>
  inNoOrg(() => deliverWebhooks(org, shouldStop));

// ---- Workers and logs ----

const workers: Worker[] = [];
const startWorker = async (create: () => Worker = createWebhookWorker) => {
  const worker = inNoOrg(create);
  // As in jobs/worker.ts.
  worker.on("error", () => undefined);
  workers.push(worker);
  await worker.waitUntilReady();
  return worker;
};

let logLines: string[];
const linesWith = (text: string) => logLines.filter((line) => line.includes(text));

beforeAll(async () => {
  await redisUp();
  queue = new Queue(WEBHOOK_QUEUE, { connection: { url: REAL_REDIS.href } });
  await queue.waitUntilReady();
});

beforeEach(async () => {
  process.env.OUTBOUND_ALLOW_LOOPBACK = "true";
  logLines = [];
  for (const level of ["error", "warn", "info", "debug"] as const) {
    jest.spyOn(logger, level).mockImplementation(((...args: unknown[]) => {
      logLines.push(
        args.map((arg) => (arg instanceof Error ? arg.stack : JSON.stringify(arg))).join(" "),
      );
      return logger;
    }) as any);
  }
  (onWebhookTurnedOff as jest.Mock).mockReset().mockResolvedValue(undefined);
  await startReceiver();
  orgA = await createTestOrganization("Organization A");
  orgB = await createTestOrganization("Organization B");
  await turnWebhooksOn(orgA, orgB);
});

afterEach(async () => {
  await stopReceiver();
  await Promise.all(workers.splice(0).map((worker) => worker.close()));
  await closeWebhookQueue();
  await queue.obliterate({ force: true });
  jest.restoreAllMocks();
  await cleanupDatabase();
  // Holds for every test in this file.
  for (const line of logLines) {
    for (const value of [...SECRETS, HEADER_VALUE, PATH_SECRET, base]) {
      expect(line).not.toContain(value);
    }
  }
});

afterAll(async () => {
  delete process.env.OUTBOUND_ALLOW_LOOPBACK;
  await queue.close();
  await redisDown();
  await sequelize.close();
});

describe("from a change to the receiver", () => {
  it("sends one signed request", async () => {
    await addEndpoint("/a1");
    await startWorker();
    await change();
    await until("the delivery is saved", async () => (await attempts()).length === 1);

    expect(received).toHaveLength(1);
    const [{ headers, body }] = received;
    const [event] = await rows(`SELECT * FROM webhook_events`);
    expect(headers["webhook-id"]).toBe(event.id);
    expect(headers["x-key"]).toBe(HEADER_VALUE);
    expect(new Webhook(SECRET).verify(body, headers)).toMatchObject({ type: "task.created" });
    expect(await deliveries()).toEqual([
      expect.objectContaining({ status: "succeeded", attempt_count: 1 }),
    ]);
  });

  it("tries again after an error, with the same event id and no sweep", async () => {
    await addEndpoint("/a1");
    answers.set("/a1", (res) => status(at("/a1").length === 1 ? 500 : 200)(res, received[0]));
    await startWorker();
    await change();
    await until("both attempts are saved", async () => (await attempts()).length === 2);

    const [first, second] = received;
    expect(second.headers["webhook-id"]).toBe(first.headers["webhook-id"]);
    expect(second.body).toBe(first.body);
    // 5 s and up to 10% more, plus the pickup.
    expect(second.at - first.at).toBeGreaterThanOrEqual(4_900);
    expect(second.at - first.at).toBeLessThan(9_000);
    expect((await attempts()).map((row) => row.status_code)).toEqual([500, 200]);
    expect(await allSucceeded()).toBe(true);
  });

  it("sends nothing for a save that was rolled back", async () => {
    await addEndpoint("/a1");
    const failed = sequelize.transaction(async (transaction) => {
      await captureWebhookEvents(
        {
          entityType: "task",
          action: "created",
          changes: [{ recordId: 1 }],
          actor: { userId: null, system: true },
          organizationId: orgA,
        },
        transaction,
      );
      throw new Error("the save failed");
    });
    await expect(failed).rejects.toThrow("the save failed");

    // A nudge that is known to come after any of the rolled-back save.
    nudgeWebhookDelivery(orgB);
    await until("the later nudge", async () => (await queue.getWaitingCount()) > 0);
    expect((await queue.getWaiting()).map((job) => job.data)).toEqual([{ organizationId: orgB }]);
    await deliver();
    expect(received).toEqual([]);
  });
});

describe("without Redis", () => {
  const timed = async (work: () => Promise<unknown>) => {
    const start = performance.now();
    await work();
    return performance.now() - start;
  };

  it("saves at normal speed, logs the outage once, and delivers with a later sweep", async () => {
    await addEndpoint("/a1");
    nudgeWebhookDelivery(orgB);
    await until("a first connection", async () => (await queue.getWaitingCount()) === 1);

    await redisDown();
    for (let i = 0; i < 5; i++) expect(await timed(() => change())).toBeLessThan(500);
    await until("the outage is logged", () => linesWith("Webhook queue unavailable").length > 0);

    await redisUp();
    await until("the queue is back", () => linesWith("Webhook queue available again").length > 0);
    expect(linesWith("Webhook queue unavailable")).toHaveLength(1);
    expect((await queue.getWaiting()).map((job) => job.data)).toEqual([{ organizationId: orgB }]);

    await inNoOrg(sweepWebhooks);
    await startWorker();
    await until("everything is delivered", async () => (await attempts()).length === 5);
    expect(await allSucceeded()).toBe(true);
  });

  it("saves at normal speed when Redis was never there, and nudges once it is", async () => {
    await addEndpoint("/a1");
    await redisDown();
    for (let i = 0; i < 5; i++) expect(await timed(() => change())).toBeLessThan(500);
    await until("the outage is logged", () => linesWith("Webhook queue unavailable").length > 0);

    await redisUp();
    await until("the nudge arrives", async () => (await queue.getWaitingCount()) > 0);
    expect((await queue.getWaiting()).map((job) => job.data)).toEqual([{ organizationId: orgA }]);
    expect(linesWith("Webhook queue unavailable")).toHaveLength(1);
  });
});

describe("the queue", () => {
  it("keeps one waiting job per organization", async () => {
    for (let i = 0; i < 5; i++) nudgeWebhookDelivery(orgA);
    nudgeWebhookDelivery(orgB);
    await until("the last nudge", async () =>
      (await queue.getWaiting()).some((job) => job.data.organizationId === orgB),
    );
    expect(await queue.getWaitingCount()).toBe(2);
  });

  it("runs once more, not at the same time, for nudges that arrive during a run", async () => {
    let runs = 0;
    let running = 0;
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    await startWorker(
      () =>
        new Worker(
          WEBHOOK_QUEUE,
          async () => {
            runs += 1;
            running += 1;
            expect(running).toBe(1);
            if (runs === 1) await released;
            running -= 1;
          },
          { connection: { url: REAL_REDIS.href }, concurrency: 5 },
        ),
    );
    nudgeWebhookDelivery(orgA);
    await until("the run starts", () => runs === 1);
    for (let i = 0; i < 3; i++) nudgeWebhookDelivery(orgA);
    // The later nudge shows that those before it have been taken in.
    nudgeWebhookDelivery(orgA, 3_600_000);
    await until("the later nudge", async () => (await queue.getDelayedCount()) === 1);
    expect(runs).toBe(1);

    release();
    await until("the second run", () => runs === 2);
    await until("an empty queue", async () => {
      const { active, waiting } = await queue.getJobCounts("active", "waiting");
      return active === 0 && waiting === 0;
    });
    expect(runs).toBe(2);
  });

  it("keeps the latest planned run, which does not hold up a nudge", async () => {
    nudgeWebhookDelivery(orgA, 3_600_000);
    nudgeWebhookDelivery(orgA, 60_000);
    nudgeWebhookDelivery(orgA);
    await until("the nudge", async () => (await queue.getWaitingCount()) === 1);
    const delayed = await queue.getDelayed();
    expect(delayed.map((job) => [job.name, job.delay])).toEqual([[WEBHOOK_WAKE_JOB, 60_000]]);
    expect((await queue.getWaiting()).map((job) => job.name)).toEqual([WEBHOOK_DELIVER_JOB]);
  });

  it("has one sweep every 30 seconds, however often it is scheduled", async () => {
    await scheduleWebhookSweep();
    await scheduleWebhookSweep();
    expect(await queue.getJobSchedulers()).toEqual([
      expect.objectContaining({ key: WEBHOOK_SWEEP_JOB, every: 30_000 }),
    ]);
  });

  it("delivers what only the sweep job finds", async () => {
    await addDue(await addEndpoint("/a1"), 1);
    await startWorker();
    await scheduleWebhookSweep();
    await until("the delivery", async () => (await attempts()).length === 1, 40_000);
    expect(at("/a1")).toHaveLength(1);
  });
});

describe("the sweep", () => {
  it("queues only organizations with work, and goes on after one that fails", async () => {
    const orgC = await createTestOrganization("Organization C");
    await turnWebhooksOn(orgC);
    await addDue(await addEndpoint("/a1"), 1);
    await addDue(await addEndpoint("/c1", { org: orgC }), 1, orgC);
    const hasWork = deliveryState.hasWebhookWork;
    jest
      .spyOn(deliveryState, "hasWebhookWork")
      .mockImplementation((org) =>
        org === orgA ? Promise.reject(new Error("broken")) : hasWork(org),
      );

    await inNoOrg(sweepWebhooks);
    await until("the job", async () => (await queue.getWaitingCount()) > 0);
    expect((await queue.getWaiting()).map((job) => job.data)).toEqual([{ organizationId: orgC }]);
    expect(received).toEqual([]);
    expect(linesWith(`skipped organization ${orgA}`)).toHaveLength(1);
  });
});

describe("a run", () => {
  it("sends each delivery once when two run at the same time", async () => {
    const ids = await addDue(await addEndpoint("/a1"), 40);
    await Promise.all([deliver(), deliver()]);
    expect(received.map(({ headers }) => headers["webhook-id"]).sort()).toEqual(ids.sort());
    expect(await allSucceeded()).toBe(true);
  });

  it("keeps two runs of one organization within 10 requests together", async () => {
    for (const path of ["/a1", "/a2", "/a3"]) {
      answers.set(path, (res) => void setTimeout(() => res.writeHead(204).end(), 100));
      await addDue(await addEndpoint(path), 15);
    }
    await Promise.all([deliver(), deliver()]);
    expect(received).toHaveLength(45);
    expect(mostOpen.get("a")).toBe(10);
  });

  it("does not let a dead endpoint hold up the others", async () => {
    answers.set("/a1", never);
    await addDue(await addEndpoint("/a1"), 1_000);
    await addDue(await addEndpoint("/a2"), 20);
    await addEndpoint("/a3", { types: ["task.updated"] });
    await addDue(await addEndpoint("/b1", { org: orgB }), 20, orgB);

    let stop = false;
    const start = Date.now();
    const runs = [deliver(orgA, () => stop), deliver(orgB, () => stop)];
    try {
      await until("the others", () => at("/a2").length === 20 && at("/b1").length === 20);
      expect(Date.now() - start).toBeLessThan(5_000);

      // A change saved while the run waits for the dead endpoint.
      const saved = Date.now();
      await change(orgA, "updated");
      await until("the new event", () => at("/a3").length === 1);
      expect(Date.now() - saved).toBeLessThan(5_000);
      expect(mostOpen.get("/a1")).toBe(5);
    } finally {
      stop = true;
      receiver.closeAllConnections();
      await Promise.all(runs);
    }
  });

  it("never has more than 5, 10 and 20 requests open, and gets there", async () => {
    const sendAll = async (names: string[], endpoints: number, limit: number) => {
      let held: Array<() => void> | undefined = [];
      const answer: Answer = (res) => {
        // Not all at once, so that new requests meet others that are still open.
        const finish = () => setTimeout(() => res.writeHead(204).end(), Math.random() * 30);
        if (!held) return void finish();
        held.push(finish);
        if (held.length < limit) return;
        held.forEach((release) => release());
        held = undefined;
      };
      const organizations: number[] = [];
      for (const name of names) {
        const org = await createTestOrganization(`Organization ${name}`);
        await turnWebhooksOn(org);
        organizations.push(org);
        for (let number = 1; number <= endpoints; number++) {
          const path = `/${name}${number}`;
          answers.set(path, answer);
          await addDue(await addEndpoint(path, { org }), 15, org);
        }
      }
      received = [];
      await Promise.all(organizations.map((org) => deliver(org)));
      expect(received).toHaveLength(names.length * endpoints * 15);
      expect(mostOpen.get("all")).toBe(limit);
    };
    const mostOfAny = (keys: string[]) => Math.max(...keys.map((key) => mostOpen.get(key)!));

    // Each time another limit is the one that holds the requests back.
    await sendAll(["p"], 1, 5);
    await sendAll(["q"], 3, 10);
    await sendAll(["r", "s", "t"], 3, 20);
    expect(mostOfAny(["r", "s", "t"])).toBeLessThanOrEqual(10);
    expect(mostOfAny([...answers.keys()])).toBe(5);
  });

  it("goes on in the other loops when one has an error, and logs it", async () => {
    const ids = await addDue(await addEndpoint("/a1"), 30);
    const finish = deliveryState.finishWebhookDelivery;
    let broken = false;
    jest.spyOn(deliveryState, "finishWebhookDelivery").mockImplementation((...args) => {
      if (broken) return finish(...args);
      broken = true;
      return Promise.reject(new Error("no connection"));
    });
    await deliver();
    expect(received).toHaveLength(ids.length);
    expect(linesWith("sending failed")).toEqual([expect.stringContaining("no connection")]);
    // The one without a saved result is still leased, and is sent again later.
    const left = (await deliveries()).filter((delivery) => delivery.status !== "succeeded");
    expect(left).toEqual([expect.objectContaining({ status: "pending", attempt_count: 1 })]);
  });

  it("claims nothing more once it is told to stop, and plans another run", async () => {
    await addDue(await addEndpoint("/a1"), 30);
    let stop = false;
    answers.set("/a1", (res) => {
      stop = true;
      status(204)(res, received[0]);
    });
    await deliver(orgA, () => stop);
    expect(received.length).toBeLessThanOrEqual(5);
    expect(await attempts()).toHaveLength(received.length);
    await until("the next run", async () => (await queue.getDelayedCount()) === 1);
    expect((await queue.getDelayed())[0].delay).toBeLessThanOrEqual(1_000);
  });

  it("stops when the worker closes, after saving what is open", async () => {
    await addDue(await addEndpoint("/a1"), 30);
    const held: http.ServerResponse[] = [];
    answers.set("/a1", (res) => held.push(res));
    const worker = await startWorker();
    nudgeWebhookDelivery(orgA);
    await until("five open requests", () => held.length === 5);
    const closed = worker.close();
    held.forEach((res) => res.writeHead(204).end());
    await closed;
    expect(received).toHaveLength(5);
    expect(await attempts()).toHaveLength(5);
  });
});

describe("secrets", () => {
  it.each([
    ["secret", { secret: "00:11:22" }],
    ["header value", { headerValue: "00:11:22" }],
  ])("sends nothing with an unreadable %s, and names it in the attempt", async (_name, broken) => {
    await addDue(await addEndpoint("/a1", broken), 1);
    await addDue(await addEndpoint("/a2"), 1);
    await deliver();
    expect(received.map(({ path }) => path)).toEqual(["/a2"]);
    expect((await attempts()).map((row) => row.error_reason).sort()).toEqual([
      null,
      "secret_unreadable",
    ]);
    const [failed] = await deliveries();
    expect(failed).toMatchObject({ status: "pending", attempt_count: 1, lease_until: null });
    expect(logLines).toEqual([]);
  });

  it.each([
    ["is valid", { previous: encrypt(OLD_SECRET) }, true],
    ["has expired", { previous: encrypt(OLD_SECRET), previousFor: -1 }, false],
    ["is unreadable", { previous: "00:11:22" }, false],
  ])("signs with the current secret, and the previous while it %s", async (name, set, both) => {
    const endpointId = await addEndpoint("/a1", set);
    await addDue(endpointId, 1);
    await deliver();
    expect(logLines).toEqual(
      name === "is unreadable"
        ? [
            JSON.stringify(
              `Webhook previous secret not readable, signed with the current one only (organization ${orgA}, endpoint ${endpointId})`,
            ),
          ]
        : [],
    );
    const [{ body, headers }] = received;
    expect(new Webhook(SECRET).verify(body, headers)).toBeTruthy();
    const verifyOld = () => new Webhook(OLD_SECRET).verify(body, headers);
    if (both) expect(verifyOld()).toBeTruthy();
    else expect(verifyOld).toThrow();
  });
});

describe("what an Admin asks for over the API", () => {
  const admin = async () => {
    const userId = await createTestUser(orgA, 1, `hooks-${Date.now()}@test.com`, "Password123!");
    const agent = testRequest(
      await createTestApp({
        bypassAuth: true,
        mockUser: { userId, organizationId: orgA, role: "Admin" },
      }),
    );
    const call = async (method: "get" | "post", path: string) => {
      const answer = await agent[method](`/api/v1/webhook-endpoints/${path}`);
      expect(answer.status).toBe(method === "get" ? 200 : 202);
      return answer.body.data;
    };
    return {
      /** Sends a test and returns what the log shows once it is over. */
      test: async (endpointId: number) => {
        const { delivery_id: id } = await call("post", `${endpointId}/test`);
        const path = `${endpointId}/deliveries/${id}`;
        return until("the test is over", async () => {
          const shown = await call("get", path);
          return shown.status !== "pending" && shown;
        });
      },
      resend: (endpointId: number, id: number) =>
        call("post", `${endpointId}/deliveries/${id}/resend`),
    };
  };
  const setUp = (endpointId: number, status: string) =>
    sequelize.query(
      `UPDATE webhook_endpoints
          SET status = :status, failing_since = '2026-01-02T03:04:05Z', last_error_reason = 'tls'
        WHERE id = :endpointId`,
      { replacements: { status, endpointId } },
    );
  const endpointRow = async (id: number) =>
    (await rows(`SELECT * FROM webhook_endpoints WHERE id = :id`, { id }))[0];

  it.each(["enabled", "paused", "disabled"])(
    "a test reaches an endpoint that is %s, signed, and its result is shown",
    async (state) => {
      const endpointId = await addEndpoint("/a1");
      await setUp(endpointId, state);
      const before = await endpointRow(endpointId);
      await startWorker();
      const { test } = await admin();

      const shown = await test(endpointId);
      expect(received).toHaveLength(1);
      const [{ headers, body }] = received;
      expect(new Webhook(SECRET).verify(body, headers)).toMatchObject({ type: "webhook.test" });
      expect(headers["webhook-id"]).toBe(shown.event_id);
      expect(headers["x-key"]).toBe(HEADER_VALUE);
      expect(shown).toMatchObject({
        status: "succeeded",
        body,
        attempts: [{ status_code: 204, error_reason: null, manual: true }],
      });

      answers.set("/a1", status(500));
      expect(await test(endpointId)).toMatchObject({
        status: "failed",
        attempt_count: 1,
        last_status_code: 500,
        attempts: [{ status_code: 500, error_reason: "http_status", manual: true }],
      });
      expect(received).toHaveLength(2);
      // Neither result is the endpoint's: the failure clock goes on as it was.
      expect(await endpointRow(endpointId)).toEqual(before);
    },
  );

  it("a test with a secret that can't be read says so, and sends nothing", async () => {
    const endpointId = await addEndpoint("/a1", { secret: "00:11:22" });
    await setUp(endpointId, "disabled");
    const before = await endpointRow(endpointId);
    await startWorker();
    expect(await (await admin()).test(endpointId)).toMatchObject({
      status: "failed",
      attempt_count: 1,
      last_error_reason: "secret_unreadable",
      attempts: [{ status_code: null, error_reason: "secret_unreadable" }],
    });
    expect(received).toEqual([]);
    expect(await endpointRow(endpointId)).toEqual(before);
  });

  it("a resend arrives with the same id and the same bytes", async () => {
    const endpointId = await addEndpoint("/a1");
    await startWorker();
    await change();
    await until("the delivery is over", async () => (await attempts()).length === 1);
    const [{ id }] = await deliveries();
    await (await admin()).resend(endpointId, id);
    await until("the resend is over", async () => (await attempts()).length === 2);

    const [first, second] = received;
    expect(second.headers["webhook-id"]).toBe(first.headers["webhook-id"]);
    expect(second.body).toBe(first.body);
    expect(new Webhook(SECRET).verify(second.body, second.headers)).toBeTruthy();
    expect((await attempts()).map(({ manual }) => manual)).toEqual([false, true]);
    expect(await allSucceeded()).toBe(true);
  });
});

describe("what a run finds out about an endpoint", () => {
  it("refuses an address that has come to resolve to a blocked one", async () => {
    const lookup = dns.lookup;
    let address = "127.0.0.1";
    jest
      .spyOn(dns, "lookup")
      .mockImplementation(((host: string, options: any, callback: any) =>
        host === "hooks.localhost"
          ? process.nextTick(() => callback(null, [{ address, family: 4 }]))
          : lookup(host, options, callback)) as any);
    const url = `${base.replace("127.0.0.1", "hooks.localhost")}/a1`;
    const endpointId = await addEndpoint("/a1", { url });

    await addDue(endpointId, 1);
    await deliver();
    expect(received).toHaveLength(1);

    address = "169.254.169.254";
    await addDue(endpointId, 1);
    await deliver();
    expect(received).toHaveLength(1);
    expect((await attempts()).map((row) => row.error_reason)).toEqual([null, "blocked_address"]);
  });

  it("reports a turn-off once, and goes on when the notice fails", async () => {
    (onWebhookTurnedOff as jest.Mock).mockRejectedValue(new Error("no mail"));
    const goneId = await addEndpoint(`/a1/${PATH_SECRET}`);
    answers.set(`/a1/${PATH_SECRET}`, status(410));
    await addDue(goneId, 3);
    const crashedId = await addEndpoint("/a2");
    await addDue(crashedId, 1);
    await sequelize.query(
      `UPDATE webhook_deliveries SET attempt_count = max_attempts, lease_until = now()
        WHERE endpoint_id = :crashedId`,
      { replacements: { crashedId } },
    );
    await sequelize.query(
      `UPDATE webhook_endpoints SET failing_since = now() - interval '6 days'
        WHERE id = :crashedId`,
      { replacements: { crashedId } },
    );
    await addDue(await addEndpoint("/a3"), 10);

    await deliver();
    expect((onWebhookTurnedOff as jest.Mock).mock.calls).toEqual([
      [orgA, crashedId, "failing"],
      [orgA, goneId, "gone"],
    ]);
    expect(at("/a3")).toHaveLength(10);
    expect(linesWith("turn-off notice failed")).toHaveLength(2);
  });

  it("gives the place back before the turn-off notice, and waits for the notice", async () => {
    let finishNotice = () => {};
    (onWebhookTurnedOff as jest.Mock).mockReturnValue(
      new Promise<void>((resolve) => (finishNotice = resolve)),
    );
    answers.set("/a1", status(410));
    await addDue(await addEndpoint("/a1"), 1);
    let ended = false;
    const first = deliver().then(() => (ended = true));
    await until("the notice", () => (onWebhookTurnedOff as jest.Mock).mock.calls.length === 1);

    // All 20 places are free for the others.
    const held: http.ServerResponse[] = [];
    const organizations = [orgB, await createTestOrganization("Organization C")];
    await turnWebhooksOn(organizations[1]);
    for (const [index, org] of organizations.entries()) {
      for (const number of [1, 2]) {
        const path = `/${"bc"[index]}${number}`;
        answers.set(path, (res) => held.push(res));
        await addDue(await addEndpoint(path, { org }), 5, org);
      }
    }
    const others = organizations.map((org) => deliver(org));
    try {
      await until("20 open requests", () => held.length === 20, 5_000);
      expect(ended).toBe(false);
    } finally {
      finishNotice();
      const timer = setInterval(
        () => held.splice(0).forEach((res) => res.writeHead(204).end()),
        10,
      );
      await Promise.all([first, ...others]);
      clearInterval(timer);
    }
  });

  it("delivers a new event of another endpoint while a turn-off notice hangs", async () => {
    let finishNotice = () => {};
    (onWebhookTurnedOff as jest.Mock).mockReturnValue(
      new Promise<void>((resolve) => (finishNotice = resolve)),
    );
    answers.set("/a1", status(410));
    await addDue(await addEndpoint("/a1"), 1);
    await addEndpoint("/a2");
    let ended = false;
    const run = deliver().then(() => (ended = true));
    try {
      await until("the notice", () => (onWebhookTurnedOff as jest.Mock).mock.calls.length === 1);
      // Two, so that the run goes on looking after the first.
      for (const count of [1, 2]) {
        await change();
        await until("the new event", () => at("/a2").length === count, 5_000);
      }
      expect(ended).toBe(false);
    } finally {
      finishNotice();
      await run;
    }
    expect(onWebhookTurnedOff).toHaveBeenCalledTimes(1);
  });
});
