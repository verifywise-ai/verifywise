import { useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import {
  copilotUsageErrorMessage,
  type CopilotUsageAppRegistration,
} from "../../../../application/repository/copilotUsage.repository";
import {
  useRemoveCopilotUsageAppRegistration,
  useSaveCopilotUsageAppRegistration,
} from "../../../../application/hooks/useCopilotUsage";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Field from "../../../components/Inputs/Field";
import StandardModal from "../../../components/Modals/StandardModal";
import { palette } from "../../../themes/palette";
import { FeedbackAlert, Note, Section, type Feedback } from "./parts";

const EMPTY = { clientId: "", certificate: "", privateKey: "" };

/**
 * The Microsoft app an organization signs in with, when the deployment has none of its own.
 * The private key is never shown again once saved.
 */
export function AppRegistrationSection({
  registration,
  connected,
}: {
  registration: CopilotUsageAppRegistration;
  /**
   * Microsoft 365 is connected (or being connected). The server then accepts only a new
   * certificate and key for the saved registration's client ID, and refuses removal.
   */
  connected: boolean;
}) {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const save = useSaveCopilotUsageAppRegistration();
  const remove = useRemoveCopilotUsageAppRegistration();

  const [form, setForm] = useState(EMPTY);
  const [replacing, setReplacing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [removeError, setRemoveError] = useState<Feedback | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  const saved = registration.source === "organization";
  const showForm = !saved || replacing;
  // While connected only the certificate and key of the saved registration can be replaced.
  const clientIdLocked = connected && saved;
  const formLocked = connected && !saved;
  const clientId = clientIdLocked ? (registration.clientId ?? "") : form.clientId;
  const filled = Boolean(clientId.trim() && form.certificate.trim() && form.privateKey.trim());

  const edit = (changes: Partial<typeof EMPTY>) =>
    setForm((current) => ({ ...current, ...changes }));

  const handleSave = async () => {
    setFeedback(null);
    try {
      await save.mutateAsync({
        clientId: clientId.trim(),
        certificate: form.certificate.trim(),
        privateKey: form.privateKey.trim(),
      });
      setForm(EMPTY);
      setReplacing(false);
    } catch (error) {
      setFeedback({
        variant: "error",
        text:
          copilotUsageErrorMessage(error) ?? t("Could not save the app registration. Try again."),
      });
    }
  };

  const handleRemove = async () => {
    setRemoveError(null);
    try {
      await remove.mutateAsync();
      setConfirming(false);
      setReplacing(false);
    } catch (error) {
      setRemoveError({
        variant: "error",
        text:
          copilotUsageErrorMessage(error) ?? t("Could not remove the app registration. Try again."),
      });
    }
  };

  const handleCopy = async () => {
    try {
      // The clipboard API exists only on https and localhost.
      if (!navigator.clipboard) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(registration.redirectUri);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  const details = [
    [t("Client ID"), registration.clientId],
    [t("Certificate thumbprint"), registration.certificateThumbprint],
    [
      t("Certificate expires"),
      registration.certificateExpiresAt && formatDate(registration.certificateExpiresAt),
    ],
  ].filter(([, value]) => value);

  return (
    <Section title={t("Microsoft app registration")}>
      {!saved && (
        <Note>
          {t(
            "This deployment has no Microsoft app of its own. Register an app in Microsoft Entra for your organization and add it here.",
          )}
        </Note>
      )}

      <Stack sx={{ gap: "8px", alignItems: "flex-start" }}>
        <Note>{t("Redirect URI to add to the app:")}</Note>
        <Stack direction="row" sx={{ gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <Typography
            data-testid="copilot-redirect-uri"
            data-vw-no-translate="true"
            sx={{ fontSize: "13px", color: palette.text.primary, overflowWrap: "anywhere" }}
          >
            {registration.redirectUri}
          </Typography>
          <CustomizableButton
            variant="outlined"
            text={t("Copy")}
            testId="button-copilot-copy-redirect-uri"
            onClick={handleCopy}
          />
          {copyState === "copied" && <Note>{t("Copied")}</Note>}
          {copyState === "failed" && (
            <Note>{t("Copy is not available here. Select the address and copy it yourself.")}</Note>
          )}
        </Stack>
      </Stack>

      {saved && !replacing && (
        <Box
          component="dl"
          sx={{
            display: "grid",
            gridTemplateColumns: "max-content 1fr",
            gap: "4px 16px",
            m: 0,
            fontSize: "13px",
            color: palette.text.secondary,
          }}
        >
          {details.map(([label, value]) => (
            <Box key={label} sx={{ display: "contents" }}>
              <Box component="dt" sx={{ color: palette.text.tertiary }}>
                {label}
              </Box>
              <Box
                component="dd"
                data-vw-no-translate="true"
                sx={{ m: 0, overflowWrap: "anywhere" }}
              >
                {value}
              </Box>
            </Box>
          ))}
        </Box>
      )}

      {showForm && (
        <Stack sx={{ gap: "16px", alignSelf: "stretch" }}>
          <Field
            id="copilot-app-client-id"
            dataTestId="field-copilot-app-client-id"
            label={t("Application (client) ID")}
            width="100%"
            value={clientId}
            disabled={save.isPending || connected}
            onChange={(event) => edit({ clientId: event.target.value })}
          />
          <Field
            id="copilot-app-certificate"
            dataTestId="field-copilot-app-certificate"
            label={t("Certificate (PEM)")}
            width="100%"
            multiline
            rows={5}
            value={form.certificate}
            disabled={save.isPending || formLocked}
            onChange={(event) => edit({ certificate: event.target.value })}
          />
          <Field
            id="copilot-app-private-key"
            dataTestId="field-copilot-app-private-key"
            label={t("Private key (PEM)")}
            width="100%"
            multiline
            rows={5}
            autoComplete="off"
            value={form.privateKey}
            disabled={save.isPending || formLocked}
            onChange={(event) => edit({ privateKey: event.target.value })}
          />
        </Stack>
      )}

      <FeedbackAlert feedback={feedback} />

      {clientIdLocked && (
        <Note>
          {t(
            "While Microsoft 365 is connected you can replace the certificate and key. Disconnect first to change the client ID or remove the app registration.",
          )}
        </Note>
      )}
      {formLocked && (
        <Note>{t("Disconnect Microsoft 365 before you change the app registration.")}</Note>
      )}

      <Stack direction="row" sx={{ gap: "8px", flexWrap: "wrap" }}>
        {showForm && (
          <CustomizableButton
            text={t("Save app registration")}
            testId="button-copilot-save-app-registration"
            onClick={handleSave}
            loading={save.isPending}
            isDisabled={!filled || formLocked || save.isPending}
          />
        )}
        {showForm && replacing && (
          <CustomizableButton
            variant="outlined"
            text={t("Cancel")}
            testId="button-copilot-cancel-app-registration"
            onClick={() => {
              setReplacing(false);
              setForm(EMPTY);
              setFeedback(null);
            }}
            isDisabled={save.isPending}
          />
        )}
        {saved && !replacing && (
          <>
            <CustomizableButton
              variant="outlined"
              text={t("Replace")}
              testId="button-copilot-replace-app-registration"
              onClick={() => setReplacing(true)}
            />
            <CustomizableButton
              variant="outlined"
              color="error"
              text={t("Remove")}
              testId="button-copilot-remove-app-registration"
              onClick={() => {
                setRemoveError(null);
                setConfirming(true);
              }}
              isDisabled={connected}
            />
          </>
        )}
      </Stack>

      <StandardModal
        isOpen={confirming}
        onClose={() => {
          if (!remove.isPending) setConfirming(false);
        }}
        title={t("Remove app registration")}
        description={t(
          "Remove the app registration? Copilot usage can't connect until you add one again.",
        )}
        onSubmit={handleRemove}
        submitButtonText={t("Remove")}
        cancelButtonText={t("Cancel")}
        submitButtonColor={palette.status.error.text}
        isSubmitting={remove.isPending}
        maxWidth="480px"
        fitContent
      >
        {removeError ? <FeedbackAlert feedback={removeError} /> : undefined}
      </StandardModal>
    </Section>
  );
}
