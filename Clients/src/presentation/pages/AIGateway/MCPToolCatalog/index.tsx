import { useState, useEffect, useCallback, useMemo } from "react";
import { Box, Typography, Stack, IconButton } from "@mui/material";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import {
  ArrowLeft,
  Wrench,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  RotateCcw,
  SearchX,
} from "lucide-react";
import Toggle from "../../../components/Inputs/Toggle";
import { EmptyState } from "../../../components/EmptyState";
import EmptyStateTip from "../../../components/EmptyState/EmptyStateTip";
import Select from "../../../components/Inputs/Select";
import StandardModal from "../../../components/Modals/StandardModal";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { getGatewayErrorText } from "../../../../application/utils/apiErrorReason";
import palette from "../../../themes/palette";
import { palette as vwPalette, radiusPx } from "../../../themes/palette";
import { cameFromMcpServers, useCardSx } from "../shared";
import MCPTable from "../MCPTable";
import CustomizableSkeleton from "../../../components/Skeletons";

// ─── Types ───────────────────────────────────────────────────────────────────

interface MCPTool {
  id: number;
  server_id: number;
  server_name?: string;
  tool_name: string;
  /** The exact name agents see, built by the gateway; never rebuilt here. */
  agent_name?: string;
  description: string | null;
  risk_level: "low" | "medium" | "high" | "critical";
  requires_approval: boolean;
  input_schema: Record<string, any> | null;
  is_active: boolean;
  created_at: string;
}

interface EditForm {
  risk_level: string;
  requires_approval: boolean;
}

const EMPTY_FORM: EditForm = {
  risk_level: "low",
  requires_approval: false,
};

const RISK_LEVEL_ITEMS = [
  { _id: "low", name: "Low" },
  { _id: "medium", name: "Medium" },
  { _id: "high", name: "High" },
  { _id: "critical", name: "Critical" },
];

const RISK_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  low: {
    bg: vwPalette.status.success.bg,
    text: vwPalette.status.success.text,
    border: vwPalette.status.success.border,
  },
  medium: {
    bg: vwPalette.status.warning.bg,
    text: vwPalette.risk.high.text,
    border: vwPalette.status.warning.border,
  },
  high: {
    bg: vwPalette.accent.red.bg,
    text: vwPalette.status.error.text,
    border: vwPalette.status.error.border,
  },
  critical: {
    bg: vwPalette.accent.red.bg,
    text: vwPalette.status.error.text,
    border: vwPalette.status.error.border,
  },
};

// ─── Component ───────────────────────────────────────────────────────────────

export default function MCPToolCatalogPage() {
  const cardSx = useCardSx();
  const navigate = useNavigate();
  const location = useLocation();
  // Only the MCP servers page sends this state, so the back link never points
  // at a page the user did not come from. Filter changes carry it forward.
  const fromMcpServers = cameFromMcpServers(location.state);
  const [tools, setTools] = useState<MCPTool[]>([]);
  const [servers, setServers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters. The server filter lives in the URL (?server=<id>) so the
  // MCP servers page can link straight to one server's tools.
  const [searchParams, setSearchParams] = useSearchParams();
  const serverParam = searchParams.get("server") ?? "";
  const setFilterServer = (value: string) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set("server", value);
        else next.delete("server");
        return next;
      },
      { replace: true, state: location.state },
    );
  const [filterRisk, setFilterRisk] = useState("");

  // Edit modal
  const [editingTool, setEditingTool] = useState<MCPTool | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState<EditForm>({ ...EMPTY_FORM });

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [toolsRes, serversRes] = await Promise.all([
        apiServices.get<Record<string, any>>("/ai-gateway/mcp/tools"),
        apiServices.get<Record<string, any>>("/ai-gateway/mcp/servers"),
      ]);
      setTools(toolsRes?.data?.tools || []);
      setServers(serversRes?.data?.servers || []);
    } catch {
      setLoadError("Failed to load MCP tools. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ─── Derived data ──────────────────────────────────────────────────────────

  const serverMap = useMemo(() => {
    const map: Record<number, string> = {};
    for (const s of servers) {
      map[s.id] = s.name || s.server_name || `Server #${s.id}`;
    }
    return map;
  }, [servers]);

  const serverFilterItems = useMemo(
    () => [
      { _id: "", name: "All servers" },
      ...servers.map((s) => ({
        _id: String(s.id),
        name: s.name || s.server_name || `Server #${s.id}`,
      })),
    ],
    [servers],
  );

  const riskFilterItems = useMemo(
    () => [{ _id: "", name: "All risk levels" }, ...RISK_LEVEL_ITEMS],
    [],
  );

  // An id that matches no server (deleted, or a typo in the URL) means "All servers".
  const filterServer = servers.some((s) => String(s.id) === serverParam) ? serverParam : "";

  const filteredTools = useMemo(() => {
    let result = tools;
    if (filterServer) {
      result = result.filter((t) => String(t.server_id) === filterServer);
    }
    if (filterRisk) {
      result = result.filter((t) => t.risk_level === filterRisk);
    }
    return result;
  }, [tools, filterServer, filterRisk]);

  // Group tools by server
  const groupedTools = useMemo(() => {
    const groups: Record<string, MCPTool[]> = {};
    for (const tool of filteredTools) {
      const serverName =
        tool.server_name || serverMap[tool.server_id] || `Server #${tool.server_id}`;
      if (!groups[serverName]) groups[serverName] = [];
      groups[serverName].push(tool);
    }
    return groups;
  }, [filteredTools, serverMap]);

  // ─── Handlers ──────────────────────────────────────────────────────────────

  const openEditModal = (tool: MCPTool) => {
    setEditingTool(tool);
    setForm({
      risk_level: tool.risk_level || "low",
      requires_approval: tool.requires_approval || false,
    });
    setFormError("");
    setIsModalOpen(true);
  };

  const handleSubmit = async () => {
    if (!editingTool) return;
    setIsSubmitting(true);
    setFormError("");

    try {
      await apiServices.patch(`/ai-gateway/mcp/tools/${editingTool.id}`, {
        risk_level: form.risk_level,
        requires_approval: form.requires_approval,
      });
      setIsModalOpen(false);
      setEditingTool(null);
      await loadData();
    } catch (err: any) {
      setFormError(getGatewayErrorText(err, "Failed to update tool"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleApproval = async (tool: MCPTool) => {
    try {
      await apiServices.patch(`/ai-gateway/mcp/tools/${tool.id}`, {
        requires_approval: !tool.requires_approval,
      });
      await loadData();
    } catch {
      // Silently handle
    }
  };

  // ─── Render helpers ────────────────────────────────────────────────────────

  const renderRiskBadge = (level: string) => {
    const colors = RISK_COLORS[level] || RISK_COLORS.low;
    return (
      <Box
        component="span"
        sx={{
          display: "inline-flex",
          alignItems: "center",
          height: 22,
          px: "8px",
          borderRadius: radiusPx.sm,
          border: `1px solid ${colors.border}`,
          backgroundColor: colors.bg,
          fontSize: 11,
          fontWeight: 500,
          color: colors.text,
          whiteSpace: "nowrap",
          lineHeight: 1,
          textTransform: "capitalize",
        }}
      >
        {level}
      </Box>
    );
  };

  const renderToolTable = (serverTools: MCPTool[]) => (
    <MCPTable
      id={`mcp-tools-table-${serverTools[0]?.server_id ?? "x"}`}
      columns={[
        { label: "Tool", width: 220 },
        { label: "Risk", width: 90 },
        { label: "Description" },
        { label: "Approval", width: 110, align: "center" },
        { label: "", width: 50, align: "right" },
      ]}
      rows={serverTools}
      rowKey={(tool) => tool.id}
      onRowClick={(tool) => openEditModal(tool)}
      renderRow={(tool) => [
        <Box>
          <Stack direction="row" alignItems="center" gap="8px">
            <Wrench size={14} strokeWidth={1.5} color={palette.text.tertiary} />
            <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{tool.tool_name}</Typography>
          </Stack>
          {tool.agent_name && (
            <Typography sx={{ fontSize: 12, color: palette.text.tertiary, mt: "2px", ml: "22px" }}>
              {tool.agent_name}
            </Typography>
          )}
        </Box>,
        renderRiskBadge(tool.risk_level),
        <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
          {tool.description || "—"}
        </Typography>,
        <Box
          sx={{ display: "flex", justifyContent: "center" }}
          onClick={(e) => e.stopPropagation()}
        >
          <Toggle
            checked={tool.requires_approval}
            onChange={() => handleToggleApproval(tool)}
            size="small"
          />
        </Box>,
        <Box
          sx={{ display: "flex", justifyContent: "flex-end" }}
          onClick={(e) => e.stopPropagation()}
        >
          <IconButton
            size="small"
            onClick={() => openEditModal(tool)}
            sx={{ p: 0.5 }}
            aria-label="Edit tool"
          >
            <Pencil size={14} strokeWidth={1.5} color={palette.text.tertiary} />
          </IconButton>
        </Box>,
      ]}
    />
  );

  return (
    <PageHeaderExtended
      title="MCP Tools"
      description="View and manage all discovered MCP tools across your servers."
      tipBoxEntity="ai-gateway-mcp-tools"
      helpArticlePath="ai-gateway/mcp-tools"
      backButton={
        fromMcpServers ? (
          <CustomizableButton
            text="Back to MCP servers"
            // The servers page is the previous history entry (filter changes
            // replace), so go back rather than push a new entry.
            onClick={() => navigate(-1)}
            variant="text"
            startIcon={<ArrowLeft size={16} />}
            testId="mcp-tools-back"
          />
        ) : undefined
      }
    >
      {/* Filters */}
      {!loading && tools.length > 0 && (
        <Stack direction="row" gap="12px" sx={{ mb: "16px" }}>
          <Box sx={{ minWidth: 200 }}>
            <Select
              id="filter-server"
              label=""
              placeholder="Filter by server"
              value={filterServer}
              items={serverFilterItems}
              onChange={(e) => setFilterServer(e.target.value as string)}
              getOptionValue={(item) => item._id}
            />
          </Box>
          <Box sx={{ minWidth: 160 }}>
            <Select
              id="filter-risk"
              label=""
              placeholder="Filter by risk"
              value={filterRisk}
              items={riskFilterItems}
              onChange={(e) => setFilterRisk(e.target.value as string)}
              getOptionValue={(item) => item._id}
            />
          </Box>
        </Stack>
      )}

      {loading ? (
        <CustomizableSkeleton variant="rectangular" width="100%" height={400} />
      ) : loadError ? (
        <EmptyState icon={AlertTriangle} message={loadError}>
          <CustomizableButton
            variant="outlined"
            text="Retry"
            icon={<RotateCcw size={16} />}
            onClick={loadData}
          />
        </EmptyState>
      ) : tools.length === 0 ? (
        <EmptyState
          icon={Wrench}
          message="No MCP tools discovered yet. Tools will appear here after servers are connected and their tools are fetched."
          showBorder
        >
          <EmptyStateTip
            icon={ShieldCheck}
            title="Manage tool risk levels"
            description="Each discovered tool can be assigned a risk level (low, medium, high). High-risk tools can require approval before execution."
          />
          <EmptyStateTip
            icon={AlertTriangle}
            title="Approval workflows"
            description="Require approval on sensitive tools so a person reviews them before the agent runs them."
          />
        </EmptyState>
      ) : filteredTools.length === 0 ? (
        <EmptyState
          icon={SearchX}
          message="No tools match the selected filters."
          showBorder={false}
        />
      ) : (
        <Stack gap="16px">
          {Object.entries(groupedTools).map(([serverName, serverTools]) => (
            <Box key={serverName} sx={cardSx}>
              <Typography sx={{ fontSize: 14, fontWeight: 600, mb: "12px" }}>
                {serverName}
                <Typography
                  component="span"
                  sx={{ fontSize: 12, color: palette.text.tertiary, ml: "8px" }}
                >
                  ({serverTools.length} tool{serverTools.length !== 1 ? "s" : ""})
                </Typography>
              </Typography>
              {renderToolTable(serverTools)}
            </Box>
          ))}
        </Stack>
      )}

      {/* Edit Tool Modal */}
      <StandardModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Edit tool settings"
        description={
          editingTool ? `Configure risk level and approval for "${editingTool.tool_name}"` : ""
        }
        onSubmit={handleSubmit}
        submitButtonText="Save changes"
        isSubmitting={isSubmitting}
        maxWidth="480px"
      >
        <Stack gap="16px">
          {editingTool && (
            <Box
              sx={{
                p: "12px 16px",
                bgcolor: palette.background.alt,
                borderRadius: radiusPx.sm,
                border: `1px solid ${palette.border.light}`,
              }}
            >
              <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                {editingTool.tool_name}
              </Typography>
              {editingTool.description && (
                <Typography sx={{ fontSize: 12, color: palette.text.tertiary, mt: "4px" }}>
                  {editingTool.description}
                </Typography>
              )}
              <Typography sx={{ fontSize: 11, color: palette.text.disabled, mt: "4px" }}>
                Server:{" "}
                {editingTool.server_name ||
                  serverMap[editingTool.server_id] ||
                  `#${editingTool.server_id}`}
              </Typography>
            </Box>
          )}

          <Select
            id="risk-level"
            label="Risk level"
            placeholder="Select risk level"
            value={form.risk_level}
            items={RISK_LEVEL_ITEMS}
            onChange={(e) => setForm((p) => ({ ...p, risk_level: e.target.value as string }))}
            getOptionValue={(item) => item._id}
          />
          <Typography sx={{ fontSize: 12, color: palette.text.tertiary, mt: "-8px" }}>
            Tool roles reach this tool only when their highest risk level is at or above this one.
          </Typography>

          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Box>
              <Typography sx={{ fontSize: 13 }}>Requires approval</Typography>
              <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                When enabled, tool invocations must be approved before execution.
              </Typography>
            </Box>
            <Toggle
              checked={form.requires_approval}
              onChange={() => setForm((p) => ({ ...p, requires_approval: !p.requires_approval }))}
            />
          </Stack>

          {form.risk_level === "high" && !form.requires_approval && (
            <Stack
              direction="row"
              alignItems="flex-start"
              gap="6px"
              sx={{
                p: "8px 12px",
                bgcolor: vwPalette.status.warning.bg,
                borderRadius: radiusPx.sm,
                border: `1px solid ${vwPalette.status.warning.border}`,
              }}
            >
              <ShieldAlert
                size={14}
                strokeWidth={1.5}
                color={vwPalette.risk.high.text}
                style={{ flexShrink: 0, marginTop: 2 }}
              />
              <Typography
                sx={{ fontSize: 12, color: vwPalette.status.warning.text, lineHeight: 1.5 }}
              >
                This tool is marked as high risk. Consider requiring approval so a person reviews it
                before it runs.
              </Typography>
            </Stack>
          )}

          {formError && (
            <Typography sx={{ fontSize: 12, color: palette.status.error.text }}>
              {formError}
            </Typography>
          )}
        </Stack>
      </StandardModal>
    </PageHeaderExtended>
  );
}
