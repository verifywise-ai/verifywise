import React, { useEffect, useState } from "react";
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from "@mui/material";
import QRCode from "qrcode";
import Field from "../Inputs/Field";
import Alert from "../Alert";
import singleTheme from "../../themes/v1SingleTheme";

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

  const handleVerify = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const result = await verify(code.replace(/\s+/g, ""));
      setRecoveryCodes(result.recoveryCodes);
    } catch {
      setError("Invalid authentication code. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCodes = async () => {
    if (recoveryCodes) {
      await navigator.clipboard?.writeText(recoveryCodes.join("\n"));
    }
  };

  return (
    <Dialog open={open} onClose={loading ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontSize: 16, fontWeight: "bold" }}>{title}</DialogTitle>
      <DialogContent>
        {error && <Alert variant="error" body={error} isToast={false} />}
        {loading && (
          <Stack alignItems="center" sx={{ py: 4 }}>
            <CircularProgress size={28} />
          </Stack>
        )}
        {!loading && !recoveryCodes && (
          <form id="mfa-enroll-form" onSubmit={handleVerify}>
            <Stack gap={2} sx={{ mt: 1 }}>
              <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                Scan this QR code with your authenticator app (Google Authenticator, Microsoft
                Authenticator, Authy, or 1Password).
              </Typography>
              {qrDataUrl && (
                <Box
                  component="img"
                  src={qrDataUrl}
                  alt="TOTP QR code"
                  sx={{ width: 180, height: 180, alignSelf: "center" }}
                />
              )}
              <Typography sx={{ fontSize: 12, color: "text.secondary", wordBreak: "break-all" }}>
                Manual key: <strong>{secret}</strong>
              </Typography>
              <Field
                label="Authentication code"
                isRequired
                placeholder="123456"
                value={code}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value)}
              />
            </Stack>
          </form>
        )}
        {!loading && recoveryCodes && (
          <Stack gap={2} sx={{ mt: 1 }}>
            <Alert
              variant="warning"
              body="Save these recovery codes now. They are shown only once and each can be used once if you lose your authenticator."
              isToast={false}
            />
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "repeat(2, 1fr)",
                gap: 1,
                p: 1.5,
                backgroundColor: "background.surface",
                borderRadius: 1,
                fontFamily: "monospace",
                fontSize: 13,
              }}
            >
              {recoveryCodes.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </Box>
            <Button variant="outlined" onClick={handleCopyCodes} disableRipple>
              Copy recovery codes
            </Button>
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        {!recoveryCodes ? (
          <>
            <Button onClick={onClose} disabled={loading} disableRipple>
              Cancel
            </Button>
            <Button
              type="submit"
              form="mfa-enroll-form"
              variant="contained"
              disabled={loading || code.replace(/\s+/g, "").length !== 6}
              sx={singleTheme.buttons.primary.contained}
              disableRipple
            >
              Verify & enable
            </Button>
          </>
        ) : (
          <Button
            variant="contained"
            onClick={() => onVerified(recoveryCodes)}
            sx={singleTheme.buttons.primary.contained}
            disableRipple
          >
            Done
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default MfaEnrollmentDialog;
