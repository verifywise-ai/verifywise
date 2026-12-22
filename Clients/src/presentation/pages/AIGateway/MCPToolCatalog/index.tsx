import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Box, ButtonBase, Typography, Stack, IconButton } from "@mui/material";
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
import Alert from "../../../components/Alert";
import Toggle from "../../../components/Inputs/Toggle";
import { EmptyState } from "../../../components/EmptyState";
import EmptyStateTip from "../../../components/EmptyState/EmptyStateTip";
import Select from "../../../components/Inputs/Select";
import StandardModal from "../../../components/Modals/StandardModal";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { getGatewayErrorText } from "../../../../application/utils/apiErrorReason";
import { useIsAdmin } from "../../../../application/hooks/useIsAdmin";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill, pluralKey } from "../../../../i18n/fill";
import palette from "../../../themes/palette";
import { palette as vwPalette, radiusPx, risk as riskTokens } from "../../../themes/palette";
import { cameFromMcpServers, useCardSx } from "../shared";
import MCPTable from "../MCPTable";
import CustomizableSkeleton from "../../../components/Skeletons";
import ApproveAllModal from "./ApproveAllModal";
import ReviewStateChip from "./ReviewStateChip";
import ToolReviewDrawer from "./ToolReviewDrawer";
import { showHidden } from "./definitionDiff";
import { RISK_LEVEL_ITEMS, reviewChip, type MCPTool } from "./toolReview";

// ─── Types ───────────────────────────────────────────────────────────────────

interface EditForm {
  risk_level: string;
  requires_approval: boolean;
}

const EMPTY_FORM: EditForm = {
  risk_level: "low",
  requires_approval: false,
};

const RISK_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  low: riskTokens.low,
  medium: riskTokens.medium,
  high: riskTokens.high,
  critical: riskTokens.critical,
};

// ─── Component ───────────────────────────────────────────────────────────────

export default function MCPToolCatalogPage() {
  const cardSx = useCardSx();
  const { t, lang } = useTranslation();
  const isAdmin = useIsAdmin();
  const navigate = useNavigate();
  const location = useLocation();
  // Only the MCP servers page sends this state, so the back link never points
  // at a page the user did not come from. Filter changes carry it forward.
  const fromMcpServers = cameFromMcpServers(location.state);
  const [tools, setTools] = useState<MCPTool[]>([]);
  const [servers, setServers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters. The server filter (?server=<id>) and the review filter (?review=1)
  // live in the URL so the MCP servers page can link straight to them.
  const [searchParams, setSearchParams] = useSearchParams();
  const serverParam = searchParams.get("server") ?? "";
  const setUrlFilter = (name: "server" | "review", value: string) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(name, value);
        else next.delete(name);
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

  // Definition review. Both hold the tools as listed when they were opened, so
  // the hash that is sent always belongs to the definition that was shown.
  const [reviewTool, setReviewTool] = useState<MCPTool | null>(null);
  const [approveAllTools, setApproveAllTools] = useState<MCPTool[] | null>(null);
  const [alert, setAlert] = useState<{
    variant: "success" | "warning";
    title: string;
  } | null>(null);
  const alertTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(alertTimer.current), []);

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

  const serverTools = useMemo(
    () => (filterServer ? tools.filter((tool) => String(tool.server_id) === filterServer) : tools),
    [tools, filterServer],
  );
  const toReview = useMemo(() => serverTools.filter((tool) => tool.needs_review), [serverTools]);
  const approvable = toReview.filter((tool) => tool.offered_hash);
  // With nothing left to review, ?review=1 shows every tool instead of an empty page.
  const reviewOnly = searchParams.get("review") === "1" && toReview.length > 0;

  const filteredTools = useMemo(() => {
    let result = reviewOnly ? toReview : serverTools;
    if (filterRisk) {
      result = result.filter((tool) => tool.risk_level === filterRisk);
    }
    return [...result].sort((a, b) => Number(!!b.needs_review) - Number(!!a.needs_review));
  }, [reviewOnly, toReview, serverTools, filterRisk]);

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

  const finishReview = (variant: "success" | "warning", title: string) => {
    setReviewTool(null);
    setApproveAllTools(null);
    clearTimeout(alertTimer.current);
    setAlert({ variant, title });
    alertTimer.current = setTimeout(() => setAlert(null), 6000);
    loadData();
  };

  // Tool names go in the title: Alert translates its body and turns links in it
  // into a copy button, and the names are text from outside.
  const handleStale = (toolNames: string[]) => {
    const message = t("The definition changed. Reload and review it again");
    const names = showHidden(toolNames.join(", "));
    finishReview("warning", names ? `${message}: ${names}` : message);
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

  const renderReviewState = (tool: MCPTool) => {
    const chip = reviewChip(t, tool);
    if (!chip) return null;
    // An approved tool has nothing to decide, so its chip is not a button.
    if (!isAdmin || tool.accepted_at_upgrade) return <ReviewStateChip tool={tool} />;
    return (
      <ButtonBase
        disableRipple
        onClick={(e) => {
          e.stopPropagation();
          setReviewTool(tool);
        }}
        aria-label={fill(t("{state}, review {tool}"), {
          state: chip.label,
          tool: showHidden(tool.tool_name),
        })}
        data-testid={`review-tool-${tool.id}`}
        sx={{
          "borderRadius": radiusPx.pill,
          "&:focus-visible": { outline: `2px solid ${palette.brand.primary}` },
        }}
      >
        <ReviewStateChip tool={tool} />
      </ButtonBase>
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
        ...(isAdmin ? [{ label: "", width: 50, align: "right" as const }] : []),
      ]}
      rows={serverTools}
      rowKey={(tool) => tool.id}
      onRowClick={isAdmin ? openEditModal : undefined}
      renderRow={(tool) => [
        <Box>
          <Stack direction="row" alignItems="center" gap="8px">
            <Wrench size={14} strokeWidth={1.5} color={palette.text.tertiary} />
            <Typography data-vw-no-translate="true" sx={{ fontSize: 13, fontWeight: 500 }}>
              {showHidden(tool.tool_name)}
            </Typography>
            {renderReviewState(tool)}
          </Stack>
          {tool.agent_name && (
            <Typography
              data-vw-no-translate="true"
              sx={{ fontSize: 12, color: palette.text.tertiary, mt: "2px", ml: "22px" }}
            >
              {showHidden(tool.agent_name)}
            </Typography>
          )}
        </Box>,
        renderRiskBadge(tool.risk_level),
        <Typography data-vw-no-translate="true" sx={{ fontSize: 12, color: palette.text.tertiary }}>
          {tool.description ? showHidden(tool.description) : "—"}
        </Typography>,
        <Box
          sx={{ display: "flex", justifyContent: "center" }}
          onClick={(e) => e.stopPropagation()}
        >
          {isAdmin ? (
            <Toggle
              checked={tool.requires_approval}
              onChange={() => handleToggleApproval(tool)}
              size="small"
            />
          ) : (
            <Typography sx={{ fontSize: 12 }}>
              {tool.requires_approval ? t("Yes") : t("No")}
            </Typography>
          )}
        </Box>,
        ...(isAdmin
          ? [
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
            ]
          : []),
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
      {alert && (
        <Alert
          variant={alert.variant}
          title={alert.title}
          body=""
          isToast
          onClick={() => setAlert(null)}
        />
      )}

      {!loading && !loadError && toReview.length > 0 && (
        <Stack
          direction="row"
          alignItems="center"
          gap="12px"
          data-testid="mcp-tools-review-banner"
          sx={{
            mb: "16px",
            p: "8px 16px",
            bgcolor: palette.status.warning.bg,
            border: `1px solid ${palette.status.warning.border}`,
            borderRadius: radiusPx.sm,
          }}
        >
          <Typography
            sx={{ fontSize: 13, fontWeight: 500, color: palette.status.warning.text, mr: "auto" }}
          >
            {fill(
              t(
                pluralKey(
                  lang,
                  toReview.length,
                  "{count} tool needs review",
                  "{count} tools need review",
                ),
              ),
              { count: toReview.length },
            )}
          </Typography>
          <CustomizableButton
            variant="outlined"
            text={reviewOnly ? t("Show all") : t("Review")}
            onClick={() => setUrlFilter("review", reviewOnly ? "" : "1")}
            testId="mcp-tools-review-filter"
          />
          {isAdmin && filterServer && approvable.length > 1 && (
            <CustomizableButton
              text={t("Approve all")}
              onClick={() => setApproveAllTools(approvable)}
              testId="mcp-tools-approve-all"
            />
          )}
        </Stack>
      )}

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
              onChange={(e) => setUrlFilter("server", e.target.value as string)}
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

      <ToolReviewDrawer
        tool={reviewTool}
        onClose={() => setReviewTool(null)}
        onDecided={(decision) =>
          finishReview(
            "success",
            fill(
              decision === "approve"
                ? t("Definition approved: {tool}")
                : t("Definition rejected: {tool}"),
              { tool: showHidden(reviewTool?.tool_name ?? "") },
            ),
          )
        }
        onStale={handleStale}
      />
      {approveAllTools && (
        <ApproveAllModal
          serverId={approveAllTools[0].server_id}
          serverName={serverMap[approveAllTools[0].server_id]}
          tools={approveAllTools}
          onClose={() => setApproveAllTools(null)}
          onApproved={() => finishReview("success", t("Definitions approved"))}
          onStale={handleStale}
        />
      )}

      {/* Edit Tool Modal */}
      <StandardModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Edit tool settings"
        description={
          editingTool
            ? `Configure risk level and approval for "${showHidden(editingTool.tool_name)}"`
            : ""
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
              <Typography data-vw-no-translate="true" sx={{ fontSize: 13, fontWeight: 500 }}>
                {showHidden(editingTool.tool_name)}
              </Typography>
              {editingTool.description && (
                <Typography
                  data-vw-no-translate="true"
                  sx={{ fontSize: 12, color: palette.text.tertiary, mt: "4px" }}
                >
                  {showHidden(editingTool.description)}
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

          <Box>
            <Select
              id="risk-level"
              label="Risk level"
              placeholder="Select risk level"
              value={form.risk_level}
              items={RISK_LEVEL_ITEMS}
              onChange={(e) => setForm((p) => ({ ...p, risk_level: e.target.value as string }))}
              getOptionValue={(item) => item._id}
            />
            <Typography sx={{ fontSize: 12, color: palette.text.tertiary, mt: "6px" }}>
              Tool roles reach this tool only when their highest risk level is at or above this one.
            </Typography>
          </Box>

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
