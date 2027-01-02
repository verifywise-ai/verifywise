/**
 * The deliveries of a webhook endpoint, as its Admins see and resend them. Every
 * function runs in the caller's transaction (withOrganizationScope). What changes
 * a delivery expects the caller to hold the lock of the endpoint
 * (lockWebhookEndpoint). That is also what saving a result takes first.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { WEBHOOK_SOURCE_TX } from "../services/webhooks/captureWebhookEvents";
import type { WebhookErrorReason } from "../services/webhooks/sendWebhook";
import type { StoredWebhookEvent } from "../services/webhooks/webhookPayload";
import { WEBHOOK_TEST_ATTEMPTS, WEBHOOK_TEST_EVENT } from "../services/webhooks/webhookEvents";

export const WEBHOOK_DELIVERY_STATUSES = ["pending", "succeeded", "failed", "cancelled"] as const;
export type WebhookDeliveryStatus = (typeof WEBHOOK_DELIVERY_STATUSES)[number];

/**
 * A delivery as the API shows it. The last two are of the latest attempt, null
 * before the first. A resent delivery that waits still has those from before.
 */
export interface WebhookDeliveryRow {
  id: number;
  event_id: string;
  event_type: string;
  status: WebhookDeliveryStatus;
  attempt_count: number;
  max_attempts: number;
  next_attempt_at: Date | null;
  created_at: Date;
  finished_at: Date | null;
  last_status_code: number | null;
  last_error_reason: WebhookErrorReason | null;
}

export interface WebhookAttemptRow {
  started_at: Date;
  duration_ms: number;
  status_code: number | null;
  error_reason: WebhookErrorReason | null;
  /** True for a test, and for the first attempt after a resend. */
  manual: boolean;
}

export interface WebhookDeliveryFilter {
  status: WebhookDeliveryStatus | null;
  eventType: string | null;
  limit: number;
  offset: number;
}

/** What decides whether a delivery can be sent again. */
export interface ResendState {
  status: WebhookDeliveryStatus;
  event_type: string;
  has_body: boolean;
  too_old: boolean;
}

/** One delivery is sent at a time, so the ids of its attempts are in order. */
const lastAttempt = (column: string): string =>
  `(SELECT a.${column} FROM webhook_attempts a
     WHERE a.organization_id = d.organization_id AND a.delivery_id = d.id
     ORDER BY a.id DESC LIMIT 1)`;

const COLUMNS = `d.id, d.event_id, e.event_type, d.status, d.attempt_count, d.max_attempts,
  d.next_attempt_at, d.created_at, d.finished_at,
  ${lastAttempt("status_code")} AS last_status_code,
  ${lastAttempt("error_reason")} AS last_error_reason`;

const EVENT_OF_DELIVERY = `e.organization_id = d.organization_id AND e.id = d.event_id`;

const select = <T extends object>(
  sql: string,
  replacements: Record<string, unknown>,
  transaction: Transaction,
): Promise<T[]> => sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT, transaction });

/** One page, newest first, and how many there are in all. */
export const listWebhookDeliveries = async (
  organizationId: number,
  endpointId: number,
  { status, eventType, limit, offset }: WebhookDeliveryFilter,
  transaction: Transaction,
): Promise<{ deliveries: WebhookDeliveryRow[]; total: number }> => {
  const matching = `FROM webhook_deliveries d JOIN webhook_events e ON ${EVENT_OF_DELIVERY}
    WHERE d.organization_id = :organizationId AND d.endpoint_id = :endpointId
      ${status ? "AND d.status = :status" : ""}
      ${eventType ? "AND e.event_type = :eventType" : ""}`;
  const replacements = { organizationId, endpointId, status, eventType, limit, offset };
  const [{ total }] = await select<{ total: number }>(
    `SELECT count(*)::int AS total ${matching}`,
    replacements,
    transaction,
  );
  const deliveries = await select<WebhookDeliveryRow>(
    `SELECT ${COLUMNS} ${matching}
      ORDER BY d.created_at DESC, d.id DESC LIMIT :limit OFFSET :offset`,
    replacements,
    transaction,
  );
  return { deliveries, total };
};

/** With the body that is sent. It is null until the event is handed out. */
export const getWebhookDelivery = async (
  organizationId: number,
  endpointId: number,
  deliveryId: number,
  transaction: Transaction,
): Promise<(WebhookDeliveryRow & { body: string | null }) | undefined> => {
  const [row] = await select<WebhookDeliveryRow & { body: string | null }>(
    `SELECT ${COLUMNS}, e.body
       FROM webhook_deliveries d JOIN webhook_events e ON ${EVENT_OF_DELIVERY}
      WHERE d.organization_id = :organizationId AND d.endpoint_id = :endpointId AND d.id = :deliveryId`,
    { organizationId, endpointId, deliveryId },
    transaction,
  );
  return row;
};

/** Oldest first. */
export const listWebhookAttempts = (
  organizationId: number,
  deliveryId: number,
  transaction: Transaction,
): Promise<WebhookAttemptRow[]> =>
  select(
    `SELECT started_at, duration_ms, status_code, error_reason, manual
       FROM webhook_attempts
      WHERE organization_id = :organizationId AND delivery_id = :deliveryId
      ORDER BY id`,
    { organizationId, deliveryId },
    transaction,
  );

/** Stores a test event, which is handed out already, and its delivery: one attempt, due now. */
export const insertTestDelivery = async (
  organizationId: number,
  endpointId: number,
  event: StoredWebhookEvent,
  body: string,
  transaction: Transaction,
): Promise<number> => {
  const [{ id }] = await select<{ id: number }>(
    `WITH event AS (
       INSERT INTO webhook_events
         (id, organization_id, event_type, record_type, record_id, source_tx, actor_type, actor_id,
          occurred_at, body, fanned_out_at)
       VALUES (:eventId, :organizationId, :eventType, :recordType, :recordId, ${WEBHOOK_SOURCE_TX},
               :actorType, :actorId, :occurredAt, :body, now())
       RETURNING id, organization_id)
     INSERT INTO webhook_deliveries
       (organization_id, event_id, endpoint_id, max_attempts, next_attempt_at)
     SELECT organization_id, id, :endpointId, ${WEBHOOK_TEST_ATTEMPTS}, now() FROM event
     RETURNING id`,
    {
      organizationId,
      endpointId,
      eventId: event.id,
      eventType: event.event_type,
      recordType: event.record_type,
      recordId: event.record_id,
      actorType: event.actor_type,
      actorId: event.actor_id,
      occurredAt: event.occurred_at,
      body,
    },
    transaction,
  );
  return id;
};

/** Hours, as a day of `interval` is not always 24 of them. */
const SINCE = `now() - :days * interval '24 hours'`;

/** Locks the delivery, so that the cleanup does not delete it before it is started over. */
export const lockForResend = async (
  organizationId: number,
  endpointId: number,
  deliveryId: number,
  days: number,
  transaction: Transaction,
): Promise<ResendState | undefined> => {
  const [row] = await select<ResendState>(
    `SELECT d.status, e.event_type, e.body IS NOT NULL AS has_body,
            e.occurred_at < ${SINCE} AS too_old
       FROM webhook_deliveries d JOIN webhook_events e ON ${EVENT_OF_DELIVERY}
      WHERE d.organization_id = :organizationId AND d.endpoint_id = :endpointId AND d.id = :deliveryId
        FOR UPDATE OF d`,
    { organizationId, endpointId, deliveryId, days },
    transaction,
  );
  return row;
};

/** Earlier attempts stay. `resent` makes the next one count as manual. */
const START_OVER = `UPDATE webhook_deliveries d
    SET status = 'pending', attempt_count = 0, next_attempt_at = now(), finished_at = NULL,
        lease_until = NULL, lease_token = NULL, resent = true
   FROM webhook_events e
  WHERE ${EVENT_OF_DELIVERY} AND d.organization_id = :organizationId AND d.endpoint_id = :endpointId`;

/** Only for a delivery that lockForResend showed to be over. */
export const startDeliveryOver = async (
  organizationId: number,
  endpointId: number,
  deliveryId: number,
  transaction: Transaction,
): Promise<WebhookDeliveryRow> => {
  const [row] = await select<WebhookDeliveryRow>(
    `${START_OVER} AND d.id = :deliveryId RETURNING ${COLUMNS}`,
    { organizationId, endpointId, deliveryId },
    transaction,
  );
  return row;
};

/** Every failed or cancelled delivery of the last days that can be sent again. Returns how many. */
export const startFailedDeliveriesOver = async (
  organizationId: number,
  endpointId: number,
  days: number,
  transaction: Transaction,
): Promise<number> => {
  const [{ resent }] = await select<{ resent: number }>(
    `WITH started AS (
       ${START_OVER}
         AND d.status IN ('failed', 'cancelled') AND e.occurred_at >= ${SINCE}
         AND e.event_type <> :testEvent AND e.body IS NOT NULL
       RETURNING d.id)
     SELECT count(*)::int AS resent FROM started`,
    { organizationId, endpointId, days, testEvent: WEBHOOK_TEST_EVENT },
    transaction,
  );
  return resent;
};
