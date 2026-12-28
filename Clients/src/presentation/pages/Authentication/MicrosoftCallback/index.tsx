import { useEffect, useState } from "react";
import { Box, CircularProgress, Typography } from "@mui/material";
import { useNavigate, useSearchParams } from "react-router";
import { useDispatch } from "react-redux";
import { setExpiration } from "../../../../application/redux/auth/authSlice";
import { startSession } from "../../../../application/utils/clearSession";
import { takeMcpAuthorizationReturn } from "../../../../application/utils/mcpAuthorizeReturn";
import { loginUserWithMicrosoft } from "../../../../application/repository/user.repository";
import { getAuthSession } from "../../../../application/repository/auth.repository";
import { getApiErrorReason, isClientError } from "../../../../application/utils/apiErrorReason";
import {
  MICROSOFT_SSO_CALLBACK_PATH,
  MICROSOFT_SSO_MESSAGES,
  consumeMicrosoftSsoAttempt,
  microsoftErrorMessage,
} from "../../../../application/utils/microsoftSso";

const MicrosoftCallback: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const [error, setError] = useState<string>("");

  useEffect(() => {
    const finishLogin = async () => {
      // Read and removed first, so the values work once whatever happens next.
      const attempt = consumeMicrosoftSsoAttempt();
      const code = searchParams.get("code");
      const returnedState = searchParams.get("state");
      const errorParam = searchParams.get("error");

      const fail = (msg: string) => {
        setError(msg);
        if (window.opener) {
          window.opener.postMessage(
            { type: "MICROSOFT_AUTH_ERROR", error: msg },
            window.location.origin,
          );
          setTimeout(() => window.close(), 3000);
        } else {
          setTimeout(() => navigate("/login", { state: { error: msg } }), 3000);
        }
      };

      // Nothing from the URL is acted on or shown unless it answers the
      // sign-in this browser started, and then only as a fixed sentence.
      if (!attempt || !returnedState || returnedState !== attempt.state) {
        return fail(MICROSOFT_SSO_MESSAGES.unverified);
      }
      if (errorParam) return fail(microsoftErrorMessage(errorParam));
      if (!code) return fail(MICROSOFT_SSO_MESSAGES.failed);

      const organizationId = parseInt(attempt.organizationId, 10);
      if (!organizationId) return fail("Invalid organization context for SSO callback");

      const redirectUri = `${window.location.origin}${MICROSOFT_SSO_CALLBACK_PATH}`;
      try {
        const response = await loginUserWithMicrosoft({
          code,
          organizationId,
          redirectUri,
          codeVerifier: attempt.codeVerifier,
          nonce: attempt.nonce,
        });
        if (response.status !== 200 && response.status !== 202) {
          return fail(MICROSOFT_SSO_MESSAGES.failed);
        }
        // The raw access JWT is never posted between windows or stored in
        // Redux; read the claims of the httpOnly cookie set by the login.
        const session = await getAuthSession();
        const expirationDate = Date.now() + 30 * 24 * 60 * 60 * 1000;

        if (window.opener) {
          window.opener.postMessage(
            { type: "MICROSOFT_AUTH_SUCCESS", session, expirationDate },
            window.location.origin,
          );
          window.close();
        } else {
          startSession(dispatch, session);
          dispatch(setExpiration(expirationDate));
          localStorage.setItem("root_version", __APP_VERSION__);
          navigate(takeMcpAuthorizationReturn() ?? "/");
        }
      } catch (error) {
        // A 4xx carries the server's message, already in the user's language;
        // a 5xx body can hold internal details and is never shown.
        const reason = isClientError(error) ? getApiErrorReason(error) : null;
        fail(reason || MICROSOFT_SSO_MESSAGES.failed);
      }
    };

    finishLogin();
  }, [searchParams, navigate, dispatch]);

  return (
    <Box
      display="flex"
      flexDirection="column"
      justifyContent="center"
      alignItems="center"
      height="100vh"
      gap={2}
    >
      {error ? (
        <>
          <Typography color="error" variant="h6">
            {error}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Redirecting to login...
          </Typography>
        </>
      ) : (
        <>
          <CircularProgress />
          <Typography variant="body1">Completing sign in...</Typography>
        </>
      )}
    </Box>
  );
};

export default MicrosoftCallback;
