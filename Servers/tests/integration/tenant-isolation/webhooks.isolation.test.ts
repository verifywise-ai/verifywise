/**
 * Outbound webhooks across organizations: row-level security on the tables and
 * the links between them.
 *
 * PostgreSQL does not apply RLS to the table owner, which the isolation pack
 * runs as, so the row-level tests SET LOCAL ROLE to the non-owner runtime role.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../../database/db";
import { deleteOrganization } from "../../../services/superAdmin.service";
import { cleanupDatabase, seedTwoOrgsAndUsers, type TwoOrgsSeed, turnWebhooksOn } from "../helpers";
import { createTestApp, testRequest } from "../setup";

jest.setTimeout(60_000);

const APP_ROLE = "verifywise_app";
const TABLES = ["webhook_endpoints", "webhook_events", "webhook_deliveries", "webhook_attempts"];

/** Run `fn` as the runtime role scoped to `orgId`, then roll back. */
async function asAppRole<T>(orgId: number, fn: (t: Transaction) => Promise<T>): Promise<T> {
  const t = await sequelize.transaction();
  try {
    await sequelize.query(`SET LOCAL ROLE ${APP_ROLE}`, { transaction: t });
    await sequelize.query(`SET LOCAL app.current_org = '${orgId}'`, { transaction: t });
    return await fn(t);
  } finally {
    await t.rollback();
  }
}

async function insertEndpoint(orgId: number): Promise<number> {
  const [row] = await sequelize.query<{ id: number }>(
    `INSERT INTO webhook_endpoints (organization_id, name, url, event_types, secret)
     VALUES (:orgId, 'Receiver', 'https://example.com/hook', ARRAY['task.created'], 'x')
     RETURNING id`,
    { replacements: { orgId }, type: QueryTypes.SELECT },
  );
  return row.id;
}

async function insertEvent(
  orgId: number,
  id: string,
  overrides: { eventType?: string; recordId?: number | null } = {},
): Promise<void> {
  const { eventType = "task.created", recordId = 1 } = overrides;
  await sequelize.query(
    `INSERT INTO webhook_events
       (id, organization_id, event_type, record_type, record_id, source_tx, actor_type, occurred_at,
        fanned_out_at)
     VALUES (:id, :orgId, :eventType, 'task', :recordId, '1-1', 'system', now(), now())`,
    { replacements: { id, orgId, eventType, recordId } },
  );
}

async function insertDelivery(orgId: number, eventId: string, endpointId: number): Promise<number> {
  const [row] = await sequelize.query<{ id: number }>(
    `INSERT INTO webhook_deliveries (organization_id, event_id, endpoint_id)
     VALUES (:orgId, :eventId, :endpointId) RETURNING id`,
    { replacements: { orgId, eventId, endpointId }, type: QueryTypes.SELECT },
  );
  return row.id;
}

async function insertAttempt(orgId: number, deliveryId: number): Promise<void> {
  await sequelize.query(
    `INSERT INTO webhook_attempts (organization_id, delivery_id, started_at)
     VALUES (:orgId, :deliveryId, now())`,
    { replacements: { orgId, deliveryId } },
  );
}

interface SeededWebhook {
  endpointId: number;
  eventId: string;
  deliveryId: number;
}

/** One endpoint, event, delivery and attempt. */
async function seedWebhook(orgId: number): Promise<SeededWebhook> {
  const eventId = `evt_${orgId}`;
  const endpointId = await insertEndpoint(orgId);
  await insertEvent(orgId, eventId);
  const deliveryId = await insertDelivery(orgId, eventId, endpointId);
  await insertAttempt(orgId, deliveryId);
  return { endpointId, eventId, deliveryId };
}

async function count(table: string, orgId: number): Promise<number> {
  const [row] = await sequelize.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM ${table} WHERE organization_id = :orgId`,
    { replacements: { orgId }, type: QueryTypes.SELECT },
  );
  return row.n;
}

/** The name of the constraint a statement violates. */
async function violated(statement: Promise<unknown>): Promise<string> {
  try {
    await statement;
  } catch (error) {
    return (error as { original: { constraint: string } }).original.constraint;
  }
  throw new Error("The statement was accepted");
}

describe("Webhooks tenant isolation", () => {
  let seed: TwoOrgsSeed;
  let webhookA: SeededWebhook;
  let webhookB: SeededWebhook;

  beforeEach(async () => {
    await cleanupDatabase();
    seed = await seedTwoOrgsAndUsers();
    await turnWebhooksOn(seed.orgA, seed.orgB);
    webhookA = await seedWebhook(seed.orgA);
    webhookB = await seedWebhook(seed.orgB);
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  it.each(TABLES)("shows only the current organization's rows of %s", async (table) => {
    const rows = await asAppRole(seed.orgA, (transaction) =>
      sequelize.query<{ organization_id: number }>(`SELECT organization_id FROM ${table}`, {
        type: QueryTypes.SELECT,
        transaction,
      }),
    );
    expect(rows).toEqual([{ organization_id: seed.orgA }]);
  });

  it("refuses a row written for another organization", async () => {
    await expect(
      asAppRole(seed.orgA, (transaction) =>
        sequelize.query(
          `INSERT INTO webhook_endpoints (organization_id, name, url, event_types, secret)
           VALUES (:orgB, 'Planted', 'https://example.com/hook', ARRAY['task.created'], 'x')`,
          { replacements: { orgB: seed.orgB }, transaction },
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("a delivery cannot point at another organization's event", async () => {
    await insertEvent(seed.orgB, "evt_other", { recordId: 2 });
    expect(await violated(insertDelivery(seed.orgA, "evt_other", webhookA.endpointId))).toBe(
      "webhook_deliveries_event_org_fkey",
    );
  });

  it("a delivery cannot point at another organization's endpoint", async () => {
    await insertEvent(seed.orgA, "evt_own", { recordId: 2 });
    expect(await violated(insertDelivery(seed.orgA, "evt_own", webhookB.endpointId))).toBe(
      "webhook_deliveries_endpoint_org_fkey",
    );
  });

  it("an attempt cannot point at another organization's delivery", async () => {
    expect(await violated(insertAttempt(seed.orgA, webhookB.deliveryId))).toBe(
      "webhook_attempts_delivery_org_fkey",
    );
  });

  it("allows one event per record, type and source transaction", async () => {
    expect(await violated(insertEvent(seed.orgA, "evt_again"))).toBe("webhook_events_source_key");
  });

  it("allows one delivery per event and endpoint", async () => {
    expect(await violated(insertDelivery(seed.orgA, webhookA.eventId, webhookA.endpointId))).toBe(
      "webhook_deliveries_event_endpoint_key",
    );
  });

  it("keeps an endpoint when the user who created it is deleted", async () => {
    // Belongs to the other organization, whose endpoints do not name them.
    await sequelize.query(`UPDATE webhook_endpoints SET created_by = :userB WHERE id = :id`, {
      replacements: { userB: seed.userB, id: webhookA.endpointId },
    });
    await sequelize.query(`DELETE FROM users WHERE id = :userB`, {
      replacements: { userB: seed.userB },
    });
    const [endpoint] = await sequelize.query(
      `SELECT id, created_by FROM webhook_endpoints WHERE id = :id`,
      { replacements: { id: webhookA.endpointId }, type: QueryTypes.SELECT },
    );
    expect(endpoint).toEqual({ id: webhookA.endpointId, created_by: null });
  });

  it("requires a record id except for webhook.test", async () => {
    expect(await violated(insertEvent(seed.orgA, "evt_norecord", { recordId: null }))).toBe(
      "webhook_events_record_id_check",
    );
    await insertEvent(seed.orgA, "evt_test", { eventType: "webhook.test", recordId: null });
    expect(await count("webhook_events", seed.orgA)).toBe(2);
  });

  it("deleting an endpoint deletes its deliveries and attempts but not the event", async () => {
    await sequelize.query(`DELETE FROM webhook_endpoints WHERE id = :id`, {
      replacements: { id: webhookA.endpointId },
    });
    expect(await count("webhook_deliveries", seed.orgA)).toBe(0);
    expect(await count("webhook_attempts", seed.orgA)).toBe(0);
    expect(await count("webhook_events", seed.orgA)).toBe(1);
  });

  it("deleting an organization deletes its webhook rows", async () => {
    await deleteOrganization(seed.orgB);
    for (const table of TABLES) {
      expect(await count(table, seed.orgB)).toBe(0);
      expect(await count(table, seed.orgA)).toBe(1);
    }
  });

  describe("over the API", () => {
    const BASE = "/api/v1/webhook-endpoints";

    const adminOfA = async () =>
      testRequest(
        await createTestApp({
          bypassAuth: true,
          mockUser: { userId: seed.userA, organizationId: seed.orgA, role: "Admin" },
        }),
      );
    /** Everything stored for an organization. */
    const snapshot = (orgId: number) =>
      Promise.all(
        TABLES.map((table) =>
          sequelize.query(`SELECT * FROM ${table} WHERE organization_id = :orgId ORDER BY id`, {
            replacements: { orgId },
            type: QueryTypes.SELECT,
          }),
        ),
      );

    it("lists only the caller's endpoints", async () => {
      const { body } = await (await adminOfA()).get(BASE);
      expect(body.data.map(({ id }: { id: number }) => id)).toEqual([webhookA.endpointId]);
    });

    it.each([
      ["get", "", undefined],
      ["patch", "", { name: "Taken over" }],
      ["patch", "", { status: "paused" }],
      ["patch", "", { url: "https://elsewhere.example.com/", header: null }],
      ["post", "/secret", undefined],
      ["delete", "/previous-secret", undefined],
      ["delete", "", undefined],
    ] as const)("%s /:id%s with %j answers 404 for another organization's id", async (...route) => {
      const [method, path, body] = route;
      const before = await snapshot(seed.orgB);
      const admin = await adminOfA();
      const answer = await admin[method](`${BASE}/${webhookB.endpointId}${path}`).send(body);
      expect(answer.status).toBe(404);
      expect(answer.body.data).toEqual({ message: "Webhook not found.", code: "not_found" });
      expect(await snapshot(seed.orgB)).toEqual(before);
      // The same request with an id of their own goes through.
      const own = await admin[method](`${BASE}/${webhookA.endpointId}${path}`).send(body);
      expect(own.status).toBe(200);
    });

    describe("deliveries", () => {
      const send = async (method: "get" | "post", path: string, body?: object) =>
        (await adminOfA())[method](`${BASE}/${path}`).send(body);
      const expectNotFound = (answer: any, code: "not_found" | "delivery_not_found") => {
        expect(answer.status).toBe(404);
        expect(answer.body.data.code).toBe(code);
      };
      const ENDPOINT_ROUTES = [
        ["get", "deliveries", undefined, 200],
        ["post", "deliveries/resend-failed", { days: 30 }, 202],
        ["post", "test", undefined, 202],
      ] as const;
      const DELIVERY_ROUTES = [
        ["get", "", 200],
        ["post", "/resend", 202],
      ] as const;

      beforeEach(async () => {
        await sequelize.query(`UPDATE webhook_deliveries SET status = 'failed'`);
        await sequelize.query(`UPDATE webhook_events SET body = 'body of ' || id`);
      });

      it.each(ENDPOINT_ROUTES)(
        "%s /:id/%s answers 404 for another organization's id",
        async (method, path, body, ok) => {
          const before = await snapshot(seed.orgB);
          expectNotFound(await send(method, `${webhookB.endpointId}/${path}`, body), "not_found");
          expect(await snapshot(seed.orgB)).toEqual(before);

          const own = await send(method, `${webhookA.endpointId}/${path}`, body);
          expect(own.status).toBe(ok);
          expect(own.text).not.toContain(webhookB.eventId);
          expect(await snapshot(seed.orgB)).toEqual(before);
        },
      );

      it.each(DELIVERY_ROUTES)(
        "%s /:id/deliveries/:deliveryId%s needs an endpoint and a delivery that belong together",
        async (method, path, ok) => {
          const second = await insertEndpoint(seed.orgA);
          const before = [await snapshot(seed.orgA), await snapshot(seed.orgB)];
          const at = (endpointId: number, deliveryId: number) =>
            send(method, `${endpointId}/deliveries/${deliveryId}${path}`);
          // The other organization's delivery under an own endpoint, and the other way around.
          expectNotFound(await at(webhookA.endpointId, webhookB.deliveryId), "delivery_not_found");
          expectNotFound(await at(webhookB.endpointId, webhookA.deliveryId), "not_found");
          expectNotFound(await at(webhookB.endpointId, webhookB.deliveryId), "not_found");
          // An own delivery under another own endpoint.
          expectNotFound(await at(second, webhookA.deliveryId), "delivery_not_found");
          expect([await snapshot(seed.orgA), await snapshot(seed.orgB)]).toEqual(before);

          expect((await at(webhookA.endpointId, webhookA.deliveryId)).status).toBe(ok);
          expect(await snapshot(seed.orgB)).toEqual(before[1]);
        },
      );
    });

    it("an id of another organization does not hand out the caller's events", async () => {
      const pending = () =>
        sequelize.query(`SELECT id FROM webhook_events WHERE fanned_out_at IS NULL`, {
          type: QueryTypes.SELECT,
        });
      await sequelize.query(`DELETE FROM webhook_deliveries`);
      await sequelize.query(`UPDATE webhook_events SET fanned_out_at = NULL`);
      const before = await pending();
      expect(before).toHaveLength(2);
      const admin = await adminOfA();
      const answer = await admin.patch(`${BASE}/${webhookB.endpointId}`).send({ status: "paused" });
      expect(answer.status).toBe(404);
      expect(await pending()).toEqual(before);
    });

    it("a create goes to the caller's organization", async () => {
      const before = await snapshot(seed.orgB);
      const body = { name: "Own", url: "https://example.com/", event_types: ["task.created"] };
      expect((await (await adminOfA()).post(BASE).send(body)).status).toBe(201);
      expect(await count("webhook_endpoints", seed.orgA)).toBe(2);
      expect(await snapshot(seed.orgB)).toEqual(before);
    });
  });
});
