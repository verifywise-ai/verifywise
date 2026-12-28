import { useEffect, useRef, useState } from "react";
import { Divider, SelectChangeEvent, Stack, Typography } from "@mui/material";
import { useSearchParams } from "react-router";
import {
  CheckSsoStatus,
  DiscoverSso,
  GetSsoLoginMode,
  SendSsoOptions,
  type SsoProviders,
} from "../../../../application/repository/ssoConfig.repository";
import {
  SSO_LAST_ORG_STORAGE_KEY,
  isSafeAuthorizationEndpoint,
} from "../../../../application/utils/ssoAttempt";
import Alert from "../../../components/Alert";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Select from "../../../components/Inputs/Select";
import { palette } from "../../../themes/palette";
import { SsoProviderButtons } from "./SsoProviderButtons";

/** Query parameter of an invitation's single sign-on link. */
const LINKED_ORG_PARAM = "sso_org";
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const NO_MATCH_NOTICE =
  "If you have access, we've sent your sign-in options to that address. You can also sign in with your password.";

/** Text buttons that read as links, as on the rest of the login page. */
const linkButtonSx = { fontSize: 13, fontWeight: 600, px: "4px", minWidth: 0, alignSelf: "center" };

interface Organization {
  organizationId: number;
  providers: SsoProviders;
}

/** What the section shows once the login mode is known. */
type StartView =
  | { kind: "loading" }
  | { kind: "off" }
  | ({ kind: "single" } & Organization)
  | ({ kind: "linked" } & Organization)
  | { kind: "email" };

/** The answer for the email it was asked for; shown only while that email is entered. */
type Lookup =
  | { email: string; status: "pending" | "notice" }
  | ({ email: string; status: "found" } & Organization);

/** Drops an OIDC provider whose authorization endpoint is not safe to open. */
const usableProviders = (providers: SsoProviders | undefined): SsoProviders => {
  const usable: SsoProviders = {};
  if (providers?.AzureAD) usable.AzureAD = providers.AzureAD;
  const oidc = providers?.OIDC;
  if (oidc?.authorizationEndpoint && isSafeAuthorizationEndpoint(oidc.authorizationEndpoint)) {
    usable.OIDC = oidc;
  }
  return usable;
};

const hasProviders = (providers: SsoProviders) => !!providers.AzureAD || !!providers.OIDC;

const parseOrganizationId = (value: string | null): number | null => {
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return id > 0 && Number.isSafeInteger(id) ? id : null;
};

const readRememberedOrganization = (): number | null => {
  try {
    return parseOrganizationId(localStorage.getItem(SSO_LAST_ORG_STORAGE_KEY));
  } catch {
    return null;
  }
};

const forgetRememberedOrganization = () => {
  try {
    localStorage.removeItem(SSO_LAST_ORG_STORAGE_KEY);
  } catch {
    // Storage unavailable: nothing was remembered.
  }
};

/** The sign-in methods an organization has enabled, from its check-status answers. */
const providersForOrganization = async (organizationId: number): Promise<SsoProviders> => {
  const [azure, oidc] = await Promise.all([
    CheckSsoStatus(organizationId, "AzureAD").catch(() => null),
    CheckSsoStatus(organizationId, "OIDC").catch(() => null),
  ]);
  const providers: SsoProviders = {};
  if (azure?.isEnabled && azure.hasConfig) {
    providers.AzureAD = { tenantId: azure.tenantId ?? "", clientId: azure.clientId ?? "" };
  }
  // A failed discovery comes back as { isEnabled: false, error }: no button.
  if (oidc?.isEnabled && oidc.hasConfig && oidc.authorizationEndpoint) {
    providers.OIDC = {
      authorizationEndpoint: oidc.authorizationEndpoint,
      clientId: oidc.clientId ?? "",
      scopes: oidc.scopes ?? "",
      displayName: oidc.displayName ?? "",
    };
  }
  return usableProviders(providers);
};

export interface SsoLoginSectionProps {
  email: string;
  isSubmitting: boolean;
  setIsSubmitting: (isSubmitting: boolean) => void;
  onError: (message: string) => void;
}

/**
 * Single sign-on on the login page: the organization's buttons when the
 * deployment has one organization, an invitation link names one, or this
 * browser signed in with one before; otherwise a lookup by the email's
 * domain. Renders nothing when single sign-on is off.
 */
const SsoLoginSection = ({
  email,
  isSubmitting,
  setIsSubmitting,
  onError,
}: SsoLoginSectionProps) => {
  const [searchParams, setSearchParams] = useSearchParams();
  // Read once: dropping the parameter later must not start the lookup again.
  const [linkedParam] = useState(() => searchParams.get(LINKED_ORG_PARAM));
  const [start, setStart] = useState<StartView>({ kind: "loading" });
  const [legacyOrganizations, setLegacyOrganizations] = useState<{ id: number; name: string }[]>(
    [],
  );
  const [showLegacy, setShowLegacy] = useState(false);
  const [legacySelection, setLegacySelection] = useState<{
    organizationId: number;
    providers: SsoProviders | null;
  } | null>(null);
  const [lookup, setLookup] = useState<Lookup | null>(null);

  const trimmedEmail = email.trim();
  // An answer counts only for the latest request and the email still entered.
  const lookupRequestRef = useRef(0);
  const currentEmailRef = useRef(trimmedEmail);
  const legacyRequestRef = useRef(0);

  useEffect(() => {
    currentEmailRef.current = trimmedEmail;
  }, [trimmedEmail]);

  useEffect(() => {
    let cancelled = false;
    const decide = async () => {
      let mode;
      try {
        mode = await GetSsoLoginMode();
      } catch {
        // 404 when single sign-on is off, or any failure: no single sign-on.
        if (!cancelled) setStart({ kind: "off" });
        return;
      }
      if (cancelled) return;
      if (mode?.mode === "single") {
        setStart({
          kind: "single",
          organizationId: mode.organizationId,
          providers: usableProviders(mode.providers),
        });
        return;
      }
      if (mode?.mode !== "discover") {
        setStart({ kind: "off" });
        return;
      }
      setLegacyOrganizations(mode.legacyOrganizations ?? []);

      const linkedId = parseOrganizationId(linkedParam);
      if (linkedId) {
        const providers = await providersForOrganization(linkedId);
        if (cancelled) return;
        if (hasProviders(providers)) {
          setStart({ kind: "linked", organizationId: linkedId, providers });
          return;
        }
      }

      const rememberedId = readRememberedOrganization();
      if (rememberedId) {
        const providers = await providersForOrganization(rememberedId);
        if (cancelled) return;
        if (hasProviders(providers)) {
          setStart({ kind: "linked", organizationId: rememberedId, providers });
          return;
        }
        forgetRememberedOrganization();
      }
      setStart({ kind: "email" });
    };
    void decide();
    return () => {
      cancelled = true;
    };
  }, [linkedParam]);

  const handleContinue = async () => {
    const target = trimmedEmail;
    const requestId = ++lookupRequestRef.current;
    const isLatest = () => requestId === lookupRequestRef.current;
    setLookup({ email: target, status: "pending" });

    let result;
    try {
      result = await DiscoverSso(target);
    } catch {
      // Never claim an email was sent when the lookup failed.
      if (isLatest()) setLookup(null);
      return;
    }
    if (!isLatest()) return;
    if (currentEmailRef.current !== target) {
      setLookup(null);
      return;
    }
    const providers = result?.found ? usableProviders(result.providers) : {};
    if (result?.found && hasProviders(providers)) {
      setLookup({
        email: target,
        status: "found",
        organizationId: result.organizationId,
        providers,
      });
      return;
    }
    setLookup({ email: target, status: "notice" });
    SendSsoOptions(target).catch(() => {});
  };

  const handleLegacyChange = async (event: SelectChangeEvent<string | number>) => {
    const organizationId = event.target.value ? Number(event.target.value) : null;
    const requestId = ++legacyRequestRef.current;
    if (!organizationId) {
      setLegacySelection(null);
      return;
    }
    setLegacySelection({ organizationId, providers: null });
    const providers = await providersForOrganization(organizationId);
    // A slow answer for a previously chosen organization must not replace the current one's.
    if (requestId === legacyRequestRef.current) setLegacySelection({ organizationId, providers });
  };

  const switchToEmailStep = () => {
    forgetRememberedOrganization();
    if (searchParams.has(LINKED_ORG_PARAM)) {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete(LINKED_ORG_PARAM);
          return next;
        },
        { replace: true },
      );
    }
    setStart({ kind: "email" });
  };

  if (start.kind === "loading" || start.kind === "off") return null;
  if (start.kind === "single" && !hasProviders(start.providers)) return null;

  const buttonsFor = ({ organizationId, providers }: Organization) => (
    <SsoProviderButtons
      organizationId={organizationId}
      providers={providers}
      isSubmitting={isSubmitting}
      setIsSubmitting={setIsSubmitting}
      onError={onError}
    />
  );

  const currentLookup = lookup?.email === trimmedEmail ? lookup : null;

  return (
    <>
      <Stack sx={{ position: "relative", my: "8px" }}>
        <Divider />
        <Typography
          sx={{
            position: "absolute",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            backgroundColor: palette.background.main,
            px: "4px",
            fontSize: 14,
            color: "text.secondary",
            fontWeight: 500,
          }}
        >
          or
        </Typography>
      </Stack>

      {start.kind === "single" && buttonsFor(start)}

      {start.kind === "linked" && (
        <>
          {buttonsFor(start)}
          <CustomizableButton
            variant="text"
            text="Use a different email"
            sx={linkButtonSx}
            testId="button-login-sso-different-email"
            onClick={switchToEmailStep}
          />
        </>
      )}

      {start.kind === "email" && (
        <>
          <CustomizableButton
            type="button"
            variant="outlined"
            text="Continue with SSO"
            fullWidth
            isDisabled={!EMAIL_PATTERN.test(trimmedEmail)}
            loading={currentLookup?.status === "pending"}
            testId="button-login-continue-sso"
            onClick={handleContinue}
          />
          {currentLookup?.status === "found" && buttonsFor(currentLookup)}
          {currentLookup?.status === "notice" && (
            <Alert variant="info" body={NO_MATCH_NOTICE} inline />
          )}
          {legacyOrganizations.length > 0 &&
            (showLegacy ? (
              <>
                <Select
                  id="sso-organization"
                  label="Organization"
                  isRequired
                  placeholder="Select your organization"
                  value={legacySelection?.organizationId ?? ""}
                  items={legacyOrganizations.map((o) => ({ _id: o.id, name: o.name }))}
                  onChange={handleLegacyChange}
                  getOptionValue={(option) => option._id}
                  sx={{ width: 360 }}
                />
                {legacySelection?.providers &&
                  buttonsFor({
                    organizationId: legacySelection.organizationId,
                    providers: legacySelection.providers,
                  })}
              </>
            ) : (
              <CustomizableButton
                variant="text"
                text="Choose your organization from a list"
                sx={linkButtonSx}
                testId="button-login-sso-choose-organization"
                onClick={() => setShowLegacy(true)}
              />
            ))}
        </>
      )}
    </>
  );
};

export default SsoLoginSection;
