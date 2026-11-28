import { Button, useTheme } from "@mui/material";
import { useEffect } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router";
import { setExpiration } from "../../../application/redux/auth/authSlice";
import { startSession } from "../../../application/utils/clearSession";
import {
  MICROSOFT_SSO_CALLBACK_PATH,
  buildMicrosoftAuthorizeUrl,
  clearMicrosoftSsoAttempt,
  createCodeChallenge,
  startMicrosoftSsoAttempt,
} from "../../../application/utils/microsoftSso";
import { ReactComponent as MicrosoftIcon } from "../../assets/icons/microsoft-icon.svg";
import { palette, radiusPx } from "../../themes/palette";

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

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (
        event.data?.type === "MICROSOFT_AUTH_SUCCESS" ||
        event.data?.type === "MICROSOFT_AUTH_ERROR"
      ) {
        // The popup used its own copy; this tab's copy is no longer needed.
        clearMicrosoftSsoAttempt();
      }
      if (event.data?.type === "MICROSOFT_AUTH_SUCCESS") {
        startSession(dispatch, event.data.token);
        dispatch(setExpiration(event.data.expirationDate));
        localStorage.setItem("root_version", __APP_VERSION__);
        setIsSubmitting(false);
        navigate("/");
      } else if (event.data?.type === "MICROSOFT_AUTH_ERROR") {
        setIsSubmitting(false);
        onError?.(event.data.error || "SSO authentication failed");
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [dispatch, navigate, setIsSubmitting, onError]);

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
