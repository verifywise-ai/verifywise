import logger from "../../utils/logger/fileLogger";
import type { TurnedOffEndpoint } from "../../utils/webhookDelivery.utils";

/** Called once per turn-off, after it is committed. */
export const onWebhookTurnedOff = async (
  organizationId: number,
  endpointId: number,
  reason: TurnedOffEndpoint["reason"],
): Promise<void> => {
  logger.warn(
    `Webhook endpoint ${endpointId} of organization ${organizationId} was turned off (${reason})`,
  );
};
