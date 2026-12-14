import { Fragment, useState } from "react";
import {
  Box,
  CircularProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { ChevronDown, ChevronRight, ListChecks, Pencil, Trash2 } from "lucide-react";
import {
  copilotUsageErrorMessage,
  type CopilotUsageApproval,
  type CopilotUsageApprovalInput,
  type CopilotUsagePurpose,
  type CopilotUsagePurposeInput,
} from "../../../application/repository/copilotUsage.repository";
import {
  useCopilotApprovalWrites,
  useCopilotPurposes,
} from "../../../application/hooks/useCopilotPurposes";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import { CustomizableButton } from "../../components/button/customizable-button";
import ConfirmationModal from "../../components/Dialogs/ConfirmationModal";
import { EmptyState } from "../../components/EmptyState";
import Toggle from "../../components/Inputs/Toggle";
import VWTooltip from "../../components/VWTooltip";
import { palette } from "../../themes/palette";
import singleTheme from "../../themes/v1SingleTheme";
import { FeedbackAlert, Note, type Feedback } from "../Extensions/copilot-usage/parts";
import { PurposeApprovalModal } from "./PurposeApprovalModal";
import { PurposeApprovals } from "./PurposeApprovals";
import { useFocusAfterChange } from "../Extensions/copilot-usage/useFocusAfterChange";
import { fullName, RULE_LABELS } from "./purposeLabels";
import { PurposeModal } from "./PurposeModal";

const table = singleTheme.tableStyles.primary;
const COLUMN_COUNT = 6;
const ADD_PURPOSE = "add-purpose";
const toggleKey = (purposeId: number) => `approvals-${purposeId}`;

/** One dialog at a time: deleting from a form replaces the form by the question. */
type Dialog =
  | { kind: "purpose"; purpose: CopilotUsagePurpose | null; turnOn?: boolean }
  | { kind: "approval"; purpose: CopilotUsagePurpose; approval: CopilotUsageApproval | null }
  | { kind: "delete-purpose"; purpose: CopilotUsagePurpose }
  | { kind: "delete-approval"; approval: CopilotUsageApproval };

/**
 * The "Sensitive uses" tab, called purposes in the code and the API: the uses of Copilot the
 * organization cares about, and the use cases that approve them. It
 * needs organization.admin only, and neither a connection nor the prompt report.
 */
export function CopilotPurposes({ canOpenSettings }: { canOpenSettings: boolean }) {
  const { t } = useTranslation();
  const { query, create, update, remove, addStarters } = useCopilotPurposes();
  const approvalWrites = useCopilotApprovalWrites();
  const [open, setOpen] = useState<number | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const { data } = query;
  // The dialog closing is the change after which the keyboard needs a new place.
  const { register, focusNext } = useFocusAfterChange(dialog);
  const close = () => setDialog(null);
  const show = (next: Dialog) => {
    setFeedback(null);
    setDialog(next);
  };

  if (!data) {
    return query.isFetching ? (
      <Box sx={{ display: "flex", justifyContent: "center", p: "16px" }}>
        <CircularProgress size={24} aria-label={t("Loading")} />
      </Box>
    ) : (
      <Stack sx={{ gap: "16px", alignItems: "flex-start" }}>
        <FeedbackAlert
          feedback={{ variant: "error", text: t("Could not load the sensitive uses.") }}
        />
        <CustomizableButton
          variant="outlined"
          text={t("Try again")}
          testId="button-copilot-purposes-reload"
          onClick={() => void query.refetch()}
        />
      </Stack>
    );
  }
  const { purposes, approvals, teams, ai_app: app, owners } = data;

  const report = (error: unknown, fallback: string) =>
    setFeedback({ variant: "error", text: copilotUsageErrorMessage(error) ?? fallback });

  const handleStarters = async () => {
    setFeedback(null);
    try {
      const added = await addStarters.mutateAsync();
      if (added.length === 0) {
        setFeedback({ variant: "info", text: t("All common examples have been added already.") });
      }
    } catch (error) {
      report(error, t("Could not add the common examples. Try again."));
    }
  };

  const handleSwitch = async (purpose: CopilotUsagePurpose, enabled: boolean) => {
    if (enabled && (purpose.owner_needed || !purpose.description)) {
      show({ kind: "purpose", purpose, turnOn: true });
      return;
    }
    setFeedback(null);
    try {
      await update.mutateAsync({ id: purpose.id, input: { enabled } });
    } catch (error) {
      report(error, t("Could not save the sensitive use. Try again."));
    }
  };

  return (
    <Stack sx={{ gap: "16px" }}>
      <Stack
        direction="row"
        sx={{ gap: "8px 16px", flexWrap: "wrap", justifyContent: "space-between" }}
      >
        <Box sx={{ flex: "1 1 320px" }}>
          <Note>
            {t(
              "Choose which uses of Copilot need approval or are not allowed. When a prompt clearly matches one and its team has no approval, VerifyWise opens a finding.",
            )}
          </Note>
        </Box>
        <Stack direction="row" sx={{ gap: "8px", flexWrap: "wrap" }}>
          <CustomizableButton
            variant="outlined"
            text={t("Add common examples")}
            testId="button-copilot-purposes-starter"
            loading={addStarters.isPending}
            isDisabled={addStarters.isPending}
            onClick={() => void handleStarters()}
          />
          <CustomizableButton
            ref={register(ADD_PURPOSE)}
            variant="contained"
            text={t("Add sensitive use")}
            testId="button-copilot-purpose-add"
            onClick={() => show({ kind: "purpose", purpose: null })}
          />
        </Stack>
      </Stack>
      <FeedbackAlert feedback={feedback} />

      {purposes.length === 0 ? (
        <EmptyState
          icon={ListChecks}
          message={t(
            "No sensitive uses yet. Add the uses of Copilot that are not allowed or need approval.",
          )}
        />
      ) : (
        <TableContainer sx={table.frame}>
          <Table aria-label={t("Sensitive uses")} data-vw-no-translate="true">
            <TableHead>
              <TableRow sx={table.header.row}>
                {[
                  t("Name"),
                  t("Rule"),
                  t("Owner"),
                  t("Active approvals"),
                  t("Check prompts"),
                  t("Actions"),
                ].map((column) => (
                  <TableCell key={column} sx={table.header.cell}>
                    {column}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {purposes.map((purpose) => {
                const { id, name } = purpose;
                const isOpen = open === id;
                const panelId = `copilot-purpose-approvals-${id}`;
                const own = approvals.filter(({ purpose_id }) => purpose_id === id);
                return (
                  <Fragment key={id}>
                    <TableRow sx={{ ...table.body.row, "&:hover": { cursor: "default" } }}>
                      <TableCell sx={{ ...table.body.cell, minWidth: "240px" }}>
                        <Stack direction="row" sx={{ gap: "4px", alignItems: "center" }}>
                          <CustomizableButton
                            ref={register(toggleKey(id))}
                            iconOnly
                            size="small"
                            variant="text"
                            ariaLabel={fill(t("Approvals for {name}"), { name })}
                            aria-expanded={isOpen}
                            aria-controls={isOpen ? panelId : undefined}
                            testId={`button-copilot-purpose-approvals-${id}`}
                            onClick={() => setOpen(isOpen ? null : id)}
                          >
                            {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                          </CustomizableButton>
                          <Typography
                            sx={{
                              fontSize: "13px",
                              whiteSpace: "normal",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {name}
                          </Typography>
                        </Stack>
                      </TableCell>
                      <TableCell sx={{ ...table.body.cell, whiteSpace: "nowrap" }}>
                        {t(RULE_LABELS[purpose.rule])}
                      </TableCell>
                      <TableCell sx={table.body.cell}>
                        {purpose.owner && !purpose.owner_needed
                          ? fullName(purpose.owner)
                          : t("No owner")}
                      </TableCell>
                      <TableCell sx={table.body.cell}>
                        {own.filter(({ state }) => state === "active").length || t("None")}
                      </TableCell>
                      <TableCell sx={table.body.cell}>
                        <PurposeSwitch
                          purpose={purpose}
                          disabled={update.isPending}
                          onSwitch={(enabled) => void handleSwitch(purpose, enabled)}
                        />
                      </TableCell>
                      <TableCell sx={table.body.cell}>
                        <Stack direction="row" sx={{ gap: "4px" }}>
                          <CustomizableButton
                            iconOnly
                            variant="text"
                            ariaLabel={fill(t("Edit {name}"), { name })}
                            testId={`button-copilot-purpose-edit-${id}`}
                            onClick={() => show({ kind: "purpose", purpose })}
                          >
                            <Pencil size={16} strokeWidth={1.5} />
                          </CustomizableButton>
                          <CustomizableButton
                            iconOnly
                            variant="text"
                            ariaLabel={fill(t("Delete {name}"), { name })}
                            testId={`button-copilot-purpose-delete-${id}`}
                            onClick={() => show({ kind: "delete-purpose", purpose })}
                          >
                            <Trash2 size={16} strokeWidth={1.5} />
                          </CustomizableButton>
                        </Stack>
                      </TableCell>
                    </TableRow>
                    {isOpen && (
                      <TableRow
                        id={panelId}
                        sx={{ ...table.body.row, "&:hover": { cursor: "default" } }}
                      >
                        {/* Set back and slightly darker, so that it reads as part of the row above. */}
                        <TableCell
                          colSpan={COLUMN_COUNT}
                          sx={{
                            ...table.body.cell,
                            pl: "40px",
                            backgroundColor: palette.background.alt,
                          }}
                        >
                          <PurposeApprovals
                            purpose={purpose}
                            approvals={own}
                            teams={teams}
                            app={app}
                            canOpenSettings={canOpenSettings}
                            onAdd={() => show({ kind: "approval", purpose, approval: null })}
                            onEdit={(approval) => show({ kind: "approval", purpose, approval })}
                            onDelete={(approval) => show({ kind: "delete-approval", approval })}
                          />
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {dialog?.kind === "purpose" && (
        <PurposeModal
          purpose={dialog.purpose}
          owners={owners}
          turnOn={dialog.turnOn}
          onSave={(input) =>
            dialog.purpose
              ? update.mutateAsync({ id: dialog.purpose.id, input })
              : create.mutateAsync(input as CopilotUsagePurposeInput)
          }
          onClose={close}
        />
      )}
      {dialog?.kind === "approval" && (
        <PurposeApprovalModal
          purpose={dialog.purpose}
          approval={dialog.approval}
          teams={teams}
          app={app}
          onSave={(input) =>
            dialog.approval
              ? approvalWrites.update.mutateAsync({ id: dialog.approval.id, input })
              : approvalWrites.create.mutateAsync(input as CopilotUsageApprovalInput)
          }
          onDelete={() =>
            dialog.approval && show({ kind: "delete-approval", approval: dialog.approval })
          }
          onClose={close}
        />
      )}
      {dialog?.kind === "delete-purpose" && (
        <DeleteDialog
          key="purpose"
          title={t("Delete sensitive use?")}
          text={fill(t("{name} and all its approvals will be deleted."), {
            name: dialog.purpose.name,
          })}
          onDelete={() => remove.mutateAsync(dialog.purpose.id)}
          onDeleted={() => {
            const at = purposes.findIndex(({ id }) => id === dialog.purpose.id);
            const neighbour = purposes[at + 1] ?? purposes[at - 1];
            focusNext(neighbour ? toggleKey(neighbour.id) : ADD_PURPOSE);
          }}
          onClose={close}
        />
      )}
      {dialog?.kind === "delete-approval" && (
        <DeleteDialog
          key="approval"
          title={t("Delete approval?")}
          text={t("If the use case is linked to the Copilot app, it stays linked.")}
          onDelete={() => approvalWrites.remove.mutateAsync(dialog.approval.id)}
          onDeleted={() => focusNext(toggleKey(dialog.approval.purpose_id))}
          onClose={close}
        />
      )}
    </Stack>
  );
}

interface PurposeSwitchProps {
  purpose: CopilotUsagePurpose;
  disabled: boolean;
  onSwitch: (enabled: boolean) => void;
}

/**
 * The switch of a row, with a hint while it cannot be turned on for want of an owner. The
 * tooltip is always there and only kept closed: adding or removing it would replace the switch,
 * which would lose the keyboard focus when the form closes.
 */
function PurposeSwitch({ purpose, disabled, onSwitch }: PurposeSwitchProps) {
  const { t } = useTranslation();
  const [hintOpen, setHintOpen] = useState(false);
  const { id, name, enabled } = purpose;
  const needsOwner = !enabled && purpose.owner_needed;
  const hintId = `copilot-purpose-hint-${id}`;
  const hint = t("Choose an owner to switch this on");
  // Forgotten while there is an owner, or it would open by itself when the owner goes.
  if (hintOpen && !needsOwner) setHintOpen(false);

  return (
    <>
      <VWTooltip
        content={hint}
        describeChild
        open={hintOpen}
        onOpen={() => setHintOpen(true)}
        onClose={() => setHintOpen(false)}
      >
        <Box
          component="span"
          data-testid={`hint-copilot-purpose-${id}`}
          // Not inline: the cell would put the switch on a line of text, above its middle.
          sx={{ display: "flex", width: "fit-content" }}
        >
          <Toggle
            data-testid={`toggle-copilot-purpose-${id}`}
            checked={enabled}
            disabled={disabled}
            onChange={(_event, checked) => {
              setHintOpen(false);
              onSwitch(checked);
            }}
            slotProps={{
              input: {
                "aria-label": `${t("Check prompts")}: ${name}`,
                "aria-describedby": needsOwner ? hintId : undefined,
              },
            }}
          />
        </Box>
      </VWTooltip>
      {/* The tooltip exists only while it is open, so the switch is described by this text. */}
      {needsOwner && (
        <span id={hintId} hidden>
          {hint}
        </span>
      )}
    </>
  );
}

interface DeleteDialogProps {
  title: string;
  text: string;
  onDelete: () => Promise<unknown>;
  /** Called once it is deleted, before the dialog closes. */
  onDeleted: () => void;
  onClose: () => void;
}

function DeleteDialog({ title, text, onDelete, onDeleted, onClose }: DeleteDialogProps) {
  const { t } = useTranslation();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      await onDelete();
      onDeleted();
      onClose();
    } catch (cause) {
      setError(copilotUsageErrorMessage(cause) ?? t("Could not delete it. Try again."));
      setDeleting(false);
    }
  };

  return (
    <ConfirmationModal
      title={title}
      body={
        <Stack sx={{ gap: "12px" }}>
          <Typography sx={{ fontSize: "13px", overflowWrap: "anywhere" }}>{text}</Typography>
          <FeedbackAlert feedback={error ? { variant: "error", text: error } : null} />
        </Stack>
      }
      cancelText={t("Cancel")}
      proceedText={t("Delete")}
      proceedButtonColor="error"
      proceedButtonVariant="contained"
      isLoading={deleting}
      onCancel={onClose}
      onProceed={() => void handleDelete()}
    />
  );
}
