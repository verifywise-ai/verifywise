import { useCallback, useEffect, useRef } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router";
import { setExpiration, type SessionClaims } from "../../../application/redux/auth/authSlice";
import { startSession } from "../../../application/utils/clearSession";
import { getAuthSession } from "../../../application/repository/auth.repository";
import { takeMcpAuthorizationReturn } from "../../../application/utils/mcpAuthorizeReturn";
import {
  SSO_LAST_ORG_STORAGE_KEY,
  SSO_MESSAGES,
  clearSsoAttempt,
  createCodeChallenge,
  startSsoAttempt,
  type SsoAttempt,
  type SsoProvider,
} from "../../../application/utils/ssoAttempt";
import { palette, radiusPx } from "../../themes/palette";
import { CustomizableButton } from "../button/customizable-button";

/** How often to check whether the popup was closed. */
const POPUP_POLL_MS = 500;
/** How long after the popup closes a late result message is still awaited. */
const POPUP_CLOSED_GRACE_MS = 1500;

/** The prefix of the messages the callback page posts back: `<prefix>_AUTH_SUCCESS` / `_ERROR`. */
const MESSAGE_PREFIX: Record<SsoProvider, string> = {
  AzureAD: "MICROSOFT",
  OIDC: "OIDC",
};

export interface SsoSignInProps {
  provider: SsoProvider;
  label: string;
  icon: React.ReactNode;
  /** The provider's authorize URL for the attempt, given its PKCE challenge. */
  buildAuthorizeUrl: (attempt: SsoAttempt, codeChallenge: string) => string;
  organizationId?: number;
  /** False when the organization's configuration for this provider is incomplete. */
  configured?: boolean;
  notConfiguredLabel?: string;
  notConfiguredMessage?: string;
  startFailedMessage?: string;
  isSubmitting: boolean;
  setIsSubmitting: (isSubmitting: boolean) => void;
  onError?: (message: string) => void;
}

/**
 * A sign-in button that runs a provider's authorization code flow in a
 * popup. The popup's callback page redeems the code and posts the result back.
 */
export const SsoSignIn: React.FC<SsoSignInProps> = ({
  provider,
  label,
  icon,
  buildAuthorizeUrl,
  organizationId,
  configured = true,
  notConfiguredLabel = "Sign-in not configured",
  notConfiguredMessage = "Sign-in is not configured. Please contact your administrator.",
  startFailedMessage = "Sign-in could not start in this browser. Please try again.",
  isSubmitting,
  setIsSubmitting,
  onError,
}) => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const successType = `${MESSAGE_PREFIX[provider]}_AUTH_SUCCESS`;
  const errorType = `${MESSAGE_PREFIX[provider]}_AUTH_ERROR`;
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
        clearSsoAttempt(provider);
        setIsSubmitting(false);
      }, POPUP_CLOSED_GRACE_MS);
    }, POPUP_POLL_MS);
  };

  useEffect(() => stopWatchingPopup, [stopWatchingPopup]);

  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      // Same origin is not enough: any other window or frame of this app
      // could post a result. Only the popup this button opened counts.
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === successType || event.data?.type === errorType) {
        popupRef.current = null;
        stopWatchingPopup();
        // The popup used its own copy; this tab's copy is no longer needed.
        clearSsoAttempt(provider);
      }
      if (event.data?.type === successType) {
        const session: SessionClaims = event.data.session ?? (await getAuthSession());
        startSession(dispatch, session);
        dispatch(setExpiration(event.data.expirationDate));
        localStorage.setItem("root_version", __APP_VERSION__);
        // The login page offers this organization's buttons first next time.
        if (organizationId) localStorage.setItem(SSO_LAST_ORG_STORAGE_KEY, String(organizationId));
        setIsSubmitting(false);
        navigate(takeMcpAuthorizationReturn() ?? "/");
      } else if (event.data?.type === errorType) {
        setIsSubmitting(false);
        onError?.(event.data.error || SSO_MESSAGES.failed);
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [
    dispatch,
    navigate,
    setIsSubmitting,
    onError,
    stopWatchingPopup,
    provider,
    successType,
    errorType,
    organizationId,
  ]);

  const handleClick = () => {
    if (!configured || !organizationId) {
      onError?.(notConfiguredMessage);
      return;
    }
    setIsSubmitting(true);

    const fail = (message: string) => {
      clearSsoAttempt(provider);
      setIsSubmitting(false);
      onError?.(message);
    };

    // Stored before the popup opens: the popup starts with a copy of this
    // tab's sessionStorage, taken when window.open runs.
    let attempt: SsoAttempt;
    try {
      attempt = startSsoAttempt(provider, organizationId);
    } catch {
      return fail(startFailedMessage);
    }

    // Opened inside the click, before any await, so popup blockers allow it;
    // it is sent to the provider once the PKCE challenge is computed. "_blank",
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
        popup.location.href = buildAuthorizeUrl(attempt, codeChallenge);
      })
      .catch(() => {
        popupRef.current = null;
        stopWatchingPopup();
        popup.close();
        fail(startFailedMessage);
      });
  };

  const disabled = isSubmitting || !configured || !organizationId;

  return (
    <CustomizableButton
      fullWidth
      onClick={handleClick}
      isDisabled={disabled}
      sx={{
        "backgroundColor": palette.text.primary,
        "color": palette.background.main,
        "boxShadow": "none",
        "textTransform": "none",
        "borderRadius": radiusPx.sm,
        "paddingLeft": "48px",
        "&:hover": { backgroundColor: palette.text.primary, boxShadow: "none" },
        "&:disabled": { backgroundColor: palette.border.dark, color: palette.text.tertiary },
      }}
    >
      {icon}
      {disabled && !isSubmitting ? notConfiguredLabel : label}
    </CustomizableButton>
  );
};
