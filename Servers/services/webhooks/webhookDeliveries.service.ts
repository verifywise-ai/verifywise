/**
 * Test messages, the delivery log and resending, for the Admins of an organization.
 *
 * What writes runs under the lock of the endpoint, as saving the result of a
 * request does, so a delivery is either over or still waiting when it is resent.
 * The worker is nudged once that is committed.
 */

import type { Transaction } from "sequelize";
import { parseLimitOffset } from "../../utils/pagination.utils";
import { withDeadlockRetry, withOrganizationScope } from "../../utils/rlsScope.utils";
import {
  getWebhookDelivery,
  insertTestDelivery,
  listWebhookAttempts,
  listWebhookDeliveries,
  lockForResend,
  startDeliveryOver,
  startFailedDeliveriesOver,
  WEBHOOK_DELIVERY_STATUSES,
  type WebhookAttemptRow,
  type WebhookDeliveryRow,
} from "../../utils/webhookDeliveryLog.utils";
import {
  getWebhookEndpoint,
  lockWebhookEndpoint,
  type WebhookEndpointRow,
} from "../../utils/webhookEndpoint.utils";
import { lockWebhookSwitch } from "../../utils/webhookSwitch.utils";
import { nudgeWebhookDelivery } from "./queue";
import { WebhookApiError } from "./webhookApiError";
import { found, type WebhookAdmin } from "./webhookEndpoints.service";
import {
  newWebhookEventId,
  WEBHOOK_EVENT_TYPES,
  WEBHOOK_KEEP_DAYS,
  WEBHOOK_TEST_EVENT,
} from "./webhookEvents";
import { type StoredWebhookEvent, webhookBody } from "./webhookPayload";

const EVENT_TYPES: readonly string[] = [...WEBHOOK_EVENT_TYPES, WEBHOOK_TEST_EVENT];

/** One of `allowed`, or null when nothing was asked for. */
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | null => {
  if (value === undefined || value === "") return null;
  const known = allowed.find((option) => option === value);
  if (known === undefined) throw new WebhookApiError("invalid_request");
  return known;
};

const parseDays = (body: unknown): number => {
  const days = (body as { days?: unknown } | undefined)?.days;
  if (!Number.isInteger(days) || (days as number) < 1 || (days as number) > WEBHOOK_KEEP_DAYS) {
    throw new WebhookApiError("invalid_days");
  }
  return days as number;
};

/** Locks the switch of the organization too, which `refuseWhileOff` goes by. */
const underEndpointLock = <T>(
  organizationId: number,
  endpointId: number,
  work: (
    endpoint: WebhookEndpointRow,
    refuseWhileOff: () => void,
    transaction: Transaction,
  ) => Promise<T>,
): Promise<T> =>
  withDeadlockRetry(organizationId, async (transaction) => {
    const on = await lockWebhookSwitch(organizationId, transaction);
    const endpoint = found(await lockWebhookEndpoint(organizationId, endpointId, transaction));
    const refuseWhileOff = () => {
      if (!on) throw new WebhookApiError("webhooks_off");
    };
    return work(endpoint, refuseWhileOff, transaction);
  });

/** Works for an endpoint that is paused or off too, so that it can be tried before it is turned on. */
export const sendTest = async (
  { organizationId, userId }: WebhookAdmin,
  endpointId: number,
): Promise<{ delivery_id: number }> => {
  const event: StoredWebhookEvent = {
    id: newWebhookEventId(),
    event_type: WEBHOOK_TEST_EVENT,
    record_type: "webhook_endpoint",
    record_id: null,
    changed_fields: [],
    actor_type: "user",
    actor_id: userId,
    subject_type: null,
    subject_id: null,
    occurred_at: new Date(),
  };
  const body = webhookBody(event, organizationId);
  const deliveryId = await underEndpointLock(
    organizationId,
    endpointId,
    async (_endpoint, refuseWhileOff, transaction) => {
      refuseWhileOff();
      return insertTestDelivery(organizationId, endpointId, event, body, transaction);
    },
  );
  nudgeWebhookDelivery(organizationId);
  return { delivery_id: deliveryId };
};

export const listDeliveries = async (
  { organizationId }: WebhookAdmin,
  endpointId: number,
  query: Record<string, unknown>,
): Promise<{ deliveries: WebhookDeliveryRow[]; total: number }> => {
  const { limit, offset } = parseLimitOffset(query);
  const filter = {
    status: oneOf(query.status, WEBHOOK_DELIVERY_STATUSES),
    eventType: oneOf(query.event_type, EVENT_TYPES),
    limit,
    // PostgreSQL refuses an offset that is not a bigint.
    offset: Math.min(offset, Number.MAX_SAFE_INTEGER),
  };
  return withOrganizationScope(organizationId, async (transaction) => {
    found(await getWebhookEndpoint(organizationId, endpointId, transaction));
    return listWebhookDeliveries(organizationId, endpointId, filter, transaction);
  });
};

export const getDelivery = (
  { organizationId }: WebhookAdmin,
  endpointId: number,
  deliveryId: number,
): Promise<WebhookDeliveryRow & { body: string | null; attempts: WebhookAttemptRow[] }> =>
  withOrganizationScope(organizationId, async (transaction) => {
    found(await getWebhookEndpoint(organizationId, endpointId, transaction));
    const delivery = await getWebhookDelivery(organizationId, endpointId, deliveryId, transaction);
    if (!delivery) throw new WebhookApiError("delivery_not_found");
    const attempts = await listWebhookAttempts(organizationId, deliveryId, transaction);
    return { ...delivery, attempts };
  });

/**
 * Starts a delivery over that is over. What can't change is refused first, so
 * that nobody turns an endpoint on for a delivery that can't be sent again.
 */
export const resendDelivery = async (
  { organizationId }: WebhookAdmin,
  endpointId: number,
  deliveryId: number,
): Promise<WebhookDeliveryRow> => {
  const delivery = await underEndpointLock(
    organizationId,
    endpointId,
    async (endpoint, refuseWhileOff, transaction) => {
      const state = await lockForResend(
        organizationId,
        endpointId,
        deliveryId,
        WEBHOOK_KEEP_DAYS,
        transaction,
      );
      if (!state) throw new WebhookApiError("delivery_not_found");
      if (state.status === "pending") throw new WebhookApiError("still_waiting");
      if (state.event_type === WEBHOOK_TEST_EVENT) throw new WebhookApiError("test_not_resendable");
      if (state.too_old) throw new WebhookApiError("too_old");
      if (!state.has_body) throw new WebhookApiError("not_resendable");
      refuseWhileOff();
      if (endpoint.status !== "enabled") throw new WebhookApiError("webhook_off");
      return startDeliveryOver(organizationId, endpointId, deliveryId, transaction);
    },
  );
  nudgeWebhookDelivery(organizationId);
  return delivery;
};

/** Leaves out what resendDelivery refuses. */
export const resendFailedDeliveries = async (
  { organizationId }: WebhookAdmin,
  endpointId: number,
  body: unknown,
): Promise<{ resent: number }> => {
  const days = parseDays(body);
  const resent = await underEndpointLock(
    organizationId,
    endpointId,
    async (endpoint, refuseWhileOff, transaction) => {
      refuseWhileOff();
      if (endpoint.status !== "enabled") throw new WebhookApiError("webhook_off");
      return startFailedDeliveriesOver(organizationId, endpointId, days, transaction);
    },
  );
  if (resent > 0) nudgeWebhookDelivery(organizationId);
  return { resent };
};
