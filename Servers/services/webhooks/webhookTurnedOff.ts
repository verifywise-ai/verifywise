import { EMAIL_TEMPLATES } from "../../constants/emailTemplates";
import { NotificationType } from "../../domain.layer/interfaces/i.notification";
import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import { frontendBaseUrl } from "../../utils/frontendUrl.utils";
import { translate } from "../../utils/i18n.utils";
import logger from "../../utils/logger/fileLogger";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { getWebhookEndpointAddress, TurnedOffEndpoint } from "../../utils/webhookDelivery.utils";
import { notifyProactive } from "../proactiveNotify";

const TITLE = "Webhook turned off";
const MESSAGES: Record<TurnedOffEndpoint["reason"], string> = {
  failing: "{name} ({host}) was turned off because every delivery failed for at least 5 days.",
  gone: "{name} ({host}) was turned off because the receiver answered that it no longer exists.",
};

/**
 * Records in the audit ledger that a webhook was turned off, and tells the
 * Admins. Called once per turn-off, after it is committed, so a failure is
 * only logged. The path of an address can be a secret: only its host is named.
 */
export const onWebhookTurnedOff = (
  organizationId: number,
  endpointId: number,
  reason: TurnedOffEndpoint["reason"],
): Promise<void> =>
  inOrganizationQueryScope(organizationId, async () => {
    logger.warn(
      `Webhook endpoint ${endpointId} of organization ${organizationId} was turned off (${reason})`,
    );
    const endpoint = await getWebhookEndpointAddress(organizationId, endpointId);
    if (!endpoint) return;

    const messageKey = MESSAGES[reason];
    const messageVars = { name: endpoint.name, host: new URL(endpoint.url).hostname };
    const message = translate("en", messageKey, messageVars);
    const pagePath = `/settings/webhooks?webhook=${endpointId}`;

    try {
      await appendToAuditLedger({
        organizationId,
        entryType: "event_log",
        userId: null,
        eventType: "Update",
        entityType: "webhook_endpoint",
        entityId: endpointId,
        description: message,
      });
    } catch (error) {
      logger.error(
        `Webhook turn-off not recorded in the audit ledger (organization ${organizationId}, endpoint ${endpointId}):`,
        error,
      );
    }

    await notifyProactive(organizationId, {
      title: TITLE,
      body: message,
      notification: {
        user_id: 0, // every Admin
        type: NotificationType.SYSTEM,
        titleKey: TITLE,
        messageKey,
        messageVars,
        action_url: pagePath,
      },
      channels: {
        email: {
          template: EMAIL_TEMPLATES.WEBHOOK_TURNED_OFF,
          subjectKey: TITLE,
          variables: { message, link: `${frontendBaseUrl()}${pagePath}` },
        },
      },
    });
  });
