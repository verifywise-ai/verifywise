import { useCallback, useEffect, useMemo } from "react";
import {
  Box,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableRow,
  IconButton,
  Stack,
  Tooltip,
} from "@mui/material";
import { Bot, Eye, SquarePen, Trash2, ScanSearch, ShieldCheck, ClipboardCheck } from "lucide-react";
import Chip from "../../components/Chip";
import { IAIApp } from "../../../domain/interfaces/i.aiApp";
import singleTheme from "../../themes/v1SingleTheme";
import { palette } from "../../themes/palette";
import StandardTableHead from "../../components/Table/StandardTableHead";
import StandardTablePagination from "../../components/Table/StandardTablePagination";
import { useStandardTable } from "../../../application/hooks/useStandardTable";
import type { StandardColumn } from "../../../domain/types/standardTable";
import { statusToChipProps, formatDiscoveredSource } from "./utils";
import StaleMarker from "../../components/LifecycleTabs/StaleMarker";
import { TableEmptyStateLayout } from "../../components/Table/TableEmptyStateLayout";
import { EmptyState } from "../../components/EmptyState";
import EmptyStateTip from "../../components/EmptyState/EmptyStateTip";
import Checkbox from "../../components/Inputs/Checkbox";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import { useCustomFieldDefinitions } from "../../../application/hooks/useCustomFields";
import { formatCustomFieldValue } from "../../components/CustomFieldsSection/formatCustomFieldValue";
import useFormattedDate from "../../../application/hooks/useFormattedDate";
import useUsers from "../../../application/hooks/useUsers";

interface AIAppsTableProps {
  apps: IAIApp[];
  onEditApp: (app: IAIApp) => void;
  onViewApp: (app: IAIApp) => void;
  onDeleteApp: (app: IAIApp) => void;
  emptyMessage?: string;
  showEmptyTips?: boolean;
  /** Live apps nobody confirmed within the "still live?" interval (#5193). */
  staleIds?: Set<number>;
  /**
   * The server pages and sorts (#5193): `apps` is one page of `total`, and
   * page, page size and sort changes are reported instead of applied here.
   */
  serverPaging?: AIAppsServerPaging;
  /** Renders row checkboxes. Leave out for users who cannot run bulk actions. */
  selection?: AIAppsTableSelection;
}

export interface AIAppsTableSelection {
  isSelected: (id: number) => boolean;
  onToggle: (id: number) => void;
  onToggleAll: () => void;
  allSelected: boolean;
  someSelected: boolean;
}

export interface AIAppsServerPaging {
  total: number;
  page: number;
  rowsPerPage: number;
  onPageChange: (page: number) => void;
  onRowsPerPageChange: (rowsPerPage: number) => void;
  onSortChange: (key: string, direction: "asc" | "desc" | null) => void;
}

/** Columns the server can sort by (GET /api/v1/ai-apps sortBy). */
const SERVER_SORTABLE = new Set(["name", "status", "risk_score"]);

const TABLE_COLUMNS: StandardColumn[] = [
  { id: "name", label: "AI app", sortable: true },
  { id: "status", label: "Status", sortable: true },
  { id: "vendor", label: "Vendor", sortable: false },
  { id: "risk_score", label: "Risk score", sortable: true },
  { id: "source", label: "Source", sortable: true },
  { id: "actions", label: "Actions", sortable: false, align: "right" },
];

export default function AIAppsTable({
  apps,
  onEditApp,
  onViewApp,
  onDeleteApp,
  emptyMessage = "This is your inventory of the AI apps your teams use. Record who owns each one and how it was found, then manage it from here. Add your first AI app to get started.",
  showEmptyTips = false,
  staleIds,
  serverPaging,
  selection,
}: AIAppsTableProps) {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const { users } = useUsers();
  const { data: customFieldDefs = [] } = useCustomFieldDefinitions("ai_app");
  const sortComparator = useCallback((a: IAIApp, b: IAIApp, key: string): number => {
    switch (key) {
      case "name":
        return (a.name || "").localeCompare(b.name || "");
      case "status":
        return (a.status || "").localeCompare(b.status || "");
      case "risk_score":
        return (a.risk_score ?? 0) - (b.risk_score ?? 0);
      case "source":
        return (a.discovered_source || "").localeCompare(b.discovered_source || "");
      default:
        return 0;
    }
  }, []);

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
  } = useStandardTable<IAIApp>({
    rows: apps,
    storageKey: "aiApps",
    defaultSortColumn: "",
    defaultSortDirection: null,
    sortComparator,
  });

  // Server-paged: the server sorts, so report sort changes to the page.
  const onServerSortChange = serverPaging?.onSortChange;
  useEffect(() => {
    onServerSortChange?.(sortConfig.key, sortConfig.direction);
  }, [onServerSortChange, sortConfig.key, sortConfig.direction]);

  const isServerPaged = !!serverPaging;
  const columns = useMemo(() => {
    const baseColumns = isServerPaged
      ? TABLE_COLUMNS.map((c) => ({ ...c, sortable: c.sortable && SERVER_SORTABLE.has(c.id) }))
      : TABLE_COLUMNS;
    // Custom field columns sit before the actions column.
    const customCols: StandardColumn[] = customFieldDefs.map((d) => ({
      id: `cf_${d.id}`,
      label: d.label,
      sortable: false,
    }));
    const actionsIdx = baseColumns.findIndex((c) => c.id === "actions");
    if (actionsIdx === -1) return [...baseColumns, ...customCols];
    return [...baseColumns.slice(0, actionsIdx), ...customCols, ...baseColumns.slice(actionsIdx)];
  }, [isServerPaged, customFieldDefs]);
  const visibleRows = serverPaging
    ? sortedRows
    : sortedRows.slice(validPage * rowsPerPage, validPage * rowsPerPage + rowsPerPage);
  const pagination = serverPaging
    ? {
        totalCount: serverPaging.total,
        page: serverPaging.page,
        rowsPerPage: serverPaging.rowsPerPage,
        onPageChange: (_: unknown, next: number) => serverPaging.onPageChange(next),
        onRowsPerPageChange: (event: React.ChangeEvent<HTMLInputElement>) =>
          serverPaging.onRowsPerPageChange(parseInt(event.target.value, 10)),
        getRange: `${serverPaging.page * serverPaging.rowsPerPage + 1} - ${Math.min(
          (serverPaging.page + 1) * serverPaging.rowsPerPage,
          serverPaging.total,
        )}`,
      }
    : {
        totalCount,
        page: validPage,
        rowsPerPage,
        onPageChange: handleChangePage,
        onRowsPerPageChange: handleChangeRowsPerPage,
        getRange,
      };

  const tableHeader = (
    <StandardTableHead
      columns={columns}
      sortConfig={sortConfig}
      onSort={handleSort}
      selection={
        selection && sortedRows.length > 0
          ? {
              allSelected: selection.allSelected,
              someSelected: selection.someSelected,
              onToggleAll: selection.onToggleAll,
              ariaLabel: t("Select all AI apps on this page"),
            }
          : undefined
      }
    />
  );

  if (!sortedRows || sortedRows.length === 0) {
    return (
      <TableEmptyStateLayout header={tableHeader}>
        <EmptyState icon={Bot} message={emptyMessage}>
          {showEmptyTips && (
            <>
              <EmptyStateTip
                icon={ScanSearch}
                title="Keep one list of every AI app"
                description="Record the AI tools your teams use, including shadow AI you promote from a discovered tool, with its owner, vendor and how you found it."
              />
              <EmptyStateTip
                icon={ShieldCheck}
                title="Map models and policies"
                description="Link each app to the models it runs on and the policies that apply to it, so you have a clear record for every tool."
              />
              <EmptyStateTip
                icon={ClipboardCheck}
                title="Run approvals and risk assessments"
                description="Take an app from draft to approved, score its risk and assign the training people need before they use it."
              />
            </>
          )}
        </EmptyState>
      </TableEmptyStateLayout>
    );
  }

  return (
    <TableContainer sx={{ overflowX: "auto" }}>
      <Table sx={singleTheme.tableStyles.primary.frame}>
        {tableHeader}
        <TableBody>
          {visibleRows.map((app) => {
            const chipProps = statusToChipProps(app.status);
            return (
              <TableRow
                key={app.id}
                hover
                sx={{ ...singleTheme.tableStyles.primary.body.row, cursor: "pointer" }}
                onClick={() => onEditApp(app)}
              >
                {selection && app.id !== undefined && (
                  <TableCell
                    sx={{ width: 40, minWidth: 40, maxWidth: 40, padding: 0 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Checkbox
                        id={`ai-app-row-checkbox-${app.id}`}
                        value={String(app.id)}
                        isChecked={selection.isSelected(app.id)}
                        onChange={() => selection.onToggle(app.id as number)}
                        onClick={(e) => e.stopPropagation()}
                        ariaLabel={fill(t("Select {name}"), { name: app.name })}
                        size="small"
                        sx={{ p: 0 }}
                      />
                    </Box>
                  </TableCell>
                )}
                <TableCell sx={singleTheme.tableStyles.primary.body.cell}>
                  <Stack
                    direction="row"
                    sx={{
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    <Bot size={16} strokeWidth={1.5} color={palette.text.secondary} />
                    {app.name}
                    {app.id !== undefined && staleIds?.has(app.id) && <StaleMarker />}
                  </Stack>
                </TableCell>
                <TableCell sx={singleTheme.tableStyles.primary.body.cell}>
                  <Chip {...chipProps} size="small" uppercase={false} />
                </TableCell>
                <TableCell sx={singleTheme.tableStyles.primary.body.cell}>
                  {app.vendor_name || "—"}
                </TableCell>
                <TableCell sx={singleTheme.tableStyles.primary.body.cell}>
                  {app.risk_score ?? "—"}
                </TableCell>
                <TableCell sx={singleTheme.tableStyles.primary.body.cell}>
                  {formatDiscoveredSource(app.discovered_source)}
                </TableCell>
                {customFieldDefs.map((def) => {
                  const match = app.custom_fields?.find((cf) => cf.definition_id === def.id);
                  return (
                    <TableCell key={`cf_${def.id}`} sx={singleTheme.tableStyles.primary.body.cell}>
                      {formatCustomFieldValue(def, match?.value, users, formatDate)}
                    </TableCell>
                  );
                })}
                <TableCell sx={singleTheme.tableStyles.primary.body.cell} align="right">
                  <Stack
                    direction="row"
                    onClick={(e) => e.stopPropagation()}
                    sx={{
                      justifyContent: "flex-end",
                      gap: "4px",
                    }}
                  >
                    <Tooltip title="Edit">
                      <IconButton
                        size="small"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditApp(app);
                        }}
                        aria-label={`Edit ${app.name}`}
                      >
                        <SquarePen size={14} strokeWidth={1.5} />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Details">
                      <IconButton
                        size="small"
                        onClick={(e) => {
                          e.stopPropagation();
                          onViewApp(app);
                        }}
                        aria-label={`View details for ${app.name}`}
                      >
                        <Eye size={14} strokeWidth={1.5} />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Delete">
                      <IconButton
                        size="small"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteApp(app);
                        }}
                        aria-label={`Delete ${app.name}`}
                      >
                        <Trash2 size={14} strokeWidth={1.5} />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
        {pagination.totalCount > 0 && (
          <StandardTablePagination
            totalCount={pagination.totalCount}
            page={pagination.page}
            rowsPerPage={pagination.rowsPerPage}
            onPageChange={pagination.onPageChange}
            onRowsPerPageChange={pagination.onRowsPerPageChange}
            getRange={pagination.getRange}
            entityLabel="AI app"
            entityLabelPlural="AI apps"
            colSpan={columns.length + (selection ? 1 : 0)}
          />
        )}
      </Table>
    </TableContainer>
  );
}
