import { useState } from "react";
import { Stack, Typography } from "@mui/material";
import StandardModal from "../../../components/Modals/StandardModal";
import Field from "../../../components/Inputs/Field";
import { useTranslation } from "../../../../application/hooks/useTranslation";

interface Props {
  secret: string;
  /** Drop the secret here: it can't be shown again. */
  onClose: () => void;
}

/** Shows a signing secret once, after a webhook is added or gets a new secret. */
export default function WebhookSecretModal({ secret, onClose }: Props) {
  const { t } = useTranslation();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(secret);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <StandardModal
      isOpen
      onClose={onClose}
      title={t("Copy the signing secret")}
      description={t(
        "It is shown only once. If you lose it, you can replace it on the webhook's page.",
      )}
      onSubmit={copy}
      submitButtonText={copyState === "copied" ? t("Copied") : t("Copy secret")}
      cancelButtonText={t("Done")}
      maxWidth="600px"
      fitContent
    >
      <Stack sx={{ gap: "16px" }}>
        <Typography sx={{ fontSize: "13px", color: "text.secondary" }}>
          {t(
            "Enter it in the system that receives the requests, so that it can check that they come from VerifyWise.",
          )}
        </Typography>
        <Field
          id="webhook-secret"
          label={t("Signing secret")}
          value={secret}
          autoComplete="off"
          spellCheck={false}
          InputProps={{ readOnly: true }}
          onFocus={(event) => event.target.select()}
        />
        {copyState === "failed" && (
          <Typography role="alert" sx={{ fontSize: "13px", color: "status.error.text" }}>
            {t("Could not copy the secret. Select it and copy it yourself.")}
          </Typography>
        )}
      </Stack>
    </StandardModal>
  );
}
