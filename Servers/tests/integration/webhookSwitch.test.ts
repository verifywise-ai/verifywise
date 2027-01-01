jest.setTimeout(60000);

/**
 * Webhooks on and off for a whole organization, over /api/v1/webhook-settings:
 * off by default, what is refused meanwhile, what happens to what waits, and the
 * races with storing an event, handing it out, claiming, testing and resending.
 */

// The real ledger. Loaded before ./setup, which replaces it for the modules that come after.
jest.mock("../../utils/auditLedger.utils", () =>
  jest.requireActual("../../utils/auditLedger.utils"),
);
jest.mock("../../services/webhooks/queue", () => ({ nudgeWebhookDelivery: jest.fn() }));

import { QueryTypes, type Transaction } from "sequelize";
import type { Agent } from "supertest";
import { sequelize } from "../../database/db";
import { captureWebhookEvents } from "../../services/webhooks/captureWebhookEvents";
import type { SendResult } from "../../services/webhooks/sendWebhook";
import { newWebhookSecret } from "../../services/webhooks/signWebhook";
import { newWebhookEventId } from "../../services/webhooks/webhookEvents";
import { asyncLocalStorage } from "../../utils/context/context";
import { encrypt } from "../../utils/encryption.utils";
import * as rlsScope from "../../utils/rlsScope.utils";
import {
  cancelDeliveriesWhileOff,
  claimWebhookDelivery,
  type ClaimedDelivery,
  fanOutWebhookEvents,
  finishWebhookDelivery,
  hasWebhookWork,
  nextWebhookAttemptAt,
} from "../../utils/webhookDelivery.utils";
import { cleanupDatabase, createTestOrganization, createTestUser, whileHolding } from "./helpers";
import { createTestApp, testRequest } from "./setup";

const SETTINGS = "/api/v1/webhook-settings";
const BASE = "/api/v1/webhook-endpoints";
const LEGACY = "/api/feature-settings";
const migration = require("../../database/migrations/20270101180000-webhooks-switch");

let org: number;
let otherOrg: number;
let adminId: number;
let admin: Agent;
let users = 0;

const signedIn = async (organizationId: number, role: string, roleId: number) => {
  const email = `switch-${Date.now()}-${users++}@test.com`;
  const id = await createTestUser(organizationId, roleId, email, "Password123!");
  const app = await createTestApp({
    bypassAuth: true,
    mockUser: { userId: id, organizationId, role },
  });
  return { id, agent: testRequest(app) as Agent };
};

beforeEach(async () => {
  org = await createTestOrganization("Organization A");
  otherOrg = await createTestOrganization("Organization B");
  ({ id: adminId, agent: admin } = await signedIn(org, "Admin", 1));
});
afterEach(async () => {
  await cleanupDatabase();
});
afterAll(async () => {
  await sequelize.close();
});

const rows = <T extends object = any>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });
const inOrg = <T>(work: () => Promise<T>, organizationId = org): Promise<T> =>
  asyncLocalStorage.run({ organizationId } as any, work);

const turn = async (enabled: boolean, by = admin): Promise<void> => {
  const answer = await by.patch(SETTINGS).send({ enabled });
  expect([answer.status, answer.body.data]).toEqual([200, { enabled }]);
};
/** Supertest sends when it is awaited, which is too late for a race. */
const started = (request: PromiseLike<any>): Promise<any> => Promise.resolve(request);
const expectOff = (answer: any) =>
  expect([answer.status, answer.body.data.code]).toEqual([409, "webhooks_off"]);

const addEndpoint = async (status = "enabled", organizationId = org): Promise<number> => {
  const [{ id }] = await rows(
    `INSERT INTO webhook_endpoints
       (organization_id, name, url, event_types, status, disabled_reason, secret, created_at)
     VALUES (:organizationId, 'Receiver', 'https://example.com/hook', ARRAY['task.created'], :status,
             CASE WHEN :status = 'disabled' THEN 'failing' END, :secret, now() - interval '9 days')
     RETURNING id`,
    { organizationId, status, secret: encrypt(newWebhookSecret()) },
  );
  return id;
};

const addEvent = async (type: string, fannedOut: boolean, organizationId: number) => {
  const id = newWebhookEventId();
  await rows(
    `INSERT INTO webhook_events
       (id, organization_id, event_type, record_type, record_id, source_tx, actor_type, body,
        occurred_at, fanned_out_at)
     VALUES (:id, :organizationId, :type, 'task', 1, :id, 'system',
             CASE WHEN :fannedOut THEN 'body' END, now(), CASE WHEN :fannedOut THEN now() END)
     RETURNING id`,
    { id, organizationId, type, fannedOut },
  );
  return id;
};

/** A delivery of an event of its own. Times are in seconds. */
const addDelivery = async (
  endpointId: number,
  {
    type = "task.created",
    status = "pending",
    leaseFor = null,
    dueIn = -1,
    organizationId = org,
  }: {
    type?: string;
    status?: string;
    leaseFor?: number | null;
    dueIn?: number;
    organizationId?: number;
  } = {},
): Promise<number> => {
  const eventId = await addEvent(type, true, organizationId);
  const [{ id }] = await rows(
    `INSERT INTO webhook_deliveries
       (organization_id, event_id, endpoint_id, status, attempt_count, max_attempts,
        next_attempt_at, lease_until, lease_token)
     VALUES (:organizationId, :eventId, :endpointId, :status, 1, :max,
             CASE WHEN :status = 'pending' THEN now() + :dueIn * interval '1 second' END,
             now() + CAST(:leaseFor AS int) * interval '1 second',
             CASE WHEN CAST(:leaseFor AS int) IS NOT NULL THEN gen_random_uuid() END)
     RETURNING id`,
    { organizationId, eventId, endpointId, status, leaseFor, dueIn, max: 10 },
  );
  return id;
};
const statusOf = async (id: number): Promise<string> =>
  (await rows(`SELECT status FROM webhook_deliveries WHERE id = :id`, { id }))[0].status;
const endpointStatuses = async () =>
  (await rows(`SELECT status FROM webhook_endpoints ORDER BY id`)).map(({ status }) => status);

const claim = () => inOrg(() => claimWebhookDelivery(org));
const fanOut = () => inOrg(() => fanOutWebhookEvents(org));
const hasWork = () => inOrg(() => hasWebhookWork(org));
const nextAt = () => inOrg(() => nextWebhookAttemptAt(org));
const failed: SendResult = {
  ok: false,
  statusCode: 500,
  errorReason: "http_status",
  retryAfterMs: null,
  startedAt: new Date(),
  durationMs: 5,
};
const finish = (claimed: ClaimedDelivery, result: SendResult) =>
  inOrg(() => finishWebhookDelivery(org, claimed, result));

/** As a save of a task does, in the transaction of that save. */
const capture = (transaction: Transaction, organizationId = org, recordId = 7) =>
  captureWebhookEvents(
    {
      entityType: "task",
      action: "created",
      changes: [{ recordId }],
      actor: { userId: null, system: true },
      organizationId,
    },
    transaction,
  );
const save = (organizationId = org, recordId = 7) =>
  inOrg(
    () =>
      rlsScope.withOrganizationScope(organizationId, (transaction) =>
        capture(transaction, organizationId, recordId),
      ),
    organizationId,
  );
const storedEvents = () => rows(`SELECT * FROM webhook_events ORDER BY id`);
const deliveries = () => rows(`SELECT * FROM webhook_deliveries ORDER BY id`);

/** What turning webhooks off or on holds until it commits. */
const holdSwitch = (enabled: boolean) => (transaction: Transaction) =>
  sequelize.query(
    `UPDATE feature_settings
        SET webhooks_enabled = :enabled,
            webhooks_enabled_at = CASE WHEN :enabled THEN clock_timestamp() ELSE webhooks_enabled_at END
      WHERE organization_id = :org`,
    { replacements: { org, enabled }, transaction },
  );
const holdEndpoint = (id: number) => (transaction: Transaction) =>
  sequelize.query(`SELECT 1 FROM webhook_endpoints WHERE id = :id FOR NO KEY UPDATE`, {
    replacements: { id },
    transaction,
  });

describe("the switch", () => {
  it("is off for an organization without settings, and for one that has them", async () => {
    expect((await admin.get(SETTINGS)).body.data).toEqual({ enabled: false });
    expect(await rows(`SELECT id FROM feature_settings`)).toEqual([]);
    expect((await admin.patch(LEGACY).send({ lifecycle_enabled: false })).status).toBe(200);
    expect((await admin.get(SETTINGS)).body.data).toEqual({ enabled: false });
  });

  it("is off for organizations from before the migration, and the other settings stay", async () => {
    await admin.patch(LEGACY).send({ lifecycle_enabled: false });
    const before = (await admin.get(LEGACY)).body.data;
    await migration.down(sequelize.getQueryInterface());
    await migration.up(sequelize.getQueryInterface());
    await migration.up(sequelize.getQueryInterface());
    expect((await admin.get(SETTINGS)).body.data).toEqual({ enabled: false });
    expect((await admin.get(LEGACY)).body.data).toEqual(before);
  });

  it("is turned on and off for the own organization only", async () => {
    const { agent: otherAdmin } = await signedIn(otherOrg, "Admin", 1);
    await turn(true);
    expect((await admin.get(SETTINGS)).body.data).toEqual({ enabled: true });
    expect((await otherAdmin.get(SETTINGS)).body.data).toEqual({ enabled: false });
    await turn(true, otherAdmin);
    await turn(false);
    expect((await admin.get(SETTINGS)).body.data).toEqual({ enabled: false });
    expect((await otherAdmin.get(SETTINGS)).body.data).toEqual({ enabled: true });
  });

  it("is not part of the older feature settings, which do not change it either", async () => {
    const fields = [
      "audit_ledger_enabled",
      "id",
      "lifecycle_enabled",
      "organization_id",
      "skill_second_approver_required",
      "updated_at",
      "updated_by",
    ];
    await turn(true);
    const read = await admin.get(LEGACY);
    expect(Object.keys(read.body.data).sort()).toEqual(fields);
    const saved = await admin
      .patch(LEGACY)
      .send({ lifecycle_enabled: false, webhooks_enabled: false });
    expect(Object.keys(saved.body.data).sort()).toEqual(fields);
    expect((await admin.get(SETTINGS)).body.data).toEqual({ enabled: true });
  });

  it.each([{}, { enabled: "true" }, { enabled: null }, { enabled: 1 }, []])(
    "refuses %j",
    async (body) => {
      const answer = await admin.patch(SETTINGS).send(body);
      expect([answer.status, answer.body.data.code]).toEqual([400, "invalid_request"]);
      expect(await rows(`SELECT id FROM feature_settings`)).toEqual([]);
    },
  );

  it.each([
    ["Reviewer", 2],
    ["Editor", 3],
    ["Auditor", 4],
  ])("is closed to a %s", async (role, roleId) => {
    const { agent } = await signedIn(org, role, roleId);
    expect((await agent.get(SETTINGS)).status).toBe(403);
    expect((await agent.patch(SETTINGS).send({ enabled: true })).status).toBe(403);
    expect((await admin.get(SETTINGS)).body.data).toEqual({ enabled: false });
  });

  it("records each change once in the audit ledger", async () => {
    await turn(true);
    await turn(true);
    await turn(false);
    await turn(false);
    const entry = (text: string, from: string, to: string) => ({
      user_id: adminId,
      event_type: "Update",
      entity_type: "webhook_endpoint",
      entity_id: null,
      field_name: "webhooks_enabled",
      old_value: from,
      new_value: to,
      description: text,
    });
    expect(
      await rows(
        `SELECT user_id, event_type, entity_type, entity_id, field_name, old_value, new_value,
                description
           FROM audit_ledger WHERE organization_id = :org AND entity_type = 'webhook_endpoint'
          ORDER BY id`,
        { org },
      ),
    ).toEqual([
      entry("Webhooks turned on for the organization", "false", "true"),
      entry("Webhooks turned off for the organization", "true", "false"),
    ]);
  });
});

describe("while webhooks are off", () => {
  it("no event is stored, also with a webhook that is on", async () => {
    await addEndpoint();
    await save();
    expect(await storedEvents()).toEqual([]);
    await turn(true);
    await save(org, 8);
    await turn(false);
    await save(org, 9);
    expect((await storedEvents()).map(({ record_id }) => record_id)).toEqual([8]);
  });

  it("another organization that has them on gets none stored here, and keeps its own", async () => {
    await addEndpoint();
    await addEndpoint("enabled", otherOrg);
    await turn(true, (await signedIn(otherOrg, "Admin", 1)).agent);
    await save();
    await save(otherOrg);
    expect((await storedEvents()).map(({ organization_id }) => organization_id)).toEqual([
      otherOrg,
    ]);
  });

  it("nothing is claimed or planned, tests included", async () => {
    const id = await addEndpoint();
    await addDelivery(id);
    await addDelivery(id, { type: "webhook.test" });
    await addDelivery(id, { dueIn: 60 });
    expect(await claim()).toBeNull();
    expect(await nextAt()).toBeNull();
  });

  it("adding, testing, resending and turning a webhook on are refused, and change nothing", async () => {
    const on = await addEndpoint();
    const paused = await addEndpoint("paused");
    const disabled = await addEndpoint("disabled");
    const old = await addDelivery(on, { status: "failed" });
    const before = [await rows(`SELECT * FROM webhook_endpoints ORDER BY id`), await deliveries()];

    expectOff(
      await admin
        .post(BASE)
        .send({ name: "New", url: "https://example.com/new", event_types: ["task.created"] }),
    );
    expectOff(await admin.post(`${BASE}/${on}/test`));
    expectOff(await admin.post(`${BASE}/${on}/deliveries/${old}/resend`));
    expectOff(await admin.post(`${BASE}/${on}/deliveries/resend-failed`).send({ days: 7 }));
    expectOff(await admin.patch(`${BASE}/${paused}`).send({ status: "enabled", name: "Renamed" }));
    expectOff(await admin.patch(`${BASE}/${disabled}`).send({ status: "enabled" }));
    expect([await rows(`SELECT * FROM webhook_endpoints ORDER BY id`), await deliveries()]).toEqual(
      before,
    );
  });

  it("names what is wrong with the request itself first", async () => {
    const id = await addEndpoint();
    const code = async (request: PromiseLike<any>) => (await request).body.data.code;
    expect(await code(admin.post(BASE).send({ name: "New" }))).not.toBe("webhooks_off");
    expect(await code(admin.post(`${BASE}/999/test`))).toBe("not_found");
    expect(await code(admin.post(`${BASE}/${id}/deliveries/999/resend`))).toBe(
      "delivery_not_found",
    );
  });

  it("reading, pausing, editing, new secrets and deleting still work", async () => {
    const id = await addEndpoint();
    const old = await addDelivery(id, { status: "failed" });
    expect((await admin.get(BASE)).body.data).toHaveLength(1);
    expect((await admin.get(`${BASE}/${id}`)).status).toBe(200);
    expect((await admin.get(`${BASE}/${id}/deliveries`)).body.data.total).toBe(1);
    expect((await admin.get(`${BASE}/${id}/deliveries/${old}`)).status).toBe(200);
    // It is on already, so this turns nothing on.
    const edited = await admin.patch(`${BASE}/${id}`).send({ name: "Renamed", status: "enabled" });
    expect([edited.status, edited.body.data.name]).toEqual([200, "Renamed"]);
    expect((await admin.patch(`${BASE}/${id}`).send({ status: "paused" })).status).toBe(200);
    expect((await admin.post(`${BASE}/${id}/secret`)).status).toBe(200);
    expect((await admin.delete(`${BASE}/${id}/previous-secret`)).status).toBe(200);
    expect((await admin.delete(`${BASE}/${id}`)).status).toBe(200);
  });
});

describe("turning webhooks off", () => {
  beforeEach(() => turn(true));

  it("cancels what waits for every webhook, tests included, and leaves the rest", async () => {
    const other = await addDelivery(await addEndpoint("enabled", otherOrg), {
      organizationId: otherOrg,
    });
    const endpoints = [
      await addEndpoint(),
      await addEndpoint("paused"),
      await addEndpoint("disabled"),
    ];
    const [on, paused, disabled] = endpoints;
    const waiting = [
      await addDelivery(on),
      await addDelivery(on, { dueIn: 3600 }),
      await addDelivery(on, { leaseFor: -1 }),
      await addDelivery(paused),
      await addDelivery(disabled, { type: "webhook.test" }),
    ];
    const inFlight = await addDelivery(on, { leaseFor: 60 });
    const done = await addDelivery(on, { status: "succeeded" });

    await turn(false);
    expect(await Promise.all(waiting.map(statusOf))).toEqual(waiting.map(() => "cancelled"));
    expect(await Promise.all([inFlight, done, other].map(statusOf))).toEqual([
      "pending",
      "succeeded",
      "pending",
    ]);
    expect(await endpointStatuses()).toEqual(["enabled", "enabled", "paused", "disabled"]);
    const [cancelled] = await rows(
      `SELECT finished_at IS NOT NULL AS ended, next_attempt_at, lease_token
         FROM webhook_deliveries WHERE id = ${waiting[2]}`,
    );
    expect(cancelled).toEqual({ ended: true, next_attempt_at: null, lease_token: null });
  });

  it("first hands out what was stored before, so that it can be sent again later", async () => {
    const id = await addEndpoint();
    await save();
    await turn(false);
    expect(await deliveries()).toEqual([
      expect.objectContaining({ endpoint_id: id, status: "cancelled" }),
    ]);

    await turn(true);
    expect(await claim()).toBeNull();
    const answer = await admin.post(`${BASE}/${id}/deliveries/resend-failed`).send({ days: 7 });
    expect(answer.body.data).toEqual({ resent: 1 });
    expect(await claim()).toMatchObject({ endpointId: id });
  });

  it("goes through when the events can't be handed out", async () => {
    await addEndpoint();
    await save();
    const real = sequelize.query.bind(sequelize);
    const query = jest
      .spyOn(sequelize, "query")
      .mockImplementation(((sql: any, options: any) =>
        /INSERT INTO webhook_deliveries/.test(String(sql))
          ? real(String(sql).replace("webhook_deliveries", "no_such_table"), options)
          : real(sql, options)) as any);
    try {
      await turn(false);
    } finally {
      query.mockRestore();
    }
    // The worker then ends them, and nobody gets them.
    expect(await hasWork()).toBe(true);
    expect(await fanOut()).toEqual({ events: 1, deliveries: 0 });
    expect(await hasWork()).toBe(false);
    await turn(true);
    expect(await deliveries()).toEqual([]);
  });

  it("a request in flight saves its result and is not tried again", async () => {
    await addDelivery(await addEndpoint());
    const claimed = (await claim())!;
    await turn(false);
    expect(await finish(claimed, failed)).toEqual({
      saved: true,
      nextAttemptAt: null,
      turnedOff: null,
    });
    expect(await statusOf(claimed.id)).toBe("cancelled");
    expect(await rows(`SELECT status_code FROM webhook_attempts`)).toEqual([{ status_code: 500 }]);
  });

  it("a request in flight that succeeds counts as sent", async () => {
    await addDelivery(await addEndpoint());
    const claimed = (await claim())!;
    await turn(false);
    await finish(claimed, { ...failed, ok: true, statusCode: 200, errorReason: null });
    expect(await statusOf(claimed.id)).toBe("succeeded");
  });

  it("what a stopped worker leaves behind is cancelled by the next run", async () => {
    const left = await addDelivery(await addEndpoint(), { leaseFor: 60 });
    await turn(false);
    expect(await hasWork()).toBe(false);
    await rows(
      `UPDATE webhook_deliveries SET lease_until = now() - interval '1 second' RETURNING id`,
    );
    expect(await hasWork()).toBe(true);
    await inOrg(() => cancelDeliveriesWhileOff(org));
    expect(await statusOf(left)).toBe("cancelled");
    expect(await hasWork()).toBe(false);
  });

  it("that step leaves everything alone while webhooks are on", async () => {
    const waiting = await addDelivery(await addEndpoint(), { leaseFor: -1 });
    await inOrg(() => cancelDeliveriesWhileOff(org));
    expect(await statusOf(waiting)).toBe("pending");
  });
});

describe("turning webhooks on", () => {
  it("sends nothing old: neither what waits nor a request from before", async () => {
    await turn(true);
    const id = await addEndpoint();
    await addDelivery(id);
    const claimed = (await claim())!;
    await turn(false);
    const left = await addDelivery(id, { leaseFor: -1 });
    await turn(true);
    expect(await statusOf(left)).toBe("cancelled");
    expect(await finish(claimed, failed)).toMatchObject({ saved: false });
    expect(await statusOf(claimed.id)).toBe("cancelled");
    expect(await claim()).toBeNull();
  });

  it("does not hand out an event from before", async () => {
    await addEndpoint();
    await addEvent("task.created", false, org);
    await turn(true);
    expect(await fanOut()).toEqual({ events: 1, deliveries: 0 });
    await save();
    expect(await fanOut()).toEqual({ events: 1, deliveries: 1 });
  });

  it("a second time changes nothing", async () => {
    await turn(true);
    const waiting = await addDelivery(await addEndpoint());
    const before = await rows(`SELECT * FROM feature_settings`);
    await turn(true);
    expect(await statusOf(waiting)).toBe("pending");
    expect(await rows(`SELECT * FROM feature_settings`)).toEqual(before);
  });

  describe("for webhooks that were failing", () => {
    const startedFailing = (id: number) =>
      rows(
        `UPDATE webhook_endpoints
            SET failing_since = now() - interval '6 days', last_attempt_at = now() - interval '1 day',
                last_error_reason = 'timeout'
          WHERE id = :id RETURNING id`,
        { id },
      );
    const addFailing = async (status?: string, organizationId?: number) => {
      const id = await addEndpoint(status, organizationId);
      await startedFailing(id);
      return id;
    };
    const endpoint = async (id: number) =>
      (await rows(`SELECT * FROM webhook_endpoints WHERE id = :id`, { id }))[0];

    it("starts the 5 days again, and keeps the last result", async () => {
      const ids = [await addFailing(), await addFailing()];
      const before = await Promise.all(ids.map(endpoint));
      await turn(true);
      expect(await Promise.all(ids.map(endpoint))).toEqual(
        before.map((row) => ({ ...row, failing_since: null })),
      );
    });

    it("does not turn one off at the first delivery that fails for good", async () => {
      const id = await addFailing();
      await turn(true);
      const last = await addDelivery(id);
      await rows(`UPDATE webhook_deliveries SET attempt_count = 9 WHERE id = :last RETURNING id`, {
        last,
      });
      await finish((await claim())!, failed);
      expect(await statusOf(last)).toBe("failed");
      const after = await endpoint(id);
      expect(after.status).toBe("enabled");
      expect(Date.now() - after.failing_since.getTime()).toBeLessThan(60_000);
    });

    it("leaves those alone that were paused or turned off by themselves", async () => {
      const ids = [await addFailing("paused"), await addFailing("disabled")];
      const before = await Promise.all(ids.map(endpoint));
      await turn(true);
      expect(await Promise.all(ids.map(endpoint))).toEqual(before);
    });

    it("leaves the webhooks of another organization alone", async () => {
      const id = await addFailing("enabled", otherOrg);
      const before = await endpoint(id);
      await turn(true);
      expect(await endpoint(id)).toEqual(before);
    });

    it("only when that changes something, and not when they are turned off", async () => {
      await turn(true);
      const id = await addFailing();
      const before = await endpoint(id);
      await turn(true);
      await turn(false);
      expect(await endpoint(id)).toEqual(before);
    });
  });

  it("by two Admins at once happens once", async () => {
    const answers = await Promise.all([
      admin.patch(SETTINGS).send({ enabled: true }),
      admin.patch(SETTINGS).send({ enabled: true }),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect(await rows(`SELECT webhooks_enabled FROM feature_settings`)).toEqual([
      { webhooks_enabled: true },
    ]);
    expect(
      await rows(`SELECT id FROM audit_ledger WHERE field_name = 'webhooks_enabled'`),
    ).toHaveLength(1);
  });
});

describe("while webhooks are being turned off", () => {
  let id: number;
  beforeEach(async () => {
    await turn(true);
    id = await addEndpoint();
  });

  it("an event of a save that is still open is never sent, and the save does not hold it up", async () => {
    const open = await sequelize.transaction();
    try {
      await rlsScope.setOrganizationScope(open, org);
      await capture(open);
      await turn(false);
      await turn(true);
    } finally {
      await open.commit();
    }
    expect(await storedEvents()).toHaveLength(1);
    expect(await fanOut()).toEqual({ events: 1, deliveries: 0 });
  });

  it("events handed out at that moment get no delivery", async () => {
    await save();
    expect(await whileHolding(holdSwitch(false), fanOut)).toEqual({ events: 1, deliveries: 0 });
  });

  it("the switch waits for events that are being handed out, and cancels them", async () => {
    await whileHolding(
      async (transaction) => {
        await sequelize.query(
          `SELECT 1 FROM feature_settings WHERE organization_id = ${org} FOR SHARE`,
          { transaction },
        );
        const eventId = newWebhookEventId();
        await sequelize.query(
          `INSERT INTO webhook_events
             (id, organization_id, event_type, record_type, record_id, source_tx, actor_type, body,
              occurred_at, fanned_out_at)
           VALUES ('${eventId}', ${org}, 'task.created', 'task', 1, '1-1', 'system', 'body', now(), now());
           INSERT INTO webhook_deliveries (organization_id, event_id, endpoint_id, next_attempt_at)
           VALUES (${org}, '${eventId}', ${id}, now())`,
          { transaction },
        );
      },
      () => turn(false),
    );
    expect((await deliveries()).map(({ status }) => status)).toEqual(["cancelled"]);
  });

  it("a claim that waited for it finds nothing", async () => {
    const waiting = await addDelivery(id);
    const claimed = await whileHolding(async (transaction) => {
      await holdSwitch(false)(transaction);
      await holdEndpoint(id)(transaction);
    }, claim);
    expect(claimed).toBeNull();
    expect(
      (await rows(`SELECT attempt_count FROM webhook_deliveries WHERE id = ${waiting}`))[0],
    ).toEqual({ attempt_count: 1 });
  });

  it("it waits for a claim, whose request may finish", async () => {
    const waiting = await addDelivery(id);
    await whileHolding(
      async (transaction) => {
        await holdEndpoint(id)(transaction);
        await sequelize.query(
          `UPDATE webhook_deliveries SET lease_until = now() + interval '60 seconds',
                  lease_token = gen_random_uuid() WHERE id = ${waiting}`,
          { transaction },
        );
      },
      () => turn(false),
    );
    expect(await statusOf(waiting)).toBe("pending");
  });

  it("a result that waited for it plans no retry", async () => {
    await addDelivery(id);
    const claimed = (await claim())!;
    const outcome = await whileHolding(
      async (transaction) => {
        await holdSwitch(false)(transaction);
        await holdEndpoint(id)(transaction);
      },
      () => finish(claimed, failed),
    );
    expect(outcome).toMatchObject({ saved: true, nextAttemptAt: null });
    expect(await statusOf(claimed.id)).toBe("cancelled");
  });

  it.each([
    [
      "a new webhook",
      () =>
        admin
          .post(BASE)
          .send({ name: "New", url: "https://example.com/new", event_types: ["task.created"] }),
    ],
    ["a test", () => admin.post(`${BASE}/${id}/test`)],
    [
      "a resend",
      async () =>
        admin.post(
          `${BASE}/${id}/deliveries/${(await rows(`SELECT id FROM webhook_deliveries`))[0].id}/resend`,
        ),
    ],
    [
      "a resend of all",
      () => admin.post(`${BASE}/${id}/deliveries/resend-failed`).send({ days: 7 }),
    ],
    [
      "turning a paused webhook on",
      async () =>
        admin
          .patch(
            `${BASE}/${(await rows(`SELECT id FROM webhook_endpoints WHERE status = 'paused'`))[0].id}`,
          )
          .send({ status: "enabled" }),
    ],
  ])("%s that waited for it is refused", async (_name, request) => {
    await addEndpoint("paused");
    await addDelivery(id, { status: "failed" });
    expectOff(await whileHolding(holdSwitch(false), () => started(request())));
    expect((await deliveries()).map(({ status }) => status)).toEqual(["failed"]);
    expect(await endpointStatuses()).toEqual(["enabled", "paused"]);
  });

  it("a test and resends accepted just before are cancelled", async () => {
    await addDelivery(id, { status: "failed" });
    for (let round = 0; round < 3; round++) {
      await Promise.all([
        started(admin.post(`${BASE}/${id}/test`)),
        started(admin.post(`${BASE}/${id}/deliveries/resend-failed`).send({ days: 7 })),
        turn(false),
      ]);
      expect((await deliveries()).filter(({ status }) => status === "pending")).toEqual([]);
      await turn(true);
    }
  });

  it("is tried once more after a deadlock with the cleanup", async () => {
    const waiting = await addDelivery(id);
    const real = sequelize.query.bind(sequelize);
    let thrown = 0;
    const query = jest.spyOn(sequelize, "query").mockImplementation(((sql: any, options: any) =>
      thrown === 0 && /UPDATE webhook_deliveries d SET status = 'cancelled'/.test(String(sql))
        ? (thrown++,
          real(`DO $$ BEGIN RAISE EXCEPTION 'deadlock' USING ERRCODE = '40P01'; END $$`, {
            transaction: options.transaction,
          }))
        : real(sql, options)) as any);
    try {
      await turn(false);
    } finally {
      query.mockRestore();
    }
    expect(thrown).toBe(1);
    expect(await statusOf(waiting)).toBe("cancelled");
  });
});
