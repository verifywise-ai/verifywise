import React, { useMemo, useCallback } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableRow,
  Stack,
  Tooltip,
} from "@mui/material";
import { AlertTriangle, Archive, FileWarning, ClipboardList, Bell, SearchX } from "lucide-react";
import { EmptyState } from "../../components/EmptyState";
import EmptyStateTip from "../../components/EmptyState/EmptyStateTip";
import CustomizableSkeleton from "../../components/Skeletons";
import Chip from "../../components/Chip";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import useFormattedDate from "../../../application/hooks/useFormattedDate";
import { singleTheme } from "../../themes";
import { AIIncidentManagementModel } from "../../../domain/models/Common/incidentManagement/incidentManagement.model";
import { IncidentTableProps } from "../../types/interfaces/i.table";
import { incidentRowHover, incidentTableRowDeletingStyle } from "./style";
import CustomIconButton from "../../components/IconButton";
import { CustomizableButton } from "../../components/button/customizable-button";
import JiraIssueChip from "../../components/JiraIssueChip";
import { useStandardTable } from "../../../application/hooks/useStandardTable";
import type { StandardColumn } from "../../../domain/types/standardTable";
import StandardTableHead from "../../components/Table/StandardTableHead";
import StandardTablePagination from "../../components/Table/StandardTablePagination";
import { TableEmptyStateLayout } from "../../components/Table/TableEmptyStateLayout";
import { palette } from "../../themes/palette";
import { toDateOnlyString } from "../../tools/isoDateToString";

dayjs.extend(utc);

const cellStyle = singleTheme.tableStyles.primary.body.cell;

const TABLE_COLUMNS: StandardColumn[] = [
  { id: "incident_id", label: "INCIDENT ID", sortable: true },
  { id: "ai_project", label: "USE CASE", sortable: true },
  { id: "model_inventory_name", label: "AFFECTED MODEL", sortable: true },
  { id: "assignee_name", label: "OWNER", sortable: true },
  { id: "type", label: "TYPE", sortable: true },
  { id: "severity", label: "SEVERITY", sortable: true },
  { id: "status", label: "STATUS", sortable: true },
  { id: "occurred_date", label: "OCCURRED DATE", sortable: true },
  { id: "approved_by", label: "APPROVED BY", sortable: true },
  { id: "actions", label: "", sortable: false },
];

const TooltipCell: React.FC<{ value?: string | null }> = ({ value }) => {
  const displayValue = value || "-";
  const shouldTruncate = displayValue.length > 30;
  const truncatedValue = shouldTruncate ? `${displayValue.substring(0, 30)}...` : displayValue;

  return shouldTruncate ? (
    <Tooltip title={displayValue} arrow>
      <span style={{ cursor: "help" }}>{truncatedValue}</span>
    </Tooltip>
  ) : (
    <span>{displayValue}</span>
  );
};

const IncidentTable: React.FC<IncidentTableProps> = ({
  data,
  isLoading,
  onEdit,
  onView,
  onArchive,
  onRestore,
  archiveView = "active",
  hasArchivedIncidents = false,
  isFiltered = false,
  onClearFilters,
  canEdit = true,
  canApprove = false,
  paginated = true,
  archivedId,
  visibleColumns,
  jiraLinks,
}) => {
  const formatDate = useFormattedDate();
  const isVisible = useCallback(
    (key: string) => {
      if (!visibleColumns) return true;
      return visibleColumns.has(key);
    },
    [visibleColumns],
  );

  const visibleTableColumns = useMemo(
    () => TABLE_COLUMNS.filter((col) => isVisible(col.id)),
    [isVisible],
  );

  const sortComparator = useCallback(
    (a: AIIncidentManagementModel, b: AIIncidentManagementModel, key: string): number => {
      let aValue: string | number;
      let bValue: string | number;

      switch (key) {
        case "incident_id":
          aValue = a.incident_id?.toString() || "";
          bValue = b.incident_id?.toString() || "";
          break;
        case "ai_project":
          aValue = a.ai_project?.toLowerCase() || "";
          bValue = b.ai_project?.toLowerCase() || "";
          break;
        case "model_inventory_name":
          aValue = a.model_inventory_name?.toLowerCase() || "";
          bValue = b.model_inventory_name?.toLowerCase() || "";
          break;
        case "assignee_name":
          aValue = a.assignee_name?.toLowerCase() || "";
          bValue = b.assignee_name?.toLowerCase() || "";
          break;
        case "type":
          aValue = a.type?.toLowerCase() || "";
          bValue = b.type?.toLowerCase() || "";
          break;
        case "severity":
          aValue = a.severity?.toLowerCase() || "";
          bValue = b.severity?.toLowerCase() || "";
          break;
        case "status":
          aValue = a.status?.toLowerCase() || "";
          bValue = b.status?.toLowerCase() || "";
          break;
        case "occurred_date":
          // "YYYY-MM-DD" strings sort as dates.
          aValue = toDateOnlyString(a.occurred_date);
          bValue = toDateOnlyString(b.occurred_date);
          break;
        case "approved_by":
          aValue = AIIncidentManagementModel.approverLabel(a).toLowerCase();
          bValue = AIIncidentManagementModel.approverLabel(b).toLowerCase();
          break;
        default:
          return 0;
      }

      if (typeof aValue === "string" && typeof bValue === "string") {
        return aValue.localeCompare(bValue);
      }
      if (aValue < bValue) return -1;
      if (aValue > bValue) return 1;
      return 0;
    },
    [],
  );

  const {
    sortConfig,
    handleSort,
    sortedRows,
    validPage,
    rowsPerPage,
    handleChangePage,
    handleChangeRowsPerPage,
    getRange,
    totalCount,
  } = useStandardTable<AIIncidentManagementModel>({
    rows: data || [],
    storageKey: "incident_table",
    defaultSortColumn: "",
    defaultSortDirection: null,
    sortComparator,
  });

  const tableBody = useMemo(
    () => (
      <TableBody>
        {sortedRows?.length > 0
          ? sortedRows
              .slice(validPage * rowsPerPage, validPage * rowsPerPage + rowsPerPage)
              .map((incident) => (
                <TableRow
                  key={incident.id}
                  sx={{
                    ...singleTheme.tableStyles.primary.body.row,
                    ...incidentRowHover,
                    ...(archivedId === incident.id?.toString() && incidentTableRowDeletingStyle),
                  }}
                  // An archived incident opens read-only; restore it to edit it.
                  onClick={() =>
                    incident.archived
                      ? onView?.(incident.id?.toString(), "view")
                      : onEdit?.(incident.id?.toString(), "edit")
                  }
                >
                  {isVisible("incident_id") && (
                    <TableCell
                      sx={{
                        ...cellStyle,
                        width: "110px",
                        maxWidth: "110px",
                        backgroundColor:
                          sortConfig.key === "incident_id"
                            ? palette.border.light
                            : palette.background.alt,
                      }}
                    >
                      {jiraLinks?.get(incident.id) || incident.archived ? (
                        <Stack
                          direction="row"
                          sx={{
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: "8px",
                          }}
                        >
                          <span>{incident.incident_id}</span>
                          {jiraLinks?.get(incident.id) && (
                            <JiraIssueChip link={jiraLinks.get(incident.id)!} />
                          )}
                          {incident.archived && <Chip label="Archived" size="small" />}
                        </Stack>
                      ) : (
                        <>{incident.incident_id} </>
                      )}
                    </TableCell>
                  )}
                  {isVisible("ai_project") && (
                    <TableCell
                      sx={{
                        ...cellStyle,
                        backgroundColor:
                          sortConfig.key === "ai_project" ? "background.surface" : "inherit",
                      }}
                    >
                      <TooltipCell value={incident.ai_project} />
                    </TableCell>
                  )}
                  {isVisible("model_inventory_name") && (
                    <TableCell
                      sx={{
                        ...cellStyle,
                        backgroundColor:
                          sortConfig.key === "model_inventory_name"
                            ? "background.surface"
                            : "inherit",
                      }}
                    >
                      <TooltipCell value={incident.model_inventory_name} />
                    </TableCell>
                  )}
                  {isVisible("assignee_name") && (
                    <TableCell
                      sx={{
                        ...cellStyle,
                        backgroundColor:
                          sortConfig.key === "assignee_name" ? "background.surface" : "inherit",
                      }}
                    >
                      <TooltipCell value={incident.assignee_name} />
                    </TableCell>
                  )}
                  {isVisible("type") && (
                    <TableCell
                      sx={{
                        ...cellStyle,
                        backgroundColor:
                          sortConfig.key === "type" ? "background.surface" : "inherit",
                      }}
                    >
                      <TooltipCell value={incident.type} />
                    </TableCell>
                  )}
                  {isVisible("severity") && (
                    <TableCell
                      sx={{
                        ...cellStyle,
                        backgroundColor:
                          sortConfig.key === "severity" ? "background.surface" : "inherit",
                      }}
                    >
                      <Chip label={incident.severity} />
                    </TableCell>
                  )}
                  {isVisible("status") && (
                    <TableCell
                      sx={{
                        ...cellStyle,
                        backgroundColor:
                          sortConfig.key === "status" ? "background.surface" : "inherit",
                      }}
                    >
                      <Chip label={incident.status} />
                    </TableCell>
                  )}
                  {isVisible("occurred_date") && (
                    <TableCell
                      sx={{
                        ...cellStyle,
                        backgroundColor:
                          sortConfig.key === "occurred_date" ? "background.surface" : "inherit",
                      }}
                    >
                      {/* The calendar day itself: never a UTC midnight shown in local time. */}
                      {toDateOnlyString(incident.occurred_date)
                        ? formatDate(toDateOnlyString(incident.occurred_date))
                        : "-"}
                    </TableCell>
                  )}
                  {isVisible("approved_by") && (
                    <TableCell
                      sx={{
                        ...cellStyle,
                        backgroundColor:
                          sortConfig.key === "approved_by" ? "background.surface" : "inherit",
                      }}
                    >
                      <TooltipCell value={AIIncidentManagementModel.approverLabel(incident)} />
                    </TableCell>
                  )}
                  {isVisible("actions") && (
                    <TableCell
                      sx={{
                        ...cellStyle,
                      }}
                    >
                      <Stack
                        direction="row"
                        sx={{
                          gap: "2px",
                        }}
                      >
                        <CustomIconButton
                          id={incident.id}
                          type="Incident"
                          canEdit={canEdit}
                          isArchived={!!incident.archived}
                          onEdit={() => onEdit?.(incident.id?.toString(), "edit")}
                          onDelete={() => onArchive?.(incident.id?.toString(), "archive")}
                          onRestore={
                            canEdit && onRestore
                              ? () => onRestore(incident.id?.toString())
                              : undefined
                          }
                          onView={() => onView?.(incident.id?.toString(), "view")}
                          onApprove={
                            canApprove ? () => onEdit?.(incident.id?.toString(), "edit") : undefined
                          }
                          onMouseEvent={() => {}}
                          warningTitle="Archive this incident?"
                          warningMessage="Archived incidents are left out of the default incident list, the dashboard, search and reports. You can restore it later from the Archived only view."
                        />
                      </Stack>
                    </TableCell>
                  )}
                </TableRow>
              ))
          : null}
      </TableBody>
    ),
    [
      sortedRows,
      validPage,
      rowsPerPage,
      archivedId,
      onEdit,
      onArchive,
      onRestore,
      onView,
      canEdit,
      canApprove,
      isVisible,
      sortConfig.key,
      visibleTableColumns.length,
      formatDate,
      jiraLinks,
    ],
  );

  if (isLoading) {
    return (
      <Stack>
        <CustomizableSkeleton variant="rectangular" width="100%" height={400} />
      </Stack>
    );
  }

  // "No archived incidents." only when there are none at all; with archived
  // incidents that the filters or search hide, the usual empty state shows.
  if (
    (!sortedRows || sortedRows.length === 0) &&
    archiveView === "archived" &&
    !hasArchivedIncidents
  ) {
    return (
      <TableEmptyStateLayout
        header={
          <StandardTableHead
            columns={visibleTableColumns}
            sortConfig={sortConfig}
            onSort={handleSort}
          />
        }
      >
        <EmptyState icon={Archive} message="No archived incidents." />
      </TableEmptyStateLayout>
    );
  }

  const emptyHeader = (
    <StandardTableHead columns={visibleTableColumns} sortConfig={sortConfig} onSort={handleSort} />
  );

  // A search, status card or filter hides every row: say so, not "none yet".
  if ((!sortedRows || sortedRows.length === 0) && isFiltered) {
    return (
      <TableEmptyStateLayout header={emptyHeader}>
        <EmptyState icon={SearchX} message="No incidents match these filters.">
          {onClearFilters && (
            <Stack
              sx={{
                alignItems: "center",
              }}
            >
              <CustomizableButton
                variant="outlined"
                text="Clear filters"
                onClick={onClearFilters}
                testId="incidents-clear-filters"
              />
            </Stack>
          )}
        </EmptyState>
      </TableEmptyStateLayout>
    );
  }

  // Every incident is archived and the view shows active ones only.
  if (
    (!sortedRows || sortedRows.length === 0) &&
    archiveView === "active" &&
    hasArchivedIncidents
  ) {
    return (
      <TableEmptyStateLayout header={emptyHeader}>
        <EmptyState
          icon={Archive}
          message="No active incidents. Archived incidents are in the Archived only view."
        />
      </TableEmptyStateLayout>
    );
  }

  if (!sortedRows || sortedRows.length === 0) {
    return (
      <TableEmptyStateLayout
        header={
          <StandardTableHead
            columns={visibleTableColumns}
            sortConfig={sortConfig}
            onSort={handleSort}
          />
        }
      >
        <EmptyState
          icon={AlertTriangle}
          message="No incidents reported yet. Track and manage AI-related incidents to maintain compliance."
        >
          <EmptyStateTip
            icon={FileWarning}
            title="What counts as an incident?"
            description="Any unintended AI behavior, data breach, biased output, system outage, or safety concern. Log them early, even if minor."
          />
          <EmptyStateTip
            icon={ClipboardList}
            title="Document root cause and response"
            description="Record what happened, why it happened, the impact, and what corrective actions were taken. This builds your incident response history."
          />
          <EmptyStateTip
            icon={Bell}
            title="Assign owners and track resolution"
            description="Assign each incident to a responsible person and track it through to resolution. A clear ownership chain speeds up response times."
          />
        </EmptyState>
      </TableEmptyStateLayout>
    );
  }

  return (
    <TableContainer sx={{ overflowX: "auto" }}>
      <Table sx={singleTheme.tableStyles.primary.frame}>
        <StandardTableHead
          columns={visibleTableColumns}
          sortConfig={sortConfig}
          onSort={handleSort}
        />
        {tableBody}
        {paginated && (
          <StandardTablePagination
            totalCount={totalCount}
            page={validPage}
            rowsPerPage={rowsPerPage}
            onPageChange={handleChangePage}
            onRowsPerPageChange={handleChangeRowsPerPage}
            getRange={getRange}
            entityLabel="incident"
            colSpan={visibleTableColumns.length}
          />
        )}
      </Table>
    </TableContainer>
  );
};

export default IncidentTable;
