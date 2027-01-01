jest.setTimeout(120000);

/**
 * Webhook deliveries in the database: which endpoints an event goes to, who
 * may send a delivery and when, and what the outcome does to the delivery and
 * its endpoint. No request is sent here.
 */

import { randomUUID } from "node:crypto";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { isRlsEnforcementEnabled } from "../../middleware/rls.middleware";
import type { SendResult } from "../../services/webhooks/sendWebhook";
import { newWebhookEventId } from "../../services/webhooks/webhookEvents";
import { asyncLocalStorage } from "../../utils/context/context";
import logger from "../../utils/logger/fileLogger";
import { withOrganizationScope } from "../../utils/rlsScope.utils";
import {
  claimWebhookDelivery,
  ClaimedDelivery,
  failExhaustedDeliveries,
  fanOutWebhookEvents,
  finishWebhookDelivery,
  hasWebhookWork,
  nextWebhookAttemptAt,
  pruneWebhookEvents,
} from "../../utils/webhookDelivery.utils";
import { insertTestDelivery } from "../../utils/webhookDeliveryLog.utils";
import { cleanupDatabase, createTestOrganization, whileHolding, turnWebhooksOn } from "./helpers";

const migration = require("../../database/migrations/20261231120000-webhook-error-reason-and-resend-marker");

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

let orgA: number;
let orgB: number;
let nextRecord = 1;

beforeEach(async () => {
  orgA = await createTestOrganization();
  orgB = await createTestOrganization();
  await turnWebhooksOn(orgA, orgB);
});

afterEach(async () => {
  await cleanupDatabase();
});

/**
 * Calls the code under test as a request of this organization would, which
 * keeps it on the app role when row-level security is on (rlsOwnerRouting.ts).
 * The functions must bind their transactions to the organization themselves.
 */
const inOrg = <T>(organizationId: number, work: () => Promise<T>): Promise<T> =>
  asyncLocalStorage.run({ organizationId } as any, work);

/** The number of events handled. */
const fanOut = async (org = orgA) => (await inOrg(org, () => fanOutWebhookEvents(org))).events;
const claim = (org = orgA) => inOrg(org, () => claimWebhookDelivery(org));
const finish = (claimed: ClaimedDelivery, result: SendResult, org = orgA) =>
  inOrg(org, () => finishWebhookDelivery(org, claimed, result));
const failExhausted = (org = orgA) => inOrg(org, () => failExhaustedDeliveries(org));
const hasWork = (org = orgA) => inOrg(org, () => hasWebhookWork(org));
const nextAt = (org = orgA) => inOrg(org, () => nextWebhookAttemptAt(org));

const rows = <T extends object = any>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });

/** A time relative to the database's clock, or null. */
const AT = (name: string) =>
  `now() + CAST(:${name} AS double precision) * interval '1 millisecond'`;

async function addEndpoint(
  overrides: {
    org?: number;
    types?: string[];
    status?: string;
    lastError?: string | null;
    failingFor?: number | null;
    createdIn?: number;
    previousSecretFor?: number | null;
  } = {},
): Promise<number> {
  const [row] = await rows<{ id: number }>(
    `INSERT INTO webhook_endpoints
       (organization_id, name, url, event_types, status, secret, previous_secret,
        previous_secret_expires_at, header_name, header_value, last_error_reason, failing_since,
        created_at)
     VALUES (:org, 'Receiver', 'https://example.com/hook', ARRAY[:types], :status, 'current-enc',
             'previous-enc', ${AT("previousSecretFor")}, 'X-Key', 'header-enc', :lastError,
             now() - CAST(:failingFor AS double precision) * interval '1 millisecond',
             ${AT("createdIn")})
     RETURNING id`,
    {
      org: orgA,
      types: ["task.created"],
      status: "enabled",
      lastError: null,
      failingFor: null,
      createdIn: 0,
      previousSecretFor: null,
      ...overrides,
    },
  );
  return row.id;
}

async function addEvent(
  overrides: { org?: number; type?: string; occurredIn?: number; fannedOut?: boolean } = {},
): Promise<string> {
  const id = newWebhookEventId();
  await sequelize.query(
    `INSERT INTO webhook_events
       (id, organization_id, event_type, record_type, record_id, source_tx, actor_type, body,
        occurred_at, fanned_out_at)
     VALUES (:id, :org, :type, 'task', :record, '1-1', 'system', :body, ${AT("occurredIn")},
             CASE WHEN :fannedOut THEN now() END)`,
    {
      replacements: {
        org: orgA,
        type: "task.created",
        occurredIn: 0,
        fannedOut: false,
        ...overrides,
        id,
        record: nextRecord++,
        body: overrides.fannedOut ? `body of ${id}` : null,
      },
    },
  );
  return id;
}

/** A delivery of an event of its own, due since a second unless told otherwise. */
async function addDelivery(
  endpointId: number,
  overrides: {
    org?: number;
    type?: string;
    status?: string;
    attempts?: number;
    max?: number;
    dueIn?: number | null;
    leaseFor?: number | null;
  } = {},
): Promise<number> {
  const { org = orgA, type } = overrides;
  const eventId = await addEvent({ org, fannedOut: true, ...(type && { type }) });
  const [row] = await rows<{ id: number }>(
    `INSERT INTO webhook_deliveries
       (organization_id, event_id, endpoint_id, status, attempt_count, max_attempts,
        next_attempt_at, lease_until, lease_token)
     VALUES (:org, :eventId, :endpointId, :status, :attempts, :max, ${AT("dueIn")},
             ${AT("leaseFor")},
             CASE WHEN CAST(:leaseFor AS double precision) IS NOT NULL THEN gen_random_uuid() END)
     RETURNING id`,
    {
      status: "pending",
      attempts: 0,
      max: type === "webhook.test" ? 1 : 10,
      dueIn: -SECOND,
      leaseFor: null,
      ...overrides,
      org,
      eventId,
      endpointId,
    },
  );
  return row.id;
}

const delivery = async (id: number) =>
  (await rows(`SELECT * FROM webhook_deliveries WHERE id = :id`, { id }))[0];
const endpoint = async (id: number) =>
  (await rows(`SELECT * FROM webhook_endpoints WHERE id = :id`, { id }))[0];
const attempts = (deliveryId: number) =>
  rows(`SELECT * FROM webhook_attempts WHERE delivery_id = :deliveryId ORDER BY id`, {
    deliveryId,
  });

const expireLease = (id: number) =>
  sequelize.query(
    `UPDATE webhook_deliveries SET lease_until = now() - interval '1 second' WHERE id = :id`,
    { replacements: { id } },
  );
const makeDue = (id: number) =>
  sequelize.query(`UPDATE webhook_deliveries SET next_attempt_at = now() WHERE id = :id`, {
    replacements: { id },
  });
const setStatus = (id: number, status: string) =>
  sequelize.query(`UPDATE webhook_endpoints SET status = :status WHERE id = :id`, {
    replacements: { id, status },
  });

const success = (): SendResult => ({
  ok: true,
  statusCode: 204,
  errorReason: null,
  retryAfterMs: null,
  startedAt: new Date(),
  durationMs: 12,
});
const failure = (overrides: Partial<SendResult> = {}): SendResult => ({
  ...success(),
  ok: false,
  statusCode: 500,
  errorReason: "http_status",
  ...overrides,
});
const timeout = () => failure({ statusCode: null, errorReason: "timeout" });
const gone = () => failure({ statusCode: 410 });

/** Claims, and fails the test when there is nothing to claim. */
const claimed = async (org = orgA): Promise<ClaimedDelivery> => {
  const result = await claim(org);
  if (!result) throw new Error("Nothing to claim");
  return result;
};

/** The time from now until `date`. */
const fromNow = (date: Date | null) => (date === null ? NaN : date.getTime() - Date.now());

/** The dates are from the database's clock and a request ago. */
const expectAbout = (actualMs: number, expectedMs: number) => {
  expect(actualMs).toBeGreaterThan(expectedMs - 30 * SECOND);
  expect(actualMs).toBeLessThan(expectedMs + 30 * SECOND);
};

describe("fan-out", () => {
  const deliveries = () => rows(`SELECT * FROM webhook_deliveries ORDER BY event_id, endpoint_id`);
  const event = async (id: string) =>
    (await rows(`SELECT * FROM webhook_events WHERE id = :id`, { id }))[0];

  it("creates one due delivery per subscribed endpoint and writes the body once", async () => {
    const first = await addEndpoint();
    const second = await addEndpoint({ types: ["vendor.updated", "task.created"] });
    const id = await addEvent();

    expect(await fanOut()).toBe(1);
    const stored = await event(id);
    expect(JSON.parse(stored.body)).toEqual({
      id,
      type: "task.created",
      timestamp: stored.occurred_at.toISOString(),
      version: 1,
      data: {
        organization_id: orgA,
        record: { type: "task", id: stored.record_id },
        actor: { type: "system", id: null },
      },
    });
    expect(stored.fanned_out_at).toBeInstanceOf(Date);
    expect(await deliveries()).toEqual(
      [first, second].map((endpoint_id) =>
        expect.objectContaining({
          organization_id: orgA,
          event_id: id,
          endpoint_id,
          status: "pending",
          attempt_count: 0,
          max_attempts: 10,
          next_attempt_at: expect.any(Date),
          lease_until: null,
        }),
      ),
    );

    expect(await fanOut()).toBe(0);
    expect(await deliveries()).toHaveLength(2);
  });

  it("marks an event handled when no endpoint matches", async () => {
    await addEndpoint({ status: "paused" });
    await addEndpoint({ status: "disabled" });
    await addEndpoint({ types: ["task.updated", "vendor.created"] });
    await addEndpoint({ createdIn: MINUTE });
    const id = await addEvent();
    expect(await fanOut()).toBe(1);
    expect(await deliveries()).toEqual([]);
    expect((await event(id)).fanned_out_at).toBeInstanceOf(Date);
  });

  it("includes an endpoint created at the time of the event", async () => {
    const endpointId = await addEndpoint();
    const id = await addEvent();
    await sequelize.query(
      `UPDATE webhook_events SET occurred_at = p.created_at
         FROM webhook_endpoints p WHERE p.id = :endpointId`,
      { replacements: { endpointId } },
    );
    await fanOut();
    expect((await deliveries()).map((row) => row.event_id)).toEqual([id]);
  });

  it("leaves webhook.test events alone", async () => {
    await addEndpoint({ types: ["webhook.test", "task.created"] });
    const id = await addEvent({ type: "webhook.test" });
    expect(await fanOut()).toBe(0);
    expect(await deliveries()).toEqual([]);
    expect((await event(id)).fanned_out_at).toBeNull();
  });

  it("handles more events than one batch", async () => {
    await addEndpoint();
    await sequelize.query(
      `INSERT INTO webhook_events
         (id, organization_id, event_type, record_type, record_id, source_tx, actor_type, occurred_at)
       SELECT 'evt_' || n, :orgA, 'task.created', 'task', n, 'many', 'system', now()
         FROM generate_series(1, 401) AS n`,
      { replacements: { orgA } },
    );
    expect(await fanOut()).toBe(401);
    expect(await deliveries()).toHaveLength(401);
  });

  it("shares the events between two runs at once", async () => {
    await addEndpoint();
    for (let i = 0; i < 20; i++) await addEvent();
    const handled = await Promise.all([fanOut(), fanOut()]);
    expect(handled[0] + handled[1]).toBe(20);
    expect(await deliveries()).toHaveLength(20);
  });

  it("skips an event that another run holds", async () => {
    await addEndpoint();
    const held = await addEvent();
    const free = await addEvent();
    const transaction = await sequelize.transaction();
    try {
      await sequelize.query(`SELECT 1 FROM webhook_events WHERE id = :held FOR UPDATE`, {
        replacements: { held },
        transaction,
      });
      expect(await fanOut()).toBe(1);
    } finally {
      await transaction.rollback();
    }
    expect((await deliveries()).map((row) => row.event_id)).toEqual([free]);
  });

  it("creates nothing for an endpoint that is being turned off", async () => {
    const endpointId = await addEndpoint();
    await addEvent();
    await whileHolding(
      (transaction) =>
        sequelize.query(`UPDATE webhook_endpoints SET status = 'disabled' WHERE id = :endpointId`, {
          replacements: { endpointId },
          transaction,
        }),
      fanOut,
    );
    expect(await deliveries()).toEqual([]);
  });

  it("never gives one organization's event to another's endpoint", async () => {
    const own = await addEndpoint();
    const other = await addEndpoint({ org: orgB });
    const eventA = await addEvent();
    const eventB = await addEvent({ org: orgB });

    expect(await fanOut(orgA)).toBe(1);
    expect((await event(eventB)).fanned_out_at).toBeNull();
    expect(await fanOut(orgB)).toBe(1);
    expect(
      (await rows(`SELECT * FROM webhook_deliveries ORDER BY id`)).map((row) => [
        row.organization_id,
        row.event_id,
        row.endpoint_id,
      ]),
    ).toEqual([
      [orgA, eventA, own],
      [orgB, eventB, other],
    ]);
    expect(await claim(orgA)).toMatchObject({ eventId: eventA, endpointId: own });
    expect(await claim(orgA)).toBeNull();
  });
});

describe("claim", () => {
  it("returns what the request needs, with secrets as stored, and takes a lease", async () => {
    const endpointId = await addEndpoint({ previousSecretFor: HOUR });
    const id = await addDelivery(endpointId, { attempts: 2 });
    const result = await claimed();
    const row = await delivery(id);
    expect(result).toEqual({
      id,
      endpointId,
      eventId: row.event_id,
      eventType: "task.created",
      attemptCount: 3,
      maxAttempts: 10,
      leaseToken: row.lease_token,
      body: `body of ${row.event_id}`,
      url: "https://example.com/hook",
      secret: "current-enc",
      previousSecret: "previous-enc",
      headerName: "X-Key",
      headerValue: "header-enc",
    });
    expect(row).toMatchObject({ status: "pending", attempt_count: 3 });
    expectAbout(fromNow(row.lease_until), MINUTE);
  });

  it.each([
    ["expired", -SECOND],
    ["without an end", null],
  ])("leaves out a previous secret that is %s", async (_name, previousSecretFor) => {
    await addDelivery(await addEndpoint({ previousSecretFor }));
    expect((await claimed()).previousSecret).toBeNull();
  });

  it("takes the oldest due delivery of an endpoint first", async () => {
    const endpointId = await addEndpoint();
    const later = await addDelivery(endpointId, { dueIn: -MINUTE });
    const earlier = await addDelivery(endpointId, { dueIn: -HOUR });
    expect([(await claimed()).id, (await claimed()).id]).toEqual([earlier, later]);
  });

  it.each(["timeout", "connection", "dns"])(
    "serves an endpoint that last failed with %s after the others",
    async (lastError) => {
      const silentId = await addEndpoint({ lastError });
      await addDelivery(silentId, { dueIn: -HOUR });
      const refusing = await addDelivery(await addEndpoint({ lastError: "http_status" }), {
        dueIn: -MINUTE,
      });
      const fine = await addDelivery(await addEndpoint(), { dueIn: -SECOND });

      expect((await claim())?.id).toBe(refusing);
      expect((await claim())?.id).toBe(fine);
      expect((await claim())?.endpointId).toBe(silentId);
    },
  );

  it("takes a due webhook.test before older deliveries of its endpoint", async () => {
    const endpointId = await addEndpoint();
    const older = await addDelivery(endpointId, { dueIn: -HOUR });
    const test = await addDelivery(endpointId, { type: "webhook.test" });
    await addDelivery(endpointId, { type: "webhook.test", dueIn: HOUR });
    expect([(await claimed()).id, (await claimed()).id]).toEqual([test, older]);
    expect(await claim()).toBeNull();
  });

  it.each([
    ["not due yet", { dueIn: MINUTE }],
    ["leased", { leaseFor: MINUTE }],
    ["out of attempts", { attempts: 10 }],
    ["failed", { status: "failed" }],
    ["cancelled", { status: "cancelled" }],
    ["succeeded", { status: "succeeded" }],
  ])("does not take a delivery that is %s", async (_name, overrides) => {
    await addDelivery(await addEndpoint(), overrides);
    expect(await claim()).toBeNull();
  });

  it.each(["paused", "disabled"])("sends only webhook.test to a %s endpoint", async (status) => {
    const endpointId = await addEndpoint({ status });
    await addDelivery(endpointId, { dueIn: -HOUR });
    const test = await addDelivery(endpointId, { type: "webhook.test" });
    expect((await claimed()).id).toBe(test);
    expect(await claim()).toBeNull();
  });

  it.each(["paused", "disabled"])(
    "finds a webhook.test behind a large backlog of a %s endpoint",
    async (status) => {
      const endpointId = await addEndpoint({ status });
      await sequelize.query(
        `WITH event AS (
           INSERT INTO webhook_events
             (id, organization_id, event_type, record_type, record_id, source_tx, actor_type, body,
              occurred_at, fanned_out_at)
           SELECT 'evt_' || n, :orgA, 'task.created', 'task', n, 'many', 'system', 'body', now(), now()
             FROM generate_series(1, 2000) AS n
           RETURNING id, organization_id)
         INSERT INTO webhook_deliveries (organization_id, event_id, endpoint_id, next_attempt_at)
         SELECT organization_id, id, :endpointId, now() - interval '1 hour' FROM event`,
        { replacements: { orgA, endpointId } },
      );
      // What the API stores, so that this fails if a test gets other attempts.
      const test = await inOrg(orgA, () =>
        withOrganizationScope(orgA, (transaction) =>
          insertTestDelivery(
            orgA,
            endpointId,
            {
              id: newWebhookEventId(),
              event_type: "webhook.test",
              record_type: "webhook_endpoint",
              record_id: null,
              changed_fields: [],
              actor_type: "system",
              actor_id: null,
              subject_type: null,
              subject_id: null,
              occurred_at: new Date(),
            },
            "body",
            transaction,
          ),
        ),
      );
      expect((await claimed()).id).toBe(test);
      expect(await claim()).toBeNull();
    },
  );

  it("does not send a paused endpoint a delivery that has one attempt like a test", async () => {
    await addDelivery(await addEndpoint({ status: "paused" }), { max: 1 });
    expect(await claim()).toBeNull();
  });

  it("prefers the endpoint with the fewest live leases, then the oldest due", async () => {
    const busy = await addEndpoint();
    await addDelivery(busy, { leaseFor: MINUTE });
    await addDelivery(busy, { dueIn: -DAY });
    const recent = await addEndpoint();
    await addDelivery(recent, { dueIn: -MINUTE });
    const oldest = await addEndpoint();
    await addDelivery(oldest, { dueIn: -HOUR });
    const order = [await claimed(), await claimed(), await claimed()];
    expect(order.map((result) => result.endpointId)).toEqual([oldest, recent, busy]);
  });

  it("gives an endpoint five places and then turns to another", async () => {
    const full = await addEndpoint();
    for (let i = 0; i < 6; i++) await addDelivery(full, { dueIn: -HOUR });
    for (let i = 0; i < 5; i++) expect((await claimed()).endpointId).toBe(full);
    expect(await claim()).toBeNull();

    const other = await addEndpoint();
    await addDelivery(other);
    expect((await claimed()).endpointId).toBe(other);
  });

  it("does not count expired leases and finished deliveries as places", async () => {
    const endpointId = await addEndpoint();
    for (let i = 0; i < 5; i++) await addDelivery(endpointId, { attempts: 10, leaseFor: -SECOND });
    const due = await addDelivery(endpointId);
    expect((await claimed()).id).toBe(due);
  });

  it.each(["timeout", "connection", "dns"])(
    "gives an endpoint one place after a %s",
    async (lastError) => {
      const endpointId = await addEndpoint({ lastError });
      await addDelivery(endpointId);
      await addDelivery(endpointId);
      expect(await claim()).not.toBeNull();
      expect(await claim()).toBeNull();
    },
  );

  it("keeps five places after an answer that was an error", async () => {
    const endpointId = await addEndpoint({ lastError: "http_status" });
    await addDelivery(endpointId);
    await addDelivery(endpointId);
    expect(await claim()).not.toBeNull();
    expect(await claim()).not.toBeNull();
  });

  it("goes down to one place when a result says timeout, and back up on a success", async () => {
    const endpointId = await addEndpoint();
    for (let i = 0; i < 4; i++) await addDelivery(endpointId);
    await finish(await claimed(), timeout());
    const only = await claimed();
    expect(await claim()).toBeNull();
    await finish(only, success());
    expect(await claim()).not.toBeNull();
    expect(await claim()).not.toBeNull();
  });

  it("never gives one delivery to two claims at once", async () => {
    const endpoints = [await addEndpoint(), await addEndpoint()];
    for (let i = 0; i < 4; i++) await addDelivery(endpoints[i % 2]);
    const results = await Promise.all(Array.from({ length: 8 }, () => claim()));
    const ids = results.filter((result) => result !== null).map((result) => result.id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
  });

  it("never passes the limit with claims at once", async () => {
    const endpointId = await addEndpoint();
    for (let i = 0; i < 12; i++) await addDelivery(endpointId);
    const results = await Promise.all(Array.from({ length: 12 }, () => claim()));
    expect(results.filter((result) => result !== null)).toHaveLength(5);
  });

  it("counts again after waiting for the endpoint, and turns to another", async () => {
    const contested = await addEndpoint();
    for (let i = 0; i < 6; i++) await addDelivery(contested, { dueIn: -HOUR });
    const other = await addEndpoint();
    await addDelivery(other);
    const result = await whileHolding(async (transaction) => {
      await sequelize.query(
        `SELECT 1 FROM webhook_endpoints WHERE id = :contested FOR NO KEY UPDATE`,
        { replacements: { contested }, transaction },
      );
      await sequelize.query(
        `UPDATE webhook_deliveries SET lease_until = now() + interval '60 seconds'
          WHERE id IN (SELECT id FROM webhook_deliveries WHERE endpoint_id = :contested LIMIT 5)`,
        { replacements: { contested }, transaction },
      );
    }, claim);
    expect(result?.endpointId).toBe(other);
  });

  it("starts the lease after waiting for the endpoint", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    let releasedAt = new Date(NaN);
    await whileHolding(
      (transaction) =>
        sequelize.query(
          `SELECT 1 FROM webhook_endpoints WHERE id = :endpointId FOR NO KEY UPDATE`,
          { replacements: { endpointId }, transaction },
        ),
      claim,
      async () => {
        [{ releasedAt }] = await rows(`SELECT clock_timestamp() AS "releasedAt"`);
      },
    );
    const { lease_until } = await delivery(id);
    expect(lease_until.getTime() - MINUTE).toBeGreaterThanOrEqual(releasedAt.getTime());
  });

  it("reads the endpoint again after waiting for it", async () => {
    const endpointId = await addEndpoint();
    await addDelivery(endpointId);
    const result = await whileHolding(
      (transaction) =>
        sequelize.query(`UPDATE webhook_endpoints SET status = 'paused' WHERE id = :endpointId`, {
          replacements: { endpointId },
          transaction,
        }),
      claim,
    );
    expect(result).toBeNull();
  });

  it("claims again once the lease has run out, and ignores the first holder's result", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    const first = await claimed();
    await expireLease(id);
    const second = await claimed();
    expect(second).toMatchObject({ id, attemptCount: 2 });
    expect(second.leaseToken).not.toBe(first.leaseToken);

    const before = [await delivery(id), await endpoint(endpointId)];
    expect(await finish(first, gone())).toEqual({
      saved: false,
      nextAttemptAt: null,
      turnedOff: null,
    });
    expect([await delivery(id), await endpoint(endpointId)]).toEqual(before);
    expect(await attempts(id)).toEqual([]);

    expect((await finish(second, success())).saved).toBe(true);
  });
});

describe("finish", () => {
  it("ends a delivery on success and clears the endpoint's failure", async () => {
    const endpointId = await addEndpoint({ lastError: "timeout", failingFor: HOUR });
    const id = await addDelivery(endpointId);
    const result = success();
    expect(await finish(await claimed(), result)).toEqual({
      saved: true,
      nextAttemptAt: null,
      turnedOff: null,
    });
    expect(await delivery(id)).toMatchObject({
      status: "succeeded",
      attempt_count: 1,
      next_attempt_at: null,
      lease_until: null,
      lease_token: null,
      finished_at: expect.any(Date),
    });
    expect(await endpoint(endpointId)).toMatchObject({
      status: "enabled",
      failing_since: null,
      last_error_reason: null,
      last_attempt_at: result.startedAt,
    });
    expect(await attempts(id)).toEqual([
      expect.objectContaining({
        organization_id: orgA,
        started_at: result.startedAt,
        duration_ms: 12,
        status_code: 204,
        error_reason: null,
        manual: false,
      }),
    ]);
  });

  it("saves the result of a holder whose lease ran out but was not taken", async () => {
    const id = await addDelivery(await addEndpoint());
    const holder = await claimed();
    await expireLease(id);
    expect((await finish(holder, success())).saved).toBe(true);
    expect((await delivery(id)).status).toBe("succeeded");
  });

  it("refuses a second result for the same claim", async () => {
    const id = await addDelivery(await addEndpoint());
    const holder = await claimed();
    await finish(holder, success());
    expect((await finish(holder, failure())).saved).toBe(false);
    expect((await delivery(id)).status).toBe("succeeded");
    expect(await attempts(id)).toHaveLength(1);
  });

  it("reports nothing saved when the endpoint was deleted meanwhile", async () => {
    const endpointId = await addEndpoint();
    await addDelivery(endpointId);
    const holder = await claimed();
    await sequelize.query(`DELETE FROM webhook_endpoints WHERE id = :endpointId`, {
      replacements: { endpointId },
    });
    expect((await finish(holder, success())).saved).toBe(false);
  });

  it("plans the next attempt after a failure and starts the failure clock", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId, { attempts: 1 });
    const outcome = await finish(await claimed(), timeout());
    expect(outcome).toMatchObject({ saved: true, turnedOff: null });
    expect(fromNow(outcome.nextAttemptAt)).toBeGreaterThan(4 * MINUTE);
    expect(fromNow(outcome.nextAttemptAt)).toBeLessThan(6 * MINUTE);
    const row = await delivery(id);
    expect(row).toMatchObject({
      status: "pending",
      attempt_count: 2,
      lease_until: null,
      lease_token: null,
      finished_at: null,
    });
    expect(row.next_attempt_at).toEqual(outcome.nextAttemptAt);
    const failing = await endpoint(endpointId);
    expect(failing).toMatchObject({ status: "enabled", last_error_reason: "timeout" });
    expectAbout(fromNow(failing.failing_since), 0);
    expect(await attempts(id)).toEqual([
      expect.objectContaining({ status_code: null, error_reason: "timeout", manual: false }),
    ]);
    expect(await claim()).toBeNull();
  });

  it("keeps the start of a failure that goes on", async () => {
    const endpointId = await addEndpoint({ failingFor: DAY });
    const { failing_since } = await endpoint(endpointId);
    await addDelivery(endpointId);
    await finish(await claimed(), failure());
    expect((await endpoint(endpointId)).failing_since).toEqual(failing_since);
  });

  it("records a secret that could not be read", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    await finish(await claimed(), failure({ statusCode: null, errorReason: "secret_unreadable" }));
    expect((await endpoint(endpointId)).last_error_reason).toBe("secret_unreadable");
    expect((await attempts(id))[0].error_reason).toBe("secret_unreadable");
  });

  it.each([
    [429, 3 * HOUR, 3 * HOUR],
    [503, 3 * HOUR, 3 * HOUR],
    [503, 48 * HOUR, 24 * HOUR],
    [503, 0, 5 * SECOND],
    [500, 3 * HOUR, 5 * SECOND],
    [302, 3 * HOUR, 5 * SECOND],
  ])("a %i with Retry-After %i ms waits about %i ms", async (statusCode, retryAfterMs, wait) => {
    await addDelivery(await addEndpoint());
    const outcome = await finish(await claimed(), failure({ statusCode, retryAfterMs }));
    expectAbout(fromNow(outcome.nextAttemptAt), wait);
  });

  it("ends a delivery as failed after its last attempt, and leaves the endpoint on", async () => {
    const endpointId = await addEndpoint({ failingFor: 5 * DAY - HOUR });
    const waiting = await addDelivery(endpointId, { dueIn: HOUR });
    const id = await addDelivery(endpointId, { attempts: 9 });
    expect(await finish(await claimed(), failure())).toEqual({
      saved: true,
      nextAttemptAt: null,
      turnedOff: null,
    });
    expect(await delivery(id)).toMatchObject({
      status: "failed",
      next_attempt_at: null,
      lease_token: null,
      finished_at: expect.any(Date),
    });
    expect((await endpoint(endpointId)).status).toBe("enabled");
    expect((await delivery(waiting)).status).toBe("pending");
  });

  it("keeps an endpoint on whose only failure was 30 days ago", async () => {
    const endpointId = await addEndpoint({ failingFor: 30 * DAY });
    const id = await addDelivery(endpointId);
    expect((await finish(await claimed(), failure())).turnedOff).toBeNull();
    expect((await endpoint(endpointId)).status).toBe("enabled");
    expect((await delivery(id)).status).toBe("pending");
  });

  describe("marks an attempt as manual", () => {
    const manualFlags = async (id: number) => (await attempts(id)).map((row) => row.manual);

    it("for a webhook.test", async () => {
      const id = await addDelivery(await addEndpoint(), { type: "webhook.test" });
      await finish(await claimed(), success());
      expect(await manualFlags(id)).toEqual([true]);
    });

    /** What a resend does. */
    const resend = (id: number) =>
      sequelize.query(
        `UPDATE webhook_deliveries SET status = 'pending', attempt_count = 0, resent = true,
                next_attempt_at = now(), finished_at = NULL WHERE id = :id`,
        { replacements: { id } },
      );

    it("for the first attempt after a resend, not for its retries", async () => {
      const id = await addDelivery(await addEndpoint(), { max: 2 });
      await finish(await claimed(), failure());
      await makeDue(id);
      await finish(await claimed(), failure());
      await resend(id);
      await finish(await claimed(), failure());
      await makeDue(id);
      await finish(await claimed(), success());
      expect(await manualFlags(id)).toEqual([false, false, true, false]);
    });

    it("for the resend of a delivery that was cancelled before any attempt", async () => {
      const id = await addDelivery(await addEndpoint(), { status: "cancelled", dueIn: null });
      await resend(id);
      await finish(await claimed(), failure());
      await makeDue(id);
      await finish(await claimed(), success());
      expect(await manualFlags(id)).toEqual([true, false]);
    });

    it("for the next attempt when the worker stopped during a resend", async () => {
      const id = await addDelivery(await addEndpoint(), { status: "failed", dueIn: null });
      await resend(id);
      await claimed();
      await expireLease(id);
      const second = await claimed();
      expect(second.attemptCount).toBe(2);
      await finish(second, failure());
      await makeDue(id);
      await finish(await claimed(), success());
      expect(await manualFlags(id)).toEqual([true, false]);
    });
  });

  // A second update in the transaction makes PostgreSQL check the foreign key to
  // the event again, which can deadlock with pruning.
  it.each([
    ["success", success(), "enabled"],
    ["planned retry", failure(), "enabled"],
    ["cancelled delivery", failure(), "disabled"],
  ])("updates the delivery once and clears the resend mark: %s", async (_name, result, status) => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    await sequelize.query(`UPDATE webhook_deliveries SET resent = true WHERE id = :id`, {
      replacements: { id },
    });
    const claim = await claimed();
    await setStatus(endpointId, status);

    const query = jest.spyOn(sequelize, "query");
    let updates: string[];
    try {
      expect((await finish(claim, result)).saved).toBe(true);
      updates = query.mock.calls
        .map(([sql]) => String(sql))
        .filter((sql) => sql.includes("UPDATE webhook_deliveries"));
    } finally {
      query.mockRestore();
    }
    expect(updates).toHaveLength(1);
    expect((await delivery(id)).resent).toBe(false);
  });

  it("leaves the resend mark when the result is refused", async () => {
    const id = await addDelivery(await addEndpoint());
    await sequelize.query(`UPDATE webhook_deliveries SET resent = true WHERE id = :id`, {
      replacements: { id },
    });
    const stale = { ...(await claimed()), leaseToken: randomUUID() };
    expect((await finish(stale, failure())).saved).toBe(false);
    expect((await delivery(id)).resent).toBe(true);
  });

  it.each([
    ["success", success(), "succeeded"],
    ["failure", timeout(), "failed"],
    ["410", gone(), "failed"],
  ])("changes nothing on the endpoint for a webhook.test: %s", async (_name, result, status) => {
    const endpointId = await addEndpoint({ lastError: "http_status", failingFor: 6 * DAY });
    const waiting = await addDelivery(endpointId, { dueIn: HOUR });
    const id = await addDelivery(endpointId, { type: "webhook.test" });
    const before = await endpoint(endpointId);
    expect(await finish(await claimed(), result)).toEqual({
      saved: true,
      nextAttemptAt: null,
      turnedOff: null,
    });
    expect(await endpoint(endpointId)).toEqual(before);
    expect((await delivery(id)).status).toBe(status);
    expect((await delivery(waiting)).status).toBe("pending");
  });
});

describe("turning an endpoint off", () => {
  it.each([
    ["410 at the first attempt", 0, null, gone(), "gone"],
    ["the last attempt after 5 days of failures", 9, 5 * DAY, failure(), "failing"],
    ["a 410 on the last attempt after 5 days", 9, 5 * DAY, gone(), "gone"],
  ])("happens on %s", async (_name, attemptsBefore, failingFor, result, reason) => {
    const endpointId = await addEndpoint({ failingFor });
    const id = await addDelivery(endpointId, { attempts: attemptsBefore, dueIn: -HOUR });
    const waiting = await addDelivery(endpointId, { dueIn: HOUR });
    const crashed = await addDelivery(endpointId, { leaseFor: -SECOND, dueIn: -SECOND });
    const inFlight = await addDelivery(endpointId, { leaseFor: MINUTE });
    const test = await addDelivery(endpointId, { type: "webhook.test", dueIn: HOUR });
    const done = await addDelivery(endpointId, { status: "succeeded" });
    const elsewhere = await addDelivery(await addEndpoint(), { dueIn: HOUR });

    const holder = await claimed();
    // The endpoint of its own with nothing due yet is not in the way.
    expect(holder.id).toBe(id);
    expect(await finish(holder, result)).toEqual({
      saved: true,
      nextAttemptAt: null,
      turnedOff: reason,
    });
    expect(await endpoint(endpointId)).toMatchObject({
      status: "disabled",
      disabled_reason: reason,
    });
    expect(await delivery(id)).toMatchObject({ status: "failed", next_attempt_at: null });
    for (const cancelled of [waiting, crashed]) {
      expect(await delivery(cancelled)).toMatchObject({
        status: "cancelled",
        next_attempt_at: null,
        lease_until: null,
        lease_token: null,
        finished_at: expect.any(Date),
      });
    }
    for (const kept of [inFlight, test, elsewhere]) {
      expect((await delivery(kept)).status).toBe("pending");
    }
    expect((await delivery(done)).status).toBe("succeeded");
  });

  it("also happens while the endpoint is paused", async () => {
    const endpointId = await addEndpoint();
    await addDelivery(endpointId);
    const holder = await claimed();
    await setStatus(endpointId, "paused");
    expect((await finish(holder, gone())).turnedOff).toBe("gone");
  });

  it("is reported by one of two results at once", async () => {
    const endpointId = await addEndpoint({ failingFor: 6 * DAY });
    const ids = [
      await addDelivery(endpointId, { attempts: 9 }),
      await addDelivery(endpointId, { attempts: 9 }),
    ];
    const holders = [await claimed(), await claimed()];
    // Expired leases, so that each result also tries to cancel the other.
    for (const id of ids) await expireLease(id);
    const outcomes = await Promise.all(holders.map((holder) => finish(holder, failure())));
    expect(outcomes.filter((outcome) => outcome.turnedOff === "failing")).toHaveLength(1);
    expect((await Promise.all(ids.map(delivery))).map((row) => row.status).sort()).toEqual([
      "cancelled",
      "failed",
    ]);
  });

  it("saves a result that arrives afterwards, without a retry or a second report", async () => {
    const endpointId = await addEndpoint();
    const [failing, exhausted, answering] = [
      await addDelivery(endpointId, { dueIn: -3 * HOUR }),
      await addDelivery(endpointId, { dueIn: -2 * HOUR, attempts: 9 }),
      await addDelivery(endpointId, { dueIn: -HOUR }),
    ];
    const holders = [await claimed(), await claimed(), await claimed()];
    await sequelize.query(
      `UPDATE webhook_endpoints SET status = 'disabled', disabled_reason = 'failing',
              failing_since = now() - interval '6 days' WHERE id = :endpointId`,
      { replacements: { endpointId } },
    );
    const cancelled = { saved: true, nextAttemptAt: null, turnedOff: null };
    expect(await finish(holders[0], gone())).toEqual(cancelled);
    expect(await finish(holders[1], failure())).toEqual(cancelled);
    expect(await finish(holders[2], success())).toEqual(cancelled);
    expect((await delivery(failing)).status).toBe("cancelled");
    expect((await delivery(exhausted)).status).toBe("cancelled");
    expect((await delivery(answering)).status).toBe("succeeded");
    expect(await attempts(failing)).toHaveLength(1);
    expect(await endpoint(endpointId)).toMatchObject({
      status: "disabled",
      disabled_reason: "failing",
    });
  });

  it("does not happen for a pause: the planned retry waits for the endpoint", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    const holder = await claimed();
    await setStatus(endpointId, "paused");
    expect((await finish(holder, failure())).nextAttemptAt).toBeInstanceOf(Date);
    await makeDue(id);
    expect(await claim()).toBeNull();
    await setStatus(endpointId, "enabled");
    expect((await claimed()).id).toBe(id);
  });
});

describe("failing exhausted deliveries", () => {
  it("ends those whose lease ran out on the last attempt, without an attempt row", async () => {
    const endpointId = await addEndpoint({ failingFor: 4 * DAY });
    const crashed = await addDelivery(endpointId, { attempts: 10, leaseFor: -SECOND });
    const inFlight = await addDelivery(endpointId, { attempts: 10, leaseFor: MINUTE });
    const attemptsLeft = await addDelivery(endpointId, { attempts: 9, leaseFor: -SECOND });
    expect(await failExhausted()).toEqual([]);
    expect(await delivery(crashed)).toMatchObject({
      status: "failed",
      next_attempt_at: null,
      lease_until: null,
      lease_token: null,
      finished_at: expect.any(Date),
    });
    expect(await attempts(crashed)).toEqual([]);
    expect((await delivery(inFlight)).status).toBe("pending");
    expect((await delivery(attemptsLeft)).status).toBe("pending");
    expect((await endpoint(endpointId)).status).toBe("enabled");
  });

  it("turns off endpoints that failed for 5 days, and reports each once", async () => {
    const failing = [
      await addEndpoint({ failingFor: 5 * DAY }),
      await addEndpoint({ failingFor: 9 * DAY }),
    ];
    for (const endpointId of failing) {
      await addDelivery(endpointId, { attempts: 10, leaseFor: -SECOND });
      await addDelivery(endpointId, { attempts: 10, leaseFor: -SECOND });
    }
    const waiting = await addDelivery(failing[0], { dueIn: HOUR });
    const reports = (await Promise.all([failExhausted(), failExhausted()])).flat();
    expect(reports.sort((a, b) => a.endpointId - b.endpointId)).toEqual(
      failing.map((endpointId) => ({ endpointId, reason: "failing" })),
    );
    expect((await delivery(waiting)).status).toBe("cancelled");
    expect(await failExhausted()).toEqual([]);
  });

  it("still reports the others when one endpoint cannot be handled", async () => {
    const endpoints: number[] = [];
    for (let i = 0; i < 3; i++) {
      const endpointId = await addEndpoint({ failingFor: 9 * DAY });
      await addDelivery(endpointId, { attempts: 10, leaseFor: -SECOND });
      endpoints.push(endpointId);
    }
    const [first, broken, last] = endpoints;
    const logged = jest.spyOn(logger, "error").mockImplementation(() => logger);
    const original = sequelize.query;
    (sequelize as any).query = async (sql: string, options: any) => {
      if (options?.replacements?.endpointId === broken) throw new Error("connection lost");
      return (original as any).call(sequelize, sql, options);
    };
    try {
      const reports = await failExhausted();
      expect(reports.map(({ endpointId }) => endpointId).sort((a, b) => a - b)).toEqual([
        first,
        last,
      ]);
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0][0]).toContain(`endpoint ${broken}`);
    } finally {
      (sequelize as any).query = original;
      logged.mockRestore();
    }
    expect((await endpoint(broken)).status).toBe("enabled");
    expect(await failExhausted()).toEqual([{ endpointId: broken, reason: "failing" }]);
  });

  it("does not turn off for a webhook.test, nor an endpoint that is already off", async () => {
    const tested = await addEndpoint({ failingFor: 9 * DAY });
    const test = await addDelivery(tested, {
      type: "webhook.test",
      attempts: 1,
      leaseFor: -SECOND,
    });
    const off = await addEndpoint({ failingFor: 9 * DAY, status: "disabled" });
    const last = await addDelivery(off, { attempts: 10, leaseFor: -SECOND });
    expect(await failExhausted()).toEqual([]);
    expect((await delivery(test)).status).toBe("failed");
    expect((await delivery(last)).status).toBe("failed");
    expect((await endpoint(tested)).status).toBe("enabled");
  });

  it("leaves other organizations alone", async () => {
    const other = await addEndpoint({ org: orgB, failingFor: 9 * DAY });
    const id = await addDelivery(other, { org: orgB, attempts: 10, leaseFor: -SECOND });
    expect(await failExhausted(orgA)).toEqual([]);
    expect((await delivery(id)).status).toBe("pending");
  });
});

describe("whether there is work, and when", () => {
  it("is nothing without events and deliveries", async () => {
    expect(await hasWork()).toBe(false);
    expect(await nextAt()).toBeNull();
  });

  it("is an event that is not fanned out, but not a webhook.test", async () => {
    await addEvent({ type: "webhook.test" });
    expect(await hasWork()).toBe(false);
    await addEvent();
    expect(await hasWork()).toBe(true);
    expect(await hasWork(orgB)).toBe(false);
  });

  it("is a due delivery", async () => {
    await addDelivery(await addEndpoint());
    expect(await hasWork()).toBe(true);
    expect(await hasWork(orgB)).toBe(false);
    expectAbout(fromNow(await nextAt()), 0);
    expect(await nextAt(orgB)).toBeNull();
  });

  it("is, later, the earliest planned attempt", async () => {
    const endpointId = await addEndpoint();
    await addDelivery(endpointId, { dueIn: 3 * HOUR });
    await addDelivery(endpointId, { dueIn: 2 * HOUR });
    expect(await hasWork()).toBe(false);
    expectAbout(fromNow(await nextAt()), 2 * HOUR);
  });

  it.each(["paused", "disabled"])(
    "is not a delivery that waits for a %s endpoint, unless a webhook.test",
    async (status) => {
      const endpointId = await addEndpoint({ status });
      await addDelivery(endpointId);
      await addDelivery(endpointId, { dueIn: HOUR });
      expect(await hasWork()).toBe(false);
      expect(await nextAt()).toBeNull();
      await addDelivery(endpointId, { type: "webhook.test" });
      expect(await hasWork()).toBe(true);
      expectAbout(fromNow(await nextAt()), 0);
    },
  );

  it("is a crashed delivery, also on its last attempt, but not a leased one", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId, { attempts: 10, leaseFor: MINUTE });
    expect(await hasWork()).toBe(false);
    await expireLease(id);
    expect(await hasWork()).toBe(true);
    expect(await nextAt()).toBeNull();
    await failExhausted();
    expect(await hasWork()).toBe(false);
  });

  // Otherwise the caller would come back at once, again and again.
  it("names no time for due deliveries that wait for a free place", async () => {
    const endpointId = await addEndpoint({ lastError: "timeout" });
    await addDelivery(endpointId, { leaseFor: MINUTE });
    await addDelivery(endpointId);
    expect(await claim()).toBeNull();
    expect(await nextAt()).toBeNull();
    await addDelivery(endpointId, { dueIn: HOUR });
    expectAbout(fromNow(await nextAt()), HOUR);
  });
});

describe("pruning", () => {
  it("deletes old events with their deliveries and attempts, in batches", async () => {
    const endpointId = await addEndpoint();
    const id = await addDelivery(endpointId);
    await finish(await claimed(), success());
    const recent = await addDelivery(endpointId);
    await sequelize.query(
      `UPDATE webhook_events SET occurred_at = now() - interval '31 days'
        WHERE id = (SELECT event_id FROM webhook_deliveries WHERE id = :id)`,
      { replacements: { id } },
    );
    await addEvent({ occurredIn: -32 * DAY });
    await addEvent({ occurredIn: -33 * DAY });
    const other = await addEvent({ org: orgB, occurredIn: -90 * DAY });

    const before = new Date(Date.now() - 30 * DAY);
    const prune = () => inOrg(orgA, () => pruneWebhookEvents(orgA, before, 2));
    expect([await prune(), await prune(), await prune()]).toEqual([2, 1, 0]);
    expect(await delivery(id)).toBeUndefined();
    expect(await attempts(id)).toEqual([]);
    expect(await delivery(recent)).toBeDefined();
    expect(await rows(`SELECT id FROM webhook_events WHERE id = :other`, { other })).toHaveLength(
      1,
    );
  });

  it("keeps an event while one of its deliveries is being sent, and deletes it afterwards", async () => {
    const endpointId = await addEndpoint();
    const age = (id: number, days: number) =>
      sequelize.query(
        `UPDATE webhook_events SET occurred_at = now() - make_interval(days => :days)
          WHERE id = (SELECT event_id FROM webhook_deliveries WHERE id = :id)`,
        { replacements: { id, days } },
      );
    const sending = await addDelivery(endpointId, { leaseFor: MINUTE });
    const crashed = await addDelivery(endpointId, { leaseFor: -SECOND });
    const due = await addDelivery(endpointId);
    const waiting = await addDelivery(endpointId, { dueIn: HOUR });
    await age(sending, 40);
    for (const id of [crashed, due, waiting]) await age(id, 31);

    // The event that is kept is the oldest, and does not take a place in the batch.
    const before = new Date(Date.now() - 30 * DAY);
    const prune = () => inOrg(orgA, () => pruneWebhookEvents(orgA, before, 3));
    expect([await prune(), await prune()]).toEqual([3, 0]);
    for (const id of [crashed, due, waiting]) expect(await delivery(id)).toBeUndefined();
    expect(await delivery(sending)).toBeDefined();

    await sequelize.query(
      `UPDATE webhook_deliveries SET lease_until = now() - interval '1 second' WHERE id = :id`,
      { replacements: { id: sending } },
    );
    expect(await prune()).toBe(1);
    expect(await delivery(sending)).toBeUndefined();
  });
});

it("runs every statement on a transaction bound to the organization", async () => {
  const endpointId = await addEndpoint({ failingFor: 9 * DAY });
  await addDelivery(endpointId, { attempts: 10, leaseFor: -SECOND });
  await addDelivery(await addEndpoint());
  await addEvent();
  const original = sequelize.query;
  const contexts: Array<{ role: string; org: string | null }> = [];
  (sequelize as any).query = async (sql: string, options: any) => {
    if (sql.includes("webhook_")) {
      const [context] = (await original.call(
        sequelize,
        `SELECT current_user AS role, current_setting('app.current_org', true) AS org`,
        { type: QueryTypes.SELECT, transaction: options.transaction },
      )) as any;
      contexts.push(context);
    }
    return (original as any).call(sequelize, sql, options);
  };
  try {
    await fanOut();
    await failExhausted();
    await finish(await claimed(), gone());
    await hasWork();
    await nextAt();
    await inOrg(orgA, () => pruneWebhookEvents(orgA, new Date(), 10));
  } finally {
    (sequelize as any).query = original;
  }
  expect(contexts.length).toBeGreaterThan(10);
  expect(new Set(contexts.map((context) => context.org))).toEqual(new Set([String(orgA)]));
  if (isRlsEnforcementEnabled()) {
    expect(new Set(contexts.map((context) => context.role))).toEqual(new Set(["verifywise_app"]));
  }
});

describe("the migration", () => {
  const queryInterface = () => sequelize.getQueryInterface();

  afterEach(() => migration.up(queryInterface()));

  const hasMarker = async () =>
    (
      await rows(
        `SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'verifywise' AND table_name = 'webhook_deliveries'
            AND column_name = 'resent' AND is_nullable = 'NO' AND column_default = 'false'`,
      )
    ).length === 1;

  it("can run twice, and down removes the marker, the reason and what used it", async () => {
    await migration.up(queryInterface());
    const endpointId = await addEndpoint({ lastError: "secret_unreadable" });
    const id = await addDelivery(endpointId);
    await sequelize.query(
      `INSERT INTO webhook_attempts (organization_id, delivery_id, started_at, error_reason)
       VALUES (:orgA, :id, now(), 'secret_unreadable')`,
      { replacements: { orgA, id } },
    );
    await expect(addEndpoint({ lastError: "unknown" })).rejects.toThrow(/last_error_reason_check/);

    expect(await hasMarker()).toBe(true);

    await migration.down(queryInterface());
    expect(await hasMarker()).toBe(false);
    expect((await endpoint(endpointId)).last_error_reason).toBeNull();
    expect((await attempts(id))[0].error_reason).toBeNull();
    await expect(addEndpoint({ lastError: "secret_unreadable" })).rejects.toThrow(
      /last_error_reason_check/,
    );
    await addEndpoint({ lastError: "dns" });
  });
});
