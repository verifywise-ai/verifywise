import {
  Button,
  Divider,
  IconButton,
  Stack,
  Typography,
  useTheme,
  Box,
  SelectChangeEvent,
} from "@mui/material";
import React, { Suspense, useEffect, useState } from "react";
import { X } from "lucide-react";
import { ReactComponent as Background } from "../../../assets/imgs/background-grid.svg";
import Checkbox from "../../../components/Inputs/Checkbox";
import Field from "../../../components/Inputs/Field";
import singleTheme from "../../../themes/v1SingleTheme";
import { useLocation, useNavigate } from "react-router";
import { logEngine } from "../../../../application/tools/log.engine";
import Alert from "../../../components/Alert";
import { ENV_VARs } from "../../../../../env.vars";
import {
  confirmMfaSetup,
  loginUser,
  selectLoginOrganization,
  startMfaSetup,
  verifyMfaLogin,
  type LoginSession,
  type OrganizationSelection,
} from "../../../../application/repository/user.repository";
import MfaEnrollmentDialog from "../../../components/Mfa/MfaEnrollmentDialog";
import { checkOrganizationExists } from "../../../../application/repository/organization.repository";
import { useStartLoginSession } from "../../../../application/hooks/useStartLoginSession";
import {
  CheckSsoStatus,
  GetSsoOrgProviders,
  type SsoOrgProviders,
} from "../../../../application/repository/ssoConfig.repository";
import { useSsoFeatureEnabled } from "../../../../application/hooks/useSsoFeatureEnabled";
import { MicrosoftSignIn } from "../../../components/MicrosoftSignIn";
import { SsoSignIn } from "../../../components/SsoSignIn";
import { KeyRound } from "lucide-react";
import {
  OIDC_SSO_CALLBACK_PATH,
  buildOidcAuthorizeUrl,
  isSafeAuthorizationEndpoint,
} from "../../../../application/utils/ssoAttempt";
import Select from "../../../components/Inputs/Select";
import { palette } from "../../../themes/palette";

// Animated loading component specifically for login
const LoginLoadingOverlay: React.FC = () => {
  const theme = useTheme();
  const text = "Processing your request. Please wait...";
  const words = text.split(" ");

  return (
    <Stack
      sx={{
        width: "100%",
        maxWidth: "100%",
        minHeight: "100vh",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        position: "fixed",
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        zIndex: 9999,
        backdropFilter: "blur(8px)",
        background: "rgba(255, 255, 255, 0.37)",
      }}
    >
      <Stack
        sx={{
          border: 1,
          borderColor: theme.palette.border.light,
          borderRadius: theme.shape.borderRadius,
          backgroundColor: theme.palette.background.main,
          width: "fit-content",
          height: "fit-content",
          position: "fixed",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          zIndex: 9999,
          padding: "20px 40px",
          fontSize: 13,
        }}
      >
        <Box sx={{ display: "inline-block" }}>
          {words.map((word, wordIndex) => (
            <React.Fragment key={wordIndex}>
              {word.split("").map((char, charIndex) => {
                const totalIndex =
                  words.slice(0, wordIndex).join(" ").length + (wordIndex > 0 ? 1 : 0) + charIndex;

                return (
                  <Box
                    key={`${wordIndex}-${charIndex}`}
                    component="span"
                    sx={{
                      "display": "inline-block",
                      "animation": `colorWave 2s ease-in-out infinite`,
                      "animationDelay": `${totalIndex * 0.1}s`,
                      "@keyframes colorWave": {
                        "0%, 100%": {
                          color: "status.default.text",
                        },
                        "50%": {
                          color: "brand.primary",
                        },
                      },
                    }}
                  >
                    {char}
                  </Box>
                );
              })}
              {wordIndex < words.length - 1 && <span> </span>}
            </React.Fragment>
          ))}
        </Box>
      </Stack>
    </Stack>
  );
};

const isDemoApp = ENV_VARs.IS_DEMO_APP || false;

// Define the shape of form values
interface FormValues {
  email: string;
  password: string;
  rememberMe: boolean;
}

// Initial state for the form
const initialState: FormValues = {
  email: isDemoApp ? "verifywise@email.com" : "",
  password: isDemoApp ? "Verifywise#1" : "",
  rememberMe: false,
};

/** A failed login request, as apiServices and axios reject it. */
interface LoginError {
  status?: number;
  message?: string;
  response?: { status?: number; data?: { error?: string; message?: string } };
}

/**
 * The message for a failed login or organization selection; server and
 * network failures are logged.
 */
const loginErrorMessage = (error: LoginError): string => {
  const status = error.status || error.response?.status;
  const responseData = error.response?.data;

  if (status === 400) {
    // A blank email or password: the server refuses it before any lookup.
    return "Email and password are required";
  }
  if (status === 401 || status === 429) {
    // Expected user errors - no logging needed, just show the message
    return error.message || "Invalid email or password";
  }
  if (status === 500) {
    // Backend returns: { message: "Internal Server Error", error: <error message> }
    const errorMessage = responseData?.error || responseData?.message;
    logEngine({
      type: "error",
      message: `Server error during login: ${errorMessage || "Unknown error"}`,
    });
    return errorMessage
      ? `Server error: ${errorMessage}`
      : "Internal server error. Please try again later.";
  }
  if (error.message === "Network Error" || !error.response) {
    logEngine({
      type: "error",
      message: "Network error during login.",
    });
    return "Network error. Please check your connection and try again.";
  }
  // Handle other unexpected status codes - these are worth logging
  const errorMessage = responseData?.message || responseData?.error || error.message;
  logEngine({
    type: "error",
    message: `Unexpected error during login: ${errorMessage}`,
  });
  return errorMessage || "An unexpected error occurred. Please try again.";
};

const Login: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const startLoginSession = useStartLoginSession();
  // Sent here after joining an organization with an account that has MFA.
  const joinState = location.state as { email?: string; notice?: string } | null;
  // State for form values
  const [values, setValues] = useState<FormValues>(() =>
    joinState?.email ? { ...initialState, email: joinState.email } : initialState,
  );
  // A user in several organizations picks one after the password check.
  const [selection, setSelection] = useState<
    (OrganizationSelection & { rememberMe: boolean }) | null
  >(null);
  const [selectedOrgId, setSelectedOrgId] = useState<number | "">("");
  const [mfaChallenge, setMfaChallenge] = useState<{
    mfaToken: string;
    rememberMe: boolean;
  } | null>(null);
  const [mfaSetup, setMfaSetup] = useState<{ mfaSetupToken: string; rememberMe: boolean } | null>(
    null,
  );
  const [mfaCode, setMfaCode] = useState("");
  const verifiedSessionRef = React.useRef<{
    session: LoginSession | OrganizationSelection;
    rememberMe: boolean;
  } | null>(null);

  const loginText = mfaChallenge
    ? "Two-factor authentication"
    : selection
      ? "Choose an organization"
      : isDemoApp
        ? "Click on Sign in button directly to continue"
        : "Log in to your account";

  //disabled overlay state/modal
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [alert, setAlert] = useState<{
    variant: "success" | "info" | "warning" | "error";
    title?: string;
    body: string;
  } | null>(() => (joinState?.notice ? { variant: "info", body: joinState.notice } : null));
  const [showSetupBanner, setShowSetupBanner] = useState(false);
  const ssoFeatureEnabled = useSsoFeatureEnabled();
  const [ssoOrgs, setSsoOrgs] = useState<SsoOrgProviders[]>([]);
  const [selectedSsoOrgId, setSelectedSsoOrgId] = useState<number | "">("");
  const [ssoConfig, setSsoConfig] = useState<{
    tenantId?: string;
    clientId?: string;
    organizationId?: number;
  }>({});
  const [oidcConfig, setOidcConfig] = useState<{
    authorizationEndpoint?: string;
    clientId?: string;
    scopes?: string;
    displayName?: string;
    organizationId?: number;
  }>({});

  useEffect(() => {
    checkOrganizationExists()
      .then((exists) => {
        if (!exists) setShowSetupBanner(true);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!ssoFeatureEnabled) return;
    GetSsoOrgProviders()
      .then((orgs) => {
        setSsoOrgs(orgs || []);
        const enabled = (orgs || []).filter((o) => o.providers.AzureAD || o.providers.OIDC);
        if (enabled.length === 1) setSelectedSsoOrgId(enabled[0].id);
      })
      .catch(() => {});
  }, [ssoFeatureEnabled]);

  const showSsoError = (message: string) => {
    setAlert({ variant: "error", body: message });
    setTimeout(() => setAlert(null), 5000);
  };

  const selectedSsoOrg = ssoOrgs.find((o) => o.id === selectedSsoOrgId);
  const microsoftEnabled = !!selectedSsoOrg?.providers.AzureAD;
  const oidcEnabled = !!selectedSsoOrg?.providers.OIDC;

  useEffect(() => {
    if (!ssoFeatureEnabled) return;
    if (!selectedSsoOrgId || !microsoftEnabled) {
      setSsoConfig({});
      return;
    }
    // A slow answer for a previously selected organization must not replace
    // the current one's.
    let cancelled = false;
    const isStale = (status?: { organizationId?: number | string }) =>
      cancelled ||
      (status?.organizationId != null &&
        Number(status.organizationId) !== Number(selectedSsoOrgId));
    CheckSsoStatus(Number(selectedSsoOrgId), "AzureAD")
      .then((status) => {
        if (isStale(status)) return;
        if (status?.isEnabled && status?.hasConfig) {
          setSsoConfig({
            tenantId: status.tenantId,
            clientId: status.clientId,
            organizationId: status.organizationId,
          });
        } else {
          setSsoConfig({});
        }
      })
      .catch(() => {
        if (!cancelled) setSsoConfig({});
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSsoOrgId, microsoftEnabled, ssoFeatureEnabled]);

  useEffect(() => {
    if (!ssoFeatureEnabled) return;
    if (!selectedSsoOrgId || !oidcEnabled) {
      setOidcConfig({});
      return;
    }
    let cancelled = false;
    const isStale = (status?: { organizationId?: number | string }) =>
      cancelled ||
      (status?.organizationId != null &&
        Number(status.organizationId) !== Number(selectedSsoOrgId));
    CheckSsoStatus(Number(selectedSsoOrgId), "OIDC")
      .then((status) => {
        if (isStale(status)) return;
        // A failed discovery comes back as { isEnabled: false, error }: no button.
        if (
          status?.isEnabled &&
          status?.hasConfig &&
          status.authorizationEndpoint &&
          isSafeAuthorizationEndpoint(status.authorizationEndpoint)
        ) {
          setOidcConfig({
            authorizationEndpoint: status.authorizationEndpoint,
            clientId: status.clientId,
            scopes: status.scopes,
            displayName: status.displayName,
            organizationId: status.organizationId,
          });
        } else {
          setOidcConfig({});
        }
      })
      .catch(() => {
        if (!cancelled) setOidcConfig({});
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSsoOrgId, oidcEnabled, ssoFeatureEnabled]);

  // Handle changes in input fields
  const handleChange = (prop: keyof FormValues) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setValues({ ...values, [prop]: event.target.value });
  };

  const showError = (body: string) => {
    setAlert({ variant: "error", body });
    setTimeout(() => setAlert(null), 5000);
  };

  const backToSignIn = () => {
    setSelection(null);
    setSelectedOrgId("");
  };

  // Handle form submission
  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSubmitting(true);

    await loginUser({
      body: values,
    })
      .then(async (response) => {
        setValues(initialState);
        setIsSubmitting(false);

        if (response.status === 202) {
          const data = response.data.data;
          if ("requiresMfa" in data) {
            setMfaCode("");
            setMfaChallenge({ mfaToken: data.mfaToken, rememberMe: values.rememberMe });
            return;
          }
          if ("requiresMfaSetup" in data) {
            setMfaSetup({ mfaSetupToken: data.mfaSetupToken, rememberMe: values.rememberMe });
            return;
          }
          if ("requiresOrganizationSelection" in data) {
            setSelection({ ...data, rememberMe: values.rememberMe });
            return;
          }
          startLoginSession(data, values.rememberMe);
        }
      })
      .catch((error: LoginError) => {
        setIsSubmitting(false);
        showError(loginErrorMessage(error));
      });
  };

  const handleVerifyMfa = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!mfaChallenge) return;
    setIsSubmitting(true);
    try {
      const response = await verifyMfaLogin({
        mfaToken: mfaChallenge.mfaToken,
        code: mfaCode.replace(/\s+/g, ""),
      });
      const data = response.data.data;
      setMfaChallenge(null);
      if ("requiresOrganizationSelection" in data) {
        setSelection({ ...data, rememberMe: mfaChallenge.rememberMe });
      } else {
        startLoginSession(data, mfaChallenge.rememberMe);
      }
    } catch (error) {
      showError(loginErrorMessage(error as LoginError));
    } finally {
      setIsSubmitting(false);
    }
  };

  const finishMfaSetup = () => {
    const verified = verifiedSessionRef.current;
    if (!verified) return;
    if ("requiresOrganizationSelection" in verified.session) {
      setSelection({ ...verified.session, rememberMe: verified.rememberMe });
    } else {
      startLoginSession(verified.session, verified.rememberMe);
    }
  };

  const handleSelectOrganization = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selection || !selectedOrgId) return;
    setIsSubmitting(true);

    await selectLoginOrganization({
      selectionToken: selection.selectionToken,
      organizationId: selectedOrgId,
    })
      .then((response) => {
        setIsSubmitting(false);
        if (response.status === 202) {
          startLoginSession(response.data.data, selection.rememberMe);
        }
      })
      .catch((error: LoginError) => {
        setIsSubmitting(false);
        // The selection token lasts a few minutes: sign in again.
        if ((error.status || error.response?.status) === 406) {
          backToSignIn();
          showError("Your sign-in expired. Please sign in again.");
          return;
        }
        showError(loginErrorMessage(error));
      });
  };

  const theme = useTheme();

  // Styles for input fields
  const fieldStyles = {
    width: 360,
    backgroundColor: "background.main",
  };

  return (
    <Stack
      className="reg-admin-page"
      sx={{
        minHeight: "100vh",
      }}
    >
      {alert && (
        <Suspense fallback={<div>Loading...</div>}>
          <Alert
            variant={alert.variant}
            title={alert.title}
            body={alert.body}
            isToast={true}
            onClick={() => setAlert(null)}
          />
        </Suspense>
      )}

      {isSubmitting && <LoginLoadingOverlay />}
      <Background
        style={{
          position: "absolute",
          top: "-40%",
          zIndex: -1,
          backgroundPosition: "center",
          left: "50%",
          transform: "translateX(-50%)",
        }}
      />

      {mfaSetup && (
        <MfaEnrollmentDialog
          open
          title="Two-factor authentication required"
          onClose={() => setMfaSetup(null)}
          enroll={async () => {
            const res = await startMfaSetup({ mfaSetupToken: mfaSetup.mfaSetupToken });
            return res.data.data;
          }}
          verify={async (code) => {
            const res = await confirmMfaSetup({
              mfaSetupToken: mfaSetup.mfaSetupToken,
              code,
            });
            verifiedSessionRef.current = {
              session: res.data.data,
              rememberMe: mfaSetup.rememberMe,
            };
            return { recoveryCodes: res.data.data.recoveryCodes ?? [] };
          }}
          onVerified={finishMfaSetup}
        />
      )}
      <form
        onSubmit={
          selection ? handleSelectOrganization : mfaChallenge ? handleVerifyMfa : handleSubmit
        }
      >
        <Stack
          className="reg-admin-form"
          sx={{
            width: 360,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            height: "100%",
            margin: "auto",
            mt: 40,
            gap: theme.spacing(20),
          }}
        >
          <Typography
            sx={{
              fontSize: 40,
            }}
          >
            Verify
            <span style={{ color: singleTheme.textColors.theme }}>Wise</span>
          </Typography>
          <Typography sx={{ fontSize: 16, fontWeight: "bold" }}>{loginText}</Typography>
          {showSetupBanner && (
            <Stack
              direction="row"
              alignItems="flex-start"
              gap={theme.spacing(8)}
              sx={{
                width: 360,
                padding: theme.spacing(8),
                backgroundColor: singleTheme.alertStyles.info.bg,
                border: `1px solid ${singleTheme.alertStyles.info.border}`,
                borderRadius: theme.shape.borderRadius,
              }}
            >
              <Typography
                sx={{
                  fontSize: 13,
                  color: singleTheme.alertStyles.info.text,
                  flex: 1,
                }}
              >
                Welcome to VerifyWise! To get started, log in with your superadmin credentials to
                create an organization and invite users.
              </Typography>
              <IconButton
                disableRipple
                onClick={() => setShowSetupBanner(false)}
                aria-label="Close banner"
                sx={{ padding: 0 }}
              >
                <X size={16} color={singleTheme.alertStyles.info.text} />
              </IconButton>
            </Stack>
          )}
          {mfaChallenge ? (
            <Stack sx={{ gap: theme.spacing(7.5) }}>
              <Typography sx={{ fontSize: 13, color: "text.secondary", textAlign: "center" }}>
                Enter the 6-digit code from your authenticator app, or one of your recovery codes.
              </Typography>
              <Field
                label="Authentication or recovery code"
                isRequired
                placeholder="123456"
                sx={fieldStyles}
                value={mfaCode}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMfaCode(e.target.value)}
              />
              <Button
                type="submit"
                disableRipple
                variant="contained"
                disabled={!mfaCode.trim()}
                sx={singleTheme.buttons.primary.contained}
              >
                Verify
              </Button>
              <Typography
                sx={{
                  color: singleTheme.buttons.primary.contained.backgroundColor,
                  fontSize: 13,
                  fontWeight: "bold",
                  cursor: "pointer",
                  textAlign: "center",
                }}
                onClick={() => {
                  setMfaChallenge(null);
                  setMfaCode("");
                }}
              >
                Back to sign in
              </Typography>
            </Stack>
          ) : selection ? (
            <Stack sx={{ gap: theme.spacing(7.5) }}>
              <Select
                id="login-organization"
                label="Organization"
                isRequired
                placeholder="Select your organization"
                value={selectedOrgId}
                items={selection.organizations.map((o) => ({
                  _id: o.id,
                  name: `${o.name} (${o.role_name})`,
                }))}
                onChange={(e: SelectChangeEvent<string | number>) =>
                  setSelectedOrgId(e.target.value ? Number(e.target.value) : "")
                }
                getOptionValue={(option) => option._id}
                sx={{ width: 360 }}
              />
              <Button
                type="submit"
                disableRipple
                variant="contained"
                disabled={!selectedOrgId}
                sx={singleTheme.buttons.primary.contained}
              >
                Continue
              </Button>
              <Typography
                sx={{
                  color: singleTheme.buttons.primary.contained.backgroundColor,
                  fontSize: 13,
                  fontWeight: "bold",
                  cursor: "pointer",
                  textAlign: "center",
                }}
                onClick={backToSignIn}
              >
                Back to sign in
              </Typography>
            </Stack>
          ) : (
            <Stack sx={{ gap: theme.spacing(7.5) }}>
              <Field
                label="Email"
                isRequired
                placeholder="name.surname@companyname.com"
                sx={fieldStyles}
                type="email"
                value={values.email}
                onChange={handleChange("email")}
                disabled={isDemoApp}
              />
              <Field
                label="Password"
                isRequired
                placeholder="Enter your password"
                sx={fieldStyles}
                type="password"
                value={values.password}
                onChange={handleChange("password")}
                disabled={isDemoApp}
              />
              <Stack
                sx={{
                  display: "flex",
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Checkbox
                  id="30-days-memory"
                  label="Remember for 30 days"
                  isChecked={values.rememberMe}
                  value={values.rememberMe ? "true" : "false"}
                  onChange={(e) => {
                    setValues({ ...values, rememberMe: e.target.checked });
                  }}
                  size="small"
                />
                <Typography
                  sx={{
                    color: singleTheme.buttons.primary.contained.backgroundColor,
                    fontSize: 13,
                    fontWeight: "bold",
                    cursor: "pointer",
                  }}
                  onClick={() => {
                    navigate("/forgot-password", {
                      state: { email: values.email },
                    });
                  }}
                >
                  Forgot password
                </Typography>
              </Stack>
              <Button
                type="submit"
                disableRipple
                variant="contained"
                sx={singleTheme.buttons.primary.contained}
              >
                Sign in
              </Button>
              {ssoFeatureEnabled && (
                <>
                  {/* Divider with "or" */}
                  <Stack sx={{ position: "relative", my: 4 }}>
                    <Divider />
                    <Typography
                      sx={{
                        position: "absolute",
                        top: "50%",
                        left: "50%",
                        transform: "translate(-50%, -50%)",
                        backgroundColor: palette.background.main,
                        px: 2,
                        fontSize: 14,
                        color: theme.palette.text.secondary,
                        fontWeight: 500,
                      }}
                    >
                      or
                    </Typography>
                  </Stack>

                  {/* Organization Selection - Always show */}
                  <Select
                    id="sso-organization"
                    label="Organization"
                    isRequired
                    placeholder="Select your organization"
                    value={selectedSsoOrgId}
                    items={ssoOrgs.map((o) => ({
                      _id: o.id,
                      name:
                        o.providers.AzureAD || o.providers.OIDC
                          ? o.name
                          : `${o.name} (SSO not enabled)`,
                    }))}
                    onChange={(e: any) =>
                      setSelectedSsoOrgId(e.target.value ? Number(e.target.value) : "")
                    }
                    getOptionValue={(option) => option._id}
                    disabled={ssoOrgs.length === 0}
                    sx={{ width: 360 }}
                  />

                  {/* One button per sign-in method the organization has enabled */}
                  {selectedSsoOrgId && (microsoftEnabled || !oidcEnabled) && (
                    <MicrosoftSignIn
                      isSubmitting={isSubmitting}
                      setIsSubmitting={setIsSubmitting}
                      tenantId={ssoConfig.tenantId}
                      clientId={ssoConfig.clientId}
                      organizationId={ssoConfig.organizationId ?? Number(selectedSsoOrgId)}
                      text="Sign in with Microsoft"
                      onError={showSsoError}
                    />
                  )}
                  {selectedSsoOrgId && oidcEnabled && oidcConfig.authorizationEndpoint && (
                    <SsoSignIn
                      provider="OIDC"
                      label={`Sign in with ${oidcConfig.displayName || "SSO"}`}
                      icon={
                        <KeyRound
                          size={16}
                          strokeWidth={1.5}
                          style={{ position: "absolute", left: "20px" }}
                        />
                      }
                      organizationId={oidcConfig.organizationId ?? Number(selectedSsoOrgId)}
                      configured={!!oidcConfig.clientId}
                      isSubmitting={isSubmitting}
                      setIsSubmitting={setIsSubmitting}
                      onError={showSsoError}
                      buildAuthorizeUrl={(attempt, codeChallenge) =>
                        buildOidcAuthorizeUrl({
                          authorizationEndpoint: oidcConfig.authorizationEndpoint!,
                          clientId: oidcConfig.clientId!,
                          redirectUri: `${window.location.origin}${OIDC_SSO_CALLBACK_PATH}`,
                          scopes: oidcConfig.scopes || "openid email profile",
                          state: attempt.state,
                          nonce: attempt.nonce,
                          codeChallenge,
                        })
                      }
                    />
                  )}
                </>
              )}
            </Stack>
          )}
        </Stack>
      </form>
    </Stack>
  );
};

export default Login;
