import { useState } from "react";
import { Box, MenuItem, Popover } from "@mui/material";
import { MoreVertical } from "lucide-react";
import { CustomizableButton } from "../../../components/button/customizable-button";
import ConfirmationModal from "../../../components/Dialogs/ConfirmationModal";
import { useVendorAssessmentAction } from "../../../../application/hooks/useVendorAssessments";
import { VendorAssessmentAction } from "../../../../application/repository/vendorAssessment.repository";
import { VendorAssessmentSummary } from "../../../../domain/interfaces/i.vendorAssessment";
import { availableActions } from "./statusCopy";

type ActionKind = "send" | "resend" | "revoke" | "cancel";

/** Whole sentences per action, so each one translates as a whole. */
const ACTION_COPY: Record<
  ActionKind,
  {
    menu: string;
    title: string;
    body: string;
    proceed: string;
    done: string;
    api: VendorAssessmentAction;
    danger?: boolean;
  }
> = {
  send: {
    menu: "Send to vendor",
    title: "Send this assessment?",
    body: "The contact gets an email with a link to the vendor portal. The questions are copied onto the assessment, so later changes to the questionnaire do not reach it.",
    proceed: "Send",
    done: "Assessment sent.",
    api: "send",
  },
  resend: {
    menu: "Send a new link",
    title: "Send a new invitation link?",
    body: "The contact gets an email with a new link, valid for 30 days. The link sent before stops working.",
    proceed: "Send new link",
    done: "New invitation link sent.",
    api: "invitation/resend",
  },
  revoke: {
    menu: "Revoke link",
    title: "Revoke the invitation link?",
    body: "The link stops working at once and the contact is signed out of the vendor portal. Answers saved so far are kept. You can send a new link later.",
    proceed: "Revoke link",
    done: "Invitation link revoked.",
    api: "invitation/revoke",
    danger: true,
  },
  cancel: {
    menu: "Cancel assessment",
    title: "Cancel this assessment?",
    body: "The vendor contact can no longer open or answer it. This cannot be undone.",
    proceed: "Cancel assessment",
    done: "Assessment cancelled.",
    api: "cancel",
    danger: true,
  },
};

interface AssessmentActionsProps {
  assessment: VendorAssessmentSummary;
  /** Opens the draft for editing. */
  onEdit?: () => void;
  onDone: (message: string) => void;
  onError: (message: string) => void;
}

/** The menu of what an editor can do with one assessment, each behind a confirmation. */
export default function AssessmentActions({
  assessment,
  onEdit,
  onDone,
  onError,
}: AssessmentActionsProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [confirming, setConfirming] = useState<ActionKind | null>(null);
  const action = useVendorAssessmentAction();
  const can = availableActions(assessment);
  const kinds = (["send", "resend", "revoke", "cancel"] as const).filter((kind) => can[kind]);

  if (kinds.length === 0 && !(can.edit && onEdit)) return null;

  const proceed = async () => {
    if (!confirming) return;
    const copy = ACTION_COPY[confirming];
    try {
      await action.mutateAsync({ id: assessment.id, action: copy.api });
      onDone(copy.done);
    } catch (error) {
      onError((error as Error).message);
    } finally {
      setConfirming(null);
    }
  };

  return (
    <Box onClick={(event) => event.stopPropagation()}>
      <CustomizableButton
        variant="text"
        iconOnly
        ariaLabel="Assessment actions"
        icon={<MoreVertical size={16} />}
        onClick={(event: React.MouseEvent<HTMLElement>) => setAnchor(event.currentTarget)}
      />
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <Box sx={{ py: "4px", minWidth: 180 }}>
          {can.edit && onEdit && (
            <MenuItem
              sx={{ fontSize: 13 }}
              onClick={() => {
                setAnchor(null);
                onEdit();
              }}
            >
              Edit draft
            </MenuItem>
          )}
          {kinds.map((kind) => (
            <MenuItem
              key={kind}
              sx={{
                fontSize: 13,
                ...(ACTION_COPY[kind].danger ? { color: "status.error.text" } : {}),
              }}
              onClick={() => {
                setAnchor(null);
                setConfirming(kind);
              }}
            >
              {ACTION_COPY[kind].menu}
            </MenuItem>
          ))}
        </Box>
      </Popover>
      {confirming && (
        <ConfirmationModal
          title={ACTION_COPY[confirming].title}
          body={ACTION_COPY[confirming].body}
          cancelText="Keep as is"
          proceedText={ACTION_COPY[confirming].proceed}
          proceedButtonVariant="contained"
          proceedButtonColor={ACTION_COPY[confirming].danger ? "error" : "primary"}
          onCancel={() => setConfirming(null)}
          onProceed={proceed}
          isLoading={action.isPending}
        />
      )}
    </Box>
  );
}
