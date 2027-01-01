import { useState } from "react";
import { Typography } from "@mui/material";
import StandardModal from "../../../components/Modals/StandardModal";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { useUpdateWebhookSettings } from "../../../../application/hooks/useWebhookEndpoints";
import { readWebhookError } from "../../../../application/repository/webhookEndpoints.repository";
import { useSingleRun } from "./useSingleRun";

/** Asks before webhooks are turned off for the whole organization. */
export default function TurnOffWebhooksModal({
  onClose,
  onTurnedOff,
}: {
  onClose: () => void;
  onTurnedOff: () => void;
}) {
  const { t } = useTranslation();
  const [failure, setFailure] = useState<string | null>(null);
  const runOnce = useSingleRun();
  const { mutateAsync, isPending } = useUpdateWebhookSettings();

  const turnOff = async () => {
    setFailure(null);
    try {
      await mutateAsync(false);
      onTurnedOff();
    } catch (error) {
      setFailure(t(readWebhookError(error).message ?? "Webhooks could not be turned off."));
    }
  };

  return (
    <StandardModal
      isOpen
      onClose={() => {
        if (!isPending) onClose();
      }}
      title={t("Turn off webhooks?")}
      description={t(
        "Nothing new is sent, and events that happen while webhooks are off are not sent later either. Deliveries that wait are cancelled. You can send those again once webhooks are back on. Your webhooks are kept.",
      )}
      onSubmit={() => runOnce(turnOff)}
      submitButtonText={t("Turn off webhooks")}
      cancelButtonText={t("Cancel")}
      isSubmitting={isPending}
      maxWidth="600px"
      fitContent
      compact
    >
      {failure && (
        <Typography role="alert" sx={{ fontSize: 13, color: "status.error.text" }}>
          {failure}
        </Typography>
      )}
    </StandardModal>
  );
}
