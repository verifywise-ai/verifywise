import React, { useCallback, useEffect, useState } from "react";
import { Box, CircularProgress, Stack, Typography, useTheme } from "@mui/material";
import { Copy } from "lucide-react";
import Field from "../../../components/Inputs/Field";
import Alert from "../../../components/Alert";
import Chip from "../../../components/Chip";
import StandardModal from "../../../components/Modals/StandardModal";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { palette, radiusPx } from "../../../themes/palette";
import { useAuth } from "../../../../application/hooks/useAuth";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { formatRelativeDate } from "../../../../application/utils/dateFormatter";
import { fill } from "../../../../i18n/fill";
import {
  AddSsoDomain,
  GetSsoConfig,
  GetSsoDomains,
  RemoveSsoDomain,
  SsoDomain,
  VerifySsoDomain,
} from "../../../../application/repository/ssoConfig.repository";

const PROVIDERS = ["AzureAD", "OIDC"];

/** Whether the organization has single sign-on switched on for either provider. */
const loadSsoEnabled = async (): Promise<boolean> => {
  const states = await Promise.all(
    PROVIDERS.map(async (provider) => {
      try {
        const response = await GetSsoConfig({ routeUrl: `ssoConfig?provider=${provider}` });
        return !!(response?.data as any)?.data?.is_enabled;
      } catch {
        // 404: nothing saved for this provider.
        return false;
      }
    }),
  );
  return states.some(Boolean);
};

const SsoDomainsSection: React.FC = () => {
  const { t, lang } = useTranslation();
  const { organizationId } = useAuth();
  const theme = useTheme();

  const [domains, setDomains] = useState<SsoDomain[]>([]);
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [newDomain, setNewDomain] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const [removeTarget, setRemoveTarget] = useState<SsoDomain | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!organizationId) {
      setIsLoading(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        const [list, enabled] = await Promise.all([GetSsoDomains(), loadSsoEnabled()]);
        if (!active) return;
        setDomains(list);
        setSsoEnabled(enabled);
      } catch {
        if (active) setLoadFailed(true);
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [organizationId]);

  // The inline text for a failed request: the server's own message for a
  // rejected request, the fallback for server and network failures.
  const failureText = useCallback(
    (error: unknown, fallback: string): string => {
      const status = (error as { status?: number })?.status;
      if (status == null || status >= 500) return fallback;
      const message = (error as Error)?.message;
      if (!message || message === `Request failed with status code ${status}`) return fallback;
      return t(message);
    },
    [t],
  );

  const replaceDomain = (row: SsoDomain) =>
    setDomains((prev) => prev.map((d) => (d.id === row.id ? row : d)));

  const handleAdd = async () => {
    const value = newDomain.trim();
    if (!value) {
      setAddError(t("Enter a valid domain, like example.com"));
      return;
    }
    setAddError(null);
    setIsAdding(true);
    try {
      const row = await AddSsoDomain(value);
      setDomains((prev) => [...prev, row]);
      setNewDomain("");
    } catch (error) {
      setAddError(failureText(error, t("Could not add the domain")));
    } finally {
      setIsAdding(false);
    }
  };

  const handleVerify = async (domain: SsoDomain) => {
    setVerifyingId(domain.id);
    setRowErrors(({ [domain.id]: _dropped, ...rest }) => rest);
    try {
      const { result: _result, ...row } = await VerifySsoDomain(domain.id);
      replaceDomain(row);
    } catch (error) {
      const status = (error as { status?: number })?.status;
      setRowErrors((prev) => ({
        ...prev,
        [domain.id]:
          status === 429
            ? t("Too many checks. Try again in a few minutes.")
            : failureText(error, t("Could not check the domain")),
      }));
    } finally {
      setVerifyingId(null);
    }
  };

  const handleRemove = async () => {
    if (!removeTarget) return;
    setIsRemoving(true);
    setRemoveError(null);
    try {
      await RemoveSsoDomain(removeTarget.id);
      setDomains((prev) => prev.filter((d) => d.id !== removeTarget.id));
      setRemoveTarget(null);
    } catch (error) {
      setRemoveError(failureText(error, t("Could not remove the domain")));
    } finally {
      setIsRemoving(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 2000);
    } catch {
      // clipboard unavailable; the value stays selectable
    }
  };

  const lastCheckText = (domain: SsoDomain): string | null => {
    if (!domain.lastCheckAt || !domain.lastCheckError) return null;
    const reasons = {
      not_found: t("record not found."),
      dns_error: t("DNS lookup failed. Try again in a few minutes."),
      taken: t("another organization has verified this domain."),
    };
    const time = formatRelativeDate(domain.lastCheckAt, lang);
    return `${fill(t("Last checked {time}:"), { time })} ${reasons[domain.lastCheckError]}`;
  };

  const cardStyles = {
    backgroundColor: theme.palette.background.paper,
    borderRadius: theme.shape.borderRadius,
    border: `1.5px solid ${theme.palette.divider}`,
    padding: "20px 24px",
    boxShadow: "none",
  };

  if (isLoading) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="120px">
        <CircularProgress />
      </Box>
    );
  }

  const transitionWarning = ssoEnabled && !domains.some((d) => d.verified);
  const takenDomain = domains.find((d) => !d.verified && d.lastCheckError === "taken");

  const recordLine = (key: string, label: string, value: string, copyLabel: string) => (
    <Stack direction="row" gap="8px" alignItems="center" sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: "13px", width: "48px", flexShrink: 0 }} color="text.secondary">
        {label}
      </Typography>
      <Box
        component="code"
        data-testid={`sso-domain-${key}`}
        sx={{
          fontSize: "13px",
          wordBreak: "break-all",
          backgroundColor: palette.background.hover,
          borderRadius: radiusPx.sm,
          padding: "2px 6px",
          userSelect: "all",
        }}
      >
        {value}
      </Box>
      <CustomizableButton
        variant="text"
        size="small"
        text={copiedKey === key ? t("Copied") : t("Copy")}
        icon={<Copy size={14} strokeWidth={1.5} />}
        ariaLabel={copyLabel}
        onClick={() => handleCopy(key, value)}
      />
    </Stack>
  );

  return (
    <Box>
      <Box sx={cardStyles}>
        <Typography fontSize={15} fontWeight={700} gutterBottom>
          {t("Email domains")}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ fontSize: "13px", mb: "16px" }}>
          {t(
            "People who type an email on these domains are sent to your single sign-on. Verify each domain with a DNS record.",
          )}
        </Typography>

        <Stack gap="12px">
          {loadFailed && (
            <Alert
              variant="error"
              body={t("Could not load the email domains. Reload the page to try again.")}
              inline
              isToast={false}
            />
          )}
          {transitionWarning && (
            <Alert
              variant="warning"
              body={t(
                "Add and verify your email domain. The organization list on the login page is going away.",
              )}
              inline
              isToast={false}
            />
          )}
          {takenDomain && (
            <Alert
              variant="warning"
              body={fill(
                t(
                  "Another organization has verified {domain}. Single sign-on by that domain no longer reaches this organization.",
                ),
                { domain: takenDomain.domain },
              )}
              inline
              isToast={false}
            />
          )}

          <Stack
            direction="row"
            gap="8px"
            alignItems="flex-start"
            component="form"
            onSubmit={(event: React.FormEvent) => {
              event.preventDefault();
              handleAdd();
            }}
          >
            <Box sx={{ flex: 1 }}>
              <Field
                id="sso-domain-input"
                label={t("Domain")}
                placeholder="acme.com"
                value={newDomain}
                onChange={(event) => {
                  setNewDomain(event.target.value);
                  setAddError(null);
                }}
                error={addError ?? undefined}
                disabled={isAdding || loadFailed}
                dataTestId="sso-domain-input"
                sx={{ width: "100%" }}
              />
            </Box>
            <CustomizableButton
              type="submit"
              text={t("Add domain")}
              loading={isAdding}
              isDisabled={loadFailed}
              testId="sso-domain-add"
              sx={{ mt: "23px" }}
            />
          </Stack>

          {domains.length === 0 && !loadFailed && (
            <Typography sx={{ fontSize: "13px" }} color="text.secondary">
              {t("No domains yet. Add the domain your people sign in with.")}
            </Typography>
          )}

          {domains.map((domain) => {
            const lastCheck = lastCheckText(domain);
            return (
              <Box
                key={domain.id}
                data-testid={`sso-domain-row-${domain.domain}`}
                sx={{ borderTop: `1px solid ${palette.border.light}`, pt: "12px" }}
              >
                <Stack direction="row" alignItems="center" gap="12px">
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, flex: 1 }}>
                    {domain.domain}
                  </Typography>
                  <Chip
                    label={domain.verified ? t("Verified") : t("Pending")}
                    variant={domain.verified ? "success" : "warning"}
                    size="small"
                  />
                  {!domain.verified && (
                    <CustomizableButton
                      variant="outlined"
                      text={t("Verify")}
                      loading={verifyingId === domain.id}
                      isDisabled={verifyingId !== null}
                      ariaLabel={fill(t("Verify {domain}"), { domain: domain.domain })}
                      onClick={() => handleVerify(domain)}
                    />
                  )}
                  <CustomizableButton
                    variant="outlined"
                    text={t("Remove")}
                    ariaLabel={fill(t("Remove {domain}"), { domain: domain.domain })}
                    onClick={() => {
                      setRemoveError(null);
                      setRemoveTarget(domain);
                    }}
                  />
                </Stack>
                {!domain.verified && domain.recordName && domain.recordValue && (
                  <Stack gap="6px" sx={{ mt: "8px" }}>
                    <Typography sx={{ fontSize: "13px" }} color="text.secondary">
                      {t("Add this TXT record at your DNS provider, then select Verify.")}
                    </Typography>
                    {recordLine(
                      `name-${domain.id}`,
                      t("Name"),
                      domain.recordName,
                      fill(t("Copy record name for {domain}"), { domain: domain.domain }),
                    )}
                    {recordLine(
                      `value-${domain.id}`,
                      t("Value"),
                      domain.recordValue,
                      fill(t("Copy record value for {domain}"), { domain: domain.domain }),
                    )}
                    {lastCheck && (
                      <Typography sx={{ fontSize: "13px" }} color="text.secondary">
                        {lastCheck}
                      </Typography>
                    )}
                  </Stack>
                )}
                {rowErrors[domain.id] && (
                  <Box sx={{ mt: "8px" }}>
                    <Alert variant="error" body={rowErrors[domain.id]} inline isToast={false} />
                  </Box>
                )}
              </Box>
            );
          })}
        </Stack>
      </Box>

      <StandardModal
        isOpen={removeTarget !== null}
        onClose={() => setRemoveTarget(null)}
        title={t("Remove domain")}
        description={
          removeTarget
            ? fill(t("Remove {domain} from this organization?"), { domain: removeTarget.domain })
            : ""
        }
        onSubmit={handleRemove}
        submitButtonText={t("Remove")}
        isSubmitting={isRemoving}
        maxWidth="480px"
      >
        <Stack gap="12px">
          <Typography sx={{ fontSize: "13px" }}>
            {removeTarget?.verified
              ? t(
                  "People on this domain will no longer find single sign-on from their email. They can still sign in with a password.",
                )
              : t("The DNS record you added, if any, is no longer needed.")}
          </Typography>
          {removeError && <Alert variant="error" body={removeError} inline isToast={false} />}
        </Stack>
      </StandardModal>
    </Box>
  );
};

export default SsoDomainsSection;
