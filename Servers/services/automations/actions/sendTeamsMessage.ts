import {
  sendTeamsMessage as postTeamsMessage,
  teamsWebhookHint,
} from "../../teams/teamsNotification.service";
import { teamsWebhookUrlOf } from "../../../utils/automation/teamsActionParams.utils";
import {
  notificationErrorText,
  recordNotificationSent,
} from "../../../utils/notificationAudit.utils";

/**
 * The "Send Teams message" automation action: posts the subject (as the
 * title) and the body, with the trigger's variables already filled in, to
 * the action's Teams Workflows webhook. The post is recorded in the
 * organization's audit ledger with the webhook's host only: the rest of the
 * URL carries its signature.
 */
const sendTeamsMessage = async (
  data: Record<string, any>,
): Promise<{ success: boolean; error?: string }> => {
  const webhookUrl = teamsWebhookUrlOf(data);
  if (!webhookUrl) {
    return {
      success: false,
      error: "The Teams webhook URL is missing or cannot be read. Enter it again.",
    };
  }
  const subject = String(data.subject ?? "");
  const record = (outcome: { ok: true } | { ok: false; error: string }) =>
    void recordNotificationSent({
      organizationId: data.organizationId,
      channel: "teams",
      recipient: `Teams workflow (${teamsWebhookHint(webhookUrl)})`,
      subject,
      ...outcome,
    });
  let result: { success: boolean; error?: string };
  try {
    result = await postTeamsMessage(webhookUrl, {
      title: subject,
      text: String(data.body ?? ""),
    });
  } catch (error) {
    record({ ok: false, error: notificationErrorText(error) });
    throw error;
  }
  record(
    result.success
      ? { ok: true }
      : { ok: false, error: notificationErrorText({ message: result.error }) },
  );
  return result;
};

export default sendTeamsMessage;
