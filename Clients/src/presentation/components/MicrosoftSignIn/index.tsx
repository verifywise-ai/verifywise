import { Button, useTheme } from "@mui/material";
import { useCallback, useEffect, useRef } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router";
import { setExpiration } from "../../../application/redux/auth/authSlice";
import { startSession } from "../../../application/utils/clearSession";
import {
  MICROSOFT_SSO_CALLBACK_PATH,
  MICROSOFT_SSO_MESSAGES,
  buildMicrosoftAuthorizeUrl,
  clearMicrosoftSsoAttempt,
  createCodeChallenge,
  startMicrosoftSsoAttempt,
} from "../../../application/utils/microsoftSso";
import { takeMcpAuthorizationReturn } from "../../../application/utils/mcpAuthorizeReturn";
import { ReactComponent as MicrosoftIcon } from "../../assets/icons/microsoft-icon.svg";
import { palette, radiusPx } from "../../themes/palette";

/** How often to check whether the popup was closed. */
const POPUP_POLL_MS = 500;
/** How long after the popup closes a late result message is still awaited. */
const POPUP_CLOSED_GRACE_MS = 1500;

interface MicrosoftSignInProps {
  isSubmitting: boolean;
  setIsSubmitting: (isSubmitting: boolean) => void;
  tenantId?: string;
  clientId?: string;
  organizationId?: number;
  onError?: (message: string) => void;
  text?: string;
}

export const MicrosoftSignIn: React.FC<MicrosoftSignInProps> = ({
  isSubmitting,
  setIsSubmitting,
  tenantId,
  clientId,
  organizationId,
  onError,
  text = "Sign in with Microsoft",
}) => {
  const theme = useTheme();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  /** The popup this button opened: the only window whose result is accepted. */
  const popupRef = useRef<Window | null>(null);
  const closeWatch = useRef<{
    poll?: ReturnType<typeof setInterval>;
    grace?: ReturnType<typeof setTimeout>;
  }>({});

  const stopWatchingPopup = useCallback(() => {
    clearInterval(closeWatch.current.poll);
    clearTimeout(closeWatch.current.grace);
    closeWatch.current = {};
  }, []);

  /**
   * Resets the button when the popup is closed without a result. `closed`
   * also reads true for a popup that is still open but whose opener link a
   * Cross-Origin-Opener-Policy page cut (Chromium and WebKit alike), and the
   * two cannot be told apart. So the reset waits a grace period for a late
   * message and stays silent: no error, and only this tab's copy of the
   * attempt is cleared. A cut-off popup keeps its own copy and finishes the
   * sign-in by itself.
   */
  const watchPopup = (popup: Window) => {
    stopWatchingPopup();
    closeWatch.current.poll = setInterval(() => {
      if (!popup.closed) return;
      clearInterval(closeWatch.current.poll);
      closeWatch.current.grace = setTimeout(() => {
        closeWatch.current = {};
        popupRef.current = null;
        clearMicrosoftSsoAttempt();
        setIsSubmitting(false);
      }, POPUP_CLOSED_GRACE_MS);
    }, POPUP_POLL_MS);
  };

  useEffect(() => stopWatchingPopup, [stopWatchingPopup]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      // Same origin is not enough: any other window or frame of this app
      // could post a result. Only the popup this button opened counts.
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (
        event.data?.type === "MICROSOFT_AUTH_SUCCESS" ||
        event.data?.type === "MICROSOFT_AUTH_ERROR"
      ) {
        popupRef.current = null;
        stopWatchingPopup();
        // The popup used its own copy; this tab's copy is no longer needed.
        clearMicrosoftSsoAttempt();
      }
      if (event.data?.type === "MICROSOFT_AUTH_SUCCESS") {
        startSession(dispatch, event.data.token);
        dispatch(setExpiration(event.data.expirationDate));
        localStorage.setItem("root_version", __APP_VERSION__);
        setIsSubmitting(false);
        navigate(takeMcpAuthorizationReturn() ?? "/");
      } else if (event.data?.type === "MICROSOFT_AUTH_ERROR") {
        setIsSubmitting(false);
        onError?.(event.data.error || MICROSOFT_SSO_MESSAGES.failed);
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [dispatch, navigate, setIsSubmitting, onError, stopWatchingPopup]);

  const handleClick = () => {
    if (!tenantId || !clientId || !organizationId) {
      onError?.("Microsoft Sign-In is not configured. Please contact your administrator.");
      return;
    }
    setIsSubmitting(true);

    const fail = (message: string) => {
      clearMicrosoftSsoAttempt();
      setIsSubmitting(false);
      onError?.(message);
    };

    // Stored before the popup opens: the popup starts with a copy of this
    // tab's sessionStorage, taken when window.open runs.
    let attempt: ReturnType<typeof startMicrosoftSsoAttempt>;
    try {
      attempt = startMicrosoftSsoAttempt(organizationId);
    } catch {
      return fail("Microsoft sign-in could not start in this browser. Please try again.");
    }

    // Opened inside the click, before any await, so popup blockers allow it;
    // it is sent to Microsoft once the PKCE challenge is computed. "_blank",
    // not a named window: reusing an open window would keep that window's
    // older copy of sessionStorage, with an earlier attempt's state.
    const popup = window.open("about:blank", "_blank", "width=500,height=650");
    if (!popup) {
      return fail("Popup blocked. Please allow popups for this site and try again.");
    }
    popupRef.current = popup;
    watchPopup(popup);

    createCodeChallenge(attempt.codeVerifier)
      .then((codeChallenge) => {
        popup.location.href = buildMicrosoftAuthorizeUrl({
          tenantId,
          clientId,
          redirectUri: `${window.location.origin}${MICROSOFT_SSO_CALLBACK_PATH}`,
          state: attempt.state,
          nonce: attempt.nonce,
          codeChallenge,
        });
      })
      .catch(() => {
        popupRef.current = null;
        stopWatchingPopup();
        popup.close();
        fail("Microsoft sign-in could not start in this browser. Please try again.");
      });
  };

  const disabled = isSubmitting || !tenantId || !clientId || !organizationId;

  return (
    <Button
      type="button"
      disableRipple
      variant="contained"
      sx={{
        "height": 34,
        "fontSize": "13px",
        "backgroundColor": palette.text.primary,
        "color": palette.background.main,
        "boxShadow": "none",
        "textTransform": "none",
        "borderRadius": radiusPx.sm,
        "position": "relative",
        "paddingLeft": theme.spacing(6),
        "&:hover": { backgroundColor: palette.text.primary, boxShadow: "none" },
        "&:disabled": { backgroundColor: palette.border.dark, color: palette.text.tertiary },
      }}
      onClick={handleClick}
      disabled={disabled}
    >
      <MicrosoftIcon
        style={{
          position: "absolute",
          left: theme.spacing(2.5),
          width: "20px",
          height: "20px",
          backgroundColor: "white",
          borderRadius: "2px",
          padding: "2px",
        }}
      />
      {disabled && !isSubmitting ? "Microsoft Sign-In Not Configured" : text}
    </Button>
  );
};
