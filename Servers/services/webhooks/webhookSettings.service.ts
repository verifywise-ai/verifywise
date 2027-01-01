/**
 * Webhooks on or off for a whole organization. They are off until an Admin turns
 * them on. The webhooks keep their own status meanwhile.
 */

import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import { describeError } from "../../utils/describeError.utils";
import { lockFeatureSettings, updateFeatureSettingsQuery } from "../../utils/featureSettings.utils";
import logger from "../../utils/logger/fileLogger";
import { withDeadlockRetry, withOrganizationScope } from "../../utils/rlsScope.utils";
import { cancelPendingDeliveries, fanOutWebhookEvents } from "../../utils/webhookDelivery.utils";
import { lockAllWebhookEndpoints, restartFailingPeriods } from "../../utils/webhookEndpoint.utils";
import { areWebhooksOn } from "../../utils/webhookSwitch.utils";
import { WebhookApiError } from "./webhookApiError";
import type { WebhookAdmin } from "./webhookEndpoints.service";

export interface WebhookSettingsView {
  enabled: boolean;
}

const readSwitch = (organizationId: number): Promise<boolean> =>
  withOrganizationScope(organizationId, (transaction) =>
    areWebhooksOn(organizationId, transaction),
  );

const parseEnabled = (body: unknown): boolean => {
  const enabled = (body as { enabled?: unknown } | undefined)?.enabled;
  if (typeof enabled !== "boolean") throw new WebhookApiError("invalid_request");
  return enabled;
};

/** The change is saved by then, so a failure is only logged. */
const record = async (
  { organizationId, userId }: WebhookAdmin,
  enabled: boolean,
): Promise<void> => {
  try {
    await appendToAuditLedger({
      organizationId,
      entryType: "event_log",
      userId,
      eventType: "Update",
      entityType: "webhook_endpoint",
      description: `Webhooks turned ${enabled ? "on" : "off"} for the organization`,
      fieldName: "webhooks_enabled",
      oldValue: String(!enabled),
      newValue: String(enabled),
    });
  } catch (error) {
    logger.error(
      `Webhook switch not recorded in the audit ledger (organization ${organizationId}):`,
      error,
    );
  }
};

/**
 * Gives the events stored so far their deliveries, so that these are cancelled
 * with the others and can be sent again later. An Admin must always be able to turn
 * webhooks off, so a failure is only logged: those events are then sent to nobody.
 */
const handOutStoredEvents = async (organizationId: number): Promise<void> => {
  try {
    await fanOutWebhookEvents(organizationId);
  } catch (error) {
    logger.error(
      `Webhook events not fanned out before webhooks were turned off (organization ${organizationId}): ${describeError(error)}`,
    );
  }
};

export const readSettings = async ({
  organizationId,
}: WebhookAdmin): Promise<WebhookSettingsView> => ({ enabled: await readSwitch(organizationId) });

/**
 * Turning off cancels what waits. A request in flight may still save its result.
 * Turning on also cancels one that is in flight from before, as its retry would be
 * sent after all: its result is then not saved. And it starts the time of failing again.
 */
export const saveSettings = async (
  admin: WebhookAdmin,
  body: unknown,
): Promise<WebhookSettingsView> => {
  const { organizationId, userId } = admin;
  const enabled = parseEnabled(body);
  if (!enabled && (await readSwitch(organizationId))) await handOutStoredEvents(organizationId);

  const changed = await withDeadlockRetry(organizationId, async (transaction) => {
    await lockFeatureSettings(organizationId, transaction);
    if ((await areWebhooksOn(organizationId, transaction)) === enabled) return false;
    await updateFeatureSettingsQuery(
      organizationId,
      { webhooks_enabled: enabled, updated_by: userId },
      transaction,
    );
    await lockAllWebhookEndpoints(organizationId, transaction);
    if (enabled) await restartFailingPeriods(organizationId, transaction);
    await cancelPendingDeliveries(organizationId, { inFlight: enabled }, transaction);
    return true;
  });
  if (changed) await record(admin, enabled);
  return { enabled };
};
