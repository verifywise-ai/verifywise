import React, { useEffect, useRef, useState } from "react";
import { Box, CircularProgress, Stack, Typography, useTheme } from "@mui/material";
import { Copy, Trash2 } from "lucide-react";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import Toggle from "../../../components/Inputs/Toggle";
import Alert from "../../../components/Alert";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { useAuth } from "../../../../application/hooks/useAuth";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import {
  GetSsoConfig,
  ToggleSsoStatus,
  UpdateSsoConfig,
} from "../../../../application/repository/ssoConfig.repository";

const MASKED_SECRET = "********";
const MAX_MAPPINGS = 50;
const MAX_BUTTON_LABEL = 40;
const ROUTE = "ssoConfig?provider=OIDC";
// Shown when the form holds changes that a save did not store.
const NOT_SAVED_TEXT = "Some changes are not saved yet. Save again to keep them.";

const ROLES = ["Admin", "Reviewer", "Editor", "Auditor"].map((role) => ({
  _id: role,
  name: role,
}));

interface RoleMapping {
  group: string;
  role: string;
}

interface OidcForm {
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  displayName: string;
  scopes: string;
  groupsClaim: string;
  roleMappings: RoleMapping[];
  defaultRole: string;
}

interface FormErrors {
  issuerUrl?: string;
  clientId?: string;
  clientSecret?: string;
  displayName?: string;
  mappings?: string;
}

const EMPTY_FORM: OidcForm = {
  issuerUrl: "",
  clientId: "",
  clientSecret: "",
  displayName: "",
  scopes: "",
  groupsClaim: "groups",
  roleMappings: [],
  defaultRole: "Editor",
};

const toForm = (data: any): OidcForm => ({
  issuerUrl: data?.issuer_url || "",
  clientId: data?.client_id || "",
  // The stored secret is never shown; an empty field means "keep it".
  clientSecret: "",
  displayName: data?.display_name || "",
  scopes: data?.scopes || "",
  groupsClaim: data?.groups_claim || "groups",
  roleMappings: Array.isArray(data?.role_mappings)
    ? data.role_mappings.map((m: RoleMapping) => ({ group: m.group, role: m.role }))
    : [],
  defaultRole: data?.default_role || "Editor",
});

const OidcConfigSection: React.FC = () => {
  const { t } = useTranslation();
  const { organizationId } = useAuth();
  const theme = useTheme();

  const [form, setForm] = useState<OidcForm>(EMPTY_FORM);
  // The fields the last save found invalid.
  const [flaggedFields, setFlaggedFields] = useState<(keyof FormErrors)[]>([]);
  // Counts edits, so a save that returns after an edit does not show its error.
  const editCount = useRef(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isEnabling, setIsEnabling] = useState(false);
  const [isEnabled, setIsEnabled] = useState(false);
  const [hasSavedConfig, setHasSavedConfig] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const redirectUri = `${window.location.origin}/auth/oidc/callback`;

  useEffect(() => {
    const load = async () => {
      if (!organizationId) {
        setIsLoading(false);
        return;
      }
      try {
        const response = await GetSsoConfig({ routeUrl: ROUTE });
        const data = (response?.data as any)?.data;
        if (data) {
          setForm(toForm(data.config_data));
          setIsEnabled(!!data.is_enabled);
          setHasSavedConfig(true);
        }
      } catch (error) {
        // 404 means nothing is saved yet: an empty form. Anything else must
        // not look like "no config", or a save could overwrite a real one.
        if ((error as { status?: number })?.status !== 404) setLoadFailed(true);
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [organizationId]);

  const validate = (values: OidcForm): FormErrors => {
    const next: FormErrors = {};
    // A saved secret is kept when the field is left blank.
    if (!values.issuerUrl.trim()) next.issuerUrl = t("Issuer URL is required");
    if (!values.clientId.trim()) next.clientId = t("Client ID is required");
    if (!values.clientSecret.trim() && !hasSavedConfig) {
      next.clientSecret = t("Client secret is required");
    }
    if (values.displayName.length > MAX_BUTTON_LABEL) {
      next.displayName = fill(t("Button label must be {max} characters or fewer"), {
        max: MAX_BUTTON_LABEL,
      });
    }
    if (values.roleMappings.some((m) => !m.group.trim())) {
      next.mappings = t("Every mapping needs a group name");
    }
    return next;
  };

  // Errors appear for the fields the last save found invalid, and each shows
  // only while that field is invalid: it goes once fixed and returns if the
  // field is made invalid again. Other fields get none until the next save.
  // Worked out on every render, in the current language.
  const currentErrors = validate(form);
  const errors: FormErrors = {};
  for (const field of flaggedFields) {
    if (currentErrors[field]) errors[field] = currentErrors[field];
  }

  // A failed save's message stays until the next save, so the user always
  // knows the form is not saved. After an edit the server's reason may no
  // longer fit the form, so it gives way to a plain "not saved" notice. The
  // count lets a save still in flight tell that the form moved on.
  const edited = () => {
    editCount.current += 1;
    setSaveError((prev) => (prev ? t(NOT_SAVED_TEXT) : prev));
  };

  const update = <K extends keyof OidcForm>(field: K, value: OidcForm[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    edited();
  };

  const updateMapping = (index: number, patch: Partial<RoleMapping>) => {
    setForm((prev) => ({
      ...prev,
      roleMappings: prev.roleMappings.map((m, i) => (i === index ? { ...m, ...patch } : m)),
    }));
    edited();
  };

  const addMapping = () => {
    setForm((prev) => ({
      ...prev,
      roleMappings: [...prev.roleMappings, { group: "", role: "Editor" }],
    }));
    edited();
  };

  const removeMapping = (index: number) => {
    setForm((prev) => ({
      ...prev,
      roleMappings: prev.roleMappings.filter((_, i) => i !== index),
    }));
    edited();
  };

  // The inline text for a failed request: what the global toast would have
  // said, the generic message for server and network failures and the
  // server's own message for a rejected request.
  const failureText = (error: unknown, fallback: string): string => {
    const status = (error as { status?: number })?.status;
    if (status == null || status >= 500) return t("An error occurred. Please try again later");
    const message = (error as Error)?.message;
    // Without a message in the response body the exception carries axios's
    // own English text, which the toast never showed either.
    if (!message || message === `Request failed with status code ${status}`) return fallback;
    return t(message);
  };

  const handleSave = async () => {
    const next = validate(form);
    setFlaggedFields(Object.keys(next) as (keyof FormErrors)[]);
    // A save blocked here sends nothing, so earlier messages stay: the form is
    // still not saved. One that goes out retires them.
    if (Object.keys(next).length > 0) return;
    setSaveError(null);
    setToggleError(null);

    const sentSecret = form.clientSecret;
    const editsAtSend = editCount.current;
    setIsSaving(true);
    try {
      await UpdateSsoConfig(
        {
          routeUrl: ROUTE,
          body: {
            issuer_url: form.issuerUrl.trim(),
            client_id: form.clientId.trim(),
            client_secret: sentSecret.trim() || MASKED_SECRET,
            display_name: form.displayName.trim() || undefined,
            scopes: form.scopes.trim() || undefined,
            groups_claim: form.groupsClaim.trim() || undefined,
            role_mappings: form.roleMappings.map((m) => ({ group: m.group.trim(), role: m.role })),
            default_role: form.defaultRole,
          },
        },
        // The error is shown next to the Save button, not as a toast too.
        { suppressGlobalErrorToast: true },
      );
      // Empty the secret field only if it still holds what was sent: a secret
      // typed while the request was in flight has not been saved yet.
      setForm((prev) => (prev.clientSecret === sentSecret ? { ...prev, clientSecret: "" } : prev));
      setHasSavedConfig(true);
      // Edits made while the request was in flight were not part of it.
      if (editCount.current !== editsAtSend) setSaveError(t(NOT_SAVED_TEXT));
    } catch (error) {
      // After an edit the server's reason may no longer apply to the form, but
      // the user still needs to know it is not saved.
      setSaveError(
        editCount.current === editsAtSend
          ? failureText(error, t("Could not save the configuration"))
          : t(NOT_SAVED_TEXT),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggle = async () => {
    setIsEnabling(true);
    setToggleError(null);
    try {
      await ToggleSsoStatus(
        {
          routeUrl: `ssoConfig/${isEnabled ? "disable" : "enable"}?provider=OIDC`,
          body: {},
        },
        // The error is shown in the enable card, not as a toast too.
        { suppressGlobalErrorToast: true },
      );
      setIsEnabled((prev) => !prev);
    } catch (error) {
      setToggleError(failureText(error, t("Could not update the sign-in status")));
    } finally {
      setIsEnabling(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable; the URI stays selectable in the field
    }
  };

  const cardStyles = {
    backgroundColor: theme.palette.background.paper,
    borderRadius: theme.shape.borderRadius,
    border: `1.5px solid ${theme.palette.divider}`,
    padding: "20px 24px",
    boxShadow: "none",
  };

  const hintStyles = { mt: "4px", fontSize: "13px" };

  if (isLoading) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="200px">
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box>
      <Box sx={{ height: "16px" }} />
      <Box sx={cardStyles}>
        <Typography fontSize={15} fontWeight={700} gutterBottom>
          OpenID Connect SSO configuration
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ fontSize: "13px", mb: "16px" }}>
          Works with any OpenID Connect provider, such as Okta. Register this redirect URI in your
          provider, then enter the issuer URL and the client credentials it gives you.
        </Typography>

        {loadFailed && (
          <Box sx={{ mb: "16px" }}>
            <Alert
              variant="error"
              body={t("Could not load the OpenID Connect settings. Reload the page to try again.")}
              inline
              isToast={false}
            />
          </Box>
        )}

        <Stack gap="16px">
          <Stack direction="row" gap="8px" alignItems="flex-end">
            <Box sx={{ flex: 1 }}>
              <Field
                id="oidc-redirect-uri"
                label="Redirect URI"
                value={redirectUri}
                disabled
                sx={{ width: "100%" }}
              />
            </Box>
            <CustomizableButton
              variant="outlined"
              text={copied ? "Copied" : "Copy"}
              icon={<Copy size={14} strokeWidth={1.5} />}
              ariaLabel={t("Copy redirect URI")}
              onClick={handleCopy}
            />
          </Stack>

          <Box>
            <Field
              id="oidc-issuer-url"
              label="Issuer URL"
              placeholder="https://your-company.okta.com/oauth2/default"
              value={form.issuerUrl}
              onChange={(e) => update("issuerUrl", e.target.value)}
              error={errors.issuerUrl}
              isRequired
              sx={{ width: "100%" }}
            />
            <Typography variant="body2" color="text.secondary" sx={hintStyles}>
              The address that serves your provider's discovery document.
            </Typography>
          </Box>

          <Stack direction={{ xs: "column", md: "row" }} gap="16px">
            <Box sx={{ flex: 1 }}>
              <Field
                id="oidc-client-id"
                label="Client ID"
                placeholder="Enter the client ID"
                value={form.clientId}
                onChange={(e) => update("clientId", e.target.value)}
                error={errors.clientId}
                isRequired
                sx={{ width: "100%" }}
              />
            </Box>
            <Box sx={{ flex: 1 }}>
              <Field
                id="oidc-client-secret"
                label="Client secret"
                type="password"
                placeholder={
                  hasSavedConfig
                    ? t("Saved. Leave blank to keep it.")
                    : t("Enter the client secret")
                }
                value={form.clientSecret}
                onChange={(e) => update("clientSecret", e.target.value)}
                error={errors.clientSecret}
                isRequired={!hasSavedConfig}
                sx={{ width: "100%" }}
              />
              <Typography variant="body2" color="text.secondary" sx={hintStyles}>
                Enter it again if you change the issuer URL or client ID.
              </Typography>
            </Box>
          </Stack>

          <Stack direction={{ xs: "column", md: "row" }} gap="16px">
            <Box sx={{ flex: 1 }}>
              <Field
                id="oidc-button-label"
                label="Button label"
                placeholder="SSO"
                value={form.displayName}
                onChange={(e) => update("displayName", e.target.value)}
                error={errors.displayName}
                isOptional
                sx={{ width: "100%" }}
              />
              <Typography variant="body2" color="text.secondary" sx={hintStyles}>
                Shown on the login page as "Sign in with ...".
              </Typography>
            </Box>
            <Box sx={{ flex: 1 }}>
              <Field
                id="oidc-scopes"
                label="Extra scopes"
                placeholder="groups"
                value={form.scopes}
                onChange={(e) => update("scopes", e.target.value)}
                isOptional
                sx={{ width: "100%" }}
              />
              <Typography variant="body2" color="text.secondary" sx={hintStyles}>
                Separated by spaces. openid, email and profile are always requested.
              </Typography>
            </Box>
          </Stack>

          <Stack direction={{ xs: "column", md: "row" }} gap="16px">
            <Box sx={{ flex: 1 }}>
              <Field
                id="oidc-groups-claim"
                label="Groups claim"
                placeholder="groups"
                value={form.groupsClaim}
                onChange={(e) => update("groupsClaim", e.target.value)}
                isOptional
                sx={{ width: "100%" }}
              />
            </Box>
            <Box sx={{ flex: 1 }}>
              <Select
                id="oidc-default-role"
                label="Default role"
                value={form.defaultRole}
                items={ROLES}
                onChange={(e: any) => update("defaultRole", e.target.value)}
                getOptionValue={(option) => option._id}
                sx={{ width: "100%" }}
              />
              <Typography variant="body2" color="text.secondary" sx={hintStyles}>
                Used when none of the mappings below match.
              </Typography>
            </Box>
          </Stack>

          <Box>
            <Typography fontSize={13} fontWeight={600} sx={{ mb: "8px" }}>
              Role mapping
            </Typography>
            <Stack gap="8px">
              {form.roleMappings.map((mapping, index) => (
                <Stack key={index} direction="row" gap="8px" alignItems="flex-end">
                  <Box sx={{ flex: 1 }}>
                    <Field
                      id={`oidc-mapping-group-${index}`}
                      label="Group name"
                      placeholder="Group name from your provider"
                      value={mapping.group}
                      onChange={(e) => updateMapping(index, { group: e.target.value })}
                      sx={{ width: "100%" }}
                    />
                  </Box>
                  <Box sx={{ width: "180px" }}>
                    <Select
                      id={`oidc-mapping-role-${index}`}
                      ariaLabel={fill(t("Role for mapping {number}"), { number: index + 1 })}
                      value={mapping.role}
                      items={ROLES}
                      onChange={(e: any) => updateMapping(index, { role: e.target.value })}
                      getOptionValue={(option) => option._id}
                      sx={{ width: "100%" }}
                    />
                  </Box>
                  <CustomizableButton
                    variant="outlined"
                    iconOnly
                    ariaLabel={t("Remove mapping")}
                    icon={<Trash2 size={14} strokeWidth={1.5} />}
                    onClick={() => removeMapping(index)}
                  />
                </Stack>
              ))}
            </Stack>
            {errors.mappings && (
              <Typography sx={{ mt: "4px", fontSize: "13px", color: theme.palette.error.main }}>
                {errors.mappings}
              </Typography>
            )}
            <Typography variant="body2" color="text.secondary" sx={hintStyles}>
              Group names must match your provider exactly, including case. If a person is in
              several groups, the highest role wins.
            </Typography>
            <Box sx={{ mt: "8px" }}>
              <CustomizableButton
                variant="outlined"
                text="Add mapping"
                disabled={form.roleMappings.length >= MAX_MAPPINGS}
                onClick={addMapping}
              />
            </Box>
          </Box>
        </Stack>

        {saveError && (
          <Box sx={{ mt: "16px" }}>
            <Alert variant="error" body={saveError} inline isToast={false} />
          </Box>
        )}
        <Stack direction="row" justifyContent="flex-end" sx={{ mt: "16px" }}>
          <CustomizableButton
            variant="contained"
            text={isSaving ? "Saving..." : "Save configuration"}
            onClick={handleSave}
            disabled={isSaving || loadFailed}
          />
        </Stack>
      </Box>

      <Box sx={{ height: "16px" }} />

      <Box sx={cardStyles}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" gap="16px">
          <Box>
            <Typography fontSize={15} fontWeight={700} gutterBottom>
              Enable OpenID Connect sign-in
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ fontSize: "13px" }}>
              Lets people in this organization sign in with your OpenID Connect provider.
              Configuration must be saved before enabling.
            </Typography>
          </Box>
          {isEnabling ? (
            <CircularProgress size={20} />
          ) : (
            <Toggle
              ariaLabel="Enable OpenID Connect sign-in"
              checked={isEnabled}
              onChange={handleToggle}
              // Not while a save is in flight: it would enable the old config.
              disabled={!hasSavedConfig || isSaving}
            />
          )}
        </Stack>
        {toggleError && (
          <Box sx={{ mt: "16px" }}>
            <Alert variant="error" body={toggleError} inline isToast={false} />
          </Box>
        )}
      </Box>
    </Box>
  );
};

export default OidcConfigSection;
