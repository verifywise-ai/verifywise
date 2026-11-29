import React, { useRef, useState } from "react";
import { Box, CircularProgress, Stack, Typography, useTheme } from "@mui/material";
import { Trash2 as RemoveIcon, Upload as UploadIcon } from "lucide-react";
import { CustomizableButton } from "../../../../components/button/customizable-button";
import Alert from "../../../../components/Alert";
import { border, radiusPx, text } from "../../../../themes/palette";
import {
  useInstallLicense,
  useLicenseStatus,
  useRemoveLicense,
} from "../../../../../application/hooks/useLicenseStatus";
import type { LicenseStatus, LicenseStatusName } from "../../../../../domain/types/License";

interface AlertState {
  variant: "success" | "info" | "warning" | "error";
  body: string;
}

/** A license file is one short line; refuse anything that cannot be one before reading it. */
const MAX_LICENSE_FILE_BYTES = 16 * 1024;

const STATUS_LABELS: Record<LicenseStatusName, string> = {
  licensed: "Licensed",
  unlicensed: "No license (evaluation use only)",
  expired: "Expired",
  invalid: "Not valid",
  cloud: "Hosted by VerifyWise",
};

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "long" }) : "—";

/** The server's message for a refused file, or a generic one. */
const errorMessage = (error: unknown): string => {
  const data = (
    error as { response?: { data?: { data?: { message?: string }; message?: string } } }
  )?.response?.data;
  return data?.data?.message ?? data?.message ?? "The license could not be added. Try again.";
};

const DetailRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <Stack direction="row" gap={4} sx={{ py: "6px" }}>
    <Typography sx={{ fontSize: 13, color: text.secondary, width: 140, flexShrink: 0 }}>
      {label}
    </Typography>
    <Typography sx={{ fontSize: 13, color: text.primary, wordBreak: "break-word" }}>
      {value}
    </Typography>
  </Stack>
);

const LicenseDetails: React.FC<{ license: LicenseStatus }> = ({ license }) => (
  <Box
    sx={{ border: `1px solid ${border.light}`, borderRadius: radiusPx.sm, px: 6, py: 4 }}
    data-testid="license-details"
  >
    <DetailRow label="Status" value={STATUS_LABELS[license.status]} />
    {license.licensee && <DetailRow label="Licensed to" value={license.licensee} />}
    {license.plan && <DetailRow label="Plan" value={license.plan} />}
    {license.licensee && (
      <DetailRow
        label="Seats"
        value={license.seats === null ? "Unlimited" : String(license.seats)}
      />
    )}
    {license.expires_at && <DetailRow label="Expires" value={formatDate(license.expires_at)} />}
    {license.uploaded_at && <DetailRow label="Added" value={formatDate(license.uploaded_at)} />}
    {license.license_id && <DetailRow label="License ID" value={license.license_id} />}
  </Box>
);

/**
 * License for a self-hosted deployment. A super admin uploads the license file
 * VerifyWise issued; the server verifies its signature before storing it, and
 * the evaluation badge in the sidebar disappears once a valid one is in place.
 */
const License: React.FC = () => {
  const theme = useTheme();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [alert, setAlert] = useState<AlertState | null>(null);
  const { data: license, isLoading, isError } = useLicenseStatus();
  const install = useInstallLicense();
  const remove = useRemoveLicense();

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset so choosing the same file again still fires a change.
    event.target.value = "";
    if (!file) return;
    setAlert(null);
    if (file.size === 0 || file.size > MAX_LICENSE_FILE_BYTES) {
      setAlert({ variant: "error", body: "This is not a VerifyWise license file." });
      return;
    }
    try {
      const content = await file.text();
      const status = await install.mutateAsync(content);
      setAlert({
        variant: "success",
        body: `License added for ${status.licensee ?? "this deployment"}.`,
      });
    } catch (error) {
      setAlert({ variant: "error", body: errorMessage(error) });
    }
  };

  const handleRemove = async () => {
    setAlert(null);
    try {
      await remove.mutateAsync();
      setAlert({
        variant: "info",
        body: "License removed. This deployment is back to evaluation use.",
      });
    } catch (error) {
      setAlert({ variant: "error", body: errorMessage(error) });
    }
  };

  if (isLoading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 10 }}>
        <CircularProgress size={28} />
      </Box>
    );
  }

  if (isError || !license) {
    return (
      <Box sx={{ pt: 4, maxWidth: 640 }}>
        <Alert variant="error" body="Failed to load the license status." isToast={false} inline />
      </Box>
    );
  }

  if (license.status === "cloud") {
    return (
      <Typography sx={{ pt: 4, fontSize: 13, color: text.secondary }}>
        This deployment is hosted by VerifyWise. Your subscription covers it, so no license file is
        needed.
      </Typography>
    );
  }

  const hasStoredLicense = license.status !== "unlicensed";
  const busy = install.isPending || remove.isPending;

  return (
    <Stack sx={{ pt: 4, maxWidth: 640 }} gap={theme.spacing(8)}>
      {alert && (
        <Alert
          variant={alert.variant}
          body={alert.body}
          isToast={false}
          inline
          onClick={() => setAlert(null)}
        />
      )}

      <Typography sx={{ fontSize: 13, color: text.secondary }}>
        {license.status === "licensed"
          ? "This deployment is licensed. To renew or change plans, replace the file with the new one you received from VerifyWise."
          : "Without a license, organizations may use this deployment for evaluation only, under the VerifyWise Community & Evaluation License. Add the license file you received from VerifyWise to license it for your organization."}{" "}
        The file is checked on this server; nothing is sent to VerifyWise.
      </Typography>

      <LicenseDetails license={license} />

      <input
        ref={fileInputRef}
        type="file"
        accept=".vwlicense,.lic,.txt"
        hidden
        onChange={handleFile}
        data-testid="license-file-input"
      />

      <Stack direction="row" gap={4}>
        <CustomizableButton
          variant="contained"
          text={
            install.isPending
              ? "Checking..."
              : hasStoredLicense
                ? "Replace license"
                : "Upload license"
          }
          icon={<UploadIcon size={16} />}
          onClick={() => fileInputRef.current?.click()}
          isDisabled={busy}
        />
        {hasStoredLicense && (
          <CustomizableButton
            variant="outlined"
            text={remove.isPending ? "Removing..." : "Remove license"}
            icon={<RemoveIcon size={16} />}
            onClick={handleRemove}
            isDisabled={busy}
          />
        )}
      </Stack>
    </Stack>
  );
};

export default License;
