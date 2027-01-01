jest.setTimeout(60000);

/**
 * Managing webhook endpoints over /api/v1/webhook-endpoints, through the real
 * app: what is stored and returned, the rules of an edit, the limit, the audit
 * ledger and who may do it. Requests are really sent, to a receiver on this
 * machine. The queue is replaced: the tests start a delivery run themselves.
 */

// The real ledger, with a handle to make it fail. Loaded before ./setup, which
// replaces it for the modules that come after.
jest.mock("../../utils/auditLedger.utils", () => {
  const actual = jest.requireActual("../../utils/auditLedger.utils");
  return { ...actual, appendToAuditLedger: jest.fn(actual.appendToAuditLedger) };
});
jest.mock("../../utils/logger/fileLogger", () => {
  const actual = jest.requireActual("../../utils/logger/fileLogger");
  return { __esModule: true, ...actual, logStructured: jest.fn(actual.logStructured) };
});
jest.mock("../../services/webhooks/queue", () => ({ nudgeWebhookDelivery: jest.fn() }));

import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { QueryTypes } from "sequelize";
import { Webhook } from "standardwebhooks";
import type { Agent } from "supertest";
import { sequelize } from "../../database/db";
import { deliverWebhooks } from "../../services/webhooks/deliverWebhooks";
import { nudgeWebhookDelivery } from "../../services/webhooks/queue";
import { newWebhookSecret } from "../../services/webhooks/signWebhook";
import { newWebhookEventId, WEBHOOK_EVENT_TYPES } from "../../services/webhooks/webhookEvents";
import { asyncLocalStorage } from "../../utils/context/context";
import { decrypt, encrypt } from "../../utils/encryption.utils";
import logger, { logStructured } from "../../utils/logger/fileLogger";
import { fanOutWebhookEvents } from "../../utils/webhookDelivery.utils";
import {
  cleanupDatabase,
  createTestOrganization,
  createTestUser,
  whileHolding,
  turnWebhooksOn,
} from "./helpers";
import { createTestApp, testRequest } from "./setup";

const BASE = "/api/v1/webhook-endpoints";
const HEADER_VALUE = "header-value-7f3a";
const PATH = "path-token-91bc";
const VALID = {
  name: "Service desk",
  url: `https://desk.example.com/${PATH}`,
  event_types: ["task.created"],
};
const WITH_HEADER = { ...VALID, header: { name: "X-Key", value: HEADER_VALUE } };
const ID_ROUTES: Array<["get" | "patch" | "delete" | "post", string]> = [
  ["get", ""],
  ["patch", ""],
  ["delete", ""],
  ["post", "/secret"],
  ["delete", "/previous-secret"],
];

const nudge = jest.mocked(nudgeWebhookDelivery);
const append = jest.mocked(appendToAuditLedger);

let org: number;
let adminId: number;
let admin: Agent;
let users = 0;

const signedIn = async (role: string, roleId: number): Promise<{ id: number; agent: Agent }> => {
  const email = `webhooks-${Date.now()}-${users++}@test.com`;
  const id = await createTestUser(org, roleId, email, "Password123!");
  const app = await createTestApp({
    bypassAuth: true,
    mockUser: { userId: id, organizationId: org, role },
  });
  return { id, agent: testRequest(app) };
};

beforeEach(async () => {
  org = await createTestOrganization();
  await turnWebhooksOn(org);
  ({ id: adminId, agent: admin } = await signedIn("Admin", 1));
  nudge.mockReset();
  append.mockClear();
});

afterEach(async () => {
  await cleanupDatabase();
});

afterAll(async () => {
  await sequelize.close();
});

const rows = <T extends object = any>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });
const stored = async (id: number) =>
  (await rows(`SELECT * FROM webhook_endpoints WHERE id = :id`, { id }))[0];
const inOrg = <T>(work: () => Promise<T>): Promise<T> =>
  asyncLocalStorage.run({ organizationId: org } as any, work);

const create = async (body: object = VALID): Promise<{ id: number; secret: string }> => {
  const answer = await admin.post(BASE).send(body);
  expect(answer.status).toBe(201);
  return { id: answer.body.data.endpoint.id, secret: answer.body.data.secret };
};
/** What is logged as an error while `work` runs. */
const errorsLoggedBy = async (work: () => Promise<void>): Promise<string[]> => {
  const error = jest.spyOn(logger, "error").mockImplementation(() => logger);
  const structured = jest.mocked(logStructured).mockReset();
  try {
    await work();
    return [
      ...error.mock.calls.map((line) => line.map(String).join(" ")),
      ...structured.mock.calls.filter(([state]) => state === "error").map((line) => line.join(" ")),
    ];
  } finally {
    error.mockRestore();
    structured.mockImplementation(
      jest.requireActual("../../utils/logger/fileLogger").logStructured,
    );
  }
};
const edit = (id: number, body: object) => admin.patch(`${BASE}/${id}`).send(body);

/** Writes endpoints past the API, for states it can't produce. */
const insertEndpoint = async (status = "enabled"): Promise<number> => {
  const [{ id }] = await rows(
    `INSERT INTO webhook_endpoints
       (organization_id, name, url, event_types, status, disabled_reason, secret, failing_since,
        last_attempt_at, last_error_reason, created_at)
     VALUES (:org, 'Receiver', 'https://example.com/hook', ARRAY['task.created'], :status,
             CASE WHEN :status = 'disabled' THEN 'failing' END, :secret,
             now() - interval '6 days', now() - interval '1 hour', 'timeout',
             now() - interval '9 days')
     RETURNING id`,
    { org, status, secret: encrypt(newWebhookSecret()) },
  );
  return id;
};

let nextRecord = 1;
const insertEvent = async (type = "task.created", fannedOut = true): Promise<string> => {
  const id = newWebhookEventId();
  await sequelize.query(
    `INSERT INTO webhook_events
       (id, organization_id, event_type, record_type, record_id, source_tx, actor_type, body,
        occurred_at, fanned_out_at)
     VALUES (:id, :org, :type, 'task', :record, '1-1', 'system', :body, now(),
             CASE WHEN :fannedOut THEN now() END)`,
    {
      replacements: {
        id,
        org,
        type,
        fannedOut,
        record: nextRecord++,
        body: fannedOut ? `body of ${id}` : null,
      },
    },
  );
  return id;
};

/** A delivery of an event of its own. `leaseFor` and `dueIn` are in seconds. */
const insertDelivery = async (
  endpointId: number,
  overrides: {
    type?: string;
    status?: string;
    attempts?: number;
    leaseFor?: number | null;
    dueIn?: number;
  } = {},
): Promise<number> => {
  const { type, ...values } = overrides;
  const eventId = await insertEvent(type);
  const [{ id }] = await rows(
    `INSERT INTO webhook_deliveries
       (organization_id, event_id, endpoint_id, status, attempt_count, next_attempt_at,
        lease_until, lease_token)
     VALUES (:org, :eventId, :endpointId, :status, :attempts,
             now() + :dueIn * interval '1 second',
             now() + CAST(:leaseFor AS double precision) * interval '1 second',
             CASE WHEN CAST(:leaseFor AS double precision) IS NOT NULL THEN gen_random_uuid() END)
     RETURNING id`,
    {
      status: "pending",
      attempts: 0,
      leaseFor: null,
      dueIn: -1,
      ...values,
      org,
      eventId,
      endpointId,
    },
  );
  return id;
};
const deliveryRow = async (id: number) =>
  (await rows(`SELECT * FROM webhook_deliveries WHERE id = :id`, { id }))[0];

const ledger = () =>
  rows(
    `SELECT user_id, event_type, entity_type, entity_id, field_name, old_value, new_value,
            description
       FROM audit_ledger WHERE organization_id = :org ORDER BY id`,
    { org },
  );

describe("create, read and delete", () => {
  it("returns the secret once, and no later answer holds a secret or the header value", async () => {
    const created = await admin.post(BASE).send(WITH_HEADER);
    expect(created.status).toBe(201);
    expect(created.headers["cache-control"]).toBe("no-store");
    const { endpoint, secret } = created.body.data;
    expect(Object.keys(created.body.data).sort()).toEqual(["endpoint", "secret"]);
    expect(secret).toMatch(/^whsec_.{44}$/);
    const date = expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    expect(endpoint).toEqual({
      id: expect.any(Number),
      name: VALID.name,
      url: VALID.url,
      event_types: VALID.event_types,
      status: "enabled",
      disabled_reason: null,
      header_name: "X-Key",
      has_header_value: true,
      previous_secret_expires_at: null,
      failing_since: null,
      last_attempt_at: null,
      last_error_reason: null,
      created_by: adminId,
      created_at: date,
      updated_at: date,
    });
    expect(JSON.stringify(created.body)).not.toContain(HEADER_VALUE);

    const row = await stored(endpoint.id);
    const answers = [
      await admin.get(BASE),
      await admin.get(`${BASE}/${endpoint.id}`),
      await edit(endpoint.id, { name: "Desk" }),
      await admin.delete(`${BASE}/${endpoint.id}/previous-secret`),
      await admin.delete(`${BASE}/${endpoint.id}`),
    ];
    for (const answer of answers) {
      expect(answer.status).toBe(200);
      expect(answer.text).toContain(VALID.url);
      for (const hidden of [secret, HEADER_VALUE, row.secret, row.header_value]) {
        expect(answer.text).not.toContain(hidden);
      }
    }
    expect(answers[0].body.data).toEqual([endpoint]);
    expect(answers[1].body.data).toEqual(endpoint);
  });

  it("stores the secret and the header value encrypted", async () => {
    const { id, secret } = await create(WITH_HEADER);
    const row = await stored(id);
    expect(JSON.stringify(row)).not.toContain(secret);
    expect(JSON.stringify(row)).not.toContain(HEADER_VALUE);
    expect(decrypt(row.secret)).toBe(secret);
    expect(decrypt(row.header_value)).toBe(HEADER_VALUE);
  });

  it("lists in the order they were added", async () => {
    const first = await create();
    const second = await create({ ...VALID, name: "A" });
    await edit(first.id, { name: "Z" });
    const { body } = await admin.get(BASE);
    expect(body.data.map(({ id }: { id: number }) => id)).toEqual([first.id, second.id]);
  });

  it("lists the events that can be picked", async () => {
    const answer = await admin.get(`${BASE}/event-types`);
    expect(answer.status).toBe(200);
    expect(answer.body.data.map(({ type }: { type: string }) => type)).toEqual(WEBHOOK_EVENT_TYPES);
    expect(answer.body.data).toContainEqual({
      type: "vendor_risk.updated",
      record_type: "vendor_risk",
      action: "updated",
    });
    expect([...answer.body.data].pop()).toEqual({
      type: "approval.withdrawn",
      record_type: "approval",
      action: "withdrawn",
    });
  });

  it("deletes the endpoint with its deliveries", async () => {
    const { id } = await create();
    const other = await create();
    await insertDelivery(id);
    await insertDelivery(id, { leaseFor: 60, attempts: 1 });
    const kept = await insertDelivery(other.id);
    const answer = await admin.delete(`${BASE}/${id}`);
    expect(answer.status).toBe(200);
    expect(answer.body.data.id).toBe(id);
    expect(await stored(id)).toBeUndefined();
    expect(await rows(`SELECT id FROM webhook_deliveries`)).toEqual([{ id: kept }]);
    expect((await admin.delete(`${BASE}/${id}`)).status).toBe(404);
  });

  it.each(["999999", "0", "-1", "abc", "1.5", "99999999999999999999"])(
    "answers 404 for the id %s",
    async (id) => {
      for (const [method, path] of ID_ROUTES) {
        const answer = await admin[method](`${BASE}/${id}${path}`).send(
          method === "patch" ? { status: "enabled" } : undefined,
        );
        expect([method, path, answer.status]).toEqual([method, path, 404]);
        expect(answer.body.data).toEqual({ message: "Webhook not found.", code: "not_found" });
      }
    },
  );
});

describe("refusals", () => {
  it("answer a code and a message in the caller's language, and store nothing", async () => {
    const refuse = (body: object, language = "en") =>
      admin.post(BASE).set("Accept-Language", language).send(body);
    const english = await refuse({ ...VALID, url: "http://desk.example.com" });
    expect(english.status).toBe(400);
    expect(english.body.data).toEqual({
      code: "not_https",
      message: "Enter an address that starts with https://",
    });
    const german = await refuse({ ...VALID, url: "http://desk.example.com" }, "de");
    expect(german.body.data.message).toBe("Geben Sie eine Adresse ein, die mit https:// beginnt");

    const blocked = await refuse({ ...VALID, url: `https://169.254.169.254/${PATH}` });
    expect(blocked.body.data).toEqual({
      code: "address_refused",
      message: "This address can't be used.",
      reason: "blocked-address",
    });
    const broken = await refuse({
      ...VALID,
      header: { name: "X-Key", value: `${HEADER_VALUE}\n` },
    });
    expect(broken.body.data.code).toBe("header_value_refused");
    expect(broken.text).not.toContain(HEADER_VALUE);
    expect(await rows(`SELECT id FROM webhook_endpoints`)).toEqual([]);
    expect(await ledger()).toEqual([]);
  });

  it("an unexpected error is logged without the address or a secret", async () => {
    const real = sequelize.query.bind(sequelize);
    const query = jest.spyOn(sequelize, "query").mockImplementation(((sql: any, options: any) => {
      if (/INSERT INTO webhook_endpoints/.test(String(sql))) {
        // Breaks the statement, so that PostgreSQL's own error comes back.
        return real(String(sql).replace("webhook_endpoints", "no_such_table"), options);
      }
      return real(sql, options);
    }) as any);
    try {
      const lines = await errorsLoggedBy(async () => {
        const answer = await admin.post(BASE).send(WITH_HEADER);
        expect(answer.status).toBe(500);
        expect(answer.text).not.toContain(PATH);
      });
      expect(lines.join()).toContain("42P01");
      expect(lines.join()).not.toContain(PATH);
      expect(lines.join()).not.toContain(HEADER_VALUE);
    } finally {
      query.mockRestore();
    }
  });
});

describe("the limit of 10", () => {
  const TOO_MANY = { code: "too_many_webhooks", message: "You can add up to 10 webhooks." };
  const count = async () =>
    (
      await rows(`SELECT count(*)::int AS n FROM webhook_endpoints WHERE organization_id = :org`, {
        org,
      })
    )[0].n;

  it("lets one of two creates at once in at nine endpoints", async () => {
    for (let i = 0; i < 9; i++) await insertEndpoint();
    const answers = await Promise.all([admin.post(BASE).send(VALID), admin.post(BASE).send(VALID)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 400]);
    expect(answers.find(({ status }) => status === 400)!.body.data).toEqual(TOO_MANY);
    expect(await count()).toBe(10);
  });

  it("waits for a create that is not committed yet, and counts it", async () => {
    for (let i = 0; i < 9; i++) await insertEndpoint();
    const other = await sequelize.transaction();
    let waiting: Promise<any>;
    try {
      await sequelize.query(`SELECT pg_advisory_xact_lock(hashtext('webhook_endpoints'), :org)`, {
        replacements: { org },
        transaction: other,
      });
      await sequelize.query(
        `INSERT INTO webhook_endpoints (organization_id, name, url, event_types, secret)
         VALUES (:org, 'Tenth', 'https://example.com', ARRAY['task.created'], 'x')`,
        { replacements: { org }, transaction: other },
      );
      waiting = admin
        .post(BASE)
        .send(VALID)
        .then((answer) => answer);
      const deadline = Date.now() + 10_000;
      for (;;) {
        const [{ n }] = await rows(
          `SELECT count(*)::int AS n FROM pg_locks
            WHERE locktype = 'advisory' AND NOT granted
              AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
        );
        if (n > 0) break;
        if (Date.now() > deadline) throw new Error("The create did not wait");
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    } finally {
      await other.commit();
    }
    const answer = await waiting;
    expect(answer.status).toBe(400);
    expect(answer.body.data).toEqual(TOO_MANY);
    expect(await count()).toBe(10);
  });

  it("is per organization", async () => {
    const elsewhere = await createTestOrganization("Elsewhere");
    const here = org;
    org = elsewhere;
    for (let i = 0; i < 10; i++) await insertEndpoint();
    org = here;
    await create();
  });
});

describe("the address and the header value", () => {
  const NEEDED = {
    code: "header_value_needed",
    message: "Enter the header value again, because the address changed.",
  };

  it.each([
    ["another host", "https://elsewhere.example.com/hook"],
    ["a trailing slash", `${VALID.url}/`],
    ["a query", `${VALID.url}?a=1`],
  ])("a new address with %s needs the value again", async (_what, url) => {
    const { id } = await create(WITH_HEADER);
    const before = await stored(id);
    for (const body of [
      { url },
      { url, header: { name: "X-Key" } },
      { url, header: { name: "X-Other" }, name: "Renamed" },
    ]) {
      const answer = await edit(id, body);
      expect(answer.status).toBe(400);
      expect(answer.body.data).toEqual(NEEDED);
      expect(await stored(id)).toEqual(before);
    }
  });

  it("is accepted with a new value, which replaces the stored one", async () => {
    const { id } = await create(WITH_HEADER);
    const url = `${VALID.url}/`;
    const answer = await edit(id, { url, header: { name: "X-Key", value: "fresh" } });
    expect(answer.status).toBe(200);
    expect(answer.body.data).toMatchObject({ url, header_name: "X-Key", has_header_value: true });
    expect(decrypt((await stored(id)).header_value)).toBe("fresh");
  });

  it("is accepted when the header is removed", async () => {
    const { id } = await create(WITH_HEADER);
    const answer = await edit(id, { url: `${VALID.url}/`, header: null });
    expect(answer.status).toBe(200);
    expect(await stored(id)).toMatchObject({
      url: `${VALID.url}/`,
      header_name: null,
      header_value: null,
    });
  });

  it("is accepted when there is no header", async () => {
    const { id } = await create();
    expect((await edit(id, { url: "https://elsewhere.example.com/" })).status).toBe(200);
  });

  it("the same address keeps the value, also under another header name", async () => {
    const { id } = await create(WITH_HEADER);
    const before = await stored(id);
    const answer = await edit(id, { url: VALID.url, header: { name: "X-Other" } });
    expect(answer.status).toBe(200);
    expect(await stored(id)).toMatchObject({
      header_name: "X-Other",
      header_value: before.header_value,
    });
  });

  it("a header without a value is refused when none is stored", async () => {
    const { id } = await create();
    const answer = await edit(id, { header: { name: "X-Key" } });
    expect(answer.status).toBe(400);
    expect(answer.body.data.code).toBe("header_value_refused");
  });
});

describe("the status", () => {
  /** Runs when the worker is nudged, and shows what other connections see then. */
  const statusAtNudge = (id: number) => {
    let seen: Promise<string> | undefined;
    nudge.mockImplementation(() => {
      seen = asyncLocalStorage.exit(async () => (await stored(id)).status);
    });
    return () => seen;
  };

  it("pausing keeps what waits, and turning on again sends it", async () => {
    const { id } = await create();
    const due = await insertDelivery(id);
    const crashed = await insertDelivery(id, { attempts: 1, leaseFor: -1 });
    const before = [await deliveryRow(due), await deliveryRow(crashed)];
    expect((await edit(id, { status: "paused" })).body.data.status).toBe("paused");
    expect(nudge).not.toHaveBeenCalled();

    const seen = statusAtNudge(id);
    expect((await edit(id, { status: "enabled" })).body.data.status).toBe("enabled");
    expect([await deliveryRow(due), await deliveryRow(crashed)]).toEqual(before);
    expect(nudge.mock.calls).toEqual([[org]]);
    expect(await seen()).toBe("enabled");
  });

  describe("what waits for a later attempt", () => {
    const due = async (id: number) => (await deliveryRow(id)).next_attempt_at.getTime();
    const DAY = 86_400;

    it("is due at once when a paused endpoint is turned on, with its attempts", async () => {
      const id = await insertEndpoint("paused");
      const retry = await insertDelivery(id, { attempts: 3, dueIn: DAY });
      const crashed = await insertDelivery(id, { attempts: 1, leaseFor: -1, dueIn: DAY });
      const overdue = await insertDelivery(id, { dueIn: -60 });
      const before = await Promise.all([retry, crashed, overdue].map(deliveryRow));
      let dueAtNudge: Promise<number> | undefined;
      nudge.mockImplementation(() => {
        dueAtNudge = asyncLocalStorage.exit(() => due(retry));
      });
      const start = Date.now();
      expect((await edit(id, { status: "enabled" })).status).toBe(200);

      const after = await Promise.all([retry, crashed, overdue].map(deliveryRow));
      for (const [i, row] of after.slice(0, 2).entries()) {
        expect(row).toEqual({ ...before[i], next_attempt_at: row.next_attempt_at });
        expect(Math.abs(row.next_attempt_at.getTime() - start)).toBeLessThan(30_000);
        expect(row.next_attempt_at.getTime()).toBeLessThanOrEqual(Date.now());
      }
      // What was due before keeps its turn.
      expect(after[2]).toEqual(before[2]);
      expect(nudge.mock.calls).toEqual([[org]]);
      // The worker that is nudged finds it due.
      expect(await dueAtNudge).toBe(after[0].next_attempt_at.getTime());
    });

    it("moves nothing else: in flight, out of attempts, over, or of others", async () => {
      const id = await insertEndpoint("paused");
      const paused = await insertEndpoint("paused");
      const on = await insertEndpoint();
      const mine = org;
      const kept = [
        await insertDelivery(id, { attempts: 1, leaseFor: 60, dueIn: DAY }),
        await insertDelivery(id, { type: "webhook.test", leaseFor: 60, dueIn: DAY }),
        await insertDelivery(id, { attempts: 10, leaseFor: -1, dueIn: DAY }),
        await insertDelivery(id, { status: "succeeded", attempts: 1, dueIn: DAY }),
        await insertDelivery(id, { status: "cancelled", attempts: 1, dueIn: DAY }),
        await insertDelivery(paused, { attempts: 1, dueIn: DAY }),
        await insertDelivery(on, { attempts: 1, dueIn: DAY }),
      ];
      org = await createTestOrganization("Another organization");
      kept.push(await insertDelivery(await insertEndpoint("paused"), { dueIn: DAY }));
      org = mine;
      const before = await Promise.all(kept.map(deliveryRow));

      expect((await edit(id, { status: "enabled" })).status).toBe(200);
      expect(await Promise.all(kept.map(deliveryRow))).toEqual(before);
    });

    it.each([
      ["a pause", "enabled", { status: "paused" }],
      ["another name", "enabled", { name: "Renamed" }],
      ["other events", "enabled", { event_types: ["risk.created"] }],
      ["the status it has", "enabled", { status: "enabled" }],
      ["another name while it is paused", "paused", { name: "Renamed" }],
    ])("is not moved by %s", async (_name, status, change) => {
      const id = await insertEndpoint(status);
      const retry = await insertDelivery(id, { attempts: 1, dueIn: DAY });
      const before = await deliveryRow(retry);
      expect((await edit(id, change)).status).toBe(200);
      expect(await deliveryRow(retry)).toEqual(before);
    });

    it("is moved too when its attempt failed just before, and that is being saved", async () => {
      const id = await insertEndpoint("paused");
      const retry = await insertDelivery(id, { attempts: 1, leaseFor: 60, dueIn: DAY });
      // As saving a result does: the endpoint first, then its delivery.
      const answer = await whileHolding(
        async (transaction) => {
          await sequelize.query(
            `SELECT 1 FROM webhook_endpoints WHERE id = ${id} FOR NO KEY UPDATE`,
            {
              transaction,
            },
          );
          await sequelize.query(
            `UPDATE webhook_deliveries SET lease_until = NULL, lease_token = NULL WHERE id = ${retry}`,
            { transaction },
          );
        },
        async () => edit(id, { status: "enabled" }),
      );
      expect(answer.status).toBe(200);
      expect(await due(retry)).toBeLessThanOrEqual(Date.now());
    });
  });

  it.each(["enabled", "paused"] as const)(
    "from turned off to %s cancels what waited and resets the clock",
    async (status) => {
      const id = await insertEndpoint("disabled");
      const other = await insertEndpoint("disabled");
      const cancelled = {
        due: await insertDelivery(id),
        retry: await insertDelivery(id, { attempts: 3, dueIn: 3600 }),
        crashed: await insertDelivery(id, { attempts: 2, leaseFor: -1 }),
        crashedForGood: await insertDelivery(id, { attempts: 10, leaseFor: -1 }),
      };
      const kept = {
        test: await insertDelivery(id, { type: "webhook.test" }),
        inFlight: await insertDelivery(id, { attempts: 1, leaseFor: 60 }),
        succeeded: await insertDelivery(id, { status: "succeeded", attempts: 1 }),
        elsewhere: await insertDelivery(other),
      };
      const read = (ids: object) => Promise.all(Object.values(ids).map(deliveryRow));
      const keptBefore = await read(kept);

      const answer = await edit(id, { status });
      expect(answer.status).toBe(200);
      expect(answer.body.data).toMatchObject({
        status,
        disabled_reason: null,
        failing_since: null,
        last_error_reason: null,
        last_attempt_at: null,
      });
      for (const row of await read(cancelled)) {
        expect(row).toMatchObject({
          status: "cancelled",
          next_attempt_at: null,
          lease_until: null,
          lease_token: null,
          finished_at: expect.any(Date),
        });
      }
      expect(await read(kept)).toEqual(keptBefore);
      expect(nudge).toHaveBeenCalledTimes(status === "enabled" ? 1 : 0);
    },
  );

  it("turning on after a pause starts the failure clock anew and keeps the last result", async () => {
    const id = await insertEndpoint("paused");
    const before = await stored(id);
    expect((await edit(id, { name: "Renamed" })).body.data.failing_since).toBe(
      before.failing_since.toISOString(),
    );
    expect((await edit(id, { status: "enabled" })).body.data).toMatchObject({
      status: "enabled",
      failing_since: null,
      last_attempt_at: before.last_attempt_at.toISOString(),
      last_error_reason: "timeout",
    });
  });

  it("pausing keeps the failure clock", async () => {
    const id = await insertEndpoint();
    const before = await stored(id);
    expect((await edit(id, { status: "paused" })).body.data.failing_since).toBe(
      before.failing_since.toISOString(),
    );
  });

  it("an event stored while the endpoint was off does not reach it later", async () => {
    const off = await insertEndpoint("disabled");
    const on = await insertEndpoint();
    // No worker has run since, so nobody has decided yet who gets it.
    await insertEvent("task.created", false);
    await edit(off, { status: "enabled" });
    await insertEvent("task.created", false);
    await inOrg(() => fanOutWebhookEvents(org));
    const deliveries = await rows(
      `SELECT endpoint_id, count(*)::int AS n FROM webhook_deliveries GROUP BY 1 ORDER BY 1`,
    );
    expect(deliveries).toEqual([
      { endpoint_id: off, n: 1 },
      { endpoint_id: on, n: 2 },
    ]);
  });

  describe("while stored events can't be handed out", () => {
    let receiving: number;
    let blocking: number;
    beforeEach(async () => {
      receiving = await insertEndpoint();
      blocking = await insertDelivery(receiving);
      // Handing it out again fails, as its delivery is there already.
      await sequelize.query(`UPDATE webhook_events SET fanned_out_at = NULL`);
    });

    it.each(["disabled", "paused"])("a %s endpoint can't be turned on", async (status) => {
      const id = await insertEndpoint(status);
      const waiting = await insertDelivery(id);
      await insertEvent("task.created", false);
      const before = [await stored(id), await deliveryRow(waiting)];
      const lines = await errorsLoggedBy(async () => {
        const answer = await edit(id, { status: "enabled", name: "Renamed" });
        expect(answer.status).toBe(500);
        expect(answer.text).not.toContain("example.com");
      });
      expect([await stored(id), await deliveryRow(waiting)]).toEqual(before);
      expect(lines).toEqual([expect.stringContaining("23505")]);
      expect(lines.join()).not.toContain("evt_");
      expect(nudge).not.toHaveBeenCalled();
      expect(await ledger()).toEqual([]);

      // Once it works again, the events of that time go to the other endpoint only.
      await sequelize.query(`DELETE FROM webhook_deliveries WHERE id = :blocking`, {
        replacements: { blocking },
      });
      expect((await edit(id, { status: "enabled" })).status).toBe(200);
      await inOrg(() => fanOutWebhookEvents(org));
      expect(
        await rows(
          `SELECT endpoint_id, count(*)::int AS n FROM webhook_deliveries
            WHERE id <> :waiting GROUP BY 1`,
          { waiting },
        ),
      ).toEqual([{ endpoint_id: receiving, n: 2 }]);
    });

    it("an endpoint can still be paused", async () => {
      const lines = await errorsLoggedBy(async () => {
        expect((await edit(receiving, { status: "paused" })).status).toBe(200);
      });
      expect((await stored(receiving)).status).toBe("paused");
      expect(lines).toEqual([expect.stringContaining("23505")]);
    });

    it("the event types can still be changed", async () => {
      const lines = await errorsLoggedBy(async () => {
        const answer = await edit(receiving, { event_types: ["task.updated"] });
        expect(answer.status).toBe(200);
        expect(answer.body.data.event_types).toEqual(["task.updated"]);
      });
      expect(lines).toEqual([expect.stringContaining("23505")]);
      expect(lines.join()).not.toContain("evt_");
      expect(nudge).not.toHaveBeenCalled();
    });

    it("sending the status it has does not try", async () => {
      const lines = await errorsLoggedBy(async () => {
        expect((await edit(receiving, { status: "enabled" })).status).toBe(200);
      });
      expect(lines).toEqual([]);
    });
  });

  it("an event from before a pause is kept for when the endpoint is on again", async () => {
    const id = await insertEndpoint();
    await insertEvent("task.created", false);
    await edit(id, { status: "paused" });
    await insertEvent("task.created", false);
    await edit(id, { status: "enabled" });
    expect(await rows(`SELECT endpoint_id, status FROM webhook_deliveries`)).toEqual([
      { endpoint_id: id, status: "pending" },
    ]);
  });

  it("new event types apply to events stored after the edit only", async () => {
    const id = await insertEndpoint();
    const picked = await insertEvent("task.created", false);
    await insertEvent("task.updated", false);
    expect((await edit(id, { event_types: ["task.updated"] })).status).toBe(200);
    await insertEvent("task.created", false);
    const pickedNow = await insertEvent("task.updated", false);
    await inOrg(() => fanOutWebhookEvents(org));
    expect(
      await rows(`SELECT event_id FROM webhook_deliveries WHERE endpoint_id = :id ORDER BY id`, {
        id,
      }),
    ).toEqual([{ event_id: picked }, { event_id: pickedNow }]);
  });

  it("new event types nudge the worker, once saved, about deliveries made before them", async () => {
    const id = await insertEndpoint();
    await insertEvent("task.created", false);
    let seen: Promise<string[]> | undefined;
    nudge.mockImplementation(() => {
      seen = asyncLocalStorage.exit(async () => (await stored(id)).event_types);
    });
    expect((await edit(id, { event_types: ["task.updated"] })).status).toBe(200);
    expect(nudge.mock.calls).toEqual([[org]]);
    expect(await seen).toEqual(["task.updated"]);
  });

  it("new event types do not nudge the worker when no delivery was made", async () => {
    const id = await insertEndpoint();
    expect((await edit(id, { event_types: ["task.updated"] })).status).toBe(200);
    // Handed out, but picked by no endpoint.
    const unwanted = await insertEvent("task.created", false);
    expect((await edit(id, { event_types: ["task.deleted"] })).status).toBe(200);
    expect(
      (await rows(`SELECT fanned_out_at FROM webhook_events WHERE id = :unwanted`, { unwanted }))[0]
        .fanned_out_at,
    ).not.toBeNull();
    expect(nudge).not.toHaveBeenCalled();
  });

  it("hands out stored events only when an endpoint goes on, or one that is on changes", async () => {
    const on = await insertEndpoint();
    const off = await insertEndpoint("disabled");
    await insertEvent("task.created", false);
    const waiting = async () =>
      (await rows(`SELECT count(*)::int AS n FROM webhook_events WHERE fanned_out_at IS NULL`))[0]
        .n;
    expect((await edit(on, { status: "enabled" })).status).toBe(200);
    expect((await edit(999999, { status: "enabled" })).status).toBe(404);
    expect((await edit(off, { status: "paused" })).status).toBe(200);
    expect((await edit(off, { name: "Renamed" })).status).toBe(200);
    expect((await edit(off, { event_types: ["task.updated"] })).status).toBe(200);
    expect((await edit(on, { event_types: ["task.created"] })).status).toBe(200);
    expect(await waiting()).toBe(1);
    expect((await edit(off, { status: "enabled" })).status).toBe(200);
    expect(await waiting()).toBe(0);
  });

  it("another edit leaves an endpoint that is off as it is", async () => {
    const id = await insertEndpoint("disabled");
    const waiting = await insertDelivery(id);
    const answer = await edit(id, { name: "Renamed" });
    expect(answer.body.data).toMatchObject({
      name: "Renamed",
      status: "disabled",
      disabled_reason: "failing",
      last_error_reason: "timeout",
      failing_since: expect.any(String),
    });
    expect((await deliveryRow(waiting)).status).toBe("pending");
    expect(nudge).not.toHaveBeenCalled();
  });

  it("sending the status it has changes nothing", async () => {
    const id = await insertEndpoint();
    const before = await stored(id);
    expect((await edit(id, { status: "enabled" })).status).toBe(200);
    expect(await stored(id)).toEqual(before);
    expect(nudge).not.toHaveBeenCalled();
    expect(await ledger()).toEqual([]);
  });
});

describe("a deadlock with the daily cleanup", () => {
  /** Lets PostgreSQL end the transaction after a statement, `times` times, by default with 40P01. */
  const deadlockAfter = (statement: RegExp, times: number, code = "40P01") => {
    const real = sequelize.query.bind(sequelize);
    let left = times;
    return jest.spyOn(sequelize, "query").mockImplementation((async (sql: any, options: any) => {
      const result = await real(sql, options);
      if (statement.test(String(sql)) && left > 0) {
        left -= 1;
        await real(`DO $$ BEGIN RAISE EXCEPTION 'deadlock' USING ERRCODE = '${code}'; END $$`, {
          transaction: options.transaction,
        });
      }
      return result;
    }) as any);
  };
  const CANCEL = /UPDATE webhook_deliveries d SET status = 'cancelled'/;
  const DELETE = /DELETE FROM webhook_endpoints/;

  it("turning on is tried again, and reported once", async () => {
    const id = await insertEndpoint("disabled");
    const waiting = await insertDelivery(id);
    const query = deadlockAfter(CANCEL, 1);
    try {
      expect((await edit(id, { status: "enabled" })).status).toBe(200);
      expect(query.mock.calls.filter(([sql]) => CANCEL.test(String(sql)))).toHaveLength(2);
    } finally {
      query.mockRestore();
    }
    expect((await stored(id)).status).toBe("enabled");
    expect((await deliveryRow(waiting)).status).toBe("cancelled");
    expect(nudge).toHaveBeenCalledTimes(1);
    expect(await ledger()).toHaveLength(1);
  });

  describe("when a paused endpoint is turned on", () => {
    const MOVE = /UPDATE webhook_deliveries d SET next_attempt_at/;
    const LATER = { attempts: 1, dueIn: 3600 };

    it("is tried again, and reported once", async () => {
      const id = await insertEndpoint("paused");
      const waiting = await insertDelivery(id, LATER);
      const query = deadlockAfter(MOVE, 1);
      try {
        expect((await edit(id, { status: "enabled" })).status).toBe(200);
        expect(query.mock.calls.filter(([sql]) => MOVE.test(String(sql)))).toHaveLength(2);
      } finally {
        query.mockRestore();
      }
      const { next_attempt_at: due } = await deliveryRow(waiting);
      expect(due.getTime()).toBeLessThanOrEqual(Date.now());
      expect(nudge).toHaveBeenCalledTimes(1);
      expect(await ledger()).toHaveLength(1);
    });

    it("leaves it paused, and what waits as it was, if that does not help", async () => {
      const id = await insertEndpoint("paused");
      const waiting = await insertDelivery(id, LATER);
      const before = await deliveryRow(waiting);
      const query = deadlockAfter(MOVE, 2);
      try {
        await errorsLoggedBy(async () => {
          expect((await edit(id, { status: "enabled" })).status).toBe(500);
        });
      } finally {
        query.mockRestore();
      }
      expect((await stored(id)).status).toBe("paused");
      expect(await deliveryRow(waiting)).toEqual(before);
      expect(nudge).not.toHaveBeenCalled();
    });
  });

  it("deleting is tried again, and recorded once", async () => {
    const id = await insertEndpoint();
    const query = deadlockAfter(DELETE, 1);
    try {
      expect((await admin.delete(`${BASE}/${id}`)).status).toBe(200);
    } finally {
      query.mockRestore();
    }
    expect(await stored(id)).toBeUndefined();
    expect(await ledger()).toHaveLength(1);
  });

  it("over anything else, neither is tried again", async () => {
    const id = await insertEndpoint("disabled");
    const query = deadlockAfter(new RegExp(`${CANCEL.source}|${DELETE.source}`), 2, "40001");
    try {
      const lines = await errorsLoggedBy(async () => {
        expect((await edit(id, { status: "enabled" })).status).toBe(500);
        expect((await admin.delete(`${BASE}/${id}`)).status).toBe(500);
      });
      expect(lines).toEqual(Array(2).fill(expect.stringContaining("40001")));
    } finally {
      query.mockRestore();
    }
    expect((await stored(id)).status).toBe("disabled");
    expect(await ledger()).toEqual([]);
  });

  it("is tried again once only, and then changes nothing", async () => {
    const id = await insertEndpoint("disabled");
    const before = await stored(id);
    const query = deadlockAfter(new RegExp(`${CANCEL.source}|${DELETE.source}`), 4);
    try {
      const lines = await errorsLoggedBy(async () => {
        expect((await edit(id, { status: "enabled" })).status).toBe(500);
        expect((await admin.delete(`${BASE}/${id}`)).status).toBe(500);
      });
      expect(lines).toEqual(Array(2).fill(expect.stringContaining("40P01")));
    } finally {
      query.mockRestore();
    }
    expect(await stored(id)).toEqual(before);
    expect(nudge).not.toHaveBeenCalled();
    expect(await ledger()).toEqual([]);
  });
});

describe("the secret, as a receiver sees it", () => {
  let receiver: http.Server;
  let received: Array<{ headers: Record<string, string>; body: string }>;
  let url: string;

  beforeEach(async () => {
    process.env.OUTBOUND_ALLOW_LOOPBACK = "true";
    received = [];
    receiver = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        received.push({ headers: req.headers as Record<string, string>, body });
        res.writeHead(204, { Connection: "close" }).end();
      });
    });
    await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook/`;
  });
  afterEach(async () => {
    delete process.env.OUTBOUND_ALLOW_LOOPBACK;
    receiver.closeAllConnections();
    await new Promise((resolve) => receiver.close(resolve));
  });

  const send = async () => {
    await insertEvent("task.created", false);
    await inOrg(() => deliverWebhooks(org));
    return received[received.length - 1];
  };
  const verifies = (
    { headers, body }: { headers: Record<string, string>; body: string },
    secret: string,
  ) => {
    try {
      new Webhook(secret).verify(body, headers);
      return true;
    } catch {
      return false;
    }
  };
  const signatures = ({ headers }: { headers: Record<string, string> }) =>
    headers["webhook-signature"].split(" ").length;

  it("verifies what is sent, through a replacement and its early end", async () => {
    // Every kind of character the check accepts, to see that it can be sent.
    const value = "a\t~ é";
    const { id, secret } = await create({ ...VALID, url, header: { name: "X-Key", value } });
    let request = await send();
    expect(received).toHaveLength(1);
    expect(request.headers["x-key"]).toBe(value);
    expect(signatures(request)).toBe(1);
    expect(verifies(request, secret)).toBe(true);

    const replaced = await admin.post(`${BASE}/${id}/secret`);
    expect(replaced.status).toBe(200);
    expect(replaced.headers["cache-control"]).toBe("no-store");
    const { endpoint, secret: fresh } = replaced.body.data;
    expect(fresh).toMatch(/^whsec_/);
    expect(fresh).not.toBe(secret);
    const validFor =
      Date.parse(endpoint.previous_secret_expires_at) - Date.parse(endpoint.updated_at);
    expect(validFor).toBe(24 * 3600 * 1000);
    request = await send();
    expect(signatures(request)).toBe(2);
    expect([verifies(request, secret), verifies(request, fresh)]).toEqual([true, true]);

    const stopped = await admin.delete(`${BASE}/${id}/previous-secret`);
    expect(stopped.body.data.previous_secret_expires_at).toBeNull();
    expect(await stored(id)).toMatchObject({
      previous_secret: null,
      previous_secret_expires_at: null,
    });
    request = await send();
    expect(signatures(request)).toBe(1);
    expect([verifies(request, secret), verifies(request, fresh)]).toEqual([false, true]);
  });
});

describe("replacing the secret", () => {
  const replace = async (id: number): Promise<string> => {
    const answer = await admin.post(`${BASE}/${id}/secret`);
    expect(answer.status).toBe(200);
    return answer.body.data.secret;
  };

  it("a second time drops the oldest", async () => {
    const { id } = await create();
    const second = await replace(id);
    const third = await replace(id);
    const row = await stored(id);
    expect([decrypt(row.secret), decrypt(row.previous_secret)]).toEqual([third, second]);
  });

  it("twice at once keeps both new ones", async () => {
    const { id } = await create();
    const secrets = await Promise.all([replace(id), replace(id)]);
    const row = await stored(id);
    expect([decrypt(row.secret), decrypt(row.previous_secret)].sort()).toEqual(secrets.sort());
  });

  it("no longer shows an old secret whose time has passed", async () => {
    const { id } = await create();
    await replace(id);
    await sequelize.query(
      `UPDATE webhook_endpoints SET previous_secret_expires_at = now() - interval '1 second'`,
    );
    const { body } = await admin.get(`${BASE}/${id}`);
    expect(body.data.previous_secret_expires_at).toBeNull();
  });
});

describe("the audit ledger", () => {
  const HOST = "desk.example.com";
  const entry = (
    id: number,
    eventType: string,
    text: string,
    field: object = {},
    of = "Service desk",
  ) => ({
    user_id: adminId,
    event_type: eventType,
    entity_type: "webhook_endpoint",
    entity_id: id,
    field_name: null,
    old_value: null,
    new_value: null,
    description: `Webhook "${of}" (${HOST}): ${text}`,
    ...field,
  });

  it("gets one entry per action and per changed field, without a secret or a path", async () => {
    const { id, secret } = await create();
    const secrets = [secret];
    expect((await admin.delete(`${BASE}/${id}/previous-secret`)).status).toBe(200);
    await edit(id, {
      name: "Desk",
      event_types: ["task.created", "risk.created"],
      status: "paused",
    });
    await edit(id, { header: { name: "X-Key", value: HEADER_VALUE } });
    await edit(id, { header: { name: "X-Key", value: `${HEADER_VALUE}-2` } });
    await edit(id, { header: { name: "X-Other" } });
    await edit(id, { header: null });
    await edit(id, { header: null });
    await edit(id, { url: `${VALID.url}/other` });
    await edit(id, { url: `https://${HOST}:8443/${PATH}` });
    await edit(id, { url: VALID.url, name: "Service desk" });
    secrets.push((await admin.post(`${BASE}/${id}/secret`)).body.data.secret);
    await admin.delete(`${BASE}/${id}/previous-secret`);
    await admin.delete(`${BASE}/${id}`);

    const field = (field_name: string, old_value: string | null, new_value: string | null) => ({
      field_name,
      old_value,
      new_value,
    });
    const entries = await ledger();
    const port = `${HOST}:8443`;
    expect(entries).toEqual([
      entry(id, "Create", "added"),
      // Nothing for the early stop of an old secret that did not exist.
      entry(id, "Update", "name changed", field("name", "Service desk", "Desk"), "Desk"),
      entry(
        id,
        "Update",
        "event_types changed",
        field("event_types", "task.created", "risk.created, task.created"),
        "Desk",
      ),
      entry(id, "Update", "status changed", field("status", "enabled", "paused"), "Desk"),
      entry(id, "Update", "header changed", field("header", null, "set"), "Desk"),
      entry(id, "Update", "header changed", field("header", null, "replaced"), "Desk"),
      entry(id, "Update", "header changed", field("header", null, "replaced"), "Desk"),
      entry(id, "Update", "header changed", field("header", null, "removed"), "Desk"),
      entry(id, "Update", "url changed", field("url", null, "path changed"), "Desk"),
      {
        ...entry(id, "Update", "", field("url", HOST, port)),
        description: `Webhook "Desk" (${port}): url changed`,
      },
      entry(id, "Update", "name changed", field("name", "Desk", "Service desk")),
      entry(id, "Update", "url changed", field("url", port, HOST)),
      entry(id, "Update", "secret replaced"),
      entry(id, "Update", "old secret stopped"),
      entry(id, "Delete", "deleted"),
    ]);
    const text = JSON.stringify(entries);
    for (const hidden of [...secrets, HEADER_VALUE, PATH]) expect(text).not.toContain(hidden);
  });

  it("keeps a change that it can't record", async () => {
    append.mockRejectedValue(new Error("ledger down"));
    const hidden = [HEADER_VALUE, PATH];
    try {
      const lines = await errorsLoggedBy(async () => {
        const { id, secret } = await create(WITH_HEADER);
        expect((await edit(id, { name: "Desk", status: "paused" })).status).toBe(200);
        expect(await stored(id)).toMatchObject({ name: "Desk", status: "paused" });
        const replaced = await admin.post(`${BASE}/${id}/secret`);
        expect(replaced.status).toBe(200);
        hidden.push(secret, replaced.body.data.secret);
        expect((await admin.delete(`${BASE}/${id}/previous-secret`)).status).toBe(200);
        expect((await admin.delete(`${BASE}/${id}`)).status).toBe(200);
        expect(await stored(id)).toBeUndefined();
      });
      expect(append).toHaveBeenCalledTimes(6);
      expect(lines.filter((line) => line.includes("ledger down"))).toHaveLength(6);
      for (const value of hidden) expect(lines.join()).not.toContain(value);
    } finally {
      append.mockImplementation(
        jest.requireActual("../../utils/auditLedger.utils").appendToAuditLedger,
      );
    }
  });
});

describe("who may manage webhooks", () => {
  /** Every route, with what makes it answer 200 or 201 to somebody who may. */
  const routes = (
    id: number,
    deliveryId: number,
  ): Array<["get" | "post" | "patch" | "delete", string, object?]> => [
    ["get", BASE],
    ["get", `${BASE}/event-types`],
    ["get", `${BASE}/${id}`],
    ["post", BASE, VALID],
    ["patch", `${BASE}/${id}`, { name: "Desk" }],
    ["post", `${BASE}/${id}/secret`],
    ["delete", `${BASE}/${id}/previous-secret`],
    ["get", `${BASE}/${id}/deliveries`],
    ["get", `${BASE}/${id}/deliveries/${deliveryId}`],
    ["post", `${BASE}/${id}/deliveries/${deliveryId}/resend`],
    ["post", `${BASE}/${id}/deliveries/resend-failed`, { days: 1 }],
    ["post", `${BASE}/${id}/test`],
    ["delete", `${BASE}/${id}`],
  ];
  const statuses = async (agent: Agent, id: number) => {
    const found: number[] = [];
    const deliveryId = await insertDelivery(id, { status: "failed" });
    for (const [method, path, body] of routes(id, deliveryId)) {
      found.push((await agent[method](path).send(body)).status);
    }
    return found;
  };

  it.each([
    ["Editor", 3],
    ["Reviewer", 2],
    ["Auditor", 4],
  ])("%s gets 403 on every route", async (role, roleId) => {
    const id = await insertEndpoint();
    const before = await stored(id);
    const { agent } = await signedIn(role, roleId);
    expect(await statuses(agent, id)).toEqual(Array(13).fill(403));
    expect(await rows(`SELECT * FROM webhook_endpoints`)).toEqual([before]);
  });

  it("nobody gets in without signing in", async () => {
    const agent = testRequest(await createTestApp());
    const id = await insertEndpoint();
    for (const status of await statuses(agent, id)) expect([400, 401]).toContain(status);
    expect(await stored(id)).toBeDefined();
  });

  it("a custom role needs the permission", async () => {
    const id = await insertEndpoint();
    const roleName = `Integrations ${Date.now()}`;
    const made = await admin.post("/api/roles").send({ name: roleName, description: "Custom" });
    const roleId = made.body.data.id as number;
    const { agent } = await signedIn(roleName, roleId);
    expect(await statuses(agent, id)).toEqual(Array(13).fill(403));

    const granted = await admin
      .put(`/api/roles/${roleId}/permissions`)
      .send({ permissions: [{ permission_key: "webhooks.admin", allowed: true }] });
    expect(granted.status).toBe(202);
    expect(await statuses(agent, id)).toEqual([
      ...[200, 200, 200, 201, 200, 200, 200],
      ...[200, 200, 202, 202, 202, 200],
    ]);
  });
});
