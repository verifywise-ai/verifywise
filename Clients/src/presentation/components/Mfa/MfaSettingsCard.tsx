import React, { useCallback, useEffect, useState } from "react";
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from "@mui/material";
import Field from "../Inputs/Field";
import Alert from "../Alert";
import MfaEnrollmentDialog from "./MfaEnrollmentDialog";
import singleTheme from "../../themes/v1SingleTheme";
import {
  confirmMfaEnrollment,
  disableMfa,
  enrollMfa,
  getMfaStatus,
  MfaStatus,
  rotateMfaRecoveryCodes,
} from "../../../application/repository/user.repository";

/**
 * Two-factor authentication card for Settings → Password: enable TOTP,
 * view remaining recovery codes, regenerate recovery codes, or disable MFA.
 */
const MfaSettingsCard: React.FC = () => {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [action, setAction] = useState<"disable" | "rotate" | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(() => {
    getMfaStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const closeAction = () => {
    setAction(null);
    setPassword("");
    setCode("");
    setError(null);
  };

  const handleAction = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!action) return;
    setLoading(true);
    setError(null);
    try {
      if (action === "disable") {
        await disableMfa({ password, code });
        closeAction();
        refresh();
      } else {
        const result = await rotateMfaRecoveryCodes({ password, code });
        closeAction();
        setEnrollOpen(false);
        // Show the rotated codes using the same one-time display.
        setRotatedCodes(result.recoveryCodes);
        refresh();
      }
    } catch {
      setError("Verification failed. Check your password and authentication code.");
    } finally {
      setLoading(false);
    }
  };

  const [rotatedCodes, setRotatedCodes] = useState<string[] | null>(null);

  return (
    <Box
      sx={{
        border: 1,
        borderColor: "border.light",
        borderRadius: 1,
        p: 3,
        maxWidth: 480,
        mt: 4,
      }}
    >
      <Stack gap={1.5}>
        <Typography sx={{ fontSize: 16, fontWeight: "bold" }}>
          Two-factor authentication (TOTP)
        </Typography>
        <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
          Add an extra layer of security with a 6-digit code from your authenticator app.
        </Typography>
        {status?.enabled ? (
          <>
            <Alert
              variant="success"
              body={`MFA is enabled${status.enabledAt ? ` since ${new Date(status.enabledAt).toLocaleDateString()}` : ""}. ${status.recoveryCodesRemaining} recovery codes remaining.`}
              isToast={false}
            />
            <Stack direction="row" gap={1}>
              <Button variant="outlined" onClick={() => setAction("rotate")} disableRipple>
                Regenerate recovery codes
              </Button>
              <Button
                variant="outlined"
                color="error"
                onClick={() => setAction("disable")}
                disableRipple
              >
                Disable MFA
              </Button>
            </Stack>
          </>
        ) : (
          <Box>
            <Button
              variant="contained"
              onClick={() => setEnrollOpen(true)}
              sx={singleTheme.buttons.primary.contained}
              disableRipple
            >
              Enable MFA
            </Button>
          </Box>
        )}
      </Stack>

      <MfaEnrollmentDialog
        open={enrollOpen}
        title="Set up two-factor authentication"
        onClose={() => setEnrollOpen(false)}
        enroll={enrollMfa}
        verify={(code) => confirmMfaEnrollment({ code })}
        onVerified={() => {
          setEnrollOpen(false);
          refresh();
        }}
      />

      <Dialog open={action !== null} onClose={closeAction} maxWidth="xs" fullWidth>
        <form onSubmit={handleAction}>
          <DialogTitle sx={{ fontSize: 16, fontWeight: "bold" }}>
            {action === "disable"
              ? "Disable two-factor authentication"
              : "Regenerate recovery codes"}
          </DialogTitle>
          <DialogContent>
            <Stack gap={2} sx={{ mt: 1 }}>
              {error && <Alert variant="error" body={error} isToast={false} />}
              <Field
                label="Current password"
                type="password"
                isRequired
                value={password}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
              />
              <Field
                label="Authentication or recovery code"
                isRequired
                value={code}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value)}
              />
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={closeAction} disabled={loading} disableRipple>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="contained"
              color={action === "disable" ? "error" : "primary"}
              disabled={loading || !password || !code}
              sx={action === "disable" ? undefined : singleTheme.buttons.primary.contained}
              disableRipple
            >
              Confirm
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      <Dialog
        open={rotatedCodes !== null}
        onClose={() => setRotatedCodes(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle sx={{ fontSize: 16, fontWeight: "bold" }}>New recovery codes</DialogTitle>
        <DialogContent>
          <Alert
            variant="warning"
            body="Your previous recovery codes no longer work. Save these new codes in a safe place."
            isToast={false}
          />
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(2, 1fr)",
              gap: 1,
              p: 1.5,
              mt: 2,
              backgroundColor: "background.surface",
              borderRadius: 1,
              fontFamily: "monospace",
              fontSize: 13,
            }}
          >
            {(rotatedCodes ?? []).map((c) => (
              <span key={c}>{c}</span>
            ))}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button
            variant="contained"
            onClick={() => setRotatedCodes(null)}
            sx={singleTheme.buttons.primary.contained}
            disableRipple
          >
            Done
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default MfaSettingsCard;
