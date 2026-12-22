import { useState } from "react";
import {
  CircularProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  useTheme,
} from "@mui/material";
import { AlertTriangle } from "lucide-react";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { VWLink } from "../../../components/Link/VWLink";
import { useUserGuideSidebarContext } from "../../../components/UserGuide/UserGuideSidebarContext";
import { LOCKED_COPY_GUIDE } from "../../../../application/utils/lockedCopyStatus";
import { EmptyState } from "../../../components/EmptyState";
import singleTheme from "../../../themes/v1SingleTheme";
import { useDataRetention } from "../../../../application/hooks/useDataRetention";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import type { RetentionRow } from "../../../../application/repository/dataRetention.repository";
import { fill } from "../../../../i18n/fill";
import EditRetentionModal from "./EditRetentionModal";
import {
  ROW_TITLES,
  automaticDeletionLabel,
  lastCleanupLabel,
  periodLabel,
} from "./retentionLabels";

const cellStyle = singleTheme.tableStyles.primary.body.cell;
const headerCellStyle = singleTheme.tableStyles.primary.header.cell;
// Rows open nothing (each has its own Edit button), so they drop the theme's pointer and hover tint.
const rowStyle = {
  ...singleTheme.tableStyles.primary.body.row,
  "&:hover": { cursor: "default" },
  "&:hover td": { backgroundColor: "inherit" },
};

/** Shown when the deployment copies logs to a locked bucket (Helm logExport). */
function LockedCopyNote() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { open: openGuide } = useUserGuideSidebarContext();
  return (
    <Typography
      sx={{ fontSize: 13, color: theme.palette.text.secondary }}
      data-testid="retention-locked-copy"
    >
      {t(
        "Removed AI Gateway logs and audit records stay in your locked bucket. Cleanup waits for the copy.",
      )}{" "}
      <VWLink onClick={() => openGuide(LOCKED_COPY_GUIDE)} testId="retention-locked-copy-guide">
        {t("Learn more")}
      </VWLink>
    </Typography>
  );
}

export default function DataRetention() {
  const theme = useTheme();
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const { data, isLoading, isError, refetch } = useDataRetention();
  const [editing, setEditing] = useState<RetentionRow | null>(null);

  if (isLoading) {
    return (
      <Stack sx={{ alignItems: "center", py: "32px" }}>
        <CircularProgress size={20} />
      </Stack>
    );
  }

  // A failed load must not look like an empty table.
  if (isError) {
    return (
      <EmptyState
        icon={AlertTriangle}
        message={t("Retention settings could not be loaded.")}
        imageAlt={t("Retention settings could not be loaded.")}
      >
        <Stack sx={{ alignItems: "center" }}>
          <CustomizableButton
            variant="outlined"
            text={t("Try again")}
            onClick={() => refetch()}
            testId="retention-retry"
          />
        </Stack>
      </EmptyState>
    );
  }

  const rows = data?.rows ?? [];

  const renderAction = (row: RetentionRow) => {
    if (row.unavailable) {
      return <Typography sx={{ fontSize: 13 }}>{t("Unavailable")}</Typography>;
    }
    if (row.source === "deployment") {
      return (
        <Typography sx={{ fontSize: 13 }}>
          {fill(t("Set by deployment: {setting}"), { setting: row.deploymentSetting ?? "" })}
        </Typography>
      );
    }
    if (row.editable === false) {
      return (
        <>
          <Typography sx={{ fontSize: 13 }}>{t("Read-only")}</Typography>
          {row.readOnlyReason === "extension_off" && (
            <Typography sx={{ fontSize: 13, color: theme.palette.text.secondary }}>
              {t("You can change the period while the Copilot usage extension is on.")}
            </Typography>
          )}
        </>
      );
    }
    return (
      <CustomizableButton
        variant="outlined"
        text={t("Edit")}
        onClick={() => setEditing(row)}
        testId={`retention-edit-${row.key}`}
        ariaLabel={fill(t("Edit retention: {name}"), { name: t(ROW_TITLES[row.key].title) })}
      />
    );
  };

  return (
    <Stack sx={{ gap: "16px" }}>
      {data?.auditPrunedThrough && (
        <Typography sx={{ fontSize: 13, color: theme.palette.text.secondary }}>
          {fill(t("Audit records before {date} were removed by the retention policy."), {
            date: formatDate(new Date(data.auditPrunedThrough.cutoff)),
          })}
        </Typography>
      )}
      {data?.lockedCopy && <LockedCopyNote />}
      <TableContainer sx={singleTheme.tableStyles.primary.frame}>
        <Table>
          <TableHead>
            <TableRow sx={singleTheme.tableStyles.primary.header.row}>
              <TableCell sx={headerCellStyle}>{t("Records")}</TableCell>
              <TableCell sx={headerCellStyle}>{t("Kept for")}</TableCell>
              <TableCell sx={headerCellStyle}>{t("Automatic deletion")}</TableCell>
              <TableCell sx={headerCellStyle}>{t("Last cleanup")}</TableCell>
              <TableCell sx={headerCellStyle} />
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => {
              const { title, description } = ROW_TITLES[row.key];
              return (
                <TableRow key={row.key} sx={rowStyle} data-testid={`retention-row-${row.key}`}>
                  <TableCell sx={cellStyle}>
                    <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{t(title)}</Typography>
                    {description && (
                      <Typography sx={{ fontSize: 12, color: theme.palette.text.secondary }}>
                        {t(description)}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell sx={cellStyle}>
                    {row.unavailable
                      ? "—"
                      : row.usesDeploymentDefault
                        ? fill(t("{period} (deployment default)"), {
                            period: periodLabel(t, row.period),
                          })
                        : periodLabel(t, row.period)}
                  </TableCell>
                  <TableCell sx={cellStyle}>
                    {row.unavailable ? "—" : automaticDeletionLabel(t, row.automaticDeletion)}
                  </TableCell>
                  <TableCell sx={cellStyle}>
                    {lastCleanupLabel(t, row, (date) => formatDate(date))}
                  </TableCell>
                  <TableCell sx={cellStyle}>{renderAction(row)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      {editing && <EditRetentionModal row={editing} rows={rows} onClose={() => setEditing(null)} />}
    </Stack>
  );
}
