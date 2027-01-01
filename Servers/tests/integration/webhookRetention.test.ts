jest.setTimeout(120000);

/** The daily cleanup of webhook events, with their deliveries and attempts. */

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { runWebhookRetentionAllOrgs } from "../../services/automations/actions/webhookRetention";
import { newWebhookEventId } from "../../services/webhooks/webhookEvents";
import * as deliveryState from "../../utils/webhookDelivery.utils";
import { cleanupDatabase, createTestOrganization } from "./helpers";

const migration = require("../../database/migrations/20261231150000-data-retention-webhook-events");

let orgA: number;
let orgB: number;

const rows = <T extends object = any>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });

/** An event of this age with a delivery and an attempt. */
async function addEvent(org: number, ageDays: number): Promise<string> {
  const id = newWebhookEventId();
  await sequelize.query(
    `INSERT INTO webhook_events
       (id, organization_id, event_type, record_type, record_id, source_tx, actor_type, occurred_at)
     VALUES (:id, :org, 'task.created', 'task', 1, :id, 'system',
             now() - make_interval(hours => 24 * :ageDays));`,
    { replacements: { id, org, ageDays } },
  );
  const [endpoint] = await rows<{ id: number }>(
    `INSERT INTO webhook_endpoints (organization_id, name, url, event_types, secret)
     VALUES (:org, 'Receiver', 'https://example.com', ARRAY['task.created'], 'enc') RETURNING id`,
    { org },
  );
  const [delivery] = await rows<{ id: number }>(
    `INSERT INTO webhook_deliveries (organization_id, event_id, endpoint_id, status)
     VALUES (:org, :id, :endpointId, 'succeeded') RETURNING id`,
    { org, id, endpointId: endpoint.id },
  );
  await sequelize.query(
    `INSERT INTO webhook_attempts (organization_id, delivery_id, started_at)
     VALUES (:org, :deliveryId, now())`,
    { replacements: { org, deliveryId: delivery.id } },
  );
  return id;
}

/** The events that are left, with the number of their deliveries and attempts. */
const left = async () =>
  (
    await rows(
      `SELECT e.id, count(d.id)::int AS deliveries, count(a.id)::int AS attempts
         FROM webhook_events e
         LEFT JOIN webhook_deliveries d ON d.event_id = e.id
         LEFT JOIN webhook_attempts a ON a.delivery_id = d.id
        GROUP BY e.id ORDER BY e.id`,
    )
  ).map(({ id, deliveries, attempts }) => [id, deliveries, attempts]);

const runs = () =>
  rows(
    `SELECT organization_id, deleted_count::int AS deleted, status, error,
            round(extract(epoch FROM now() - cutoff) / 86400)::int AS days
       FROM data_retention_runs WHERE record_type = 'webhook_events' ORDER BY organization_id`,
  );

beforeEach(async () => {
  orgA = await createTestOrganization("Organization A");
  orgB = await createTestOrganization("Organization B");
});

afterEach(async () => {
  jest.restoreAllMocks();
  await sequelize.query(`DELETE FROM organizations WHERE id IN (:ids)`, {
    replacements: { ids: [orgA, orgB] },
  });
  await cleanupDatabase();
});

afterAll(() => sequelize.close());

it("deletes events older than 30 days with their deliveries and attempts, and records it", async () => {
  await addEvent(orgA, 31);
  const recentA = await addEvent(orgA, 29);
  const recentB = await addEvent(orgB, 29);

  await runWebhookRetentionAllOrgs();

  expect(await left()).toEqual([recentA, recentB].sort().map((id) => [id, 1, 1]));
  expect(await rows(`SELECT 1 FROM webhook_deliveries`)).toHaveLength(2);
  expect(await rows(`SELECT 1 FROM webhook_attempts`)).toHaveLength(2);
  const run = { status: "success", error: null, days: 30 };
  expect(await runs()).toEqual([
    { organization_id: orgA, deleted: 1, ...run },
    { organization_id: orgB, deleted: 0, ...run },
  ]);
});

it("ends as a success after one batch when every old event is being sent", async () => {
  const kept = await addEvent(orgA, 31);
  await sequelize.query(
    `UPDATE webhook_deliveries
        SET status = 'pending', lease_until = now() + interval '1 minute',
            lease_token = gen_random_uuid()
      WHERE event_id = :kept`,
    { replacements: { kept } },
  );
  const prune = jest.spyOn(deliveryState, "pruneWebhookEvents");

  await runWebhookRetentionAllOrgs();

  expect(await left()).toEqual([[kept, 1, 1]]);
  expect(prune.mock.calls.filter(([org]) => org === orgA)).toHaveLength(1);
  expect((await runs())[0]).toMatchObject({ organization_id: orgA, deleted: 0, status: "success" });
});

it("leaves an organization alone when its own cleanup fails, and cleans the other", async () => {
  const kept = await addEvent(orgA, 31);
  await addEvent(orgB, 31);
  const { pruneWebhookEvents } = deliveryState;
  jest
    .spyOn(deliveryState, "pruneWebhookEvents")
    .mockImplementation((org, ...rest) =>
      org === orgA ? Promise.reject(new Error("deadlock")) : pruneWebhookEvents(org, ...rest),
    );

  await runWebhookRetentionAllOrgs();

  expect(await left()).toEqual([[kept, 1, 1]]);
  expect((await runs()).map(({ status }) => status)).toEqual(["failed", "success"]);
});

it("can roll the record type back and forth", async () => {
  await runWebhookRetentionAllOrgs();
  const queryInterface = sequelize.getQueryInterface();
  await migration.down(queryInterface);
  try {
    expect(await runs()).toEqual([]);
  } finally {
    await migration.up(queryInterface);
  }
  await runWebhookRetentionAllOrgs();
  expect(await runs()).toHaveLength(2);
});
