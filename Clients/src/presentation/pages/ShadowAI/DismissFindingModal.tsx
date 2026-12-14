import { useState } from "react";
import { Stack } from "@mui/material";
import {
  copilotUsageErrorMessage,
  type CopilotUsageDismissReason,
} from "../../../application/repository/copilotUsage.repository";
import { useTranslation } from "../../../application/hooks/useTranslation";
import Select from "../../components/Inputs/Select";
import StandardModal from "../../components/Modals/StandardModal";
import { FeedbackAlert, Note } from "../Extensions/copilot-usage/parts";

/** Keys for t(), in the order of the list. */
const REASONS: Array<[CopilotUsageDismissReason, string]> = [
  ["wrong_use", "The prompts do not match this sensitive use"],
  ["fictional_data", "Fictional or test data"],
  ["acceptable_use", "Acceptable use"],
  ["other", "Other"],
];

interface DismissFindingModalProps {
  /** The sensitive use and the team, as the list names them. */
  name: string;
  onDismiss: (reason: CopilotUsageDismissReason) => Promise<unknown>;
  /** Called once it is dismissed. */
  onDismissed: () => void;
  onClose: () => void;
}

export function DismissFindingModal({
  name,
  onDismiss,
  onDismissed,
  onClose,
}: DismissFindingModalProps) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<CopilotUsageDismissReason | "">("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDismiss = async () => {
    if (!reason) return;
    setSaving(true);
    setError(null);
    try {
      await onDismiss(reason);
      onDismissed();
    } catch (cause) {
      setError(copilotUsageErrorMessage(cause) ?? t("Could not dismiss the finding. Try again."));
      setSaving(false);
    }
  };

  return (
    <StandardModal
      isOpen
      onClose={() => !saving && onClose()}
      title={t("Dismiss finding")}
      description={name}
      onSubmit={() => void handleDismiss()}
      submitButtonText={t("Dismiss")}
      cancelButtonText={t("Cancel")}
      isSubmitting={saving}
      isSubmitDisabled={!reason}
      maxWidth="600px"
      fitContent
    >
      <Stack sx={{ gap: "16px" }}>
        <Select
          id="copilot-finding-dismiss-reason"
          dataTestId="select-copilot-finding-dismiss-reason"
          label={t("Reason")}
          placeholder={t("Select a reason")}
          isRequired
          value={reason}
          items={REASONS.map(([value, label]) => ({ _id: value, name: t(label) }))}
          disabled={saving}
          onChange={(event) => {
            setReason(event.target.value as CopilotUsageDismissReason);
            setError(null);
          }}
        />
        <Note>
          {t(
            "This closes the finding. VerifyWise keeps checking this sensitive use, so later prompts can open a new one.",
          )}
        </Note>
        <FeedbackAlert feedback={error ? { variant: "error", text: error } : null} />
      </Stack>
    </StandardModal>
  );
}
