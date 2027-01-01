/**
 * The state of webhook deliveries. Every function works on one organization,
 * in short transactions, and none of them sends anything.
 *
 * Locks are taken in the order that webhookSwitch.utils.ts gives: events, the
 * switch of the organization, endpoints, deliveries. Claims and results lock only
 * one endpoint per transaction. Pruning leaves the order: deleting an event locks
 * its deliveries without the endpoint. It can deadlock with a result that turns an
 * endpoint off, and with an Admin who turns one back on, deletes it, resends its
 * deliveries or turns webhooks on or off. PostgreSQL then ends one of the two, and
 * the Admin's change is tried once more.
 */

import { randomUUID } from "node:crypto";
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { nextAttemptDelayMs } from "../services/webhooks/retrySchedule";
import type { SendResult } from "../services/webhooks/sendWebhook";
import { WEBHOOK_TEST_ATTEMPTS, WEBHOOK_TEST_EVENT } from "../services/webhooks/webhookEvents";
import { StoredWebhookEvent, webhookBody } from "../services/webhooks/webhookPayload";
import logger from "./logger/fileLogger";
import { withOrganizationScope } from "./rlsScope.utils";
import { lockAllWebhookEndpoints } from "./webhookEndpoint.utils";
import { areWebhooksOn, lockWebhookSwitch, WEBHOOKS_ON } from "./webhookSwitch.utils";

export interface ClaimedDelivery {
  id: number;
  endpointId: number;
  eventId: string;
  eventType: string;
  /** Includes the attempt this claim is for. */
  attemptCount: number;
  maxAttempts: number;
  leaseToken: string;
  body: string;
  url: string;
  /** Still encrypted, like the previous secret and the header value. */
  secret: string;
  /** Null once its time to sign has passed. */
  previousSecret: string | null;
  headerName: string | null;
  headerValue: string | null;
}

type TurnOffReason = "failing" | "gone";

export interface FinishOutcome {
  /** False when another worker holds the delivery by now, or it is over. */
  saved: boolean;
  nextAttemptAt: Date | null;
  /** Set only for the call that turned the endpoint off. */
  turnedOff: TurnOffReason | null;
}

export interface TurnedOffEndpoint {
  endpointId: number;
  reason: TurnOffReason;
}

const FAN_OUT_BATCH = 200;
const PLACES_PER_ENDPOINT = 5;
const LEASE_SECONDS = 60;
const TURN_OFF_AFTER_DAYS = 5;

// SQL conditions. `d` is a delivery, `e` its event and `p` its endpoint.

/** Not over, and no request in flight. */
const IDLE = `(d.status = 'pending' AND (d.lease_until IS NULL OR d.lease_until <= now()))`;

/** Waits for an attempt, now or later. */
const WAITING = `(${IDLE} AND d.attempt_count < d.max_attempts)`;

const DUE = `(${WAITING} AND d.next_attempt_at <= now())`;

/** The worker stopped during the last attempt. */
const CRASHED_FOR_GOOD = `(d.status = 'pending' AND d.attempt_count >= d.max_attempts
  AND d.lease_until <= now())`;

/** Only tests have this many attempts, which leaves out the others before the join to `e`. */
const IS_TEST = `(d.max_attempts = ${WEBHOOK_TEST_ATTEMPTS} AND e.event_type = '${WEBHOOK_TEST_EVENT}')`;

/** An Admin may test a webhook that is paused or turned off. */
const MAY_BE_SENT = `(p.status = 'enabled' OR e.event_type = '${WEBHOOK_TEST_EVENT}')`;

/** Joined to `p`. An aggregate, so that it is counted once per endpoint and not per delivery. */
const IN_FLIGHT = `LATERAL (SELECT count(*)::int AS requests FROM webhook_deliveries l
  WHERE l.organization_id = p.organization_id AND l.endpoint_id = p.id
    AND l.status = 'pending' AND l.lease_until > now()) in_flight`;

/** The latest attempt got no answer. */
const SILENT = `(COALESCE(p.last_error_reason, '') IN ('timeout', 'connection', 'dns'))`;

/** One request at a time shows whether a silent receiver is back. */
const PLACES = `(CASE WHEN ${SILENT} THEN 1 ELSE ${PLACES_PER_ENDPOINT} END)`;

const DELIVERIES = `webhook_deliveries d
  JOIN webhook_events e ON e.id = d.event_id AND e.organization_id = d.organization_id
  JOIN webhook_endpoints p ON p.id = d.endpoint_id AND p.organization_id = d.organization_id`;

/** What every ending has in common, as SET entries. */
const ENDED = `finished_at = now(), next_attempt_at = NULL, lease_until = NULL, lease_token = NULL`;

interface FanOutCounts {
  /** Handled, including those that no endpoint wants. */
  events: number;
  /** Created. */
  deliveries: number;
}

const fanOutBatch = async (
  organizationId: number,
  transaction: Transaction,
): Promise<FanOutCounts> => {
  const events = await sequelize.query<StoredWebhookEvent>(
    `SELECT id, event_type, record_type, record_id, changed_fields, actor_type, actor_id,
            subject_type, subject_id, occurred_at
       FROM webhook_events
      WHERE organization_id = :organizationId AND fanned_out_at IS NULL
        AND event_type <> '${WEBHOOK_TEST_EVENT}'
      ORDER BY occurred_at, id LIMIT ${FAN_OUT_BATCH}
        FOR UPDATE SKIP LOCKED`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  );
  if (events.length === 0) return { events: 0, deliveries: 0 };

  // The lock waits for an endpoint that is being turned off. Its waiting
  // deliveries are cancelled there, and one created now would be left behind.
  // The same goes for the switch. Events from before it was turned on go to nobody.
  const on = await lockWebhookSwitch(organizationId, transaction);
  const deliveries = on
    ? await sequelize.query(
        `INSERT INTO webhook_deliveries (organization_id, event_id, endpoint_id, next_attempt_at)
     SELECT e.organization_id, e.id, p.id, now()
       FROM webhook_events e
       JOIN webhook_endpoints p
         ON p.organization_id = e.organization_id AND p.status = 'enabled'
        AND e.event_type = ANY (p.event_types) AND p.created_at <= e.occurred_at
      WHERE e.organization_id = :organizationId AND e.id IN (:eventIds)
        AND e.occurred_at >= (SELECT max(s.webhooks_enabled_at) FROM feature_settings s
                               WHERE s.organization_id = :organizationId AND s.webhooks_enabled)
        FOR SHARE OF p
     RETURNING id`,
        {
          replacements: { organizationId, eventIds: events.map(({ id }) => id) },
          type: QueryTypes.SELECT,
          transaction,
        },
      )
    : [];
  await sequelize.query(
    `UPDATE webhook_events e SET body = b.body, fanned_out_at = now()
       FROM jsonb_to_recordset(CAST(:bodies AS jsonb)) AS b(id text, body text)
      WHERE e.organization_id = :organizationId AND e.id = b.id`,
    {
      replacements: {
        organizationId,
        bodies: JSON.stringify(
          events.map((event) => ({ id: event.id, body: webhookBody(event, organizationId) })),
        ),
      },
      transaction,
    },
  );
  return { events: events.length, deliveries: deliveries.length };
};

/**
 * Creates the deliveries of the stored events, one per endpoint that wants
 * the event, and writes the request bodies. None while webhooks are off.
 */
export const fanOutWebhookEvents = async (organizationId: number): Promise<FanOutCounts> => {
  const total: FanOutCounts = { events: 0, deliveries: 0 };
  for (;;) {
    const batch = await withOrganizationScope(organizationId, (transaction) =>
      fanOutBatch(organizationId, transaction),
    );
    total.events += batch.events;
    total.deliveries += batch.deliveries;
    if (batch.events < FAN_OUT_BATCH) return total;
  }
};

interface LockedEndpoint {
  status: "enabled" | "paused" | "disabled";
  /** It has had no success for as long as it takes to be turned off. */
  failingForDays: boolean;
}

/** Undefined when the endpoint was deleted. */
const lockEndpoint = async (
  organizationId: number,
  endpointId: number,
  transaction: Transaction,
): Promise<LockedEndpoint | undefined> => {
  const [endpoint] = await sequelize.query<LockedEndpoint>(
    `SELECT status,
            COALESCE(failing_since <= now() - interval '${TURN_OFF_AFTER_DAYS} days', false)
              AS "failingForDays"
       FROM webhook_endpoints
      WHERE organization_id = :organizationId AND id = :endpointId
        FOR NO KEY UPDATE`,
    { replacements: { organizationId, endpointId }, type: QueryTypes.SELECT, transaction },
  );
  return endpoint;
};

/**
 * The endpoint to serve next: fewest requests in flight, then those that
 * answer before silent ones, then longest waiting.
 *
 * One branch for endpoints that are on and one for the others, of which only
 * tests may be sent. With MAY_BE_SENT for both, a claim reads the whole backlog
 * of an endpoint that is paused, with its events.
 */
const pickEndpoint = async (
  organizationId: number,
  skippedIds: number[],
  transaction: Transaction,
): Promise<number | null> => {
  const [endpoint] = await sequelize.query<{ id: number }>(
    `SELECT p.id
       FROM webhook_endpoints p
      CROSS JOIN ${IN_FLIGHT}
      CROSS JOIN LATERAL (
        (SELECT d.next_attempt_at
           FROM webhook_deliveries d
          WHERE p.status = 'enabled'
            AND d.organization_id = p.organization_id AND d.endpoint_id = p.id AND ${DUE}
          ORDER BY d.next_attempt_at LIMIT 1)
        UNION ALL
        (SELECT d.next_attempt_at
           FROM webhook_deliveries d
           JOIN webhook_events e ON e.id = d.event_id AND e.organization_id = d.organization_id
          WHERE p.status <> 'enabled'
            AND d.organization_id = p.organization_id AND d.endpoint_id = p.id
            AND ${DUE} AND ${IS_TEST}
          ORDER BY d.next_attempt_at LIMIT 1)) oldest
      WHERE p.organization_id = :organizationId AND p.id <> ALL (ARRAY[:skippedIds]::int[])
        AND in_flight.requests < ${PLACES} AND ${WEBHOOKS_ON}
      ORDER BY in_flight.requests, ${SILENT}, oldest.next_attempt_at, p.id LIMIT 1`,
    { replacements: { organizationId, skippedIds }, type: QueryTypes.SELECT, transaction },
  );
  return endpoint?.id ?? null;
};

/**
 * The id of the oldest due delivery of an endpoint that meets `condition`.
 * Ordered by the due time alone, which idx_webhook_deliveries_endpoint_due holds:
 * with anything else in the order, each claim would sort all that is due, and a
 * resend can make tens of thousands due at the same time.
 */
const oldestDue = async (
  organizationId: number,
  endpointId: number,
  condition: string,
  transaction: Transaction,
): Promise<number | undefined> => {
  const [delivery] = await sequelize.query<{ id: number }>(
    `SELECT d.id FROM ${DELIVERIES}
      WHERE d.organization_id = :organizationId AND d.endpoint_id = :endpointId
        AND ${DUE} AND ${condition}
      ORDER BY d.next_attempt_at LIMIT 1
        FOR UPDATE OF d SKIP LOCKED`,
    { replacements: { organizationId, endpointId }, type: QueryTypes.SELECT, transaction },
  );
  return delivery?.id;
};

/**
 * Claims the oldest due delivery of an endpoint, if it still has a place for
 * one. A webhook.test goes first: an Admin is waiting for its result.
 */
const claimFrom = async (
  organizationId: number,
  endpointId: number,
  transaction: Transaction,
): Promise<ClaimedDelivery | null> => {
  await lockEndpoint(organizationId, endpointId, transaction);
  // A statement of its own: only one that starts after the lock was granted
  // sees the leases taken by the claim it waited for, or that webhooks are off.
  const free = await sequelize.query(
    `SELECT 1 FROM webhook_endpoints p CROSS JOIN ${IN_FLIGHT}
      WHERE p.organization_id = :organizationId AND p.id = :endpointId
        AND in_flight.requests < ${PLACES} AND ${WEBHOOKS_ON}`,
    { replacements: { organizationId, endpointId }, type: QueryTypes.SELECT, transaction },
  );
  if (free.length === 0) return null;

  const deliveryId =
    (await oldestDue(organizationId, endpointId, IS_TEST, transaction)) ??
    (await oldestDue(organizationId, endpointId, MAY_BE_SENT, transaction));
  if (!deliveryId) return null;

  // clock_timestamp(), as now() is from before the wait for the lock.
  const [claimed] = await sequelize.query<ClaimedDelivery>(
    `UPDATE webhook_deliveries d
        SET attempt_count = d.attempt_count + 1, lease_token = :leaseToken,
            lease_until = clock_timestamp() + interval '${LEASE_SECONDS} seconds'
       FROM webhook_events e, webhook_endpoints p
      WHERE d.organization_id = :organizationId AND d.id = :deliveryId
        AND e.organization_id = d.organization_id AND e.id = d.event_id
        AND p.organization_id = d.organization_id AND p.id = d.endpoint_id
      RETURNING d.id, p.id AS "endpointId", e.id AS "eventId", e.event_type AS "eventType",
        d.attempt_count AS "attemptCount", d.max_attempts AS "maxAttempts",
        d.lease_token AS "leaseToken", e.body, p.url, p.secret,
        CASE WHEN p.previous_secret_expires_at > now() THEN p.previous_secret END
          AS "previousSecret",
        p.header_name AS "headerName", p.header_value AS "headerValue"`,
    {
      replacements: { organizationId, deliveryId, leaseToken: randomUUID() },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return claimed;
};

/**
 * Takes one due delivery for 60 seconds and counts the attempt, or returns
 * null when nothing can be sent now.
 */
export const claimWebhookDelivery = async (
  organizationId: number,
): Promise<ClaimedDelivery | null> => {
  const skippedIds: number[] = [];
  for (;;) {
    // One transaction per endpoint tried. Keeping the lock of a full endpoint
    // while waiting for the next could deadlock with another claim.
    const { endpointId, claimed } = await withOrganizationScope(
      organizationId,
      async (transaction) => {
        const endpointId = await pickEndpoint(organizationId, skippedIds, transaction);
        const claimed =
          endpointId === null ? null : await claimFrom(organizationId, endpointId, transaction);
        return { endpointId, claimed };
      },
    );
    if (claimed || endpointId === null) return claimed;
    skippedIds.push(endpointId);
  }
};

/**
 * Cancels what the endpoint has waiting, for an endpoint the caller has locked.
 * Tests stay, and so does a delivery with a request in flight.
 */
export const cancelIdleDeliveries = async (
  organizationId: number,
  endpointId: number,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE webhook_deliveries d SET status = 'cancelled', ${ENDED}
       FROM webhook_events e
      WHERE d.organization_id = :organizationId AND d.endpoint_id = :endpointId
        AND ${IDLE}
        AND e.organization_id = d.organization_id AND e.id = d.event_id
        AND e.event_type <> '${WEBHOOK_TEST_EVENT}'`,
    { replacements: { organizationId, endpointId }, transaction },
  );
};

/**
 * Cancels what the organization has waiting, tests included, for a caller that
 * has locked its endpoints. With `inFlight` also what is being sent: the result
 * of that request is then not saved.
 */
export const cancelPendingDeliveries = async (
  organizationId: number,
  { inFlight }: { inFlight: boolean },
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE webhook_deliveries d SET status = 'cancelled', ${ENDED}
      WHERE d.organization_id = :organizationId AND ${inFlight ? "d.status = 'pending'" : IDLE}`,
    { replacements: { organizationId }, transaction },
  );
};

/**
 * Cancels what a worker that stopped has left behind since webhooks were turned
 * off. Only reads while they are on.
 */
export const cancelDeliveriesWhileOff = (organizationId: number): Promise<void> =>
  withOrganizationScope(organizationId, async (transaction) => {
    if (await areWebhooksOn(organizationId, transaction)) return;
    // Turning webhooks on locks the endpoints too, so "off" is read again under the lock.
    await lockAllWebhookEndpoints(organizationId, transaction);
    if (await areWebhooksOn(organizationId, transaction)) return;
    await cancelPendingDeliveries(organizationId, { inFlight: false }, transaction);
  });

/**
 * Makes what waits for a later attempt due now, for an endpoint the caller has
 * locked. Attempts stay counted, what is due already keeps its turn, and a
 * delivery with a request in flight is left alone.
 */
export const makeWaitingDeliveriesDue = async (
  organizationId: number,
  endpointId: number,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE webhook_deliveries d SET next_attempt_at = now()
      WHERE d.organization_id = :organizationId AND d.endpoint_id = :endpointId
        AND ${WAITING} AND d.next_attempt_at > now()`,
    { replacements: { organizationId, endpointId }, transaction },
  );
};

/**
 * Turns off an endpoint that the caller has locked and found on, and cancels
 * what waits for it. A request in flight still gets to save its result.
 */
const turnOff = async (
  organizationId: number,
  endpointId: number,
  reason: TurnOffReason,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE webhook_endpoints
        SET status = 'disabled', disabled_reason = :reason, updated_at = now()
      WHERE organization_id = :organizationId AND id = :endpointId`,
    { replacements: { organizationId, endpointId, reason }, transaction },
  );
  await cancelIdleDeliveries(organizationId, endpointId, transaction);
};

/** Only these answers may ask us to come back later. */
const RETRY_AFTER_STATUSES = [429, 503];
const GONE_STATUS = 410;

/** Logs the attempt, as manual if an Admin asked for it: a test, or the first one after a resend. */
const saveAttempt = async (
  organizationId: number,
  claimed: ClaimedDelivery,
  result: SendResult,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `INSERT INTO webhook_attempts
       (organization_id, delivery_id, started_at, duration_ms, status_code, error_reason, manual)
     SELECT organization_id, id, :startedAt, :durationMs, :statusCode, :errorReason,
            :isTest OR resent
       FROM webhook_deliveries
      WHERE organization_id = :organizationId AND id = :deliveryId`,
    {
      replacements: {
        organizationId,
        deliveryId: claimed.id,
        startedAt: result.startedAt,
        durationMs: result.durationMs,
        statusCode: result.statusCode,
        errorReason: result.errorReason,
        isTest: claimed.eventType === WEBHOOK_TEST_EVENT,
      },
      transaction,
    },
  );
};

const recordOnEndpoint = async (
  organizationId: number,
  endpointId: number,
  result: SendResult,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE webhook_endpoints
        SET failing_since = CASE WHEN :ok THEN NULL ELSE COALESCE(failing_since, now()) END,
            last_error_reason = :errorReason,
            last_attempt_at = GREATEST(last_attempt_at, :startedAt)
      WHERE organization_id = :organizationId AND id = :endpointId`,
    {
      replacements: {
        organizationId,
        endpointId,
        ok: result.ok,
        errorReason: result.errorReason,
        startedAt: result.startedAt,
      },
      transaction,
    },
  );
};

// A finish updates its delivery once, in endDelivery or planRetry. A second
// update in the transaction would check the foreign key to the event again,
// which can deadlock with pruning. Both clear `resent`, which saveAttempt has
// read by then: the retries that follow are automatic.
const endDelivery = async (
  organizationId: number,
  deliveryId: number,
  status: "succeeded" | "failed" | "cancelled",
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE webhook_deliveries SET status = :status, resent = false, ${ENDED}
      WHERE organization_id = :organizationId AND id = :deliveryId`,
    { replacements: { organizationId, deliveryId, status }, transaction },
  );
};

const planRetry = async (
  organizationId: number,
  claimed: ClaimedDelivery,
  result: SendResult,
  transaction: Transaction,
): Promise<Date> => {
  const mayAskToWait =
    result.statusCode !== null && RETRY_AFTER_STATUSES.includes(result.statusCode);
  const delayMs = nextAttemptDelayMs(
    claimed.attemptCount,
    mayAskToWait ? result.retryAfterMs : null,
  );
  const [planned] = await sequelize.query<{ next_attempt_at: Date }>(
    `UPDATE webhook_deliveries
        SET next_attempt_at = now() + :delayMs * interval '1 millisecond',
            resent = false, lease_until = NULL, lease_token = NULL
      WHERE organization_id = :organizationId AND id = :deliveryId
      RETURNING next_attempt_at`,
    {
      replacements: { organizationId, deliveryId: claimed.id, delayMs },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return planned.next_attempt_at;
};

/**
 * Saves the result of a request, unless another worker holds the delivery by
 * now. Ends the delivery or plans its next attempt, and turns off an endpoint
 * that is gone or has only failed for 5 days.
 */
export const finishWebhookDelivery = (
  organizationId: number,
  claimed: ClaimedDelivery,
  result: SendResult,
): Promise<FinishOutcome> =>
  withOrganizationScope(organizationId, async (transaction) => {
    const { id, endpointId, leaseToken } = claimed;
    const endpoint = await lockEndpoint(organizationId, endpointId, transaction);
    const held = await sequelize.query(
      `SELECT 1 FROM webhook_deliveries
        WHERE organization_id = :organizationId AND id = :id
          AND status = 'pending' AND lease_token = :leaseToken
          FOR UPDATE`,
      { replacements: { organizationId, id, leaseToken }, type: QueryTypes.SELECT, transaction },
    );
    if (!endpoint || held.length === 0) {
      return { saved: false, nextAttemptAt: null, turnedOff: null };
    }

    const isTest = claimed.eventType === WEBHOOK_TEST_EVENT;
    await saveAttempt(organizationId, claimed, result, transaction);
    if (!isTest) await recordOnEndpoint(organizationId, endpointId, result, transaction);

    const end = async (
      status: "succeeded" | "failed" | "cancelled",
      turnedOff: TurnOffReason | null = null,
    ): Promise<FinishOutcome> => {
      await endDelivery(organizationId, id, status, transaction);
      if (turnedOff) await turnOff(organizationId, endpointId, turnedOff, transaction);
      return { saved: true, nextAttemptAt: null, turnedOff };
    };

    if (result.ok) return end("succeeded");
    const isLastAttempt = claimed.attemptCount >= claimed.maxAttempts;
    if (!isTest) {
      // Turned off while the request was in flight.
      if (endpoint.status === "disabled") return end("cancelled");
      if (result.statusCode === GONE_STATUS) return end("failed", "gone");
      if (isLastAttempt && endpoint.failingForDays) return end("failed", "failing");
    }
    if (isLastAttempt) return end("failed");
    // The endpoint is locked, so they can't be turned off before the commit.
    if (!(await areWebhooksOn(organizationId, transaction))) return end("cancelled");
    return {
      saved: true,
      nextAttemptAt: await planRetry(organizationId, claimed, result, transaction),
      turnedOff: null,
    };
  });

/** Ends the crashed deliveries of one endpoint. True if that turned it off. */
const failExhaustedOf = async (
  organizationId: number,
  endpointId: number,
  transaction: Transaction,
): Promise<boolean> => {
  const endpoint = await lockEndpoint(organizationId, endpointId, transaction);
  const failed = await sequelize.query<{ event_type: string }>(
    `UPDATE webhook_deliveries d SET status = 'failed', ${ENDED}
       FROM webhook_events e
      WHERE d.organization_id = :organizationId AND d.endpoint_id = :endpointId
        AND ${CRASHED_FOR_GOOD}
        AND e.organization_id = d.organization_id AND e.id = d.event_id
      RETURNING e.event_type`,
    { replacements: { organizationId, endpointId }, type: QueryTypes.SELECT, transaction },
  );
  if (!endpoint?.failingForDays || endpoint.status === "disabled") return false;
  if (failed.every(({ event_type }) => event_type === WEBHOOK_TEST_EVENT)) return false;
  await turnOff(organizationId, endpointId, "failing", transaction);
  return true;
};

/**
 * Ends deliveries whose worker stopped during the last attempt. Nobody knows
 * how that request went, so it leaves no attempt row.
 */
export const failExhaustedDeliveries = async (
  organizationId: number,
): Promise<TurnedOffEndpoint[]> => {
  const endpoints = await withOrganizationScope(organizationId, (transaction) =>
    sequelize.query<{ endpoint_id: number }>(
      `SELECT DISTINCT d.endpoint_id FROM webhook_deliveries d
        WHERE d.organization_id = :organizationId AND ${CRASHED_FOR_GOOD}`,
      { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
    ),
  );
  const turnedOff: TurnedOffEndpoint[] = [];
  for (const { endpoint_id: endpointId } of endpoints) {
    // Each endpoint is committed on its own, so an error must not lose the
    // reports of those already turned off. The next run tries this one again.
    try {
      const isOff = await withOrganizationScope(organizationId, (transaction) =>
        failExhaustedOf(organizationId, endpointId, transaction),
      );
      if (isOff) turnedOff.push({ endpointId, reason: "failing" });
    } catch (error) {
      logger.error(
        `Crashed webhook deliveries not ended (organization ${organizationId}, endpoint ${endpointId}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
  return turnedOff;
};

/** For the sweep. This table has no row-level security. */
export const listOrganizationIds = async (): Promise<number[]> => {
  const organizations = await sequelize.query<{ id: number }>(
    `SELECT id FROM organizations ORDER BY id`,
    { type: QueryTypes.SELECT },
  );
  return organizations.map(({ id }) => id);
};

/**
 * Whether a delivery run would find something to do now. Deliveries that wait
 * for a paused or turned-off endpoint do not count: they may wait for ever. While
 * webhooks are off, what still waits is to be cancelled.
 */
export const hasWebhookWork = (organizationId: number): Promise<boolean> =>
  withOrganizationScope(organizationId, async (transaction) => {
    const [{ found }] = await sequelize.query<{ found: boolean }>(
      `SELECT EXISTS (
          SELECT 1 FROM webhook_events
           WHERE organization_id = :organizationId AND fanned_out_at IS NULL
             AND event_type <> '${WEBHOOK_TEST_EVENT}')
        OR EXISTS (
          SELECT 1 FROM ${DELIVERIES}
           WHERE d.organization_id = :organizationId
             AND ((${DUE} AND ${MAY_BE_SENT}) OR ${CRASHED_FOR_GOOD}))
        OR (NOT ${WEBHOOKS_ON} AND EXISTS (
          SELECT 1 FROM webhook_deliveries d
           WHERE d.organization_id = :organizationId AND ${IDLE})) AS found`,
      { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
    );
    return found;
  });

/**
 * When the next delivery can be claimed; in the past if one can be now. Due
 * deliveries of an endpoint without a free place are left out, or a caller
 * that comes back at this time would do so without end. Whoever holds the
 * place claims them next.
 */
export const nextWebhookAttemptAt = (organizationId: number): Promise<Date | null> =>
  withOrganizationScope(organizationId, async (transaction) => {
    const [{ next }] = await sequelize.query<{ next: Date | null }>(
      `SELECT min(earliest.next_attempt_at) AS next
         FROM webhook_endpoints p
        CROSS JOIN ${IN_FLIGHT}
        CROSS JOIN LATERAL (
          SELECT min(d.next_attempt_at) AS next_attempt_at
            FROM webhook_deliveries d
            JOIN webhook_events e ON e.id = d.event_id AND e.organization_id = d.organization_id
           WHERE d.organization_id = p.organization_id AND d.endpoint_id = p.id
             AND ${WAITING} AND ${MAY_BE_SENT}
             AND (d.next_attempt_at > now() OR in_flight.requests < ${PLACES})) earliest
        WHERE p.organization_id = :organizationId AND ${WEBHOOKS_ON}`,
      { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
    );
    return next;
  });

/** The name and address of an endpoint, or null when it is deleted. */
export const getWebhookEndpointAddress = (
  organizationId: number,
  endpointId: number,
): Promise<{ name: string; url: string } | null> =>
  withOrganizationScope(organizationId, async (transaction) => {
    const [endpoint] = await sequelize.query<{ name: string; url: string }>(
      `SELECT name, url FROM webhook_endpoints
        WHERE organization_id = :organizationId AND id = :endpointId`,
      { replacements: { organizationId, endpointId }, type: QueryTypes.SELECT, transaction },
    );
    return endpoint ?? null;
  });

/**
 * Deletes up to `batchSize` events that happened before `before`, with their
 * deliveries and attempts. Returns the number of events deleted. An event with
 * a delivery that is being sent is left for the next run, and does not count
 * towards the batch.
 */
export const pruneWebhookEvents = (
  organizationId: number,
  before: Date,
  batchSize: number,
): Promise<number> =>
  withOrganizationScope(organizationId, async (transaction) => {
    const deleted = await sequelize.query(
      `DELETE FROM webhook_events
        WHERE organization_id = :organizationId AND id IN (
          SELECT e.id FROM webhook_events e
           WHERE e.organization_id = :organizationId AND e.occurred_at < :before
             AND NOT EXISTS (
               SELECT 1 FROM webhook_deliveries d
                WHERE d.organization_id = :organizationId AND d.event_id = e.id
                  AND d.lease_until > now())
           ORDER BY e.occurred_at LIMIT :batchSize)
        RETURNING id`,
      {
        replacements: { organizationId, before, batchSize },
        type: QueryTypes.SELECT,
        transaction,
      },
    );
    return deleted.length;
  });
