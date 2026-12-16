import React, { Fragment, useMemo, useState } from "react";
import {
  Box,
  IconButton,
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
import { ChevronDown, ChevronRight, ScrollText } from "lucide-react";
import { EmptyState } from "../../../components/EmptyState";
import Select from "../../../components/Inputs/Select";
import StatusBadge from "../../../components/StatusBadge";
import StandardTablePagination from "../../../components/Table/StandardTablePagination";
import singleTheme from "../../../themes/v1SingleTheme";
import { border, brand, radiusPx } from "../../../themes/palette";
import { fontFamily } from "../../../themes/typography";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import useTranslation from "../../../../application/hooks/useTranslation";
import { useMcpCalls } from "../../../../application/hooks/useMcpCalls";
import {
  getPaginationRowCount,
  setPaginationRowCount,
} from "../../../../application/utils/paginationStorage";
import type {
  McpCallEntry,
  McpCallLogScope,
  McpCallOutcome,
} from "../../../../domain/types/McpCallLog";
import type { ChipVariant } from "../../../types/interfaces/i.chip";

const TABLE_KEY = "mcp-call-log";
const DEFAULT_ROWS = 25;
const ROWS_PER_PAGE_OPTIONS = [10, 25, 50, 100];
const ALL = "all";
const detailsId = (id: number) => `mcp-call-details-${id}`;
const COLUMNS = ["Time", "User", "Call", "Client", "Outcome", "Duration"];

const OUTCOME_LABELS: Record<McpCallOutcome, { label: string; variant: ChipVariant }> = {
  success: { label: "Success", variant: "success" },
  tool_error: { label: "Tool error", variant: "warning" },
  protocol_error: { label: "Protocol error", variant: "error" },
  denied: { label: "Denied", variant: "error" },
  failed: { label: "Failed", variant: "error" },
};

/** Who made the call, as the client column names it. */
function clientLabel(entry: McpCallEntry, t: (key: string) => string): string {
  if (entry.authMethod === "oauth") return entry.clientName || t("MCP client");
  if (entry.authMethod === "api_token") {
    return entry.apiTokenName ? `${t("API token")}: ${entry.apiTokenName}` : t("API token");
  }
  return t("Console session");
}

/** A label and a value in the expanded details of a call. */
const Detail: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <Stack direction="row" gap="12px" alignItems="flex-start">
    <Typography sx={{ fontSize: 12, color: "text.secondary", width: 120, flexShrink: 0 }}>
      {label}
    </Typography>
    <Box sx={{ fontSize: 12, minWidth: 0, flex: 1, wordBreak: "break-word" }}>{children}</Box>
  </Stack>
);

interface McpCallLogProps {
  /** Whose calls: the organization's (Settings), or the deployment-wide ones (Super Admin). */
  scope: McpCallLogScope;
}

/**
 * Every call to the MCP server (Servers/mcp/callLog.ts), newest first, with
 * filters by outcome and tool. A row opens to show the call's arguments
 * (secrets redacted), its error, and where it came from.
 */
const McpCallLog: React.FC<McpCallLogProps> = ({ scope }) => {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  // Every filter or page size change goes back to the first page.
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(() =>
    getPaginationRowCount(TABLE_KEY, DEFAULT_ROWS),
  );
  const [outcome, setOutcome] = useState<string>(ALL);
  const [tool, setTool] = useState<string>(ALL);
  const [expanded, setExpanded] = useState<number | null>(null);

  const { data, isLoading, isError } = useMcpCalls({
    scope,
    page: page + 1,
    pageSize: rowsPerPage,
    outcome: outcome === ALL ? undefined : (outcome as McpCallOutcome),
    tool: tool === ALL ? undefined : tool,
  });

  const entries = data?.entries ?? [];
  const total = data?.total ?? 0;
  const filtered = outcome !== ALL || tool !== ALL;

  const outcomeOptions = useMemo(
    () => [
      { _id: ALL, name: t("All outcomes") },
      ...Object.entries(OUTCOME_LABELS).map(([key, { label }]) => ({ _id: key, name: t(label) })),
    ],
    [t],
  );
  const toolOptions = useMemo(
    () => [
      { _id: ALL, name: t("All tools") },
      ...(data?.tools ?? []).map((name) => ({ _id: name, name, noTranslate: true })),
    ],
    [data?.tools, t],
  );

  const tableStyles = singleTheme.tableStyles.primary;
  const rangeStart = total === 0 ? 0 : page * rowsPerPage + 1;
  const rangeEnd = Math.min((page + 1) * rowsPerPage, total);

  const toggle = (id: number) => setExpanded((current) => (current === id ? null : id));

  const renderDetails = (entry: McpCallEntry) => (
    <Stack gap="8px" sx={{ padding: "2px 0" }}>
      {entry.errorMessage && <Detail label={t("Error")}>{entry.errorMessage}</Detail>}
      <Detail label={t("Arguments")}>
        {entry.arguments === null ? (
          "—"
        ) : (
          <Box
            component="pre"
            translate="no"
            sx={{
              m: 0,
              padding: "8px",
              fontFamily: fontFamily.mono,
              fontSize: 12,
              whiteSpace: "pre-wrap",
              border: `1px solid ${border.dark}`,
              borderRadius: radiusPx.sm,
              maxHeight: 240,
              overflow: "auto",
            }}
          >
            {JSON.stringify(entry.arguments, null, 2)}
          </Box>
        )}
      </Detail>
      <Detail label={t("Method")}>
        <span translate="no">{entry.method ?? "—"}</span>
      </Detail>
      <Detail label={t("HTTP status")}>{entry.httpStatus ?? "—"}</Detail>
      <Detail label={t("IP address")}>
        <span translate="no">{entry.ipAddress ?? "—"}</span>
      </Detail>
      <Detail label={t("User agent")}>
        <span translate="no">{entry.userAgent ?? "—"}</span>
      </Detail>
    </Stack>
  );

  const renderBody = () => {
    if (isLoading) {
      return (
        <Box sx={{ padding: "12px 0", textAlign: "center" }}>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {t("Loading calls...")}
          </Typography>
        </Box>
      );
    }
    if (isError) {
      return <EmptyState message={t("Calls could not be loaded.")} icon={ScrollText} showBorder />;
    }
    if (entries.length === 0) {
      return (
        <EmptyState
          message={
            filtered
              ? t("No calls match these filters.")
              : t("No MCP calls yet. Every call a connected client makes appears here.")
          }
          icon={ScrollText}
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
            {entries.map((entry) => {
              const isOpen = expanded === entry.id;
              const { label, variant } = OUTCOME_LABELS[entry.outcome] ?? {
                label: entry.outcome,
                variant: "default" as ChipVariant,
              };
              return (
                <Fragment key={entry.id}>
                  <TableRow
                    hover
                    onClick={() => toggle(entry.id)}
                    data-testid={`mcp-call-${entry.id}`}
                    sx={{ ...tableStyles.body.row, cursor: "pointer" }}
                  >
                    <TableCell sx={{ ...tableStyles.body.cell, whiteSpace: "nowrap" }}>
                      <Stack direction="row" alignItems="center" gap="6px">
                        <IconButton
                          size="small"
                          aria-expanded={isOpen}
                          aria-controls={isOpen ? detailsId(entry.id) : undefined}
                          aria-label={isOpen ? t("Hide call details") : t("Show call details")}
                          onClick={(event) => {
                            // The row toggles on click too; toggle once.
                            event.stopPropagation();
                            toggle(entry.id);
                          }}
                          sx={{
                            "padding": "2px",
                            "borderRadius": radiusPx.sm,
                            "&:focus-visible": {
                              outline: `2px solid ${brand.primary}`,
                              outlineOffset: "1px",
                            },
                          }}
                        >
                          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </IconButton>
                        {formatDate(entry.createdAt, { includeTime: true })}
                      </Stack>
                    </TableCell>
                    <TableCell sx={tableStyles.body.cell}>
                      <Typography sx={{ fontSize: 13 }} translate="no">
                        {entry.user.email ?? t("Unknown user")}
                      </Typography>
                    </TableCell>
                    <TableCell sx={tableStyles.body.cell}>
                      <Typography sx={{ fontSize: 13, fontFamily: fontFamily.mono }} translate="no">
                        {entry.toolName ?? entry.method ?? "—"}
                      </Typography>
                    </TableCell>
                    <TableCell sx={tableStyles.body.cell}>
                      <Typography sx={{ fontSize: 13 }}>{clientLabel(entry, t)}</Typography>
                    </TableCell>
                    <TableCell sx={tableStyles.body.cell}>
                      <StatusBadge
                        label={t(label)}
                        variant={variant}
                        size="small"
                        uppercase={false}
                      />
                    </TableCell>
                    <TableCell sx={{ ...tableStyles.body.cell, whiteSpace: "nowrap" }}>
                      {entry.durationMs === null ? "—" : `${entry.durationMs} ms`}
                    </TableCell>
                  </TableRow>
                  {isOpen && (
                    <TableRow id={detailsId(entry.id)} sx={tableStyles.body.row}>
                      <TableCell colSpan={COLUMNS.length} sx={tableStyles.body.cell}>
                        {renderDetails(entry)}
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
          <StandardTablePagination
            totalCount={total}
            page={page}
            rowsPerPage={rowsPerPage}
            rowsPerPageOptions={ROWS_PER_PAGE_OPTIONS}
            onPageChange={(_, newPage) => {
              setPage(newPage);
              setExpanded(null);
            }}
            onRowsPerPageChange={(event) => {
              const next = parseInt(event.target.value, 10);
              setRowsPerPage(next);
              setPaginationRowCount(TABLE_KEY, next);
              setPage(0);
            }}
            getRange={`${rangeStart} - ${rangeEnd}`}
            entityLabel="call"
            entityLabelPlural="calls"
            colSpan={COLUMNS.length}
          />
        </Table>
      </TableContainer>
    );
  };

  return (
    <Stack gap="12px">
      <Stack gap="4px">
        <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{t("Call log")}</Typography>
        <Typography sx={{ fontSize: 12, color: "text.secondary" }}>
          {scope === "deployment"
            ? t(
                "Calls made without an organization: yours as a super admin, and every super admin's calls to the deployment tools. Arguments are stored with secrets removed; results are not stored.",
              )
            : t(
                "Every call MCP clients made in this organization, newest first. Arguments are stored with secrets removed; results are not stored.",
              )}
        </Typography>
      </Stack>
      <Stack direction="row" alignItems="center" gap="8px" flexWrap="wrap">
        <Select
          id="mcp-calls-filter-outcome"
          ariaLabel={t("Filter by outcome")}
          value={outcome}
          items={outcomeOptions}
          onChange={(e: SelectChangeEvent<string | number>) => {
            setOutcome(String(e.target.value));
            setPage(0);
          }}
          getOptionValue={(item: { _id: string | number }) => item._id}
          isFilterApplied={outcome !== ALL}
          sx={{ width: 200 }}
        />
        <Select
          id="mcp-calls-filter-tool"
          ariaLabel={t("Filter by tool")}
          value={tool}
          items={toolOptions}
          onChange={(e: SelectChangeEvent<string | number>) => {
            setTool(String(e.target.value));
            setPage(0);
          }}
          getOptionValue={(item: { _id: string | number }) => item._id}
          isFilterApplied={tool !== ALL}
          sx={{ width: 240 }}
        />
      </Stack>
      {renderBody()}
    </Stack>
  );
};

export default McpCallLog;
