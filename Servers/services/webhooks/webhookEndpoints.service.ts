/**
 * Managing webhook endpoints: the rules of an edit, the encryption of what is
 * secret and the audit ledger. The ledger and the worker hear of a change after
 * it is committed, and neither can undo it.
 */

import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import { describeError } from "../../utils/describeError.utils";
import { encrypt } from "../../utils/encryption.utils";
import logger from "../../utils/logger/fileLogger";
import { withDeadlockRetry, withOrganizationScope } from "../../utils/rlsScope.utils";
import {
  cancelIdleDeliveries,
  fanOutWebhookEvents,
  makeWaitingDeliveriesDue,
} from "../../utils/webhookDelivery.utils";
import {
  clearPreviousWebhookSecret,
  deleteWebhookEndpoint,
  getWebhookEndpoint,
  insertWebhookEndpoint,
  listWebhookEndpoints,
  lockAndCountWebhookEndpoints,
  lockWebhookEndpoint,
  replaceWebhookSecret,
  updateWebhookEndpoint,
  type WebhookEndpointRow,
} from "../../utils/webhookEndpoint.utils";
import { lockWebhookSwitch } from "../../utils/webhookSwitch.utils";
import { nudgeWebhookDelivery } from "./queue";
import type { WebhookErrorReason } from "./sendWebhook";
import { newWebhookSecret } from "./signWebhook";
import { WebhookApiError } from "./webhookApiError";
import {
  parseCreateInput,
  parseUpdateInput,
  type UpdateWebhookEndpointInput,
} from "./webhookEndpointInput";
import { WEBHOOK_EVENT_TYPES } from "./webhookEvents";

export { WebhookApiError } from "./webhookApiError";

const MAX_ENDPOINTS = 10;

/** Who asks, and for which organization. */
export interface WebhookAdmin {
  organizationId: number;
  userId: number;
}

/** An endpoint as the API shows it. */
export interface WebhookEndpointView {
  id: number;
  name: string;
  url: string;
  event_types: string[];
  status: "enabled" | "paused" | "disabled";
  disabled_reason: "failing" | "gone" | null;
  header_name: string | null;
  has_header_value: boolean;
  previous_secret_expires_at: string | null;
  failing_since: string | null;
  last_attempt_at: string | null;
  last_error_reason: WebhookErrorReason | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/** The only answer that holds the secret: to creating an endpoint, and to replacing its secret. */
export interface WebhookEndpointWithSecret {
  endpoint: WebhookEndpointView;
  secret: string;
}

const toView = (row: WebhookEndpointRow): WebhookEndpointView => ({
  ...row,
  previous_secret_expires_at: row.previous_secret_expires_at?.toISOString() ?? null,
  failing_since: row.failing_since?.toISOString() ?? null,
  last_attempt_at: row.last_attempt_at?.toISOString() ?? null,
  created_at: row.created_at.toISOString(),
  updated_at: row.updated_at.toISOString(),
});

export const found = (row: WebhookEndpointRow | undefined): WebhookEndpointRow => {
  if (!row) throw new WebhookApiError("not_found");
  return row;
};

/** With the port. The path and the query can be a secret, so they are never recorded. */
const hostOf = (url: string): string => new URL(url).host;

interface FieldChange {
  fieldName: string;
  oldValue: string | null;
  newValue: string;
}

/** Adds an entry to the audit ledger. The change is saved by then, so a failure is only logged. */
const record = async (
  { organizationId, userId }: WebhookAdmin,
  endpoint: WebhookEndpointRow,
  eventType: "Create" | "Update" | "Delete",
  what: string,
  change?: FieldChange,
): Promise<void> => {
  try {
    await appendToAuditLedger({
      organizationId,
      entryType: "event_log",
      userId,
      eventType,
      entityType: "webhook_endpoint",
      entityId: endpoint.id,
      description: `Webhook "${endpoint.name}" (${hostOf(endpoint.url)}): ${what}`,
      ...change,
    });
  } catch (error) {
    logger.error(
      `Webhook change not recorded in the audit ledger (organization ${organizationId}, endpoint ${endpoint.id}):`,
      error,
    );
  }
};

export const listEventTypes = () =>
  WEBHOOK_EVENT_TYPES.map((type) => {
    const [record_type, action] = type.split(".");
    return { type, record_type, action };
  });

export const listEndpoints = async ({
  organizationId,
}: WebhookAdmin): Promise<WebhookEndpointView[]> => {
  const rows = await withOrganizationScope(organizationId, (transaction) =>
    listWebhookEndpoints(organizationId, transaction),
  );
  return rows.map(toView);
};

export const getEndpoint = async (
  { organizationId }: WebhookAdmin,
  endpointId: number,
): Promise<WebhookEndpointView> => {
  const row = await withOrganizationScope(organizationId, (transaction) =>
    getWebhookEndpoint(organizationId, endpointId, transaction),
  );
  return toView(found(row));
};

export const createEndpoint = async (
  admin: WebhookAdmin,
  body: unknown,
): Promise<WebhookEndpointWithSecret> => {
  const { organizationId, userId } = admin;
  const { name, url, eventTypes, header } = parseCreateInput(body);
  const secret = newWebhookSecret();
  const row = await withOrganizationScope(organizationId, async (transaction) => {
    if (!(await lockWebhookSwitch(organizationId, transaction))) {
      throw new WebhookApiError("webhooks_off");
    }
    if ((await lockAndCountWebhookEndpoints(organizationId, transaction)) >= MAX_ENDPOINTS) {
      throw new WebhookApiError("too_many_webhooks");
    }
    return insertWebhookEndpoint(
      organizationId,
      {
        name,
        url,
        eventTypes,
        headerName: header?.name ?? null,
        headerValue: header ? encrypt(header.value) : null,
        secret: encrypt(secret),
        createdBy: userId,
      },
      transaction,
    );
  });
  await record(admin, row, "Create", "added");
  return { endpoint: toView(row), secret };
};

/**
 * The header after an edit, where a `value` of undefined keeps the stored one.
 * The stored value is never sent to an address it was not entered for.
 */
const nextHeader = (
  stored: WebhookEndpointRow,
  { header }: UpdateWebhookEndpointInput,
  urlChanged: boolean,
): { name: string | null; value: string | null | undefined } => {
  if (header === null) return { name: null, value: null };
  if (header?.value !== undefined) return { name: header.name, value: header.value };
  if (header && !stored.has_header_value) throw new WebhookApiError("header_value_refused");
  if (urlChanged && stored.has_header_value) throw new WebhookApiError("header_value_needed");
  return { name: header?.name ?? stored.header_name, value: undefined };
};

/** What an edit changed, field by field. */
const changesBetween = (
  before: WebhookEndpointRow,
  after: WebhookEndpointRow,
  newHeaderValue: boolean,
): FieldChange[] => {
  const changes: FieldChange[] = [];
  const add = (fieldName: string, oldValue: string | null, newValue: string) =>
    changes.push({ fieldName, oldValue, newValue });

  if (before.name !== after.name) add("name", before.name, after.name);
  if (before.url !== after.url) {
    const [from, to] = [hostOf(before.url), hostOf(after.url)];
    if (from === to) add("url", null, "path changed");
    else add("url", from, to);
  }
  const [oldTypes, newTypes] = [before, after].map(({ event_types }) => event_types.join(", "));
  if (oldTypes !== newTypes) add("event_types", oldTypes, newTypes);
  if (!after.header_name) {
    if (before.header_name) add("header", null, "removed");
  } else if (!before.header_name) add("header", null, "set");
  else if (newHeaderValue || before.header_name !== after.header_name) {
    add("header", null, "replaced");
  }
  if (before.status !== after.status) add("status", before.status, after.status);
  return changes;
};

/**
 * Who gets an event is decided when it is fanned out, so before an endpoint is
 * turned on or paused, or one that is on gets other event types, the events stored
 * so far are handed out under the settings they happened under. If that fails, the
 * endpoint is not turned on, as it would get the events of the time it was off.
 * The other edits go through: an Admin must always be able to stop an endpoint,
 * and it then misses those events, or gets them by its new event types.
 *
 * Nothing is locked between this and the change, and events a worker is handing
 * out at that moment are skipped. Those can still go by the new settings. So can an
 * event whose own transaction began while the endpoint was off and ends after it
 * was turned on: it is not stored yet here, and is still sent.
 *
 * Returns whether deliveries were made.
 */
const handOutStoredEvents = async (
  organizationId: number,
  endpointId: number,
  { status, eventTypes }: UpdateWebhookEndpointInput,
): Promise<boolean> => {
  if (!status && !eventTypes) return false;
  const endpoint = found(
    await withOrganizationScope(organizationId, (transaction) =>
      getWebhookEndpoint(organizationId, endpointId, transaction),
    ),
  );
  const turnsOn = endpoint.status !== "enabled" && status === "enabled";
  const pauses = endpoint.status === "enabled" && status === "paused";
  const picksOthers =
    endpoint.status === "enabled" &&
    eventTypes !== undefined &&
    eventTypes.join() !== endpoint.event_types.join();
  if (!turnsOn && !pauses && !picksOthers) return false;
  try {
    return (await fanOutWebhookEvents(organizationId)).deliveries > 0;
  } catch (error) {
    if (turnsOn) throw error;
    logger.error(
      `Webhook events not fanned out before an edit (organization ${organizationId}): ${describeError(error)}`,
    );
    return false;
  }
};

export const updateEndpoint = async (
  admin: WebhookAdmin,
  endpointId: number,
  body: unknown,
): Promise<WebhookEndpointView> => {
  const { organizationId } = admin;
  const input = parseUpdateInput(body);
  const handedOut = await handOutStoredEvents(organizationId, endpointId, input);

  const { before, after, changes } = await withDeadlockRetry(
    organizationId,
    async (transaction) => {
      // The switch is locked before the endpoint (webhookSwitch.utils.ts).
      const mayTurnOn =
        input.status !== "enabled" || (await lockWebhookSwitch(organizationId, transaction));
      const before = found(await lockWebhookEndpoint(organizationId, endpointId, transaction));
      if (!mayTurnOn && before.status !== "enabled") throw new WebhookApiError("webhooks_off");
      const url = input.url ?? before.url;
      const header = nextHeader(before, input, url !== before.url);
      const proposed: WebhookEndpointRow = {
        ...before,
        name: input.name ?? before.name,
        url,
        event_types: input.eventTypes ?? before.event_types,
        status: input.status ?? before.status,
        header_name: header.name,
      };
      const changes = changesBetween(before, proposed, typeof header.value === "string");
      if (changes.length === 0) return { before, after: before, changes };

      const turnedBackOn = before.status === "disabled" && proposed.status !== "disabled";
      const after = await updateWebhookEndpoint(
        organizationId,
        endpointId,
        {
          name: proposed.name,
          url,
          eventTypes: proposed.event_types,
          status: proposed.status,
          headerName: header.name,
          headerValue: header.value && encrypt(header.value),
          turnedBackOn,
        },
        transaction,
      );
      // Left by a worker that crashed. Nobody asked for these to be sent this late.
      if (turnedBackOn) await cancelIdleDeliveries(organizationId, endpointId, transaction);
      if (before.status === "paused" && proposed.status === "enabled") {
        await makeWaitingDeliveriesDue(organizationId, endpointId, transaction);
      }
      return { before, after, changes };
    },
  );

  if (after.status === "enabled" && (before.status !== "enabled" || handedOut)) {
    nudgeWebhookDelivery(organizationId);
  }
  for (const change of changes) {
    await record(admin, after, "Update", `${change.fieldName} changed`, change);
  }
  return toView(after);
};

export const deleteEndpoint = async (
  admin: WebhookAdmin,
  endpointId: number,
): Promise<WebhookEndpointView> => {
  const { organizationId } = admin;
  const row = found(
    await withDeadlockRetry(organizationId, (transaction) =>
      deleteWebhookEndpoint(organizationId, endpointId, transaction),
    ),
  );
  await record(admin, row, "Delete", "deleted");
  return toView(row);
};

/** Requests are signed with both secrets for 24 hours, so that the receiver can switch. */
export const replaceSecret = async (
  admin: WebhookAdmin,
  endpointId: number,
): Promise<WebhookEndpointWithSecret> => {
  const { organizationId } = admin;
  const secret = newWebhookSecret();
  const row = found(
    await withOrganizationScope(organizationId, (transaction) =>
      replaceWebhookSecret(organizationId, endpointId, encrypt(secret), transaction),
    ),
  );
  await record(admin, row, "Update", "secret replaced");
  return { endpoint: toView(row), secret };
};

/** Ends the 24 hours early. Fine to ask for when there is no old secret. */
export const stopPreviousSecret = async (
  admin: WebhookAdmin,
  endpointId: number,
): Promise<WebhookEndpointView> => {
  const { organizationId } = admin;
  const { row, stopped } = await withOrganizationScope(organizationId, async (transaction) => {
    const before = found(await lockWebhookEndpoint(organizationId, endpointId, transaction));
    return {
      row: await clearPreviousWebhookSecret(organizationId, endpointId, transaction),
      stopped: before.previous_secret_expires_at !== null,
    };
  });
  if (stopped) await record(admin, row, "Update", "old secret stopped");
  return toView(row);
};
