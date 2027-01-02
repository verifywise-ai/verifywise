/**
 * Whether webhooks are on for an organization: feature_settings.webhooks_enabled.
 * Without a row they are off.
 *
 * Every transaction takes its locks in this order: events, the switch, endpoints,
 * deliveries. Turning webhooks on or off locks the switch and then every endpoint
 * by id. That is why there are two ways to rely on "on" until the commit:
 * - lockWebhookSwitch, for what has no endpoint locked yet
 * - WEBHOOKS_ON in a statement that starts after the lock of an endpoint was
 *   granted, for claims and results. It takes no lock of its own.
 * Storing an event does neither, as that would let a save wait for an Admin, or an
 * Admin for every open save. An event stored at the wrong moment is handed out to nobody.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";

/** An SQL condition. Needs the replacement `organizationId`. */
export const WEBHOOKS_ON = `EXISTS (SELECT 1 FROM feature_settings s
  WHERE s.organization_id = :organizationId AND s.webhooks_enabled)`;

export const areWebhooksOn = async (
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> => {
  const on = await sequelize.query(
    `SELECT 1 FROM feature_settings WHERE organization_id = :organizationId AND webhooks_enabled`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  );
  return on.length > 0;
};

/** True if webhooks are on. They then stay on until the transaction ends. */
export const lockWebhookSwitch = async (
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> => {
  const on = await sequelize.query(
    `SELECT 1 FROM feature_settings
      WHERE organization_id = :organizationId AND webhooks_enabled
        FOR SHARE`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  );
  return on.length > 0;
};
