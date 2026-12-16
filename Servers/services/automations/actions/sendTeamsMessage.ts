import { sendTeamsMessage as postTeamsMessage } from "../../teams/teamsNotification.service";
import { teamsWebhookUrlOf } from "../../../utils/automation/teamsActionParams.utils";

/**
 * The "Send Teams message" automation action: posts the subject (as the
 * title) and the body, with the trigger's variables already filled in, to
 * the action's Teams Workflows webhook.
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
  return postTeamsMessage(webhookUrl, {
    title: String(data.subject ?? ""),
    text: String(data.body ?? ""),
  });
};

export default sendTeamsMessage;
