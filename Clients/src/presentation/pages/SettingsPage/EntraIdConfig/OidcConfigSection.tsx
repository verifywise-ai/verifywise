import React, { useEffect, useState } from "react";
import { Box, CircularProgress, Stack, Typography, useTheme } from "@mui/material";
import { Copy, Trash2 } from "lucide-react";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import Toggle from "../../../components/Inputs/Toggle";
import Alert from "../../../components/Alert";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { useAuth } from "../../../../application/hooks/useAuth";
import {
  GetSsoConfig,
  ToggleSsoStatus,
  UpdateSsoConfig,
} from "../../../../application/repository/ssoConfig.repository";

const MASKED_SECRET = "********";
const MAX_MAPPINGS = 50;
const MAX_BUTTON_LABEL = 40;
const ROUTE = "ssoConfig?provider=OIDC";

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
  clientSecret: data?.client_secret || MASKED_SECRET,
  displayName: data?.display_name || "",
  scopes: data?.scopes || "",
  groupsClaim: data?.groups_claim || "groups",
  roleMappings: Array.isArray(data?.role_mappings)
    ? data.role_mappings.map((m: RoleMapping) => ({ group: m.group, role: m.role }))
    : [],
  defaultRole: data?.default_role || "Editor",
});

const OidcConfigSection: React.FC = () => {
  const { organizationId } = useAuth();
  const theme = useTheme();

  const [form, setForm] = useState<OidcForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isEnabling, setIsEnabling] = useState(false);
  const [isEnabled, setIsEnabled] = useState(false);
  const [hasSavedConfig, setHasSavedConfig] = useState(false);
  const [copied, setCopied] = useState(false);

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
      } catch {
        // empty form when nothing is saved
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [organizationId]);

  const update = <K extends keyof OidcForm>(field: K, value: OidcForm[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const updateMapping = (index: number, patch: Partial<RoleMapping>) => {
    setForm((prev) => ({
      ...prev,
      roleMappings: prev.roleMappings.map((m, i) => (i === index ? { ...m, ...patch } : m)),
    }));
  };

  const validate = (): FormErrors => {
    const next: FormErrors = {};
    if (!form.issuerUrl.trim()) next.issuerUrl = "Issuer URL is required";
    if (!form.clientId.trim()) next.clientId = "Client ID is required";
    if (!form.clientSecret) next.clientSecret = "Client secret is required";
    if (form.displayName.length > MAX_BUTTON_LABEL) {
      next.displayName = `Button label must be ${MAX_BUTTON_LABEL} characters or fewer`;
    }
    if (form.roleMappings.some((m) => !m.group.trim())) {
      next.mappings = "Every mapping needs a group name";
    }
    return next;
  };

  const handleSave = async () => {
    const next = validate();
    setErrors(next);
    setServerError(null);
    if (Object.keys(next).length > 0) return;

    setIsSaving(true);
    try {
      await UpdateSsoConfig({
        routeUrl: ROUTE,
        body: {
          issuer_url: form.issuerUrl.trim(),
          client_id: form.clientId.trim(),
          client_secret: form.clientSecret,
          display_name: form.displayName.trim() || undefined,
          scopes: form.scopes.trim() || undefined,
          groups_claim: form.groupsClaim.trim() || undefined,
          role_mappings: form.roleMappings.map((m) => ({ group: m.group.trim(), role: m.role })),
          default_role: form.defaultRole,
        },
      });
      update("clientSecret", MASKED_SECRET);
      setHasSavedConfig(true);
    } catch (error) {
      setServerError((error as Error)?.message || "Could not save the configuration");
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggle = async () => {
    setIsEnabling(true);
    setServerError(null);
    try {
      await ToggleSsoStatus({
        routeUrl: `ssoConfig/${isEnabled ? "disable" : "enable"}?provider=OIDC`,
        body: {},
      });
      setIsEnabled((prev) => !prev);
    } catch (error) {
      setServerError((error as Error)?.message || "Could not update the sign-in status");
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
    padding: theme.spacing(5, 6),
    boxShadow: "none",
  };

  const hintStyles = { mt: "4px", fontSize: "12px" };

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

        {serverError && (
          <Box sx={{ mb: "16px" }}>
            <Alert variant="error" body={serverError} inline isToast={false} />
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
              ariaLabel="Copy redirect URI"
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
                placeholder="Enter the client secret"
                value={form.clientSecret}
                onChange={(e) => update("clientSecret", e.target.value)}
                error={errors.clientSecret}
                isRequired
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
                      ariaLabel={`Role for mapping ${index + 1}`}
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
                    ariaLabel="Remove mapping"
                    icon={<Trash2 size={14} strokeWidth={1.5} />}
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        roleMappings: prev.roleMappings.filter((_, i) => i !== index),
                      }))
                    }
                  />
                </Stack>
              ))}
            </Stack>
            {errors.mappings && (
              <Typography sx={{ mt: "4px", fontSize: "12px", color: theme.palette.error.main }}>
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
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    roleMappings: [...prev.roleMappings, { group: "", role: "Editor" }],
                  }))
                }
              />
            </Box>
          </Box>
        </Stack>

        <Stack direction="row" justifyContent="flex-end" sx={{ mt: "16px" }}>
          <CustomizableButton
            variant="contained"
            text={isSaving ? "Saving..." : "Save configuration"}
            onClick={handleSave}
            disabled={isSaving}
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
              disabled={!hasSavedConfig}
            />
          )}
        </Stack>
      </Box>
    </Box>
  );
};

export default OidcConfigSection;
