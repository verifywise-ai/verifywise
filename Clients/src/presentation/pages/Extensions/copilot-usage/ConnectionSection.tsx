import { useCallback, useEffect, useRef, useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import {
  copilotUsageErrorMessage,
  startCopilotUsageSignIn,
  type CopilotUsageAppRegistration,
  type CopilotUsageConnection,
} from "../../../../application/repository/copilotUsage.repository";
import {
  useCheckCopilotUsageConnection,
  useConfirmCopilotUsageNotice,
  useDisconnectCopilotUsage,
} from "../../../../application/hooks/useCopilotUsage";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Checkbox from "../../../components/Inputs/Checkbox";
import { VWLink } from "../../../components/Link/VWLink";
import StandardModal from "../../../components/Modals/StandardModal";
import { palette } from "../../../themes/palette";
import { NOT_MICROSOFT, openMicrosoftPage } from "./microsoftConnect";
import { FeedbackAlert, Note, Section, type Feedback } from "./parts";
import { useMounted } from "./useMounted";
import { usePageRestore } from "./usePageRestore";

/** Microsoft's own instructions: the address of the app's entry differs per tenant. */
const REMOVE_CONSENT_URL =
  "https://learn.microsoft.com/entra/identity/enterprise-apps/manage-application-permissions";

/** One message per state. A status or reason this version does not know gets a general one. */
function statusMessage({ status, status_reason: reason }: CopilotUsageConnection): string {
  switch (status) {
    case "active":
      return "Microsoft 365 is connected.";
    case "pending":
      return reason === "consent_not_ready"
        ? "The permission is not active in Microsoft 365 yet. Wait a few minutes, then check again."
        : "The connection has not been checked yet.";
    case "needs_attention":
      return reason === "consent_withdrawn"
        ? "Microsoft 365 no longer allows VerifyWise to read the teams. Restore the permission there and check again, or connect again."
        : "The connection needs attention. Check it again, or connect again.";
    case "not_connected":
      return reason === "consent_declined"
        ? "Microsoft 365 is not connected: the permission was declined."
        : "Microsoft 365 is not connected.";
    default:
      return "The connection status is not known. Reload the page.";
  }
}

export function ConnectionSection({
  connection,
  registrationSource,
  onAction,
}: {
  connection: CopilotUsageConnection;
  /** `none`: no Microsoft app to sign in with yet. Unknown: not blocked. */
  registrationSource?: CopilotUsageAppRegistration["source"];
  /** Called when the Admin starts to connect, check or disconnect. */
  onAction: () => void;
}) {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const confirmNotice = useConfirmCopilotUsageNotice();
  const check = useCheckCopilotUsageConnection();
  const disconnect = useDisconnectCopilotUsage();

  const [ticked, setTicked] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [disconnected, setDisconnected] = useState(false);
  const [disconnectError, setDisconnectError] = useState<Feedback | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const mounted = useMounted();

  const { status, tenant_id: tenantId, notice_confirmed_at: confirmedAt } = connection;
  const busy = connecting || check.isPending || disconnect.isPending;

  usePageRestore(useCallback(() => setConnecting(false), []));

  // The button that opened the dialog is gone now, so the focus goes to the new status.
  useEffect(() => {
    if (disconnected) statusRef.current?.focus();
  }, [disconnected]);

  const failure = (error: unknown, fallback: string): Feedback => ({
    variant: "error",
    text: copilotUsageErrorMessage(error) ?? t(fallback),
  });

  const startAction = () => {
    setFeedback(null);
    onAction();
  };

  const handleConnect = async () => {
    startAction();
    setConnecting(true);
    try {
      if (!confirmedAt) await confirmNotice.mutateAsync();
      const { url } = await startCopilotUsageSignIn();
      if (!mounted.current) return;
      // On success the page is leaving, and the button stays busy until it has.
      if (openMicrosoftPage(url, "sign_in")) return;
      setFeedback({ variant: "error", text: t(NOT_MICROSOFT) });
    } catch (error) {
      setFeedback(failure(error, "Could not start the Microsoft sign-in. Try again."));
    }
    setConnecting(false);
  };

  const handleCheck = async () => {
    startAction();
    try {
      const next = await check.mutateAsync();
      if (next.status === status && next.status_reason === connection.status_reason) {
        setFeedback({ variant: "info", text: t("Checked. Nothing has changed.") });
      }
    } catch (error) {
      setFeedback(failure(error, "Could not check the connection. Try again."));
    }
  };

  const handleDisconnect = async () => {
    setDisconnectError(null);
    startAction();
    try {
      await disconnect.mutateAsync();
      setConfirming(false);
      setDisconnected(true);
    } catch (error) {
      setDisconnectError(failure(error, "Could not disconnect Microsoft 365. Try again."));
    }
  };

  const details = tenantId
    ? [
        [t("Tenant ID"), tenantId],
        [t("Connected by"), connection.tenant_admin_email],
        [t("Connected on"), connection.connected_at && formatDate(connection.connected_at)],
      ].filter(([, value]) => value)
    : [];
  const canConnect = status === "not_connected" || status === "needs_attention";
  const noApp = registrationSource === "none";
  const canCheck = Boolean(tenantId) && (status === "pending" || status === "needs_attention");

  return (
    <Section title={t("Connection")}>
      <Typography
        ref={statusRef}
        role="status"
        tabIndex={-1}
        data-testid="copilot-connection-status"
        sx={{ fontSize: "13px", fontWeight: 500, color: palette.text.primary, outline: "none" }}
      >
        {t(statusMessage(connection))}
      </Typography>

      {details.length > 0 && (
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

      <Note>
        {t(
          "Microsoft's permission covers every user in your tenant. VerifyWise will read prompts only from the teams you choose below.",
        )}
      </Note>

      {confirmedAt ? (
        <Stack sx={{ gap: "4px" }}>
          <Note>{t("We have told our employees that their Copilot prompts will be checked.")}</Note>
          <Note>{fill(t("Confirmed on {date}."), { date: formatDate(confirmedAt) })}</Note>
        </Stack>
      ) : (
        <Checkbox
          id="copilot-notice"
          value="notice"
          size="small"
          label={t("We have told our employees that their Copilot prompts will be checked.")}
          isChecked={ticked}
          isDisabled={busy}
          onChange={(event) => setTicked(event.target.checked)}
        />
      )}

      <FeedbackAlert feedback={feedback} />

      {(canConnect || canCheck || tenantId) && (
        <Stack direction="row" sx={{ gap: "8px", flexWrap: "wrap" }}>
          {canCheck && (
            <CustomizableButton
              text={t("Check again")}
              testId="button-copilot-check-connection"
              onClick={handleCheck}
              loading={check.isPending}
              isDisabled={busy}
            />
          )}
          {canConnect && (
            <CustomizableButton
              variant={canCheck ? "outlined" : "contained"}
              text={t(tenantId ? "Connect again" : "Connect Microsoft 365")}
              testId="button-copilot-connect"
              onClick={handleConnect}
              loading={connecting}
              isDisabled={busy || noApp || !(confirmedAt || ticked)}
            />
          )}
          {tenantId && (
            <CustomizableButton
              variant="outlined"
              color="error"
              text={t("Disconnect")}
              testId="button-copilot-disconnect"
              onClick={() => {
                setDisconnectError(null);
                setConfirming(true);
              }}
              isDisabled={busy}
            />
          )}
        </Stack>
      )}

      {canConnect && noApp && <Note>{t("Add an app registration first")}</Note>}

      {disconnected && !tenantId && (
        <Stack sx={{ gap: "4px", alignItems: "flex-start" }}>
          <Note>
            {t("Disconnecting here does not remove the permission you gave in Microsoft 365.")}
          </Note>
          <Box sx={{ fontSize: "13px" }}>
            <VWLink url={REMOVE_CONSENT_URL} openInNewTab testId="link-copilot-remove-permission">
              {t("How to remove the permission in Microsoft 365")}
            </VWLink>
          </Box>
        </Stack>
      )}

      <StandardModal
        isOpen={confirming}
        onClose={() => {
          if (!disconnect.isPending) setConfirming(false);
        }}
        title={t("Disconnect Microsoft 365?")}
        description={t(
          "This removes the connection, the teams and the records of checked and flagged prompts. Settings stay. If checks already ran and you connect again, prompts from before that are not checked.",
        )}
        onSubmit={handleDisconnect}
        submitButtonText={t("Disconnect")}
        cancelButtonText={t("Cancel")}
        submitButtonColor={palette.status.error.text}
        isSubmitting={disconnect.isPending}
        maxWidth="480px"
        fitContent
      >
        {disconnectError ? <FeedbackAlert feedback={disconnectError} /> : undefined}
      </StandardModal>
    </Section>
  );
}
