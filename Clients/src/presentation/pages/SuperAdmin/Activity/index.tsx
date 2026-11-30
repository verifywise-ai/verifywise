import { useMemo, useState } from "react";
import {
  Box,
  SelectChangeEvent,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { History } from "lucide-react";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import { EmptyState } from "../../../components/EmptyState";
import Select from "../../../components/Inputs/Select";
import StandardTablePagination from "../../../components/Table/StandardTablePagination";
import singleTheme from "../../../themes/v1SingleTheme";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useSuperAdminActivity } from "../../../../application/hooks/useSuperAdminActivity";
import useTranslation from "../../../../application/hooks/useTranslation";
import {
  getPaginationRowCount,
  setPaginationRowCount,
} from "../../../../application/utils/paginationStorage";
import {
  ACTIVITY_ACTION_LABELS,
  CHANNEL_LABELS,
  actionLabel,
  activitySentence,
} from "./activitySentence";

const TABLE_KEY = "super-admin-activity";
const DEFAULT_ROWS = 25;
const ROWS_PER_PAGE_OPTIONS = [10, 25, 50, 100];
const ALL = "all";
const COLUMNS = ["Time", "Actor", "Action", "Organization"];

const SuperAdminActivity = () => {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  // Every filter or page size change goes back to the first page, and the log
  // only grows, so the page never ends up past the last one.
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(() =>
    getPaginationRowCount(TABLE_KEY, DEFAULT_ROWS),
  );
  const [action, setAction] = useState<string>(ALL);
  const [actor, setActor] = useState<string>(ALL);

  const { data, isLoading, isError } = useSuperAdminActivity({
    page: page + 1,
    pageSize: rowsPerPage,
    action: action === ALL ? undefined : action,
    actorUserId: actor === ALL ? undefined : Number(actor),
  });

  const entries = data?.entries ?? [];
  const total = data?.total ?? 0;
  const filtered = action !== ALL || actor !== ALL;

  const actionOptions = useMemo(
    () => [
      { _id: ALL, name: t("All actions") },
      ...Object.keys(ACTIVITY_ACTION_LABELS).map((key) => ({
        _id: key,
        name: actionLabel(key, t),
      })),
    ],
    [t],
  );

  const actorOptions = useMemo(
    () => [
      { _id: ALL, name: t("All super admins") },
      ...(data?.actors ?? []).map((a) => ({
        _id: String(a.userId),
        name: a.name || a.email || `User ${a.userId}`,
        noTranslate: true,
      })),
    ],
    [data?.actors, t],
  );

  const tableStyles = singleTheme.tableStyles.primary;
  const rangeStart = total === 0 ? 0 : page * rowsPerPage + 1;
  const rangeEnd = Math.min((page + 1) * rowsPerPage, total);

  const renderBody = () => {
    if (isLoading) {
      return (
        <Box sx={{ py: 8, textAlign: "center" }}>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {t("Loading activity...")}
          </Typography>
        </Box>
      );
    }
    if (isError) {
      return <EmptyState message={t("Activity could not be loaded.")} icon={History} showBorder />;
    }
    if (entries.length === 0) {
      return (
        <EmptyState
          message={
            filtered
              ? t("No activity matches these filters.")
              : t(
                  "No super admin activity yet. Changes to organizations, users and settings appear here.",
                )
          }
          icon={History}
          showBorder
        />
      );
    }
    return (
      <TableContainer sx={{ ...tableStyles.frame }}>
        <Table>
          <TableHead>
            <TableRow sx={tableStyles.header.row}>
              {COLUMNS.map((label) => (
                <TableCell key={label} sx={tableStyles.header.cell}>
                  {t(label)}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {entries.map((entry) => (
              <TableRow key={entry.id} sx={tableStyles.body.row}>
                <TableCell sx={{ ...tableStyles.body.cell, whiteSpace: "nowrap" }}>
                  {formatDate(entry.createdAt, { includeTime: true })}
                </TableCell>
                <TableCell sx={tableStyles.body.cell}>
                  <Typography sx={{ fontSize: 13, fontWeight: 500 }} translate="no">
                    {entry.actor.name || entry.actor.email || t("Unknown user")}
                  </Typography>
                  <Typography sx={{ fontSize: 12, color: "text.secondary" }}>
                    {entry.actor.name && entry.actor.email ? (
                      <span translate="no">{entry.actor.email} · </span>
                    ) : null}
                    {CHANNEL_LABELS[entry.channel]
                      ? t(CHANNEL_LABELS[entry.channel])
                      : entry.channel}
                  </Typography>
                </TableCell>
                <TableCell sx={tableStyles.body.cell}>
                  <Typography sx={{ fontSize: 13 }}>{activitySentence(entry, t)}</Typography>
                </TableCell>
                <TableCell sx={tableStyles.body.cell}>
                  <Typography sx={{ fontSize: 13 }} translate="no">
                    {entry.organization?.name ?? "—"}
                  </Typography>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <StandardTablePagination
            totalCount={total}
            page={page}
            rowsPerPage={rowsPerPage}
            rowsPerPageOptions={ROWS_PER_PAGE_OPTIONS}
            onPageChange={(_, newPage) => setPage(newPage)}
            onRowsPerPageChange={(event) => {
              const next = parseInt(event.target.value, 10);
              setRowsPerPage(next);
              setPaginationRowCount(TABLE_KEY, next);
              setPage(0);
            }}
            getRange={`${rangeStart} - ${rangeEnd}`}
            entityLabel="entry"
            entityLabelPlural="entries"
            colSpan={COLUMNS.length}
          />
        </Table>
      </TableContainer>
    );
  };

  return (
    <PageHeaderExtended
      title={t("Activity")}
      description={t(
        "Actions super admins took across the deployment, from the console, over MCP or with an API token. Newest first.",
      )}
    >
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          gap: "8px",
          flexWrap: "wrap",
        }}
      >
        <Select
          id="activity-filter-action"
          ariaLabel={t("Filter by action")}
          value={action}
          items={actionOptions}
          onChange={(e: SelectChangeEvent<string | number>) => {
            setAction(String(e.target.value));
            setPage(0);
          }}
          getOptionValue={(item: { _id: string | number }) => item._id}
          isFilterApplied={action !== ALL}
          sx={{ width: 260 }}
        />
        <Select
          id="activity-filter-actor"
          ariaLabel={t("Filter by super admin")}
          value={actor}
          items={actorOptions}
          onChange={(e: SelectChangeEvent<string | number>) => {
            setActor(String(e.target.value));
            setPage(0);
          }}
          getOptionValue={(item: { _id: string | number }) => item._id}
          isFilterApplied={actor !== ALL}
          sx={{ width: 220 }}
        />
      </Stack>
      {renderBody()}
    </PageHeaderExtended>
  );
};

export default SuperAdminActivity;
