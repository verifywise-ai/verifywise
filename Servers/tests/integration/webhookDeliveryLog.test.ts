jest.setTimeout(60000);

/**
 * Test messages, the delivery log and resending over /api/v1/webhook-endpoints,
 * through the real app. Nothing is sent here: the tests claim and finish
 * deliveries as a worker would. webhookDelivery.test.ts sends for real.
 */

jest.mock("../../utils/logger/fileLogger", () => {
  const actual = jest.requireActual("../../utils/logger/fileLogger");
  return { __esModule: true, ...actual, logStructured: jest.fn(actual.logStructured) };
});
jest.mock("../../services/webhooks/queue", () => ({ nudgeWebhookDelivery: jest.fn() }));

import { QueryTypes } from "sequelize";
import type { Agent } from "supertest";
import { sequelize } from "../../database/db";
import { webhookResendLimiter, webhookTestLimiter } from "../../middleware/rateLimit.middleware";
import { nudgeWebhookDelivery } from "../../services/webhooks/queue";
import type { SendResult } from "../../services/webhooks/sendWebhook";
import { newWebhookSecret } from "../../services/webhooks/signWebhook";
import { newWebhookEventId } from "../../services/webhooks/webhookEvents";
import { asyncLocalStorage } from "../../utils/context/context";
import { encrypt } from "../../utils/encryption.utils";
import { logStructured } from "../../utils/logger/fileLogger";
import {
  claimWebhookDelivery,
  type ClaimedDelivery,
  finishWebhookDelivery,
} from "../../utils/webhookDelivery.utils";
import {
  cleanupDatabase,
  createTestOrganization,
  createTestUser,
  untilBlocked,
  whileHolding,
  turnWebhooksOn,
} from "./helpers";
import { createTestApp, testRequest } from "./setup";

const BASE = "/api/v1/webhook-endpoints";
const DAY = 24 * 60 * 60;
const SECRET = newWebhookSecret();
const HEADER_VALUE = "header-value-7f3a";

const nudge = jest.mocked(nudgeWebhookDelivery);

let org: number;
let adminId: number;
let admin: Agent;

beforeEach(async () => {
  org = await createTestOrganization();
  await turnWebhooksOn(org);
  adminId = await createTestUser(org, 1, `log-${Date.now()}@test.com`, "Password123!");
  admin = testRequest(
    await createTestApp({
      bypassAuth: true,
      mockUser: { userId: adminId, organizationId: org, role: "Admin" },
    }),
  );
  nudge.mockReset();
  // The ids start at 1 again in every test, and the limits count per organization.
  for (const limiter of [webhookTestLimiter, webhookResendLimiter]) limiter.resetKey(`org:${org}`);
});

afterEach(async () => {
  await cleanupDatabase();
});

afterAll(async () => {
  await sequelize.close();
});

const rows = <T extends object = any>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });
const inOrg = <T>(work: () => Promise<T>): Promise<T> =>
  asyncLocalStorage.run({ organizationId: org } as any, work);

const addEndpoint = async (status = "enabled", failing = false): Promise<number> => {
  const [{ id }] = await rows(
    `INSERT INTO webhook_endpoints
       (organization_id, name, url, event_types, status, secret, header_name, header_value,
        failing_since, last_error_reason)
     VALUES (:org, 'Receiver', 'https://example.com/hook', ARRAY['task.created'], :status, :secret,
             'X-Key', :header, CASE WHEN :failing THEN now() - interval '2 days' END,
             CASE WHEN :failing THEN 'http_status' END)
     RETURNING id`,
    { org, status, failing, secret: encrypt(SECRET), header: encrypt(HEADER_VALUE) },
  );
  return id;
};

let nextRecord = 1;
/** A delivery of an event of its own, over since a second unless told otherwise. Times in seconds. */
const addDelivery = async (
  endpointId: number,
  overrides: Partial<{
    type: string;
    status: string;
    attempts: number;
    leaseFor: number | null;
    dueIn: number | null;
    occurredAgo: number;
    createdAgo: number;
    hasBody: boolean;
  }> = {},
): Promise<number> => {
  const values = {
    type: "task.created",
    status: "failed",
    attempts: 10,
    leaseFor: null,
    dueIn: null,
    occurredAgo: 60,
    createdAgo: 60,
    hasBody: true,
    ...overrides,
  };
  const eventId = newWebhookEventId();
  const [{ id }] = await rows(
    `WITH event AS (
       INSERT INTO webhook_events
         (id, organization_id, event_type, record_type, record_id, source_tx, actor_type, body,
          occurred_at, fanned_out_at)
       VALUES (:eventId, :org, :type, 'task', :record, '1-1', 'system', :body,
               now() - :occurredAgo * interval '1 second', now())
       RETURNING id)
     INSERT INTO webhook_deliveries
       (organization_id, event_id, endpoint_id, status, attempt_count, max_attempts,
        next_attempt_at, lease_until, lease_token, created_at, finished_at)
     SELECT :org, event.id, :endpointId, :status, :attempts, :max,
            now() + CAST(:dueIn AS double precision) * interval '1 second',
            now() + CAST(:leaseFor AS double precision) * interval '1 second',
            CASE WHEN CAST(:leaseFor AS double precision) IS NOT NULL THEN gen_random_uuid() END,
            now() - :createdAgo * interval '1 second',
            CASE WHEN :status <> 'pending' THEN now() - interval '1 second' END
       FROM event
     RETURNING id`,
    {
      ...values,
      org,
      endpointId,
      eventId,
      record: nextRecord++,
      body: values.hasBody ? `{"id":"${eventId}"}` : null,
      max: values.type === "webhook.test" ? 1 : 10,
    },
  );
  return id;
};
const addAttempt = (deliveryId: number, statusCode: number | null, reason: string | null) =>
  sequelize.query(
    `INSERT INTO webhook_attempts
       (organization_id, delivery_id, started_at, duration_ms, status_code, error_reason)
     VALUES (:org, :deliveryId, now(), 12, :statusCode, :reason)`,
    { replacements: { org, deliveryId, statusCode, reason } },
  );

const delivery = async (id: number) =>
  (await rows(`SELECT * FROM webhook_deliveries WHERE id = :id`, { id }))[0];
const endpointRow = async (id: number) =>
  (await rows(`SELECT * FROM webhook_endpoints WHERE id = :id`, { id }))[0];
const attemptsOf = (deliveryId: number) =>
  rows(`SELECT * FROM webhook_attempts WHERE delivery_id = :deliveryId ORDER BY id`, {
    deliveryId,
  });

const list = (endpointId: number, query = "") =>
  admin.get(`${BASE}/${endpointId}/deliveries${query}`);
const listedIds = async (endpointId: number, query = ""): Promise<number[]> => {
  const answer = await list(endpointId, query);
  expect(answer.status).toBe(200);
  return answer.body.data.deliveries.map(({ id }: { id: number }) => id);
};
const detail = (endpointId: number, id: number | string) =>
  admin.get(`${BASE}/${endpointId}/deliveries/${id}`);
const sendTest = (endpointId: number | string) => admin.post(`${BASE}/${endpointId}/test`);
const resend = (endpointId: number, id: number | string) =>
  admin.post(`${BASE}/${endpointId}/deliveries/${id}/resend`);
const resendFailed = (endpointId: number, body: object | undefined = { days: 30 }) =>
  admin.post(`${BASE}/${endpointId}/deliveries/resend-failed`).send(body);

const REFUSALS = {
  still_waiting: "This delivery is still waiting to be sent.",
  webhook_off: "Turn the webhook on first.",
  test_not_resendable: "Send a new test instead.",
  not_resendable: "This delivery can't be sent again.",
  too_old: "This delivery is older than 30 days and can't be sent again.",
};
const expectRefusal = (answer: any, code: keyof typeof REFUSALS) => {
  expect(answer.status).toBe(409);
  expect(answer.body.data).toEqual({ message: REFUSALS[code], code });
};
const expectNotFound = (answer: any, what: "webhook" | "delivery") => {
  expect(answer.status).toBe(404);
  expect(answer.body.data).toEqual(
    what === "webhook"
      ? { message: "Webhook not found.", code: "not_found" }
      : { message: "Delivery not found.", code: "delivery_not_found" },
  );
};

const claim = async (): Promise<ClaimedDelivery> => {
  const claimed = await inOrg(() => claimWebhookDelivery(org));
  if (!claimed) throw new Error("Nothing to claim");
  return claimed;
};
const finish = (claimed: ClaimedDelivery, ok: boolean) => {
  const result: SendResult = {
    ok,
    statusCode: ok ? 204 : 500,
    errorReason: ok ? null : "http_status",
    retryAfterMs: null,
    startedAt: new Date(),
    durationMs: 12,
  };
  return inOrg(() => finishWebhookDelivery(org, claimed, result));
};
const makeDue = (id: number) =>
  sequelize.query(`UPDATE webhook_deliveries SET next_attempt_at = now() WHERE id = :id`, {
    replacements: { id },
  });
const lockEndpoint = (id: number) => (transaction: any) =>
  sequelize.query(`SELECT 1 FROM webhook_endpoints WHERE id = :id FOR UPDATE`, {
    replacements: { id },
    transaction,
  });
/** Starts a request now: supertest waits for somebody to ask for the answer. */
const started = <T>(request: PromiseLike<T>): Promise<T> => Promise.resolve(request.then((a) => a));

/** What other connections see when the worker is nudged. */
const atNudge = (sql: string) => {
  let seen: Promise<any[]> | undefined;
  nudge.mockImplementation(() => {
    seen = asyncLocalStorage.exit(() => rows(sql));
  });
  return () => seen;
};

const DATE = expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);

describe("the delivery log", () => {
  it("shows each delivery with the result of its latest attempt", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId, { attempts: 2 });
    await addAttempt(id, null, "timeout");
    await addAttempt(id, 503, "http_status");
    const waiting = await addDelivery(endpointId, {
      status: "pending",
      attempts: 0,
      dueIn: 60,
      createdAgo: 0,
    });
    const answer = await list(endpointId);
    expect(answer.status).toBe(200);
    expect(answer.headers["cache-control"]).toBe("no-store");
    expect(answer.body.data).toEqual({
      deliveries: [
        {
          id: waiting,
          event_id: (await delivery(waiting)).event_id,
          event_type: "task.created",
          status: "pending",
          attempt_count: 0,
          max_attempts: 10,
          next_attempt_at: DATE,
          created_at: DATE,
          finished_at: null,
          last_status_code: null,
          last_error_reason: null,
        },
        {
          id,
          event_id: (await delivery(id)).event_id,
          event_type: "task.created",
          status: "failed",
          attempt_count: 2,
          max_attempts: 10,
          next_attempt_at: null,
          created_at: DATE,
          finished_at: DATE,
          last_status_code: 503,
          last_error_reason: "http_status",
        },
      ],
      total: 2,
    });
  });

  it("is newest first, also among deliveries created at the same time, and comes in pages", async () => {
    const endpointId = await addEndpoint();
    const oldest = await addDelivery(endpointId, { createdAgo: 500 });
    const newest = await addDelivery(endpointId, { createdAgo: 1 });
    const same = [];
    for (let i = 0; i < 4; i++) same.push(await addDelivery(endpointId, { createdAgo: 100 }));
    await sequelize.query(
      `UPDATE webhook_deliveries SET created_at = now() - interval '100 seconds' WHERE id IN (:same)`,
      { replacements: { same } },
    );
    const expected = [newest, ...[...same].reverse(), oldest];
    expect(await listedIds(endpointId)).toEqual(expected);

    const pages: number[] = [];
    for (const offset of [0, 2, 4, 6]) {
      const { body } = await list(endpointId, `?limit=2&offset=${offset}`);
      expect(body.data.total).toBe(6);
      pages.push(...body.data.deliveries.map(({ id }: { id: number }) => id));
    }
    expect(pages).toEqual(expected);
  });

  it("can be filtered by status and by event type, also for tests", async () => {
    const endpointId = await addEndpoint();
    const failed = await addDelivery(endpointId);
    const succeeded = await addDelivery(endpointId, { status: "succeeded" });
    const test = await addDelivery(endpointId, { type: "webhook.test" });
    expect(await listedIds(endpointId, "?status=failed")).toEqual([test, failed]);
    expect(await listedIds(endpointId, "?event_type=webhook.test")).toEqual([test]);
    expect(await listedIds(endpointId, "?event_type=vendor.created")).toEqual([]);
    expect(await listedIds(endpointId, "?status=failed&event_type=task.created")).toEqual([failed]);
    expect(await listedIds(endpointId, "?status=&event_type=")).toEqual([test, succeeded, failed]);
    const { body } = await list(endpointId, "?status=failed&limit=1");
    expect(body.data.total).toBe(2);
    expect(body.data.deliveries).toHaveLength(1);
  });

  it.each(["status=lost", "event_type=lost.created", "status=failed&status=succeeded"])(
    "refuses a filter it does not know: %s",
    async (query) => {
      const answer = await list(await addEndpoint(), `?${query}`);
      expect(answer.status).toBe(400);
      expect(answer.body.data.code).toBe("invalid_request");
    },
  );

  it("answers a page far past the end", async () => {
    const endpointId = await addEndpoint();
    await addDelivery(endpointId);
    for (const offset of ["99999999999999999999", "1" + "0".repeat(30), "5"]) {
      const answer = await list(endpointId, `?offset=${offset}`);
      expect(answer.status).toBe(200);
      expect(answer.body.data).toEqual({ deliveries: [], total: 1 });
    }
  });

  it("holds the deliveries of one endpoint only", async () => {
    const [first, second] = [await addEndpoint(), await addEndpoint()];
    const id = await addDelivery(first);
    await addDelivery(second);
    expect(await listedIds(first)).toEqual([id]);
    expectNotFound(await list(999999), "webhook");
  });
});

describe("one delivery", () => {
  it("shows what was sent and every attempt, oldest first", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId, { attempts: 2 });
    await addAttempt(id, null, "timeout");
    await addAttempt(id, 410, "http_status");
    const [listed] = (await list(endpointId)).body.data.deliveries;
    const answer = await detail(endpointId, id);
    expect(answer.status).toBe(200);
    const attempt = { started_at: DATE, duration_ms: 12, manual: false };
    expect(answer.body.data).toEqual({
      ...listed,
      body: `{"id":"${listed.event_id}"}`,
      attempts: [
        { ...attempt, status_code: null, error_reason: "timeout" },
        { ...attempt, status_code: 410, error_reason: "http_status" },
      ],
    });
  });

  it("answers 404 for an id that does not exist or can't", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    for (const other of ["999999", "0", "abc", "99999999999"]) {
      expectNotFound(await detail(endpointId, other), "delivery");
      expectNotFound(await resend(endpointId, other), "delivery");
    }
    expectNotFound(await detail(999999, id), "webhook");
    expectNotFound(await resend(999999, id), "webhook");
  });

  it("no answer holds the secret or the header value", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    const row = await endpointRow(endpointId);
    const answers = [
      await list(endpointId),
      await detail(endpointId, id),
      await resend(endpointId, id),
      await sendTest(endpointId),
      await resendFailed(endpointId),
    ];
    for (const answer of answers) {
      expect(answer.status).toBeLessThan(300);
      expect(answer.headers["cache-control"]).toBe("no-store");
      for (const hidden of [SECRET, HEADER_VALUE, row.secret, row.header_value]) {
        expect(answer.text).not.toContain(hidden);
      }
    }
  });
});

describe("sending a test", () => {
  it.each(["enabled", "paused", "disabled"])(
    "stores a due delivery with one attempt for an endpoint that is %s",
    async (status) => {
      const endpointId = await addEndpoint(status, true);
      const before = await endpointRow(endpointId);
      const seen = atNudge(`SELECT id FROM webhook_deliveries`);
      const answer = await sendTest(endpointId);
      expect(answer.status).toBe(202);
      const id = answer.body.data.delivery_id;
      expect(answer.body.data).toEqual({ delivery_id: expect.any(Number) });
      expect(nudge.mock.calls).toEqual([[org]]);
      expect(await seen()).toEqual([{ id }]);

      const stored = await delivery(id);
      expect(stored).toMatchObject({
        organization_id: org,
        endpoint_id: endpointId,
        status: "pending",
        attempt_count: 0,
        max_attempts: 1,
      });
      const [event] = await rows(`SELECT * FROM webhook_events`);
      expect(event).toMatchObject({
        id: stored.event_id,
        organization_id: org,
        event_type: "webhook.test",
        record_type: "webhook_endpoint",
        record_id: null,
        actor_type: "user",
        actor_id: adminId,
        fanned_out_at: expect.any(Date),
      });
      expect(JSON.parse(event.body)).toEqual({
        id: event.id,
        type: "webhook.test",
        timestamp: event.occurred_at.toISOString(),
        version: 1,
        data: {
          organization_id: org,
          record: { type: "webhook_endpoint", id: null },
          actor: { type: "user", id: adminId },
        },
      });

      // Due now, and its failure is a result but not the endpoint's.
      const claimed = await claim();
      expect(claimed.id).toBe(id);
      await finish(claimed, false);
      expect((await detail(endpointId, id)).body.data).toMatchObject({
        status: "failed",
        last_status_code: 500,
        attempts: [{ status_code: 500, manual: true }],
      });
      expect(await endpointRow(endpointId)).toEqual(before);
    },
  );

  it("stores nothing when the delivery can't be stored", async () => {
    const endpointId = await addEndpoint();
    const real = sequelize.query.bind(sequelize);
    const query = jest
      .spyOn(sequelize, "query")
      .mockImplementation(((sql: any, options: any) =>
        /INSERT INTO webhook_deliveries/.test(String(sql))
          ? Promise.reject(new Error("refused"))
          : real(sql, options)) as any);
    try {
      expect((await sendTest(endpointId)).status).toBe(500);
    } finally {
      query.mockRestore();
    }
    expect(await rows(`SELECT id FROM webhook_events`)).toEqual([]);
    expect(nudge).not.toHaveBeenCalled();
  });

  it("waits for a change of the endpoint, and answers 404 once it is deleted", async () => {
    const endpointId = await addEndpoint();
    const answer = await whileHolding(
      (transaction) =>
        sequelize.query(`DELETE FROM webhook_endpoints WHERE id = :endpointId`, {
          replacements: { endpointId },
          transaction,
        }),
      () => started(sendTest(endpointId)),
    );
    expectNotFound(answer, "webhook");
    expectNotFound(await sendTest("abc"), "webhook");
    expect(await rows(`SELECT id FROM webhook_events`)).toEqual([]);
  });
});

describe("resending a delivery", () => {
  it.each(["succeeded", "failed", "cancelled"])("starts one over that was %s", async (status) => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId, { status });
    await addAttempt(id, 500, "http_status");
    const before = { delivery: await delivery(id), attempts: await attemptsOf(id) };
    const seen = atNudge(`SELECT status FROM webhook_deliveries`);

    const answer = await resend(endpointId, id);
    expect(answer.status).toBe(202);
    expect(await seen()).toEqual([{ status: "pending" }]);
    expect(nudge.mock.calls).toEqual([[org]]);
    expect(await delivery(id)).toEqual({
      ...before.delivery,
      status: "pending",
      attempt_count: 0,
      next_attempt_at: expect.any(Date),
      finished_at: null,
      resent: true,
    });
    expect(await attemptsOf(id)).toEqual(before.attempts);
    expect(answer.body.data).toEqual((await list(endpointId)).body.data.deliveries[0]);
    expect((await claim()).id).toBe(id);
  });

  it("clears a lease that was left behind", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId, { status: "cancelled", leaseFor: 60 });
    expect((await resend(endpointId, id)).status).toBe(202);
    expect(await delivery(id)).toMatchObject({ lease_until: null, lease_token: null });
  });

  it.each([
    ["is due", { dueIn: -1 }],
    ["waits for a retry", { attempts: 3, dueIn: 600 }],
    ["is being sent", { attempts: 1, dueIn: -1, leaseFor: 60 }],
    ["was left by a worker", { attempts: 10, dueIn: -1, leaseFor: -1 }],
  ])("refuses one that %s, and leaves it alone", async (_name, state) => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId, { status: "pending", attempts: 0, ...state });
    const before = await delivery(id);
    expectRefusal(await resend(endpointId, id), "still_waiting");
    expect(await delivery(id)).toEqual(before);
    expect(nudge).not.toHaveBeenCalled();
  });

  it.each(["paused", "disabled"])("needs an endpoint that is on, not %s", async (status) => {
    const endpointId = await addEndpoint(status);
    const id = await addDelivery(endpointId);
    const before = await delivery(id);
    expectRefusal(await resend(endpointId, id), "webhook_off");
    expectRefusal(await resendFailed(endpointId), "webhook_off");
    expect(await delivery(id)).toEqual(before);
    expect(nudge).not.toHaveBeenCalled();
  });

  it.each([
    ["test_not_resendable", { type: "webhook.test" }],
    ["not_resendable", { hasBody: false }],
    ["too_old", { occurredAgo: 30 * DAY + 60 }],
  ] as const)("refuses with %s, also while the endpoint is off", async (code, state) => {
    for (const status of ["enabled", "disabled"]) {
      const endpointId = await addEndpoint(status);
      const id = await addDelivery(endpointId, state);
      const before = await delivery(id);
      expectRefusal(await resend(endpointId, id), code);
      expect(await delivery(id)).toEqual(before);
    }
    expect(nudge).not.toHaveBeenCalled();
  });

  it("goes by the age of the event, not of the delivery", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId, {
      occurredAgo: 30 * DAY - 3600,
      createdAgo: 31 * DAY,
    });
    expect((await resend(endpointId, id)).status).toBe(202);
  });

  it("answers in the caller's language", async () => {
    const answer = await resend(await addEndpoint("paused"), 999999).set("Accept-Language", "de");
    expect(answer.status).toBe(404);
    expect(answer.body.data.message).not.toBe("Delivery not found.");
    expect(answer.body.data.code).toBe("delivery_not_found");
  });

  it("lets one of two at once in", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    const answers = await whileHolding(
      lockEndpoint(endpointId),
      () => Promise.all([started(resend(endpointId, id)), started(resend(endpointId, id))]),
      () => untilBlocked(2),
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([202, 409]);
    expect(nudge).toHaveBeenCalledTimes(1);
  });

  describe("while it is being sent", () => {
    it("changes neither the lease nor the marker, and the result is saved", async () => {
      const endpointId = await addEndpoint();
      const id = await addDelivery(endpointId, { status: "pending", attempts: 0, dueIn: -1 });
      const claimed = await claim();
      const before = await delivery(id);
      expect(before.lease_token).toBe(claimed.leaseToken);
      expectRefusal(await resend(endpointId, id), "still_waiting");
      expect(await delivery(id)).toEqual(before);
      expect((await finish(claimed, true)).saved).toBe(true);
      expect((await attemptsOf(id)).map(({ manual }) => manual)).toEqual([false]);
    });

    it.each(["the result", "the resend"])("either comes first: %s", async (first) => {
      const endpointId = await addEndpoint();
      const id = await addDelivery(endpointId, { status: "pending", attempts: 0, dueIn: -1 });
      const claimed = await claim();
      let saved!: ReturnType<typeof finish>;
      let asked!: Promise<any>;
      const start = [
        () => (saved = finish(claimed, true)),
        () => (asked = started(resend(endpointId, id))),
      ];
      if (first === "the resend") start.reverse();
      // They get the lock of the endpoint in the order they began to wait for it.
      await whileHolding(
        lockEndpoint(endpointId),
        async () => start[0](),
        async () => {
          start[1]();
          await untilBlocked(2);
        },
      );
      expect((await saved).saved).toBe(true);
      const answer = await asked;
      const row = await delivery(id);
      if (first === "the result") {
        expect(answer.status).toBe(202);
        expect(row).toMatchObject({ status: "pending", attempt_count: 0, resent: true });
      } else {
        expectRefusal(answer, "still_waiting");
        expect(row).toMatchObject({ status: "succeeded", attempt_count: 1, resent: false });
      }
      expect(row.lease_token).toBeNull();
      expect((await attemptsOf(id)).map(({ manual }) => manual)).toEqual([false]);
    });
  });

  it("gets the full schedule again, and only its first attempt is manual", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    expect((await resend(endpointId, id)).status).toBe(202);
    for (let attempt = 1; attempt <= 10; attempt++) {
      await makeDue(id);
      const claimed = await claim();
      expect(claimed.attemptCount).toBe(attempt);
      const { nextAttemptAt } = await finish(claimed, false);
      expect(nextAttemptAt === null).toBe(attempt === 10);
    }
    expect((await delivery(id)).status).toBe("failed");
    expect((await detail(endpointId, id)).body.data.attempts.map((a: any) => a.manual)).toEqual([
      true,
      ...Array(9).fill(false),
    ]);
  });

  it("answers 404 when the endpoint is deleted first", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    const answer = await whileHolding(
      (transaction) =>
        sequelize.query(`DELETE FROM webhook_endpoints WHERE id = :endpointId`, {
          replacements: { endpointId },
          transaction,
        }),
      () => started(resend(endpointId, id)),
    );
    expectNotFound(answer, "webhook");
  });

  it("answers 404 when the cleanup deletes the event first", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    const answer = await whileHolding(
      (transaction) => sequelize.query(`DELETE FROM webhook_events`, { transaction }),
      () => started(resend(endpointId, id)),
    );
    expectNotFound(answer, "delivery");
  });

  it("and deleting the endpoint at once never answers 500", async () => {
    for (let round = 0; round < 8; round++) {
      const endpointId = await addEndpoint();
      const id = await addDelivery(endpointId);
      const [resent, deleted] = await Promise.all([
        started(resend(endpointId, id)),
        started(admin.delete(`${BASE}/${endpointId}`)),
      ]);
      expect([202, 404]).toContain(resent.status);
      expect(deleted.status).toBe(200);
      expect(await delivery(id)).toBeUndefined();
    }
  });
});

describe("resending what failed", () => {
  it("takes failed and cancelled deliveries of the last days, and nothing else", async () => {
    const endpointId = await addEndpoint();
    const other = await addEndpoint();
    const taken = [
      await addDelivery(endpointId, { occurredAgo: 3 * DAY - 60 }),
      await addDelivery(endpointId, { status: "cancelled", attempts: 0 }),
      await addDelivery(endpointId, { createdAgo: 20 * DAY }),
    ];
    const left = [
      await addDelivery(endpointId, { occurredAgo: 3 * DAY + 60, createdAgo: 0 }),
      await addDelivery(endpointId, { status: "succeeded" }),
      await addDelivery(endpointId, { status: "pending", attempts: 1, dueIn: 60 }),
      await addDelivery(endpointId, { status: "pending", attempts: 1, leaseFor: 60 }),
      await addDelivery(endpointId, { type: "webhook.test" }),
      await addDelivery(endpointId, { hasBody: false }),
      await addDelivery(other),
    ];
    const before = await Promise.all(left.map(delivery));
    const seen = atNudge(`SELECT id FROM webhook_deliveries WHERE resent ORDER BY id`);

    const query = jest.spyOn(sequelize, "query");
    let updates: unknown[][];
    try {
      const answer = await resendFailed(endpointId, { days: 3 });
      expect(answer.status).toBe(202);
      expect(answer.body.data).toEqual({ resent: 3 });
      updates = query.mock.calls.filter(([sql]) => /UPDATE webhook_deliveries/.test(String(sql)));
    } finally {
      query.mockRestore();
    }
    expect(updates).toHaveLength(1);
    expect(nudge.mock.calls).toEqual([[org]]);
    expect(await seen()).toEqual(taken.map((id) => ({ id })));
    for (const id of taken) {
      expect(await delivery(id)).toMatchObject({
        status: "pending",
        attempt_count: 0,
        next_attempt_at: expect.any(Date),
        finished_at: null,
        resent: true,
      });
    }
    expect(await Promise.all(left.map(delivery))).toEqual(before);
  });

  it("reaches back 30 days at most", async () => {
    const endpointId = await addEndpoint();
    await addDelivery(endpointId, { occurredAgo: 30 * DAY - 60 });
    await addDelivery(endpointId, { occurredAgo: 30 * DAY + 60 });
    expect((await resendFailed(endpointId)).body.data).toEqual({ resent: 1 });
  });

  it("answers 0 when there is nothing, without a nudge", async () => {
    const answer = await resendFailed(await addEndpoint(), { days: 1 });
    expect(answer.status).toBe(202);
    expect(answer.body.data).toEqual({ resent: 0 });
    expect(nudge).not.toHaveBeenCalled();
  });

  it("refuses anything but 1 to 30 whole days", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    for (const body of [
      {},
      undefined,
      [],
      ...[0, 31, -1, 1.5, "3", null].map((days) => ({ days })),
    ]) {
      const answer = await admin
        .post(`${BASE}/${endpointId}/deliveries/resend-failed`)
        .send(body as object);
      expect(answer.status).toBe(400);
      expect(answer.body.data).toEqual({
        message: "Choose a number of days from 1 to 30.",
        code: "invalid_days",
      });
    }
    expect((await delivery(id)).status).toBe("failed");
  });

  it("answers 404 for an endpoint that does not exist", async () => {
    expectNotFound(await resendFailed(999999), "webhook");
  });

  it("waits for the endpoint, and then finds it turned off", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    const answer = await whileHolding(
      (transaction) =>
        sequelize.query(`UPDATE webhook_endpoints SET status = 'disabled' WHERE id = :endpointId`, {
          replacements: { endpointId },
          transaction,
        }),
      () => started(resendFailed(endpointId)),
    );
    expectRefusal(answer, "webhook_off");
    expect((await delivery(id)).status).toBe("failed");
  });
});

describe("when PostgreSQL ends the transaction", () => {
  const RESEND = /UPDATE webhook_deliveries/;
  const TEST = /INSERT INTO webhook_deliveries/;

  /** Lets PostgreSQL raise this error after a statement, `times` times. Returns how often it ran. */
  const raiseAfter = (statement: RegExp, code: string, times: number) => {
    const real = sequelize.query.bind(sequelize);
    let runs = 0;
    const spy = jest.spyOn(sequelize, "query").mockImplementation((async (
      sql: any,
      options: any,
    ) => {
      const result = await real(sql, options);
      if (statement.test(String(sql)) && ++runs <= times) {
        await real(`DO $$ BEGIN RAISE EXCEPTION 'ended' USING ERRCODE = '${code}'; END $$`, {
          transaction: options.transaction,
        });
      }
      return result;
    }) as any);
    return { runs: () => runs, restore: () => spy.mockRestore() };
  };

  const requests = {
    "a resend": { statement: RESEND, send: resend },
    "resending what failed": { statement: RESEND, send: (id: number) => resendFailed(id) },
    "a test": { statement: TEST, send: (id: number) => sendTest(id) },
  };

  it.each(Object.entries(requests))("over a deadlock, %s is tried again", async (_name, route) => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    const raised = raiseAfter(route.statement, "40P01", 1);
    try {
      expect((await route.send(endpointId, id)).status).toBe(202);
      expect(raised.runs()).toBe(2);
    } finally {
      raised.restore();
    }
    expect(nudge).toHaveBeenCalledTimes(1);
  });

  it("over anything else, it is not tried again", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    const before = await delivery(id);
    const log = jest.mocked(logStructured);
    log.mockClear();
    const raised = raiseAfter(RESEND, "40001", 1);
    try {
      expect((await resend(endpointId, id)).status).toBe(500);
      expect(raised.runs()).toBe(1);
    } finally {
      raised.restore();
    }
    expect(log).toHaveBeenCalledWith(
      "error",
      expect.stringContaining("40001"),
      expect.anything(),
      expect.anything(),
    );
    expect(await delivery(id)).toEqual(before);
    expect(nudge).not.toHaveBeenCalled();
  });
});

describe("the limits per minute", () => {
  const statuses = async (times: number, send: () => PromiseLike<any>) => {
    const found: number[] = [];
    for (let i = 0; i < times; i++) found.push((await send()).status);
    return found;
  };

  it("allow an organization 10 tests", async () => {
    const [first, second] = [await addEndpoint(), await addEndpoint()];
    expect(await statuses(9, () => sendTest(first))).toEqual(Array(9).fill(202));
    expect((await sendTest(second)).status).toBe(202);
    const refused = await sendTest(second);
    expect(refused.status).toBe(429);
    expect(refused.body.data).toBe("Too many tests. Try again in a minute.");
    expect(await rows(`SELECT id FROM webhook_deliveries`)).toHaveLength(10);
    const german = await sendTest(second).set("Accept-Language", "de");
    expect(german.body.data).toMatch(/^Zu viele Tests/);
  });

  it("allow an organization 30 resends, of both kinds together", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    expect(await statuses(29, () => resendFailed(endpointId))).toEqual(Array(29).fill(202));
    expect((await resend(endpointId, id)).status).toBe(409);
    for (const refused of [await resend(endpointId, id), await resendFailed(endpointId)]) {
      expect(refused.status).toBe(429);
      expect(refused.body.data).toBe("Too many resends. Try again in a minute.");
    }
    expect((await sendTest(endpointId)).status).toBe(202);
    expect((await list(endpointId)).status).toBe(200);
  });

  it("are not used up by somebody who may not do it", async () => {
    const endpointId = await addEndpoint();
    const email = `log-editor-${Date.now()}@test.com`;
    const userId = await createTestUser(org, 3, email, "Password123!");
    const editor = testRequest(
      await createTestApp({
        bypassAuth: true,
        mockUser: { userId, organizationId: org, role: "Editor" },
      }),
    );
    const tries = await statuses(11, () => editor.post(`${BASE}/${endpointId}/test`));
    expect(tries).toEqual(Array(11).fill(403));
    expect((await sendTest(endpointId)).status).toBe(202);
  });
});
