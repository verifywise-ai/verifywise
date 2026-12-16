import React, { useCallback, useEffect, useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import Field from "../Inputs/Field";
import Alert from "../Alert";
import StandardModal from "../Modals/StandardModal";
import { CustomizableButton } from "../button/customizable-button";
import MfaEnrollmentDialog from "./MfaEnrollmentDialog";
import RecoveryCodeList from "./RecoveryCodeList";
import { status as statusPalette } from "../../themes/palette";
import { useStyles } from "../../pages/ProjectView/ProjectSettings/styles";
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
  const styles = useStyles();
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [action, setAction] = useState<"disable" | "rotate" | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [rotatedCodes, setRotatedCodes] = useState<string[] | null>(null);

  const refresh = useCallback(() => {
    getMfaStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const closeAction = () => {
    if (loading) return;
    setAction(null);
    setPassword("");
    setCode("");
    setError(null);
  };

  const handleAction = async () => {
    if (!action) return;
    setLoading(true);
    setError(null);
    try {
      if (action === "disable") {
        await disableMfa({ password, code });
      } else {
        const result = await rotateMfaRecoveryCodes({ password, code });
        setRotatedCodes(result.recoveryCodes);
      }
      setAction(null);
      setPassword("");
      setCode("");
      refresh();
    } catch {
      setError("Verification failed. Check your password and authentication code.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box sx={{ ...styles.card, maxWidth: 600, mt: "32px" }}>
      <Typography sx={{ ...styles.sectionTitle, mb: "8px" }}>
        Two-factor authentication (TOTP)
      </Typography>
      <Stack gap="12px">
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
            <Stack direction="row" gap="8px">
              <CustomizableButton
                variant="outlined"
                text="Regenerate recovery codes"
                onClick={() => setAction("rotate")}
              />
              <CustomizableButton
                variant="outlined"
                text="Disable MFA"
                onClick={() => setAction("disable")}
                sx={{
                  color: statusPalette.error.text,
                  borderColor: statusPalette.error.text,
                }}
              />
            </Stack>
          </>
        ) : (
          <Box>
            <CustomizableButton
              variant="contained"
              text="Enable MFA"
              onClick={() => setEnrollOpen(true)}
            />
          </Box>
        )}
      </Stack>

      <MfaEnrollmentDialog
        open={enrollOpen}
        title="Set up two-factor authentication"
        onClose={() => setEnrollOpen(false)}
        enroll={enrollMfa}
        verify={(verifyCode) => confirmMfaEnrollment({ code: verifyCode })}
        onVerified={() => {
          setEnrollOpen(false);
          refresh();
        }}
      />

      <StandardModal
        isOpen={action !== null}
        onClose={closeAction}
        title={
          action === "disable" ? "Disable two-factor authentication" : "Regenerate recovery codes"
        }
        description={
          action === "disable"
            ? "Confirm with your password and a code from your authenticator app or a recovery code."
            : "Your current recovery codes stop working. Confirm with your password and a code."
        }
        maxWidth="480px"
        fitContent
        compact
        onSubmit={handleAction}
        submitButtonText="Confirm"
        submitButtonColor={action === "disable" ? statusPalette.error.text : undefined}
        isSubmitting={loading}
        isSubmitDisabled={!password || !code}
      >
        <Stack gap="16px">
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
      </StandardModal>

      <StandardModal
        isOpen={rotatedCodes !== null}
        onClose={() => setRotatedCodes(null)}
        title="New recovery codes"
        description="Your previous recovery codes no longer work."
        maxWidth="480px"
        fitContent
        compact
        onSubmit={() => setRotatedCodes(null)}
        submitButtonText="Done"
        showCancelButton={false}
      >
        <RecoveryCodeList
          codes={rotatedCodes ?? []}
          notice="Your previous recovery codes no longer work. Save these new codes in a safe place."
        />
      </StandardModal>
    </Box>
  );
};

export default MfaSettingsCard;
