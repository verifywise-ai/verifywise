import { Box, Drawer, Typography, Stack, IconButton, Divider } from "@mui/material";
import {
  X,
  Activity,
  PlayCircle,
  ShieldX,
  ShieldAlert,
  UserCheck,
  AlertTriangle,
  Clock,
} from "lucide-react";
import { useState, useEffect } from "react";
import Chip from "../../components/Chip";
import { StatCard } from "../../components/Cards/StatCard";
import { EmptyState } from "../../components/EmptyState";
import { apiServices } from "../../../infrastructure/api/networkServices";
import palette from "../../themes/palette";
import { radiusPx } from "../../themes/palette";
import CustomizableSkeleton from "../../components/Skeletons";
import {
  MCP_STATUS_COLORS,
  MCP_STATUS_FALLBACK,
  drawerLabelSx as labelSx,
  formatMcpStatus,
} from "./shared";
import useFormattedDate from "../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";

// The activity window, sent with the request and shown in the subtitle.
const ACTIVITY_DAYS = 30;

interface AgentActivityDrawerProps {
  agentKeyId: number | null;
  agentKeyName?: string | null;
  open: boolean;
  onClose: () => void;
}

interface ActivitySummary {
  total_calls: number;
  denied: number;
  approvals: number;
  errors: number;
  /** Monitor-only calls that a rule would have blocked (absent on older gateways). */
  would_block_count?: number;
  /** Monitor-only calls that would have needed approval (absent on older gateways). */
  would_need_approval_count?: number;
  runs: number;
  avg_latency_ms: number;
  last_active: string | null;
}

interface ToolRow {
  tool_name: string;
  count: number;
  denied: number;
  would_block_count?: number;
  would_need_approval_count?: number;
}

interface RecentRow {
  id: number;
  tool_name: string;
  result_status: string;
  matched_rule_name: string | null;
  latency_ms: number | null;
  created_at: string;
}

interface AgentActivity {
  summary: ActivitySummary;
  by_tool: ToolRow[];
  recent: RecentRow[];
}

/**
 * Per-agent activity view: everything one agent has been doing (summary metrics,
 * per-tool breakdown, and its most recent tool calls with decision provenance).
 */
export default function AgentActivityDrawer({
  agentKeyId,
  agentKeyName,
  open,
  onClose,
}: AgentActivityDrawerProps) {
  const formatDate = useFormattedDate();
  const { t: tr } = useTranslation();
  // The last response, tagged with the agent it belongs to. Until one for the
  // current agent arrives the drawer shows the skeleton, so it never paints
  // another agent's numbers or a premature empty state.
  const [result, setResult] = useState<{
    forId: number;
    data: AgentActivity | null;
    error: boolean;
  } | null>(null);

  useEffect(() => {
    if (!open || !agentKeyId) return;
    // Ignore a response that arrives after the drawer closed or switched agent.
    let current = true;
    apiServices
      .get<Record<string, any>>(`/ai-gateway/mcp/audit/agent/${agentKeyId}`, {
        days: ACTIVITY_DAYS,
      })
      .then((res) => {
        if (current) setResult({ forId: agentKeyId, data: res?.data?.data || null, error: false });
      })
      .catch(() => {
        if (current) setResult({ forId: agentKeyId, data: null, error: true });
      });
    return () => {
      current = false;
    };
  }, [open, agentKeyId]);

  const loading = !result || result.forId !== agentKeyId;
  const error = !loading && result.error;
  const data = loading ? null : result.data;
  const s = data?.summary;
  const wouldBlock = s?.would_block_count ?? 0;
  const wouldNeedApproval = s?.would_need_approval_count ?? 0;

  return (
    <Drawer anchor="right" open={open} onClose={onClose}>
      <Box sx={{ width: 520, maxWidth: "100vw", p: "24px" }}>
        <Stack
          direction="row"
          sx={{
            justifyContent: "space-between",
            alignItems: "center",
            mb: "4px",
          }}
        >
          <Typography sx={{ fontSize: 16, fontWeight: 600 }}>Agent activity</Typography>
          <IconButton size="small" onClick={onClose} aria-label="Close">
            <X size={16} />
          </IconButton>
        </Stack>
        <Typography sx={{ fontSize: 13, color: palette.text.tertiary, mb: "20px" }}>
          {fill(tr("{name} · last {days} days"), {
            name: agentKeyName || tr("This agent"),
            days: ACTIVITY_DAYS,
          })}
        </Typography>

        {loading ? (
          <CustomizableSkeleton variant="rectangular" width="100%" height={360} />
        ) : error ? (
          <EmptyState icon={X} message="Failed to load agent activity" />
        ) : !s || s.total_calls === 0 ? (
          <EmptyState icon={X} message="No activity recorded for this agent yet" />
        ) : (
          <Stack
            sx={{
              gap: "24px",
            }}
          >
            {/* Summary */}
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "repeat(2, 1fr)", sm: "repeat(3, 1fr)" },
                gap: "8px",
              }}
            >
              <StatCard
                title="Tool calls"
                value={s.total_calls}
                Icon={Activity}
                subtitle={
                  s.last_active
                    ? fill(tr("Last active {date}"), { date: formatDate(s.last_active) })
                    : undefined
                }
              />
              <StatCard title="Runs" value={s.runs} Icon={PlayCircle} />
              <StatCard title="Denied" value={s.denied} Icon={ShieldX} highlight={s.denied > 0} />
              <StatCard
                title="Would block"
                value={wouldBlock}
                Icon={ShieldAlert}
                subtitle={
                  wouldNeedApproval > 0
                    ? fill(tr("{count} would need approval"), { count: wouldNeedApproval })
                    : undefined
                }
              />
              <StatCard title="Approvals" value={s.approvals} Icon={UserCheck} />
              <StatCard
                title="Errors"
                value={s.errors}
                Icon={AlertTriangle}
                highlight={s.errors > 0}
              />
              <StatCard title="Avg latency" value={`${s.avg_latency_ms} ms`} Icon={Clock} />
            </Box>

            <Divider />

            {/* Per-tool breakdown */}
            <Box>
              <Typography sx={labelSx}>Tools used</Typography>
              <Stack
                sx={{
                  gap: "6px",
                }}
              >
                {data!.by_tool.map((t) => (
                  <Stack
                    key={t.tool_name}
                    direction="row"
                    sx={{
                      justifyContent: "space-between",
                      alignItems: "center",
                      p: "8px 12px",
                      borderRadius: radiusPx.sm,
                      border: `1px solid ${palette.border.light}`,
                    }}
                  >
                    <Typography sx={{ fontSize: 13, fontFamily: "monospace" }}>
                      {t.tool_name}
                    </Typography>
                    <Stack
                      direction="row"
                      sx={{
                        gap: "8px",
                        alignItems: "center",
                      }}
                    >
                      <Typography
                        sx={{
                          fontSize: 13,
                          fontVariantNumeric: "tabular-nums",
                          color: palette.text.tertiary,
                        }}
                      >
                        {t.count === 1
                          ? tr("1 call")
                          : fill(tr("{count} calls"), { count: t.count })}
                      </Typography>
                      {t.denied > 0 && (
                        <Chip
                          label={fill(tr("{count} denied"), { count: t.denied })}
                          backgroundColor={palette.status.error.bg}
                          textColor={palette.status.error.text}
                        />
                      )}
                      {(t.would_block_count ?? 0) > 0 && (
                        <Chip
                          label={fill(tr("{count} would block"), {
                            count: t.would_block_count ?? 0,
                          })}
                          backgroundColor={MCP_STATUS_COLORS.would_block.bg}
                          textColor={MCP_STATUS_COLORS.would_block.text}
                        />
                      )}
                      {(t.would_need_approval_count ?? 0) > 0 && (
                        <Chip
                          label={fill(tr("{count} would need approval"), {
                            count: t.would_need_approval_count ?? 0,
                          })}
                          backgroundColor={MCP_STATUS_COLORS.would_need_approval.bg}
                          textColor={MCP_STATUS_COLORS.would_need_approval.text}
                        />
                      )}
                    </Stack>
                  </Stack>
                ))}
              </Stack>
            </Box>

            <Divider />

            {/* Recent calls with provenance */}
            <Box>
              <Typography sx={labelSx}>Recent activity</Typography>
              <Stack
                sx={{
                  gap: "6px",
                }}
              >
                {data!.recent.map((r) => {
                  const colors = MCP_STATUS_COLORS[r.result_status] || MCP_STATUS_FALLBACK;
                  return (
                    <Box
                      key={r.id}
                      sx={{
                        p: "8px 12px",
                        borderRadius: radiusPx.sm,
                        border: `1px solid ${palette.border.light}`,
                      }}
                    >
                      <Stack
                        direction="row"
                        sx={{
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "8px",
                        }}
                      >
                        <Typography sx={{ fontSize: 13, fontFamily: "monospace" }}>
                          {r.tool_name}
                        </Typography>
                        <Chip
                          label={formatMcpStatus(r.result_status)}
                          backgroundColor={colors.bg}
                          textColor={colors.text}
                        />
                      </Stack>
                      <Stack
                        direction="row"
                        sx={{
                          justifyContent: "space-between",
                          alignItems: "center",
                          mt: "2px",
                        }}
                      >
                        <Typography sx={{ fontSize: 11, color: palette.text.tertiary }}>
                          {formatDate(r.created_at)}
                        </Typography>
                        {r.matched_rule_name && (
                          <Typography
                            sx={{
                              fontSize: 11,
                              color: palette.status.warning.text,
                              fontWeight: 600,
                            }}
                          >
                            {fill(tr("Rule: {name}"), { name: r.matched_rule_name })}
                          </Typography>
                        )}
                      </Stack>
                    </Box>
                  );
                })}
              </Stack>
            </Box>
          </Stack>
        )}
      </Box>
    </Drawer>
  );
}
