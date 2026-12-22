import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useSearchParams } from "react-router";
import {
  Box,
  Typography,
  Stack,
  Table,
  TableBody,
  TableRow,
  TablePagination,
  useTheme,
} from "@mui/material";
import TabContext from "@mui/lab/TabContext";
import TabBar from "../../../components/TabBar";
import {
  FileText,
  ChevronDown,
  ChevronUp,
  Info,
  RefreshCw,
  ChevronsUpDown,
  KeyRound,
  AlertTriangle,
  RotateCcw,
} from "lucide-react";
import { Tooltip as MuiTooltip } from "@mui/material";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Toggle from "../../../components/Inputs/Toggle";
import Select from "../../../components/Inputs/Select";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import { EmptyState } from "../../../components/EmptyState";
import EmptyStateTip from "../../../components/EmptyState/EmptyStateTip";
import TablePaginationActions from "../../../components/TablePagination";
import SearchBox from "../../../components/Search/SearchBox";
import Chip from "../../../components/Chip";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { useIsAdmin } from "../../../../application/hooks/useIsAdmin";
import { getPaginationRowCount, setPaginationRowCount } from "../../../../application/utils/paginationStorage";
import palette from "../../../themes/palette";
import { radiusPx } from "../../../themes/palette";
import { sectionTitleSx, useCardSx, formatEntityType } from "../shared";
import CustomizableSkeleton from "../../../components/Skeletons";
import {
  displayFormattedDate,
  displayFormattedDateTime,
  displayFormattedTime,
} from "../../../tools/isoDateToString";
import { pageOfLabel } from "../../../components/Table/pageOfLabel";

const AUTO_REFRESH_INTERVAL_MS = 10_000;
const SEARCH_DEBOUNCE_MS = 300;
const GR_DEFAULT_PAGE_SIZE = 25;
const numberFormatter = new Intl.NumberFormat("en-US");

type StatusFilter = "all" | "success" | "error";
type SourceFilter = "all" | "playground" | "virtual-key";

interface RequestMessage {
  role: string;
  content: unknown;
}

interface GatewayLog {
  id: number;
  endpoint_id: number;
  endpoint_name: string;
  endpoint_slug: string;
  model: string;
  provider: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost: number;
  latency_ms: number;
  status_code: number;
  metadata: Record<string, string>;
  error_message: string | null;
  created_at: string;
  virtual_key_id: number | null;
  user_name: string;
  virtual_key_name: string | null;
  virtual_key_prefix: string | null;
}

/** The stored prompt and response of one row, loaded when the row is expanded. */
type LogBody =
  | { status: "admins-only" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "loaded"; request_messages: unknown; response_text: string | null };

function isMessageArray(value: unknown): value is RequestMessage[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    typeof (value[0] as Record<string, unknown>).role === "string" &&
    (value[0] as Record<string, unknown>).content !== undefined
  );
}

function formatDateHeader(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const todayStr = now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  if (date.toDateString() === todayStr) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";

  return displayFormattedDate(date);
}

function getDayKey(dateStr: string): string {
  return new Date(dateStr).toDateString();
}

function ConversationView({ messages }: { messages: RequestMessage[] }) {
  const roleLabelColor: Record<string, string> = {
    system: palette.text.disabled,
    user: palette.brand.primary,
    assistant: palette.text.secondary,
  };

  return (
    <Stack gap="8px">
      {messages.map((msg, i) => (
        <Box key={`${msg.role}-${i}`}>
          <Typography
            component="span"
            sx={{
              fontSize: 11,
              fontWeight: 600,
              color: roleLabelColor[msg.role] ?? palette.text.secondary,
              textTransform: "capitalize",
              display: "block",
              mb: "4px",
            }}
          >
            {msg.role}
          </Typography>
          <Box
            sx={{
              fontFamily: "monospace",
              fontSize: 11,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              color: palette.text.primary,
              lineHeight: 1.6,
            }}
          >
            {typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content, null, 2)}
          </Box>
        </Box>
      ))}
    </Stack>
  );
}

const STATUS_OPTIONS = [
  { _id: "all", name: "Status: All" },
  { _id: "success", name: "Status: Success" },
  { _id: "error", name: "Status: Error" },
];

const SOURCE_OPTIONS = [
  { _id: "all", name: "Source: All" },
  { _id: "playground", name: "Source: Playground" },
  { _id: "virtual-key", name: "Source: Virtual key" },
];

/**
 * The Request and Response blocks of an expanded row, from the body fetched
 * for it. Nothing is stored for a call made while body logging was off.
 */
function LogBodySection({ body }: { body: LogBody | undefined }) {
  const note = (text: string, color: string = palette.text.tertiary) => (
    <Typography sx={{ fontSize: 12, color, mb: 1.5 }}>{text}</Typography>
  );
  if (body?.status === "admins-only") return note("Only Admins can see the request and response.");
  if (!body || body.status === "loading") return note("Loading the request and response...");
  if (body.status === "error")
    return note("Could not load the request and response. Close and open the row to try again.", palette.status.error.text);
  if (!body.request_messages && !body.response_text)
    return note(
      "No request or response was stored for this call. To store them, turn on logging of request and response bodies in Settings > Guardrail settings.",
    );
  return (
    <>
      {!!body.request_messages && (
        <Box
          sx={{
            mb: 1.5,
            p: "16px",
            borderRadius: radiusPx.sm,
            backgroundColor: palette.background.main,
            border: `1px solid ${palette.border.light}`,
          }}
        >
          <Typography
            sx={{
              fontSize: 11,
              fontWeight: 600,
              color: palette.text.tertiary,
              mb: 1.5,
            }}
          >
            Request
          </Typography>
          {isMessageArray(body.request_messages) ? (
            <ConversationView messages={body.request_messages} />
          ) : (
            <Box
              sx={{
                fontFamily: "monospace",
                fontSize: 11,
                whiteSpace: "pre-wrap",
                wordBreak: "break-all",
                maxHeight: 200,
                overflow: "auto",
              }}
            >
              {JSON.stringify(body.request_messages, null, 2)}
            </Box>
          )}
        </Box>
      )}

      {body.response_text && (
        <Box
          sx={{
            mb: 1.5,
            p: "16px",
            borderRadius: radiusPx.sm,
            backgroundColor: palette.background.main,
            border: `1px solid ${palette.border.light}`,
          }}
        >
          <Typography
            sx={{
              fontSize: 11,
              fontWeight: 600,
              color: palette.text.tertiary,
              mb: 1,
            }}
          >
            Response
          </Typography>
          <Box sx={{ fontSize: 12, whiteSpace: "pre-wrap", maxHeight: 200, overflow: "auto" }}>
            {body.response_text}
          </Box>
        </Box>
      )}
    </>
  );
}

export default function LogsPage() {
  const theme = useTheme();
  const cardSx = useCardSx();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeLogTab = searchParams.get("tab") || "requests";

  // Guardrail logs state
  const [grLogs, setGrLogs] = useState<any[]>([]);
  const [grTotal, setGrTotal] = useState(0);
  const [grPage, setGrPage] = useState(0);
  const [grRowsPerPage, setGrRowsPerPage] = useState(() =>
    getPaginationRowCount("aiGatewayGuardrailLogs", GR_DEFAULT_PAGE_SIZE)
  );
  const [grLoading, setGrLoading] = useState(false);
  const [grError, setGrError] = useState<string | null>(null);

  const loadGuardrailLogs = useCallback(async () => {
    setGrLoading(true);
    setGrError(null);
    try {
      const res = await apiServices.get<Record<string, any>>(`/ai-gateway/guardrails/logs?limit=${grRowsPerPage}&offset=${grPage * grRowsPerPage}`);
      const data = res?.data || {};
      const logs = data.logs || data?.data?.logs || [];
      const total = data.total ?? data?.data?.total ?? logs.length;
      // A purge can leave the current page past the end; go to the last page that has rows.
      if (logs.length === 0 && total > 0 && grPage > 0) {
        setGrPage(Math.ceil(total / grRowsPerPage) - 1);
        return;
      }
      setGrLogs(logs);
      setGrTotal(total);
    } catch {
      setGrError("Failed to load guardrail logs. Please try again.");
    } finally {
      setGrLoading(false);
    }
  }, [grPage, grRowsPerPage]);

  useEffect(() => {
    if (activeLogTab === "guardrails") loadGuardrailLogs();
  }, [activeLogTab, loadGuardrailLogs]);

  const [logs, setLogs] = useState<GatewayLog[]>([]);
  const [total, setTotal] = useState(0);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  // Bodies are not in the list response; each is fetched once, when its row
  // is first expanded, and kept while the page is open (rows never change).
  const [bodies, setBodies] = useState<Record<number, LogBody>>({});
  // The gateway returns request bodies to Admins only (prompts can hold
  // personal or confidential data), so others are not sent to ask.
  const isAdmin = useIsAdmin();

  const toggleExpanded = (id: number) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (!isAdmin) {
      setBodies((b) => ({ ...b, [id]: { status: "admins-only" } }));
      return;
    }
    const known = bodies[id];
    if (known && known.status !== "error") return;
    setBodies((b) => ({ ...b, [id]: { status: "loading" } }));
    apiServices
      .get<Record<string, any>>(`/ai-gateway/spend/logs/${id}`, { suppressGlobalErrorToast: true })
      .then((res) =>
        setBodies((b) => ({
          ...b,
          [id]: {
            status: "loaded",
            request_messages: res?.data?.request_messages ?? null,
            response_text: res?.data?.response_text ?? null,
          },
        })),
      )
      .catch(() => setBodies((b) => ({ ...b, [id]: { status: "error" } })));
  };
  const [loading, setLoading] = useState(true);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(() =>
    getPaginationRowCount("aiGatewayLogs", 25)
  );

  // Filter state
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");

  // Auto-refresh
  const [autoRefresh, setAutoRefresh] = useState(false);
  const pageRef = useRef(page);
  const rowsPerPageRef = useRef(rowsPerPage);
  pageRef.current = page;
  rowsPerPageRef.current = rowsPerPage;

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const buildQuery = useCallback(
    (p: number, rpp: number) => {
      const params = new URLSearchParams();
      params.set("limit", String(rpp));
      params.set("offset", String(p * rpp));
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (sourceFilter !== "all") params.set("source", sourceFilter);
      return params.toString();
    },
    [debouncedSearch, statusFilter, sourceFilter]
  );

  const loadLogs = useCallback(
    async (p: number, rpp: number) => {
      setLoading(true);
      setLogsError(null);
      try {
        const qs = buildQuery(p, rpp);
        const res = await apiServices.get<Record<string, any>>(`/ai-gateway/spend/logs?${qs}`);
        const data = res?.data?.data || res?.data || {};
        setLogs(data.rows || []);
        setTotal(data.total || 0);
      } catch {
        setLogsError("Failed to load request logs. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [buildQuery]
  );

  // Reset page when filters change
  useEffect(() => {
    setPage(0);
    setExpandedId(null);
  }, [debouncedSearch, statusFilter, sourceFilter]);

  // Reload when page/pagination/filters change (skip when guardrails tab is active)
  useEffect(() => {
    if (activeLogTab === "requests") loadLogs(page, rowsPerPage);
  }, [page, rowsPerPage, loadLogs, activeLogTab]);

  // Auto-refresh: only restarts when toggled, reads page/rpp from refs
  const loadLogsRef = useRef(loadLogs);
  loadLogsRef.current = loadLogs;

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => {
      loadLogsRef.current(pageRef.current, rowsPerPageRef.current);
    }, AUTO_REFRESH_INTERVAL_MS);
    return () => clearInterval(id);
  }, [autoRefresh]);

  const handleChangePage = (_: unknown, newPage: number) => {
    setPage(newPage);
    setExpandedId(null);
  };

  const handleChangeRowsPerPage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rpp = parseInt(e.target.value, 10);
    setRowsPerPage(rpp);
    setPage(0);
    setPaginationRowCount("aiGatewayLogs", rpp);
  };

  // Group logs by calendar day (memoized)
  const groupedLogs = useMemo(() => {
    const seenDays = new Set<string>();
    return logs.map((log) => {
      const dayKey = getDayKey(log.created_at);
      const isFirstOfDay = !seenDays.has(dayKey);
      if (isFirstOfDay) seenDays.add(dayKey);
      return { log, isFirstOfDay, dayKey };
    });
  }, [logs]);

  const hasLogs = logs.length > 0 || (total > 0 && loading);

  return (
    <PageHeaderExtended
      title="Logs"
      description="View request, response, and guardrail detection logs for all AI Gateway traffic."
      tipBoxEntity="ai-gateway-logs"
      helpArticlePath="ai-gateway/logs"
      actionButton={
        <Stack direction="row" gap="8px" alignItems="center">
          <Stack direction="row" alignItems="center" gap="6px">
            <Toggle
              checked={autoRefresh}
              onChange={() => setAutoRefresh((prev) => !prev)}
              size="small"
            />
            <Typography fontSize={12} color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
              Live updates
            </Typography>
          </Stack>
          <CustomizableButton
            text="Refresh"
            icon={<RefreshCw size={14} strokeWidth={1.5} />}
            loading={activeLogTab === "requests" ? loading : grLoading}
            onClick={() => activeLogTab === "requests" ? loadLogs(page, rowsPerPage) : loadGuardrailLogs()}
          />
        </Stack>
      }
    >
      <TabContext value={activeLogTab}>
        <TabBar
          tabs={[
            { label: "Request logs", value: "requests", icon: "FileText" as const },
            { label: "Guardrail logs", value: "guardrails", icon: "Shield" as const },
          ]}
          activeTab={activeLogTab}
          onChange={(_, v) => setSearchParams({ tab: v })}
        />

        <Box sx={{ mt: "16px" }}>
        {/* ─── Request logs tab ──────────────────────────────── */}
        {activeLogTab === "requests" && (
          <>
      {/* Filter bar */}
      <Box
        sx={{
          mb: "16px",
          p: "12px 16px",
          background: theme.palette.background.paper,
          border: `1.5px solid ${theme.palette.border.light}`,
          borderRadius: theme.shape.borderRadius,
        }}
      >
        <Stack direction="row" gap="12px" alignItems="center" flexWrap="wrap">
          <Box sx={{ flex: "1 1 200px", minWidth: 180, maxWidth: 320 }}>
            <SearchBox
              value={search}
              onChange={setSearch}
              placeholder="Search endpoints, models, users..."
              fullWidth={false}
              sx={{ width: "100%" }}
            />
          </Box>
          <Select
            id="status-filter"
            value={statusFilter}
            items={STATUS_OPTIONS}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            sx={{ minWidth: 140, maxWidth: 170 }}
          />
          <Select
            id="source-filter"
            value={sourceFilter}
            items={SOURCE_OPTIONS}
            onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
            sx={{ minWidth: 160, maxWidth: 190 }}
          />
        </Stack>
      </Box>

      {logsError ? (
        <EmptyState icon={AlertTriangle} message={logsError}>
          <CustomizableButton
            variant="outlined"
            text="Retry"
            icon={<RotateCcw size={16} />}
            onClick={() => loadLogs(page, rowsPerPage)}
          />
        </EmptyState>
      ) : loading && logs.length === 0 && total === 0 ? (
        <CustomizableSkeleton variant="rectangular" width="100%" height={400} />
      ) : !loading && logs.length === 0 && total === 0 ? (
        <EmptyState
          icon={FileText}
          message="No request logs yet. Send requests through the gateway to see detailed logs here."
          showBorder
        >
          <EmptyStateTip
            icon={FileText}
            title="Full request and response audit"
            description="Each log entry shows the complete prompt sent to the LLM, the model's response, cost, tokens, latency, and any metadata tags attached to the request."
          />
        </EmptyState>
      ) : null}

      {hasLogs && (
        <Box sx={cardSx}>
          <Stack gap="12px">
            <Stack direction="row" alignItems="center" gap="6px">
              <Typography sx={sectionTitleSx}>Recent requests</Typography>
              <MuiTooltip
                title="Click a row to expand and see full request/response details"
                arrow
                placement="top"
              >
                <Box sx={{ display: "flex", cursor: "help" }} tabIndex={0} aria-label="Log details info">
                  <Info size={14} color={palette.text.disabled} />
                </Box>
              </MuiTooltip>
              <Box sx={{ flex: 1 }} />
              <Typography sx={{ fontSize: 11, color: palette.text.disabled }}>
                {numberFormatter.format(total)} total
              </Typography>
            </Stack>

            <Stack gap="4px">
              {groupedLogs.map(({ log, isFirstOfDay }) => (
                <Box key={log.id}>
                  {/* Date group header */}
                  {isFirstOfDay && (
                    <Typography
                      sx={{
                        fontSize: 11,
                        color: palette.text.disabled,
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        mt: "8px",
                        mb: "6px",
                        pb: "4px",
                        borderBottom: `1px solid ${palette.border.light}`,
                      }}
                    >
                      {formatDateHeader(log.created_at)}
                    </Typography>
                  )}

                  {/* Log row */}
                  <Stack
                    direction="row"
                    justifyContent="space-between"
                    alignItems="center"
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleExpanded(log.id)}
                    onKeyDown={(e: React.KeyboardEvent) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleExpanded(log.id);
                      }
                    }}
                    sx={{
                      p: "10px 14px",
                      borderRadius: radiusPx.sm,
                      border: `1px solid ${palette.border.light}`,
                      cursor: "pointer",
                      "&:hover": { backgroundColor: palette.background.hover },
                    }}
                  >
                    <Stack direction="row" alignItems="center" gap="8px">
                      {expandedId === log.id ? (
                        <ChevronUp size={14} color={palette.text.tertiary} />
                      ) : (
                        <ChevronDown size={14} color={palette.text.tertiary} />
                      )}
                      <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                        {log.endpoint_name || log.endpoint_slug || "unknown"}
                      </Typography>
                      <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                        {log.model}
                      </Typography>
                    </Stack>

                    <Stack direction="row" gap="12px" alignItems="center">
                      {/* Virtual key name or user name */}
                      {log.virtual_key_id ? (
                        <Stack direction="row" alignItems="center" gap="4px">
                          <KeyRound size={12} color={palette.text.disabled} strokeWidth={1.5} />
                          <Typography sx={{ fontSize: 11, color: palette.text.tertiary }}>
                            {log.virtual_key_name || log.virtual_key_prefix || "Virtual key"}
                          </Typography>
                        </Stack>
                      ) : (
                        <Typography sx={{ fontSize: 11, color: palette.text.tertiary }}>
                          {log.user_name}
                        </Typography>
                      )}

                      <Typography sx={{ fontSize: 11, color: palette.text.tertiary }}>
                        {Number(log.total_tokens).toLocaleString()} tokens
                      </Typography>
                      <Typography sx={{ fontSize: 12, fontWeight: 600, minWidth: 70, textAlign: "right" }}>
                        ${Number(log.cost).toFixed(6)}
                      </Typography>

                      {/* Status chip */}
                      <Chip
                        label={String(log.status_code)}
                        variant={log.status_code === 200 ? "success" : "error"}
                        size="small"
                        uppercase={false}
                      />

                      <Typography sx={{ fontSize: 11, color: palette.text.disabled, minWidth: 65 }}>
                        {displayFormattedTime(log.created_at)}
                      </Typography>
                    </Stack>
                  </Stack>

                  {/* Expanded detail panel */}
                  {expandedId === log.id && (
                    <Box
                      sx={{
                        p: "12px 16px",
                        ml: 3,
                        mt: 0.5,
                        border: `1px solid ${palette.border.light}`,
                        borderRadius: radiusPx.sm,
                        backgroundColor: palette.background.alt,
                      }}
                    >
                      <LogBodySection body={bodies[log.id]} />

                      {log.error_message && (
                        <Box
                          sx={{
                            mb: 1.5,
                            p: "16px",
                            borderRadius: radiusPx.sm,
                            backgroundColor: palette.background.main,
                            border: `1px solid ${palette.border.light}`,
                          }}
                        >
                          <Typography
                            sx={{
                              fontSize: 11,
                              fontWeight: 600,
                              color: palette.status.error.text,
                              mb: 1,
                            }}
                          >
                            Error
                          </Typography>
                          <Typography sx={{ fontSize: 12, color: palette.status.error.text }}>
                            {log.error_message}
                          </Typography>
                        </Box>
                      )}

                      {log.metadata && Object.keys(log.metadata).length > 0 && (
                        <Box
                          sx={{
                            mb: 1,
                            p: "16px",
                            borderRadius: radiusPx.sm,
                            backgroundColor: palette.background.main,
                            border: `1px solid ${palette.border.light}`,
                          }}
                        >
                          <Typography
                            sx={{ fontSize: 11, fontWeight: 600, color: palette.text.tertiary, mb: 1 }}
                          >
                            Metadata
                          </Typography>
                          <Typography sx={{ fontSize: 11, fontFamily: "monospace" }}>
                            {JSON.stringify(log.metadata)}
                          </Typography>
                        </Box>
                      )}

                      <Stack
                        direction="row"
                        gap="16px"
                        sx={{ mt: 1.5, pt: 1.5, borderTop: `1px solid ${palette.border.light}` }}
                      >
                        <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                          Latency: <strong>{log.latency_ms}ms</strong>
                        </Typography>
                        <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                          Prompt: <strong>{Number(log.prompt_tokens).toLocaleString()} tokens</strong>
                        </Typography>
                        <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                          Completion:{" "}
                          <strong>{Number(log.completion_tokens).toLocaleString()} tokens</strong>
                        </Typography>
                      </Stack>
                    </Box>
                  )}
                </Box>
              ))}
            </Stack>
          </Stack>

          {/* Pagination */}
          <Table>
            <TableBody>
              <TableRow>
                <TablePagination
                  count={total}
                  page={page}
                  onPageChange={handleChangePage}
                  rowsPerPage={rowsPerPage}
                  rowsPerPageOptions={[10, 25, 50]}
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
                        PaperProps: {
                          className: "pagination-dropdown",
                          sx: { mt: 0, mb: theme.spacing(2) },
                        },
                        transformOrigin: { vertical: "bottom", horizontal: "left" },
                        anchorOrigin: { vertical: "top", horizontal: "left" },
                        sx: { mt: theme.spacing(-2) },
                      },
                      inputProps: { id: "pagination-dropdown" },
                      IconComponent: () => <ChevronsUpDown size={16} />,
                      sx: {
                        ml: theme.spacing(4),
                        mr: theme.spacing(12),
                        minWidth: theme.spacing(20),
                        textAlign: "left",
                        "&.Mui-focused > div": {
                          backgroundColor: theme.palette.background.main,
                        },
                      },
                    },
                  }}
                  sx={{
                    backgroundColor: theme.palette.grey[50],
                    border: `1px solid ${theme.palette.border.light}`,
                    borderTop: "none",
                    borderRadius: `0 0 ${theme.shape.borderRadius}px ${theme.shape.borderRadius}px`,
                    color: theme.palette.text.secondary,
                    height: "50px",
                    minHeight: "50px",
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
                    },
                  }}
                />
              </TableRow>
            </TableBody>
          </Table>
        </Box>
      )}
          </>
        )}

        {/* ─── Guardrail logs tab ────────────────────────────── */}
        {activeLogTab === "guardrails" && (
          <Box sx={cardSx}>
            <Stack gap="12px">
              <Typography sx={sectionTitleSx}>Guardrail detection logs</Typography>
              <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                Every guardrail detection across all endpoints, newest first. A request with several matches has one row for each.
              </Typography>
              {!isAdmin && (
                <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                  Only Admins can see the matched text.
                </Typography>
              )}

              {grLoading ? (
                <CustomizableSkeleton variant="rectangular" width="100%" height={200} />
              ) : grError ? (
                <EmptyState icon={AlertTriangle} message={grError}>
                  <CustomizableButton
                    variant="outlined"
                    text="Retry"
                    icon={<RotateCcw size={16} />}
                    onClick={loadGuardrailLogs}
                  />
                </EmptyState>
              ) : grLogs.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  message="No guardrail detections yet."
                  showBorder={false}
                />
              ) : (
                <Stack>
                  {/* Header */}
                  <Stack direction="row" sx={{ p: "8px 0", borderBottom: `1px solid ${palette.border.light}` }}>
                    <Typography sx={{ flex: 0.8, fontSize: 11, fontWeight: 600, color: palette.text.tertiary }}>TIME</Typography>
                    <Typography sx={{ flex: 0.7, fontSize: 11, fontWeight: 600, color: palette.text.tertiary }}>TYPE</Typography>
                    <Typography sx={{ flex: 0.6, fontSize: 11, fontWeight: 600, color: palette.text.tertiary }}>ACTION</Typography>
                    <Typography sx={{ flex: 1, fontSize: 11, fontWeight: 600, color: palette.text.tertiary }}>ENTITY</Typography>
                    <Typography sx={{ flex: 1.2, fontSize: 11, fontWeight: 600, color: palette.text.tertiary }}>MATCHED</Typography>
                    <Typography sx={{ flex: 0.8, fontSize: 11, fontWeight: 600, color: palette.text.tertiary }}>ENDPOINT</Typography>
                    <Typography sx={{ flex: 0.5, fontSize: 11, fontWeight: 600, color: palette.text.tertiary }}>RULE</Typography>
                  </Stack>

                  {/* Rows */}
                  {grLogs.map((log: any) => (
                    <Stack
                      key={log.id}
                      direction="row"
                      alignItems="center"
                      sx={{
                        p: "6px 0",
                        borderBottom: `1px solid ${palette.border.light}`,
                        "&:last-child": { borderBottom: "none" },
                      }}
                    >
                      <Typography sx={{ flex: 0.8, fontSize: 12, color: palette.text.tertiary }}>
                        {displayFormattedDateTime(log.created_at)}
                      </Typography>
                      <Typography sx={{ flex: 0.7, fontSize: 12 }}>
                        {log.guardrail_type === "pii" ? "PII" : "Filter"}
                      </Typography>
                      <Box sx={{ flex: 0.6 }}>
                        <Chip label={log.action_taken === "blocked" ? "Blocked" : "Masked"} size="small" />
                      </Box>
                      <Typography sx={{ flex: 1, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {formatEntityType(log.entity_type)}
                      </Typography>
                      <Typography sx={{ flex: 1.2, fontSize: 11, fontFamily: "monospace", color: palette.text.tertiary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {log.matched_text || "—"}
                      </Typography>
                      <Typography sx={{ flex: 0.8, fontSize: 12, color: palette.text.tertiary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {log.endpoint_name || "—"}
                      </Typography>
                      <Typography sx={{ flex: 0.5, fontSize: 12, color: palette.text.tertiary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {log.rule_name || "—"}
                      </Typography>
                    </Stack>
                  ))}

                  {/* Pagination */}
                  <Table>
                    <TableBody>
                      <TableRow>
                        <TablePagination
                          count={grTotal}
                          page={grPage}
                          onPageChange={(_, newPage) => setGrPage(newPage)}
                          rowsPerPage={grRowsPerPage}
                          rowsPerPageOptions={[10, 25, 50]}
                          onRowsPerPageChange={(e) => {
                            const rpp = parseInt(e.target.value, 10);
                            setGrRowsPerPage(rpp);
                            setGrPage(0);
                            setPaginationRowCount("aiGatewayGuardrailLogs", rpp);
                          }}
                          ActionsComponent={(props) => <TablePaginationActions {...props} />}
                          labelRowsPerPage="Rows per page"
                          labelDisplayedRows={({ page, count }) =>
                            pageOfLabel(page + 1, Math.max(1, Math.ceil(count / grRowsPerPage)))
                          }
                          slotProps={{
                            select: {
                              MenuProps: {
                                keepMounted: true,
                                PaperProps: {
                                  className: "pagination-dropdown",
                                  sx: { mt: 0, mb: theme.spacing(2) },
                                },
                                transformOrigin: { vertical: "bottom", horizontal: "left" },
                                anchorOrigin: { vertical: "top", horizontal: "left" },
                                sx: { mt: theme.spacing(-2) },
                              },
                              inputProps: { id: "gr-pagination-dropdown" },
                              IconComponent: () => <ChevronsUpDown size={16} />,
                              sx: {
                                ml: theme.spacing(4),
                                mr: theme.spacing(12),
                                minWidth: theme.spacing(20),
                                textAlign: "left",
                                "&.Mui-focused > div": {
                                  backgroundColor: theme.palette.background.main,
                                },
                              },
                            },
                          }}
                          sx={{
                            backgroundColor: theme.palette.grey[50],
                            border: `1px solid ${theme.palette.border.light}`,
                            borderTop: "none",
                            borderRadius: `0 0 ${theme.shape.borderRadius}px ${theme.shape.borderRadius}px`,
                            color: theme.palette.text.secondary,
                            height: "50px",
                            minHeight: "50px",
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
                            },
                          }}
                        />
                      </TableRow>
                    </TableBody>
                  </Table>
                </Stack>
              )}
            </Stack>
          </Box>
        )}
        </Box>
      </TabContext>
    </PageHeaderExtended>
  );
}
