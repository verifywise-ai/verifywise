import { CircularProgress, Stack, Typography } from "@mui/material";
import { VWLink } from "../../../components/Link/VWLink";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { useWebhookEndpoint } from "../../../../application/hooks/useWebhookEndpoints";
import { readWebhookError } from "../../../../application/repository/webhookEndpoints.repository";

interface Props {
  webhookId: number;
  onBack: () => void;
}

/** One webhook: for now its name and the way back. Its settings and delivery log go here. */
export default function WebhookDetail({ webhookId, onBack }: Props) {
  const { t } = useTranslation();
  const { data: webhook, error, isPending } = useWebhookEndpoint(webhookId);

  return (
    <Stack sx={{ gap: "16px", alignItems: "flex-start" }}>
      <VWLink onClick={onBack} showUnderline={false} testId="webhook-back">
        {t("Back to webhooks")}
      </VWLink>
      {webhook ? (
        <Typography
          component="h2"
          data-vw-no-translate="true"
          sx={{ fontSize: 15, fontWeight: 600, color: "text.black", overflowWrap: "anywhere" }}
        >
          {webhook.name}
        </Typography>
      ) : isPending ? (
        <CircularProgress size={20} aria-label={t("Loading the webhook")} />
      ) : (
        <Typography role="alert" sx={{ fontSize: 13, color: "status.error.text" }}>
          {t(readWebhookError(error).message ?? "The webhook could not be loaded.")}
        </Typography>
      )}
    </Stack>
  );
}
