import { useNavigate } from "react-router";
import {
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Pencil, Trash2 } from "lucide-react";
import type {
  CopilotUsageApproval,
  CopilotUsagePurpose,
  CopilotUsagePurposes,
} from "../../../application/repository/copilotUsage.repository";
import useFormattedDate from "../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import { CustomizableButton } from "../../components/button/customizable-button";
import StatusBadge from "../../components/StatusBadge";
import { palette } from "../../themes/palette";
import singleTheme from "../../themes/v1SingleTheme";
import { COPILOT_USAGE_SETTINGS_PATH } from "../Extensions/copilot-usage/microsoftConnect";
import { Note } from "../Extensions/copilot-usage/parts";
import { APPROVAL_STATES, approvedUseCase } from "./purposeLabels";

const table = singleTheme.tableStyles.primary;
const cell = { ...table.body.cell, whiteSpace: "normal", overflowWrap: "anywhere" };

interface PurposeApprovalsProps {
  purpose: CopilotUsagePurpose;
  approvals: CopilotUsageApproval[];
  teams: CopilotUsagePurposes["teams"];
  app: CopilotUsagePurposes["ai_app"];
  canOpenSettings: boolean;
  onAdd: () => void;
  onEdit: (approval: CopilotUsageApproval) => void;
  onDelete: (approval: CopilotUsageApproval) => void;
}

/** The open row of a purpose: which use cases approve it, for which teams and days. */
export function PurposeApprovals({
  purpose,
  approvals,
  teams,
  app,
  canOpenSettings,
  onAdd,
  onEdit,
  onDelete,
}: PurposeApprovalsProps) {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const navigate = useNavigate();

  const teamNames = (groupIds: string[] | null) =>
    groupIds === null
      ? t("All teams")
      : [
          ...new Set(
            groupIds.map(
              (groupId) =>
                teams.find((team) => team.group_id === groupId)?.name ??
                t("Team no longer covered"),
            ),
          ),
        ].join(", ");

  const addOrReason = () => {
    if (purpose.rule === "prohibited") {
      return <Note>{t("This sensitive use is not allowed, so no use case can approve it.")}</Note>;
    }
    if (!app) {
      return (
        <>
          <Note>
            {canOpenSettings
              ? t("Choose the Copilot app in Copilot settings before you add an approval.")
              : t(
                  "An Admin must choose the Copilot app in Copilot settings before you add an approval.",
                )}
          </Note>
          {canOpenSettings && (
            <CustomizableButton
              variant="outlined"
              text={t("Open Copilot settings")}
              testId="button-copilot-purposes-settings"
              onClick={() => navigate(COPILOT_USAGE_SETTINGS_PATH)}
            />
          )}
        </>
      );
    }
    return (
      <CustomizableButton
        variant="outlined"
        text={t("Add approval")}
        testId={`button-copilot-approval-add-${purpose.id}`}
        onClick={onAdd}
      />
    );
  };

  return (
    <Stack sx={{ gap: "12px", p: "8px 0", alignItems: "flex-start" }}>
      {/* The table cell around this panel keeps text on one line. */}
      <Stack sx={{ gap: "4px", maxWidth: "720px", whiteSpace: "normal" }}>
        <Typography sx={{ fontSize: "13px", fontWeight: 600, color: palette.text.primary }}>
          {t("Approvals")}
        </Typography>
        {purpose.rule !== "prohibited" && (
          <Note>
            {t(
              "Prompts from an approved team do not open a finding. Each approval needs a use case: the place to record why the work is allowed, who owns it and its risks. If that use case is rejected or waiting for approval, the approval does not count.",
            )}
          </Note>
        )}
      </Stack>
      {approvals.length === 0 ? (
        <Note>{t("No approvals yet.")}</Note>
      ) : (
        <>
          <TableContainer sx={table.frame}>
            <Table aria-label={fill(t("Approvals for {name}"), { name: purpose.name })}>
              <TableHead>
                <TableRow sx={table.header.row}>
                  {[
                    t("Use case"),
                    t("Teams"),
                    t("Start date"),
                    t("End date"),
                    t("Status"),
                    t("Actions"),
                  ].map((column) => (
                    <TableCell key={column} sx={table.header.cell}>
                      {column}
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {approvals.map((approval) => {
                  const name = approvedUseCase(approval, t);
                  const { label, variant } = APPROVAL_STATES[approval.state];
                  return (
                    <TableRow
                      key={approval.id}
                      sx={{
                        ...table.body.row,
                        "backgroundColor": palette.background.alt,
                        "&:nth-of-type(even)": { backgroundColor: palette.background.alt },
                        "&:hover": { cursor: "default" },
                      }}
                    >
                      <TableCell sx={{ ...cell, minWidth: "160px" }}>{name}</TableCell>
                      <TableCell sx={{ ...cell, minWidth: "120px" }}>
                        {teamNames(approval.group_ids)}
                      </TableCell>
                      <TableCell sx={{ ...table.body.cell, whiteSpace: "nowrap" }}>
                        {formatDate(approval.starts_on)}
                      </TableCell>
                      <TableCell sx={{ ...table.body.cell, whiteSpace: "nowrap" }}>
                        {approval.ends_on ? formatDate(approval.ends_on) : t("No end date")}
                      </TableCell>
                      <TableCell sx={table.body.cell}>
                        <StatusBadge
                          label={t(label)}
                          variant={variant}
                          size="small"
                          uppercase={false}
                        />
                      </TableCell>
                      <TableCell sx={table.body.cell}>
                        <Stack direction="row" sx={{ gap: "4px" }}>
                          <CustomizableButton
                            iconOnly
                            variant="text"
                            ariaLabel={fill(t("Edit the approval of {name}"), { name })}
                            testId={`button-copilot-approval-edit-${approval.id}`}
                            onClick={() => onEdit(approval)}
                          >
                            <Pencil size={16} strokeWidth={1.5} />
                          </CustomizableButton>
                          <CustomizableButton
                            iconOnly
                            variant="text"
                            ariaLabel={fill(t("Delete the approval of {name}"), { name })}
                            testId={`button-copilot-approval-delete-${approval.id}`}
                            onClick={() => onDelete(approval)}
                          >
                            <Trash2 size={16} strokeWidth={1.5} />
                          </CustomizableButton>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
          <Note>{t("Start and end dates use UTC time.")}</Note>
        </>
      )}
      {addOrReason()}
    </Stack>
  );
}
