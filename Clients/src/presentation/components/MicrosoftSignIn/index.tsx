import { useTheme } from "@mui/material";
import {
  MICROSOFT_SSO_CALLBACK_PATH,
  buildMicrosoftAuthorizeUrl,
} from "../../../application/utils/microsoftSso";
import { ReactComponent as MicrosoftIcon } from "../../assets/icons/microsoft-icon.svg";
import { SsoSignIn } from "../SsoSignIn";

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
  return (
    <SsoSignIn
      provider="AzureAD"
      label={text}
      icon={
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
      }
      organizationId={organizationId}
      configured={!!tenantId && !!clientId}
      notConfiguredLabel="Microsoft Sign-In Not Configured"
      notConfiguredMessage="Microsoft Sign-In is not configured. Please contact your administrator."
      startFailedMessage="Microsoft sign-in could not start in this browser. Please try again."
      buildAuthorizeUrl={(attempt, codeChallenge) =>
        buildMicrosoftAuthorizeUrl({
          tenantId: tenantId!,
          clientId: clientId!,
          redirectUri: `${window.location.origin}${MICROSOFT_SSO_CALLBACK_PATH}`,
          state: attempt.state,
          nonce: attempt.nonce,
          codeChallenge,
        })
      }
      isSubmitting={isSubmitting}
      setIsSubmitting={setIsSubmitting}
      onError={onError}
    />
  );
};
