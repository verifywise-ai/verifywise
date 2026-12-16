import React, { useEffect, useState } from "react";
import { Box, CircularProgress, Stack, Typography } from "@mui/material";
import QRCode from "qrcode";
import Field from "../Inputs/Field";
import Alert from "../Alert";
import StandardModal from "../Modals/StandardModal";
import RecoveryCodeList from "./RecoveryCodeList";

export interface MfaEnrollmentDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  /** Starts enrollment and returns the otpauth URI and manual secret. */
  enroll: () => Promise<{ secret: string; otpauthUrl: string }>;
  /** Verifies the 6-digit code and returns the one-time recovery codes. */
  verify: (code: string) => Promise<{ recoveryCodes: string[] }>;
  /** Called when the user acknowledges the recovery codes. */
  onVerified: (recoveryCodes: string[]) => void;
}

const compactCode = (value: string) => value.replace(/\s+/g, "");

/**
 * Two-step TOTP enrollment dialog: scan the QR code (or enter the key) and
 * verify a 6-digit code, then save the one-time recovery codes.
 */
const MfaEnrollmentDialog: React.FC<MfaEnrollmentDialogProps> = ({
  open,
  title,
  onClose,
  enroll,
  verify,
  onVerified,
}) => {
  const [secret, setSecret] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCode("");
    setError(null);
    setRecoveryCodes(null);
    setQrDataUrl("");
    let cancelled = false;
    setLoading(true);
    enroll()
      .then(async (data) => {
        const dataUrl = await QRCode.toDataURL(data.otpauthUrl, { width: 200, margin: 1 });
        if (cancelled) return;
        setSecret(data.secret);
        setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setError("Could not start MFA setup. Please try again.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Run once per dialog opening; callers pass inline callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleVerify = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await verify(compactCode(code));
      setRecoveryCodes(result.recoveryCodes);
    } catch {
      setError("Invalid authentication code. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (loading) return;
    // MFA is already on once the codes show, so closing counts as acknowledging them.
    if (recoveryCodes) onVerified(recoveryCodes);
    else onClose();
  };

  return (
    <StandardModal
      isOpen={open}
      onClose={handleClose}
      title={title}
      description={
        recoveryCodes
          ? "Two-factor authentication is on. Save your recovery codes."
          : "Scan this QR code with your authenticator app (Google Authenticator, Microsoft Authenticator, Authy, or 1Password)."
      }
      maxWidth="480px"
      fitContent
      compact
      onSubmit={recoveryCodes ? () => onVerified(recoveryCodes) : handleVerify}
      submitButtonText={recoveryCodes ? "Done" : "Verify & enable"}
      isSubmitting={loading}
      isSubmitDisabled={!recoveryCodes && compactCode(code).length !== 6}
      showCancelButton={!recoveryCodes}
    >
      <Stack gap="16px">
        {error && <Alert variant="error" body={error} isToast={false} />}
        {loading && (
          <Stack alignItems="center" sx={{ py: "32px" }}>
            <CircularProgress size={28} />
          </Stack>
        )}
        {!loading && !recoveryCodes && (
          <>
            {qrDataUrl && (
              <Box
                component="img"
                src={qrDataUrl}
                alt="TOTP QR code"
                sx={{ width: 180, height: 180, alignSelf: "center" }}
              />
            )}
            <Typography sx={{ fontSize: 13, color: "text.secondary", wordBreak: "break-all" }}>
              Manual key: <strong>{secret}</strong>
            </Typography>
            <Field
              label="Authentication code"
              isRequired
              placeholder="123456"
              value={code}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value)}
            />
          </>
        )}
        {!loading && recoveryCodes && (
          <RecoveryCodeList
            codes={recoveryCodes}
            notice="Save these recovery codes now. They are shown only once and each can be used once if you lose your authenticator."
          />
        )}
      </Stack>
    </StandardModal>
  );
};

export default MfaEnrollmentDialog;
