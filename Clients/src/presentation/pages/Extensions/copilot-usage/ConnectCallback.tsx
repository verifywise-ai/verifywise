import { useCallback, useEffect, useRef } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Box, CircularProgress, Typography } from "@mui/material";
import {
  completeCopilotUsageConsent,
  completeCopilotUsageSignIn,
  copilotUsageErrorMessage,
} from "../../../../application/repository/copilotUsage.repository";
import { useCan, usePermissionsSettled } from "../../../../application/hooks/useCan";
import { COPILOT_USAGE_QUERY_KEY } from "../../../../application/hooks/useCopilotUsage";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import {
  COPILOT_USAGE_SETTINGS_PATH,
  NOT_MICROSOFT,
  openMicrosoftPage,
  readMicrosoftReturn,
  takeConnectStep,
  type MicrosoftReturn,
} from "./microsoftConnect";
import type { Feedback } from "./parts";
import { useMounted } from "./useMounted";
import { usePageRestore } from "./usePageRestore";

const NOT_FINISHED = "The Microsoft 365 connection did not finish. Try again.";

const failure = (text: string): Feedback => ({ variant: "error", text });

/**
 * "left" when the browser is on its way to Microsoft, else what the settings page shows.
 * Microsoft's page is not opened once `isHere` says that the user has left this one.
 */
async function finish(
  result: MicrosoftReturn,
  isHere: () => boolean,
): Promise<Feedback | null | "left"> {
  switch (result.kind) {
    case "sign_in": {
      const { code, state } = result;
      const { consent_url: consentUrl } = await completeCopilotUsageSignIn({ code, state });
      if (!isHere()) return null;
      return openMicrosoftPage(consentUrl, "consent") ? "left" : failure(NOT_MICROSOFT);
    }
    case "sign_in_error":
      return result.cancelled
        ? { variant: "info", text: "Microsoft sign-in was cancelled." }
        : failure("Microsoft sign-in did not finish. Try again.");
    case "consent": {
      const { state, error } = result;
      const { tenant_id: tenantId } = await completeCopilotUsageConsent(
        error ? { state, error } : { state },
      );
      // Every other outcome is a state of the connection, which the settings page describes.
      return error && tenantId
        ? {
            variant: "info",
            text: "The permission was declined. Your existing connection was kept.",
          }
        : null;
    }
    default:
      return failure(NOT_FINISHED);
  }
}

/**
 * Where Microsoft sends the Admin back, after the sign-in and again after the consent. The
 * query holds one-time values: they are read once, removed from the address bar and the
 * history before anything is sent, and never stored or logged.
 */
export default function ConnectCallback() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const allowed = useCan("extension.admin");
  const settled = usePermissionsSettled();
  // Refs outlive StrictMode's second effect run, so the values go out once.
  const started = useRef(false);
  const mounted = useMounted();

  const backToSettings = useCallback(
    (feedback: Feedback | null) =>
      navigate(COPILOT_USAGE_SETTINGS_PATH, {
        replace: true,
        state: feedback && { copilotUsageFeedback: feedback },
      }),
    [navigate],
  );

  useEffect(() => {
    if (!settled || !allowed || started.current) return;
    started.current = true;
    const result = readMicrosoftReturn(location.search, takeConnectStep());
    navigate(location.pathname, { replace: true });

    const run = async () => {
      const outcome = await finish(result, () => mounted.current).catch((error: unknown) =>
        failure(copilotUsageErrorMessage(error) ?? NOT_FINISHED),
      );
      if (outcome === "left") return;
      if (!mounted.current) {
        // The settings page may be open already: it reads the connection again.
        void queryClient.invalidateQueries({ queryKey: COPILOT_USAGE_QUERY_KEY });
        return;
      }
      queryClient.removeQueries({ queryKey: COPILOT_USAGE_QUERY_KEY });
      backToSettings(outcome);
    };
    void run();
  }, [
    settled,
    allowed,
    location.search,
    location.pathname,
    navigate,
    queryClient,
    backToSettings,
    mounted,
  ]);

  usePageRestore(useCallback(() => backToSettings(null), [backToSettings]));

  if (!settled) return null;
  if (!allowed) return <Navigate to="/" replace />;

  return (
    <Box
      role="status"
      sx={{ display: "flex", alignItems: "center", gap: "12px", p: "24px" }}
      data-testid="copilot-connect-progress"
    >
      <CircularProgress size={20} aria-hidden="true" />
      <Typography sx={{ fontSize: "13px" }}>{t("Connecting to Microsoft 365...")}</Typography>
    </Box>
  );
}
