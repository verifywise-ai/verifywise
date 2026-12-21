/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useState, useCallback, useMemo, useEffect } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  useTheme,
  Stack,
  Typography,
  Box,
} from "@mui/material";
import TablePaginationActions from "../../TablePagination";
import singleTheme from "../../../themes/v1SingleTheme";
import { ChevronsUpDown, ChevronUp, ChevronDown } from "lucide-react";
import Placeholder from "../../../assets/imgs/empty-state.svg";
import CustomizableSkeleton from "../../Skeletons";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { Event } from "../../../../domain/types/Event";
import { User } from "../../../../domain/types/User";
import {
  getPaginationRowCount,
  setPaginationRowCount,
} from "../../../../application/utils/paginationStorage";
import { IEventsTableProps } from "../../../types/interfaces/i.table";
import {
  status,
  risk,
  border,
  background,
  palette as vwPalette,
  radiusPx,
} from "../../../themes/palette";
import { chartTheme } from "../../../themes/chartTheme";
import StatusBadge from "../../StatusBadge";
import { pageOfLabel } from "../pageOfLabel";

const EVENTS_TABLE_SORTING_KEY = "verifywise_events_table_sorting";

type SortDirection = "asc" | "desc" | null;
type SortConfig = {
  key: string;
  direction: SortDirection;
};

const SelectorVertical = (props: any) => <ChevronsUpDown size={16} {...props} />;

const TABLE_COLUMNS = [
  { id: "id", label: "ID" },
  { id: "event_type", label: "EVENT TYPE" },
  { id: "description", label: "DESCRIPTION" },
  { id: "user_id", label: "USER (ID)" },
  { id: "timestamp", label: "TIMESTAMP" },
];

const DEFAULT_ROWS_PER_PAGE = 10;

// Read, Update and the unknown fallback have no palette token with the same
// value, so they keep their literals to stay visually unchanged.
const EVENT_TYPE_COLORS: Record<Event["event_type"], { bg: string; text: string }> = {
  Create: { bg: status.success.bg, text: status.success.text },
  Read: { bg: vwPalette.status.info.bg, text: vwPalette.status.info.text },
  Update: { bg: status.warning.bg, text: chartTheme.pendingLabelText },
  Delete: { bg: status.error.bg, text: status.error.text },
  Error: { bg: risk.high.bg, text: risk.high.text },
};

const UNKNOWN_EVENT_TYPE_COLORS = { bg: vwPalette.border.light, text: vwPalette.text.secondary };

const EventTypeBadge: React.FC<{ eventType: Event["event_type"] }> = ({ eventType }) => {
  const colors = EVENT_TYPE_COLORS[eventType] ?? UNKNOWN_EVENT_TYPE_COLORS;
  return <StatusBadge label={eventType} backgroundColor={colors.bg} textColor={colors.text} />;
};

const EventsTable: React.FC<IEventsTableProps> = ({
  data,
  users = [],
  isLoading,
  paginated = true,
  serverPagination,
}) => {
  const formatDate = useFormattedDate();
  const theme = useTheme();
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(() =>
    getPaginationRowCount("eventTracker", DEFAULT_ROWS_PER_PAGE),
  );

  // Initialize sorting state from localStorage or default to no sorting
  const [sortConfig, setSortConfig] = useState<SortConfig>(() => {
    const saved = localStorage.getItem(EVENTS_TABLE_SORTING_KEY);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return { key: "", direction: null };
      }
    }
    return { key: "", direction: null };
  });

  // Save sorting state to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem(EVENTS_TABLE_SORTING_KEY, JSON.stringify(sortConfig));
  }, [sortConfig]);

  // Format users data like other tables do
  const formattedUsers = useMemo(() => {
    return users?.map((user: User) => ({
      _id: user.id,
      name: `${user.name} ${user.surname}`,
    }));
  }, [users]);

  const activePage = serverPagination ? serverPagination.page : page;
  const activeRowsPerPage = serverPagination ? serverPagination.rowsPerPage : rowsPerPage;

  const handleChangePage = useCallback(
    (_: unknown, newPage: number) => {
      if (serverPagination) {
        serverPagination.onPageChange(newPage);
      } else {
        setPage(newPage);
      }
    },
    [serverPagination],
  );

  const handleChangeRowsPerPage = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const newRowsPerPage = parseInt(event.target.value, 10);
      if (serverPagination) {
        serverPagination.onRowsPerPageChange(event);
      } else {
        setRowsPerPage(newRowsPerPage);
        setPaginationRowCount("eventTracker", newRowsPerPage);
        setPage(0);
      }
    },
    [serverPagination],
  );

  // Sorting handlers
  const handleSort = useCallback((columnId: string) => {
    setSortConfig((prevConfig) => {
      if (prevConfig.key === columnId) {
        // Toggle direction if same column, or clear if already descending
        if (prevConfig.direction === "asc") {
          return { key: columnId, direction: "desc" };
        } else if (prevConfig.direction === "desc") {
          return { key: "", direction: null };
        }
      }
      // New column or first sort
      return { key: columnId, direction: "asc" };
    });
  }, []);

  // Sort the events data based on current sort configuration
  const sortedData = useMemo(() => {
    if (!data || !sortConfig.key || !sortConfig.direction) {
      return data || [];
    }

    const sortableData = [...data];

    return sortableData.sort((a: Event, b: Event) => {
      let aValue: string | number;
      let bValue: string | number;

      // Use exact column name matching - case insensitive
      const sortKey = sortConfig.key.trim().toLowerCase();

      // Handle different column types for events
      if (sortKey.includes("id")) {
        aValue = a.id?.toString() || "";
        bValue = b.id?.toString() || "";
      } else if (sortKey.includes("event") || sortKey.includes("type")) {
        aValue = a.event_type?.toLowerCase() || "";
        bValue = b.event_type?.toLowerCase() || "";
      } else if (sortKey.includes("description")) {
        aValue = a.description?.toLowerCase() || "";
        bValue = b.description?.toLowerCase() || "";
      } else if (sortKey.includes("user")) {
        // Get user name for sorting, fallback to user_id
        const aUserName =
          formattedUsers?.find((user: any) => user._id === a.user_id)?.name?.toLowerCase() || "";
        const bUserName =
          formattedUsers?.find((user: any) => user._id === b.user_id)?.name?.toLowerCase() || "";
        aValue = aUserName || a.user_id?.toString() || "";
        bValue = bUserName || b.user_id?.toString() || "";
      } else if (sortKey.includes("timestamp") || sortKey.includes("time")) {
        aValue = a.timestamp ? new Date(a.timestamp).getTime() : 0;
        bValue = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      } else {
        // Try to handle unknown columns by checking if they're properties of the event
        if (sortKey && sortKey in a && sortKey in b) {
          const aVal = (a as any)[sortKey];
          const bVal = (b as any)[sortKey];
          aValue = String(aVal).toLowerCase();
          bValue = String(bVal).toLowerCase();
          const comparison = aValue.localeCompare(bValue);
          return sortConfig.direction === "asc" ? comparison : -comparison;
        }
        return 0;
      }

      // Handle string comparisons
      if (typeof aValue === "string" && typeof bValue === "string") {
        const comparison = aValue.localeCompare(bValue);
        return sortConfig.direction === "asc" ? comparison : -comparison;
      }

      // Handle number comparisons (for dates and IDs)
      if (aValue < bValue) return sortConfig.direction === "asc" ? -1 : 1;
      if (aValue > bValue) return sortConfig.direction === "asc" ? 1 : -1;
      return 0;
    });
  }, [data, sortConfig, formattedUsers]);

  const tableHeader = useMemo(
    () => (
      <TableHead
        sx={{
          backgroundColor: singleTheme.tableStyles.primary.header.backgroundColors,
        }}
      >
        <TableRow sx={singleTheme.tableStyles.primary.header.row}>
          {TABLE_COLUMNS.map((column) => (
            <TableCell
              key={column.id}
              sx={{
                ...singleTheme.tableStyles.primary.header.cell,
                "width":
                  column.id === "description"
                    ? "auto"
                    : column.id === "id"
                      ? "80px"
                      : "fit-content",
                "whiteSpace": column.id === "description" ? "normal" : "nowrap",
                "cursor": "pointer",
                "userSelect": "none",
                "&:hover": {
                  backgroundColor: "rgba(0, 0, 0, 0.04)",
                },
              }}
              onClick={() => handleSort(column.label)}
            >
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: theme.spacing(2),
                }}
              >
                <div
                  style={{
                    fontWeight: 400,
                    color: sortConfig.key === column.label ? "primary.main" : "inherit",
                  }}
                >
                  {column.label}
                </div>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    color: sortConfig.key === column.label ? "primary.main" : "text.disabled",
                  }}
                >
                  {sortConfig.key === column.label && sortConfig.direction === "asc" && (
                    <ChevronUp size={16} />
                  )}
                  {sortConfig.key === column.label && sortConfig.direction === "desc" && (
                    <ChevronDown size={16} />
                  )}
                  {sortConfig.key !== column.label && <ChevronsUpDown size={16} />}
                </Box>
              </Box>
            </TableCell>
          ))}
        </TableRow>
      </TableHead>
    ),
    [sortConfig, handleSort, theme],
  );

  const tableBody = useMemo(
    () => (
      <TableBody>
        {sortedData?.length > 0 ? (
          (serverPagination
            ? sortedData
            : sortedData.slice(
                activePage * activeRowsPerPage,
                activePage * activeRowsPerPage + activeRowsPerPage,
              )
          ).map((event) => (
            <TableRow
              key={event.id}
              sx={{
                ...singleTheme.tableStyles.primary.body.row,
                "&:hover": { backgroundColor: "background.surface", cursor: "pointer" },
              }}
            >
              <TableCell
                sx={{
                  ...singleTheme.tableStyles.primary.body.cell,
                  width: "80px",
                  whiteSpace: "nowrap",
                  backgroundColor:
                    sortConfig.key && sortConfig.key.toLowerCase().includes("id")
                      ? background.surface
                      : background.alt,
                }}
              >
                {event.id}
              </TableCell>
              <TableCell
                sx={{
                  ...singleTheme.tableStyles.primary.body.cell,
                  width: "fit-content",
                  whiteSpace: "nowrap",
                  backgroundColor:
                    sortConfig.key &&
                    (sortConfig.key.toLowerCase().includes("event") ||
                      sortConfig.key.toLowerCase().includes("type"))
                      ? "background.surface"
                      : "inherit",
                }}
              >
                <EventTypeBadge eventType={event.event_type} />
              </TableCell>
              <TableCell
                sx={{
                  ...singleTheme.tableStyles.primary.body.cell,
                  width: "auto",
                  whiteSpace: "normal",
                  backgroundColor:
                    sortConfig.key && sortConfig.key.toLowerCase().includes("description")
                      ? "background.surface"
                      : "inherit",
                }}
              >
                {event.description}
              </TableCell>
              <TableCell
                sx={{
                  ...singleTheme.tableStyles.primary.body.cell,
                  width: "fit-content",
                  whiteSpace: "nowrap",
                  backgroundColor:
                    sortConfig.key && sortConfig.key.toLowerCase().includes("user")
                      ? "background.surface"
                      : "inherit",
                }}
              >
                {(() => {
                  const userName = formattedUsers?.find(
                    (user: any) => user._id === event.user_id,
                  )?.name;
                  return userName ? `${userName} (${event.user_id})` : event.user_id;
                })()}
              </TableCell>
              <TableCell
                sx={{
                  ...singleTheme.tableStyles.primary.body.cell,
                  width: "fit-content",
                  whiteSpace: "nowrap",
                  backgroundColor:
                    sortConfig.key &&
                    (sortConfig.key.toLowerCase().includes("timestamp") ||
                      sortConfig.key.toLowerCase().includes("time"))
                      ? "background.surface"
                      : "inherit",
                }}
              >
                {event.timestamp
                  ? formatDate(event.timestamp, { includeTime: true, includeSeconds: true })
                  : "N/A"}
              </TableCell>
            </TableRow>
          ))
        ) : (
          <TableRow>
            <TableCell colSpan={TABLE_COLUMNS.length} align="center" sx={{ py: 4 }}>
              No event data available.
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    ),
    [sortedData, activePage, activeRowsPerPage, serverPagination, formattedUsers, formatDate],
  );

  if (isLoading) {
    return (
      <Stack spacing={2}>
        <CustomizableSkeleton variant="rectangular" width="100%" height={400} />
      </Stack>
    );
  }

  if (!sortedData || sortedData.length === 0) {
    return (
      <Stack
        alignItems="center"
        justifyContent="center"
        sx={{
          border: `1px solid ${border.light}`,
          borderRadius: radiusPx.sm,
          padding: theme.spacing(15, 5),
          paddingBottom: theme.spacing(20),
          gap: theme.spacing(10),
          minHeight: 200,
        }}
      >
        <img src={Placeholder} alt="Placeholder" />
        <Typography sx={{ fontSize: "13px", color: "text.tertiary" }}>
          There is currently no data in this table.
        </Typography>
      </Stack>
    );
  }

  return (
    <Stack spacing={0}>
      <TableContainer sx={{ overflowX: "auto" }}>
        <Table sx={singleTheme.tableStyles.primary.frame}>
          {tableHeader}
          {tableBody}
        </Table>
      </TableContainer>

      {paginated && (
        <Table>
          <TableBody>
            <TableRow>
              <TablePagination
                count={serverPagination ? serverPagination.totalCount : (sortedData?.length ?? 0)}
                page={activePage}
                onPageChange={handleChangePage}
                rowsPerPage={activeRowsPerPage}
                rowsPerPageOptions={[5, 10, 15, 25, 50]}
                onRowsPerPageChange={handleChangeRowsPerPage}
                ActionsComponent={(props) => <TablePaginationActions {...props} />}
                labelRowsPerPage="Rows per page"
                labelDisplayedRows={({ page, count }) =>
                  pageOfLabel(page + 1, Math.max(0, Math.ceil(count / activeRowsPerPage)))
                }
                slotProps={{
                  select: {
                    MenuProps: {
                      keepMounted: true,
                      PaperProps: {
                        className: "pagination-dropdown",
                        sx: {
                          mt: 0,
                          mb: theme.spacing(2),
                        },
                      },
                      transformOrigin: {
                        vertical: "bottom",
                        horizontal: "left",
                      },
                      anchorOrigin: {
                        vertical: "top",
                        horizontal: "left",
                      },
                      sx: { mt: theme.spacing(-2) },
                    },
                    inputProps: { id: "pagination-dropdown" },
                    IconComponent: SelectorVertical,
                    sx: {
                      "ml": theme.spacing(4),
                      "mr": theme.spacing(12),
                      "minWidth": theme.spacing(20),
                      "textAlign": "left",
                      "&.Mui-focused > div": {
                        backgroundColor: theme.palette.background.main,
                      },
                    },
                  },
                }}
                sx={{
                  "backgroundColor": theme.palette.grey[50],
                  "border": `1px solid ${theme.palette.border.light}`,
                  "borderTop": "none",
                  "borderRadius": `0 0 ${theme.shape.borderRadius}px ${theme.shape.borderRadius}px`,
                  "color": theme.palette.text.secondary,
                  "height": "50px",
                  "minHeight": "50px",
                  "& .MuiTablePagination-toolbar": {
                    minHeight: "50px",
                    paddingTop: "4px",
                    paddingBottom: "4px",
                  },
                  "& .MuiSelect-icon": {
                    width: "24px",
                    height: "fit-content",
                  },
                  "& .MuiSelect-select": {
                    width: theme.spacing(10),
                    borderRadius: theme.shape.borderRadius,
                    border: `1px solid ${theme.palette.border.light}`,
                    padding: theme.spacing(4),
                  },
                }}
              />
            </TableRow>
          </TableBody>
        </Table>
      )}
    </Stack>
  );
};

export default EventsTable;
