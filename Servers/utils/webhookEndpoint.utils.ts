/**
 * The webhook endpoints of an organization, as its Admins manage them. Every
 * function runs in the caller's transaction (withOrganizationScope). None
 * returns a secret or a header value, encrypted or not.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import type { WebhookErrorReason } from "../services/webhooks/sendWebhook";

export interface WebhookEndpointRow {
  id: number;
  name: string;
  url: string;
  event_types: string[];
  status: "enabled" | "paused" | "disabled";
  disabled_reason: "failing" | "gone" | null;
  header_name: string | null;
  has_header_value: boolean;
  /** Null when there is no old secret, or its time has passed. */
  previous_secret_expires_at: Date | null;
  failing_since: Date | null;
  last_attempt_at: Date | null;
  last_error_reason: WebhookErrorReason | null;
  created_by: number | null;
  created_at: Date;
  updated_at: Date;
}

/** What an Admin sets. Secrets and header values are encrypted by the caller. */
export interface WebhookEndpointValues {
  name: string;
  url: string;
  eventTypes: string[];
  headerName: string | null;
  headerValue: string | null;
}

const COLUMNS = `id, name, url, event_types, status, disabled_reason, header_name,
  header_value IS NOT NULL AS has_header_value,
  CASE WHEN previous_secret_expires_at > now() THEN previous_secret_expires_at END
    AS previous_secret_expires_at,
  failing_since, last_attempt_at, last_error_reason, created_by, created_at, updated_at`;

/** The one row a statement returns, or undefined. */
const one = async (
  sql: string,
  replacements: Record<string, unknown>,
  transaction: Transaction,
): Promise<WebhookEndpointRow | undefined> => {
  const [row] = await sequelize.query<WebhookEndpointRow>(sql, {
    replacements,
    type: QueryTypes.SELECT,
    transaction,
  });
  return row;
};

export const listWebhookEndpoints = (
  organizationId: number,
  transaction: Transaction,
): Promise<WebhookEndpointRow[]> =>
  sequelize.query<WebhookEndpointRow>(
    `SELECT ${COLUMNS} FROM webhook_endpoints
      WHERE organization_id = :organizationId ORDER BY id`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  );

export const getWebhookEndpoint = (
  organizationId: number,
  endpointId: number,
  transaction: Transaction,
): Promise<WebhookEndpointRow | undefined> =>
  one(
    `SELECT ${COLUMNS} FROM webhook_endpoints
      WHERE organization_id = :organizationId AND id = :endpointId`,
    { organizationId, endpointId },
    transaction,
  );

/**
 * Locks the endpoint until the transaction ends. Lock it before its deliveries,
 * and only one endpoint per transaction (webhookSwitch.utils.ts has the whole order).
 */
export const lockWebhookEndpoint = (
  organizationId: number,
  endpointId: number,
  transaction: Transaction,
): Promise<WebhookEndpointRow | undefined> =>
  one(
    `SELECT ${COLUMNS} FROM webhook_endpoints
      WHERE organization_id = :organizationId AND id = :endpointId
        FOR NO KEY UPDATE`,
    { organizationId, endpointId },
    transaction,
  );

/** For turning webhooks on or off. By id, so that two of these can't wait for each other. */
export const lockAllWebhookEndpoints = async (
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `SELECT id FROM webhook_endpoints
      WHERE organization_id = :organizationId ORDER BY id
        FOR NO KEY UPDATE`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  );
};

/**
 * For turning webhooks on: nothing could succeed while they were off, so the time of
 * failing starts with the next failure. An endpoint that is paused or turned off gets
 * this when it is turned on itself (updateWebhookEndpoint).
 */
export const restartFailingPeriods = async (
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE webhook_endpoints SET failing_since = NULL
      WHERE organization_id = :organizationId AND status = 'enabled'
        AND failing_since IS NOT NULL`,
    { replacements: { organizationId }, transaction },
  );
};

/** Counts the endpoints. Until the transaction ends, other callers of this wait. */
export const lockAndCountWebhookEndpoints = async (
  organizationId: number,
  transaction: Transaction,
): Promise<number> => {
  await sequelize.query(
    `SELECT pg_advisory_xact_lock(hashtext('webhook_endpoints'), :organizationId)`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  );
  // A statement of its own: it sees what the transaction waited for has saved.
  const [{ count }] = await sequelize.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM webhook_endpoints WHERE organization_id = :organizationId`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  );
  return count;
};

export const insertWebhookEndpoint = async (
  organizationId: number,
  values: WebhookEndpointValues & { secret: string; createdBy: number },
  transaction: Transaction,
): Promise<WebhookEndpointRow> => {
  const row = await one(
    `INSERT INTO webhook_endpoints
       (organization_id, name, url, event_types, header_name, header_value, secret, created_by)
     VALUES (:organizationId, :name, :url, ARRAY[:eventTypes], :headerName, :headerValue,
             :secret, :createdBy)
     RETURNING ${COLUMNS}`,
    { organizationId, ...values },
    transaction,
  );
  return row!;
};

/**
 * Saves an edit of an endpoint the caller has locked. `headerValue` undefined
 * keeps the stored value. `turnedBackOn` forgets why it was off, and the last
 * attempt with it: without its error it would look like a success. The end of a
 * pause starts the failure clock anew, as nothing could succeed meanwhile.
 */
export const updateWebhookEndpoint = async (
  organizationId: number,
  endpointId: number,
  values: Omit<WebhookEndpointValues, "headerValue"> & {
    headerValue: string | null | undefined;
    status: WebhookEndpointRow["status"];
    turnedBackOn: boolean;
  },
  transaction: Transaction,
): Promise<WebhookEndpointRow> => {
  const row = await one(
    `UPDATE webhook_endpoints
        SET name = :name, url = :url, event_types = ARRAY[:eventTypes], status = :status,
            header_name = :headerName,
            header_value = CASE WHEN :keepHeaderValue THEN header_value ELSE :headerValue END,
            disabled_reason = CASE WHEN :turnedBackOn THEN NULL ELSE disabled_reason END,
            failing_since = CASE WHEN :turnedBackOn OR (status = 'paused' AND :status = 'enabled')
                                 THEN NULL ELSE failing_since END,
            last_attempt_at = CASE WHEN :turnedBackOn THEN NULL ELSE last_attempt_at END,
            last_error_reason = CASE WHEN :turnedBackOn THEN NULL ELSE last_error_reason END,
            updated_at = now()
      WHERE organization_id = :organizationId AND id = :endpointId
      RETURNING ${COLUMNS}`,
    {
      organizationId,
      endpointId,
      ...values,
      headerValue: values.headerValue ?? null,
      keepHeaderValue: values.headerValue === undefined,
    },
    transaction,
  );
  return row!;
};

/** One statement, so that of two replacements at once the second moves the first's secret. */
export const replaceWebhookSecret = (
  organizationId: number,
  endpointId: number,
  secret: string,
  transaction: Transaction,
): Promise<WebhookEndpointRow | undefined> =>
  one(
    `UPDATE webhook_endpoints
        SET previous_secret = secret, previous_secret_expires_at = now() + interval '24 hours',
            secret = :secret, updated_at = now()
      WHERE organization_id = :organizationId AND id = :endpointId
      RETURNING ${COLUMNS}`,
    { organizationId, endpointId, secret },
    transaction,
  );

/** For an endpoint the caller has locked. */
export const clearPreviousWebhookSecret = async (
  organizationId: number,
  endpointId: number,
  transaction: Transaction,
): Promise<WebhookEndpointRow> => {
  const row = await one(
    `UPDATE webhook_endpoints
        SET previous_secret = NULL, previous_secret_expires_at = NULL, updated_at = now()
      WHERE organization_id = :organizationId AND id = :endpointId
      RETURNING ${COLUMNS}`,
    { organizationId, endpointId },
    transaction,
  );
  return row!;
};

/** Deletes the endpoint with its deliveries and attempts. Returns what it was. */
export const deleteWebhookEndpoint = (
  organizationId: number,
  endpointId: number,
  transaction: Transaction,
): Promise<WebhookEndpointRow | undefined> =>
  one(
    `DELETE FROM webhook_endpoints
      WHERE organization_id = :organizationId AND id = :endpointId
      RETURNING ${COLUMNS}`,
    { organizationId, endpointId },
    transaction,
  );
