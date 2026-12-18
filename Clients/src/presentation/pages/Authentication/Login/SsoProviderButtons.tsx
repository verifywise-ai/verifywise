import { KeyRound } from "lucide-react";
import type { SsoProviders } from "../../../../application/repository/ssoConfig.repository";
import {
  OIDC_SSO_CALLBACK_PATH,
  buildOidcAuthorizeUrl,
} from "../../../../application/utils/ssoAttempt";
import { MicrosoftSignIn } from "../../../components/MicrosoftSignIn";
import { SsoSignIn } from "../../../components/SsoSignIn";

export interface SsoProviderButtonsProps {
  organizationId: number;
  providers: SsoProviders;
  isSubmitting: boolean;
  setIsSubmitting: (isSubmitting: boolean) => void;
  onError: (message: string) => void;
}

/**
 * One sign-in button per method the organization has enabled. The caller
 * passes providers already checked (SsoLoginSection usableProviders).
 */
export const SsoProviderButtons = ({
  organizationId,
  providers,
  isSubmitting,
  setIsSubmitting,
  onError,
}: SsoProviderButtonsProps) => {
  const { AzureAD: azure, OIDC: oidc } = providers;
  return (
    <>
      {azure && (
        <MicrosoftSignIn
          isSubmitting={isSubmitting}
          setIsSubmitting={setIsSubmitting}
          tenantId={azure.tenantId}
          clientId={azure.clientId}
          organizationId={organizationId}
          text="Sign in with Microsoft"
          onError={onError}
        />
      )}
      {oidc && (
        <SsoSignIn
          provider="OIDC"
          label={`Sign in with ${oidc.displayName || "SSO"}`}
          icon={
            <KeyRound size={16} strokeWidth={1.5} style={{ position: "absolute", left: "20px" }} />
          }
          organizationId={organizationId}
          configured={!!oidc.clientId}
          isSubmitting={isSubmitting}
          setIsSubmitting={setIsSubmitting}
          onError={onError}
          buildAuthorizeUrl={(attempt, codeChallenge) =>
            buildOidcAuthorizeUrl({
              authorizationEndpoint: oidc.authorizationEndpoint,
              clientId: oidc.clientId,
              redirectUri: `${window.location.origin}${OIDC_SSO_CALLBACK_PATH}`,
              scopes: oidc.scopes || "openid email profile",
              state: attempt.state,
              nonce: attempt.nonce,
              codeChallenge,
            })
          }
        />
      )}
    </>
  );
};
