import { useState } from "react";
import { Stack, Typography } from "@mui/material";
import { Copy } from "lucide-react";
import StandardModal from "../../Modals/StandardModal";
import Field from "../../Inputs/Field";
import { CustomizableButton } from "../../button/customizable-button";
import {
  createPasswordResetLink,
  PasswordResetLink,
} from "../../../../application/repository/superAdmin.repository";
import { showAlert } from "../../../../application/tools/alertUtils";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { palette } from "../../../themes/palette";

export interface ResetPasswordTarget {
  id: number;
  name: string;
  surname?: string;
  email: string;
}

interface ResetPasswordLinkModalProps {
  /** The user to create a link for; the modal is open while this is set. */
  target: ResetPasswordTarget | null;
  onClose: () => void;
}

/**
 * Super admin "Reset password" action: creates a single-use reset link for a
 * user (valid seven days) and shows it to copy. The server also emails it when
 * mail is set up; when it isn't, the super admin sends the link themselves.
 */
const ResetPasswordLinkModal = ({ target, onClose }: ResetPasswordLinkModalProps) => {
  const formatDate = useFormattedDate();
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<PasswordResetLink | null>(null);
  const [error, setError] = useState("");

  const handleClose = () => {
    setResult(null);
    setError("");
    onClose();
  };

  const handleGenerate = async () => {
    if (!target) return;
    setGenerating(true);
    setError("");
    try {
      const response = await createPasswordResetLink(target.id);
      const data = (response.data as { data?: PasswordResetLink } | undefined)?.data;
      if (!data?.link) {
        throw new Error("Failed to create the reset link");
      }
      setResult(data);
      showAlert({ variant: "success", body: "Reset link created", isToast: true });
    } catch (err: unknown) {
      // Such as the user's being another super admin, which the server refuses.
      setError((err as { message?: string })?.message || "Failed to create the reset link");
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.link);
      setError("");
      showAlert({ variant: "success", body: "Link copied", isToast: true });
    } catch {
      setError("Couldn't copy the link. Select it and copy it yourself.");
    }
  };

  const fullName = target ? `${target.name} ${target.surname ?? ""}`.trim() : "";

  return (
    <StandardModal
      isOpen={!!target}
      onClose={handleClose}
      title="Reset password"
      description={`Create a password reset link for ${fullName || "this user"}.`}
      submitButtonText="Generate link"
      onSubmit={handleGenerate}
      isSubmitting={generating}
      hideSubmitButton={!!result}
      cancelButtonText={result ? "Done" : "Cancel"}
      maxWidth="560px"
    >
      <Stack spacing={2}>
        {result ? (
          <>
            <Stack direction="row" spacing={1} alignItems="flex-end">
              <Field
                id="reset-password-link"
                label="Reset link"
                value={result.link}
                InputProps={{ readOnly: true }}
                sx={{ flex: 1 }}
              />
              <CustomizableButton
                variant="outlined"
                text="Copy link"
                icon={<Copy size={16} />}
                onClick={handleCopy}
              />
            </Stack>
            <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
              {`Works once. Expires ${formatDate(result.expiresAt, { includeTime: true })}.`}
            </Typography>
            <Typography sx={{ fontSize: 13, color: "text.primary" }}>
              {result.emailed
                ? `Also emailed to ${target?.email}.`
                : "Email isn't set up on this deployment, so send this link yourself."}
            </Typography>
          </>
        ) : (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            The link works once and expires after 7 days. Anyone with the link can set a new
            password for {target?.email || "this account"}, so share it only with them.
          </Typography>
        )}
        {error && (
          <Typography sx={{ fontSize: 13, color: palette.status.error.text }}>{error}</Typography>
        )}
      </Stack>
    </StandardModal>
  );
};

export default ResetPasswordLinkModal;
