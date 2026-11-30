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
  TableFooter,
} from "@mui/material";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EmptyState } from "../../components/EmptyState";
import { TableEmptyStateLayout } from "../../components/Table/TableEmptyStateLayout";
import CustomizableSkeleton from "../../components/Skeletons";
import singleTheme from "../../themes/v1SingleTheme";
import IconButton from "../../components/IconButton";
import TablePaginationActions from "../../components/TablePagination";
import { ChevronsUpDown, ChevronUp, ChevronDown, ShieldAlert } from "lucide-react";

const SelectorVertical = (props: React.SVGAttributes<SVGSVGElement>) => (
  <ChevronsUpDown size={16} {...props} />
);
import Chip from "../../components/Chip";
import useFormattedDate from "../../../application/hooks/useFormattedDate";
import { IModelRisk } from "../../../domain/interfaces/i.modelRisk";
import { User } from "../../../domain/types/User";
import { ModelRisksTableProps } from "../../../domain/interfaces/i.modelInventory";
import { palette } from "../../themes/palette";
import { useCustomFieldDefinitions } from "../../../application/hooks/useCustomFields";
import { formatCustomFieldValue } from "../../components/CustomFieldsSection/formatCustomFieldValue";
import { pageOfLabel } from "../../components/Table/pageOfLabel";
import { useCanCheck } from "../../../application/hooks/useCan";
import { useTranslation } from "../../../application/hooks/useTranslation";

// LocalStorage key for sorting
const MODEL_RISKS_SORTING_KEY = "verifywise_model_risks_sorting";

// Types for sorting
type SortDirection = "asc" | "desc" | null;
type SortConfig = {
  key: string;
  direction: SortDirection;
};

const titleOfTableColumns = [
  { id: "risk_name", label: "risk name", sortable: true },
  { id: "model_name", label: "model name", sortable: true },
  { id: "risk_level", label: "risk level", sortable: true },
  { id: "status", label: "status", sortable: true },
  { id: "owner", label: "owner", sortable: true },
  { id: "target_date", label: "next review date", sortable: true },
  { id: "actions", label: " ", sortable: false },
];

const ModelRisksTable: React.FC<ModelRisksTableProps> = ({
  data,
  isLoading,
  onEdit,
  onDelete,
  users = [],
  models = [],
  visibleColumns,
}) => {
  const formatUserDate = useFormattedDate();
  const { t } = useTranslation();
  const can = useCanCheck();
  const canDeleteRisks = can("model.edit");
  const theme = useTheme();
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(5);
  const cellStyle = singleTheme.tableStyles.primary.body.cell;

  const { data: customFieldDefs = [] } = useCustomFieldDefinitions("model_risk");

  // Filter columns based on visibleColumns prop, then splice in custom field
  // columns just before Actions so they render at the right edge of the table.
  const visibleTableColumns = useMemo(() => {
    const builtIns =
      !visibleColumns || visibleColumns.size === 0
        ? titleOfTableColumns
        : titleOfTableColumns.filter((col) => visibleColumns.has(col.id));
    if (customFieldDefs.length === 0) return builtIns;
    const customCols = customFieldDefs.map((d) => ({
      id: `cf_${d.id}`,
      label: d.label,
      sortable: false,
    }));
    const actionsIdx = builtIns.findIndex((c) => c.id === "actions");
    if (actionsIdx === -1) return [...builtIns, ...customCols];
    return [...builtIns.slice(0, actionsIdx), ...customCols, ...builtIns.slice(actionsIdx)];
  }, [visibleColumns, customFieldDefs]);

  // Helper to check if a column is visible
  const isColVisible = useCallback(
    (columnId: string) => {
      if (!visibleColumns || visibleColumns.size === 0) return true;
      return visibleColumns.has(columnId);
    },
    [visibleColumns],
  );

  // Initialize sorting state from localStorage or default to no sorting
  const [sortConfig, setSortConfig] = useState<SortConfig>(() => {
    const saved = localStorage.getItem(MODEL_RISKS_SORTING_KEY);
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
    localStorage.setItem(MODEL_RISKS_SORTING_KEY, JSON.stringify(sortConfig));
  }, [sortConfig]);

  const getCellStyle = useCallback(
    (row: IModelRisk) => ({
      ...cellStyle,
      ...(row.is_deleted && {
        textDecoration: "line-through",
      }),
    }),
    [cellStyle],
  );

  const formattedUsers = useMemo(() => {
    return users.map((user: User) => ({
      _id: user.id,
      name: `${user.name} ${user.surname}`,
    }));
  }, [users]);

  const handleChangePage = useCallback((_: unknown, newPage: number) => {
    setPage(newPage);
  }, []);

  const handleChangeRowsPerPage = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  }, []);

  const dataLength = data?.length ?? 0;

  const getRange = useMemo(() => {
    const start = page * rowsPerPage + 1;
    const end = Math.min(page * rowsPerPage + rowsPerPage, dataLength);
    return `${start} - ${end}`;
  }, [page, rowsPerPage, dataLength]);

  const formatDate = useCallback(
    (dateString: string) => {
      try {
        return formatUserDate(dateString);
      } catch {
        return dateString;
      }
    },
    [formatUserDate],
  );

  const getOwnerName = useCallback(
    (ownerId: string | number) => {
      const owner = formattedUsers.find((user) => user._id == ownerId);
      return owner?.name || "Unknown";
    },
    [formattedUsers],
  );

  const getModelName = useCallback(
    (modelId: number | null | undefined) => {
      // A risk whose model was deleted with "Keep risks" has no model. The
      // export uses the same labels.
      if (!modelId) return t("No model");
      const model = models.find((m) => m.id == modelId);
      return model?.model || t("Unknown");
    },
    [models, t],
  );

  // Sorting handler
  const handleSort = useCallback((columnId: string) => {
    setSortConfig((prevConfig) => {
      if (prevConfig.key === columnId) {
        if (prevConfig.direction === "asc") {
          return { key: columnId, direction: "desc" };
        } else if (prevConfig.direction === "desc") {
          return { key: "", direction: null };
        }
      }
      return { key: columnId, direction: "asc" };
    });
  }, []);

  // Risk level order for sorting
  const getRiskLevelOrder = useCallback((level: string) => {
    switch (level?.toLowerCase()) {
      case "critical":
        return 4;
      case "high":
        return 3;
      case "medium":
        return 2;
      case "low":
        return 1;
      default:
        return 0;
    }
  }, []);

  // Status order for sorting
  const getStatusOrder = useCallback((status: string) => {
    switch (status) {
      case "Open":
        return 1;
      case "In Progress":
        return 2;
      case "Resolved":
        return 3;
      case "Accepted":
        return 4;
      default:
        return 5;
    }
  }, []);

  // Sort the data based on current sort configuration
  const sortedData = useMemo(() => {
    if (!data || !sortConfig.key || !sortConfig.direction) {
      return data || [];
    }

    const sortableData = [...data];

    return sortableData.sort((a, b) => {
      let aValue: string | number;
      let bValue: string | number;

      switch (sortConfig.key) {
        case "risk_name":
          aValue = (a.risk_name || "").toLowerCase();
          bValue = (b.risk_name || "").toLowerCase();
          break;
        case "model_name":
          aValue = getModelName(a.model_id).toLowerCase();
          bValue = getModelName(b.model_id).toLowerCase();
          break;
        case "risk_category":
          aValue = (a.risk_category || "").toLowerCase();
          bValue = (b.risk_category || "").toLowerCase();
          break;
        case "risk_level":
          aValue = getRiskLevelOrder(a.risk_level);
          bValue = getRiskLevelOrder(b.risk_level);
          break;
        case "status":
          aValue = getStatusOrder(a.status);
          bValue = getStatusOrder(b.status);
          break;
        case "owner":
          aValue = getOwnerName(a.owner).toLowerCase();
          bValue = getOwnerName(b.owner).toLowerCase();
          break;
        case "target_date":
          // The date is optional: an undated risk goes last in both directions.
          if (!a.target_date || !b.target_date) {
            if (!a.target_date && !b.target_date) return 0;
            return a.target_date ? -1 : 1;
          }
          aValue = new Date(a.target_date).getTime();
          bValue = new Date(b.target_date).getTime();
          break;
        default:
          return 0;
      }

      if (typeof aValue === "string" && typeof bValue === "string") {
        const comparison = aValue.localeCompare(bValue);
        return sortConfig.direction === "asc" ? comparison : -comparison;
      }

      if (aValue < bValue) return sortConfig.direction === "asc" ? -1 : 1;
      if (aValue > bValue) return sortConfig.direction === "asc" ? 1 : -1;
      return 0;
    });
  }, [data, sortConfig, getModelName, getRiskLevelOrder, getStatusOrder, getOwnerName]);

  const tableHeader = useMemo(
    () => (
      <TableHead
        sx={{
          backgroundColor: singleTheme.tableStyles.primary.header.backgroundColors,
        }}
      >
        <TableRow sx={singleTheme.tableStyles.primary.header.row}>
          {visibleTableColumns.map((column) => (
            <TableCell
              key={column.id}
              sx={{
                ...singleTheme.tableStyles.primary.header.cell,
                ...(column.sortable && {
                  "cursor": "pointer",
                  "userSelect": "none",
                  "&:hover": {
                    backgroundColor: "rgba(0, 0, 0, 0.04)",
                  },
                }),
              }}
              onClick={() => column.sortable && handleSort(column.id)}
            >
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                {column.label}
                {column.sortable && (
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      color:
                        sortConfig.key === column.id
                          ? theme.palette.text.primary
                          : theme.palette.text.disabled,
                    }}
                  >
                    {sortConfig.key === column.id ? (
                      sortConfig.direction === "asc" ? (
                        <ChevronUp size={16} />
                      ) : (
                        <ChevronDown size={16} />
                      )
                    ) : (
                      <ChevronsUpDown size={16} />
                    )}
                  </Box>
                )}
              </Box>
            </TableCell>
          ))}
        </TableRow>
      </TableHead>
    ),
    [sortConfig, handleSort, theme, visibleTableColumns],
  );

  const tableBody = useMemo(
    () => (
      <TableBody>
        {sortedData &&
          sortedData
            .slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage)
            .map((row: IModelRisk) => (
              <TableRow
                key={row.id}
                sx={{
                  ...singleTheme.tableStyles.primary.body.row,
                  ...(row.is_deleted && {
                    opacity: 0.7,
                    backgroundColor: palette.background.accent,
                    cursor: "default",
                  }),
                }}
                // A deleted (archived) risk cannot be edited: the server
                // refuses the update, so its row opens nothing.
                onClick={row.is_deleted ? undefined : () => onEdit(row.id!)}
              >
                {isColVisible("risk_name") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        sortConfig.key === "risk_name" ? palette.background.hover : "inherit",
                    }}
                  >
                    <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{row.risk_name}</Typography>
                  </TableCell>
                )}
                {isColVisible("model_name") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        sortConfig.key === "model_name" ? palette.background.hover : "inherit",
                    }}
                  >
                    {getModelName(row.model_id)}
                  </TableCell>
                )}
                {isColVisible("risk_level") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        sortConfig.key === "risk_level" ? palette.background.hover : "inherit",
                    }}
                  >
                    <Chip label={row.risk_level} />
                  </TableCell>
                )}
                {isColVisible("status") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        sortConfig.key === "status" ? palette.background.hover : "inherit",
                    }}
                  >
                    <Box
                      sx={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 1,
                      }}
                    >
                      <Box
                        sx={{
                          width: 8,
                          height: 8,
                          borderRadius: "50%",
                          backgroundColor:
                            row.status === "Open"
                              ? palette.status.error.text
                              : row.status === "In Progress"
                                ? palette.risk.medium.text
                                : row.status === "Resolved"
                                  ? palette.status.success.text
                                  : palette.status.default.text,
                        }}
                      />
                      <Typography sx={{ fontSize: 13 }}>{row.status}</Typography>
                    </Box>
                  </TableCell>
                )}
                {isColVisible("owner") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        sortConfig.key === "owner" ? palette.background.hover : "inherit",
                    }}
                  >
                    {getOwnerName(row.owner)}
                  </TableCell>
                )}
                {isColVisible("target_date") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        sortConfig.key === "target_date" ? palette.background.hover : "inherit",
                    }}
                  >
                    {formatDate(row.target_date)}
                  </TableCell>
                )}
                {customFieldDefs.map((def) => {
                  const match = (row as any).custom_fields?.find(
                    (cf: { definition_id: number; value: unknown }) => cf.definition_id === def.id,
                  );
                  return (
                    <TableCell key={`cf_${def.id}`} sx={getCellStyle(row)}>
                      {formatCustomFieldValue(def, match?.value, users, formatUserDate)}
                    </TableCell>
                  );
                })}
                <TableCell
                  sx={{
                    ...singleTheme.tableStyles.primary.body.cell,
                    minWidth: "50px",
                  }}
                >
                  {!row.is_deleted && (
                    <IconButton
                      id={row.id!}
                      onDelete={() => onDelete(row.id!)}
                      onEdit={() => onEdit(row.id!)}
                      onMouseEvent={() => {}}
                      warningTitle="Delete this model risk?"
                      warningMessage="This action is non-recoverable."
                      type="model risk"
                      canDelete={canDeleteRisks}
                    />
                  )}
                </TableCell>
              </TableRow>
            ))}
      </TableBody>
    ),
    [
      sortedData,
      sortConfig,
      page,
      rowsPerPage,
      getCellStyle,
      getModelName,
      getOwnerName,
      onEdit,
      onDelete,
      canDeleteRisks,
      theme,
      isColVisible,
      visibleTableColumns,
      customFieldDefs,
      users,
      formatDate,
      formatUserDate,
    ],
  );

  if (isLoading) {
    return (
      <Stack spacing={2}>
        <CustomizableSkeleton variant="rectangular" width="100%" height={400} />
      </Stack>
    );
  }

  if (!data || data.length === 0) {
    return (
      <TableEmptyStateLayout header={tableHeader}>
        <EmptyState
          icon={ShieldAlert}
          message="There are currently no model risks in this table."
        />
      </TableEmptyStateLayout>
    );
  }

  return (
    <TableContainer>
      <Table sx={{ ...singleTheme.tableStyles.primary.frame }}>
        {tableHeader}
        {tableBody}
        <TableFooter>
          <TableRow
            sx={{
              "& .MuiTableCell-root.MuiTableCell-footer": {
                paddingX: theme.spacing(8),
                paddingY: theme.spacing(4),
              },
            }}
          >
            <TableCell
              sx={{
                paddingX: theme.spacing(2),
                fontSize: 12,
                opacity: 0.7,
              }}
            >
              Showing {getRange} of {dataLength} model risk(s)
            </TableCell>
            <TablePagination
              count={dataLength}
              page={page}
              onPageChange={handleChangePage}
              rowsPerPage={rowsPerPage}
              rowsPerPageOptions={[5, 10, 15, 25]}
              onRowsPerPageChange={handleChangeRowsPerPage}
              ActionsComponent={(props) => <TablePaginationActions {...props} />}
              labelRowsPerPage="Rows per page"
              labelDisplayedRows={({ page, count }) =>
                pageOfLabel(page + 1, Math.max(0, Math.ceil(count / rowsPerPage)))
              }
              slotProps={{
                select: {
                  MenuProps: {
                    keepMounted: true,
                    slotProps: {
                      paper: {
                        className: "pagination-dropdown",
                        sx: {
                          mt: 0,
                          mb: theme.spacing(2),
                        },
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
                "mt": theme.spacing(6),
                "color": theme.palette.text.secondary,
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
        </TableFooter>
      </Table>
    </TableContainer>
  );
};

export default ModelRisksTable;
