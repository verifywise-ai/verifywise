import { useState, useMemo, memo, useCallback, useEffect, type ReactNode } from "react";
import { Stack, IconButton, Box } from "@mui/material";
import { useNavigate, useLocation } from "react-router";
import { useSelector } from "react-redux";
import { useQueryClient } from "@tanstack/react-query";
import { Search, Zap, WorkflowIcon, Package, ClipboardList } from "lucide-react";
import VWTooltip from "../VWTooltip";
import RequestorApprovalModal from "../Modals/RequestorApprovalModal";
import { ApprovalButton } from "./ApprovalButton";
import NotificationBell from "../NotificationBell";
import {
  getPendingApprovals,
  getMyApprovalRequests,
} from "../../../application/repository/approvalRequest.repository";
import { getAppModuleFromPath, isGlobalPath } from "../../../application/utils/appModule";
import { onApprovalRequestsChanged } from "../../../application/events/approvalRequestEvents";
import type { RootState } from "../../../application/redux/store";
import { actionButtonsStyles } from "./style";
import "./icon-shake.css";
import { HOME_QUEUE_QUERY_KEY } from "../../../application/hooks/useHomeQueue";
import { useCan } from "../../../application/hooks/useCan";
import { radiusPx } from "../../themes/palette";

interface DashboardActionButtonsProps {
  hideOnMainDashboard?: boolean;
}

function KeyboardBadge({ children }: { children: ReactNode }) {
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "rgba(255, 255, 255, 0.15)",
        borderRadius: radiusPx.sm,
        padding: "2px 6px",
        fontSize: "12px",
        fontWeight: 500,
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        minWidth: "22px",
      }}
    >
      {children}
    </Box>
  );
}

function WiseSearchTooltipContent({ isMac }: { isMac: boolean }) {
  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5 }}>
        <KeyboardBadge>{isMac ? "⌘" : "Ctrl"}</KeyboardBadge>
        <KeyboardBadge>K</KeyboardBadge>
      </Box>
      <Box sx={{ color: "rgba(255, 255, 255, 0.85)", fontSize: "13px", lineHeight: 1.5 }}>
        Search across all projects, tasks, vendors, policies, and more in your workspace.
      </Box>
    </Box>
  );
}

export const DashboardActionButtons = memo(function DashboardActionButtons({
  hideOnMainDashboard = true,
}: DashboardActionButtonsProps) {
  const navigate = useNavigate();
  const location = useLocation();
  // Intake forms: every write and review action on the page needs intakeForm.edit.
  const canManageIntake = useCan("intakeForm.edit");
  const canManageWorkflows = useCan("approvalWorkflow.admin");
  const canManageExtensions = useCan("extension.admin");

  // Detect if user is on Mac for keyboard shortcuts
  const isMac = useMemo(() => {
    if (typeof navigator !== "undefined") {
      return (
        navigator.platform?.toLowerCase().includes("mac") ||
        navigator.userAgent?.toLowerCase().includes("mac")
      );
    }
    return false;
  }, []);

  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);

  // Check if we're on the main dashboard - memoized to prevent unnecessary re-renders
  const isMainDashboard = useMemo(
    () => location.pathname === "/" || location.pathname === "",
    [location.pathname],
  );
  // Tenant chrome (approvals, notifications, etc.) has no place in the
  // super-admin module — its API calls target the caller's org, which a
  // pure SuperAdmin doesn't have.
  const isSuperAdminRoute = location.pathname.startsWith("/super-admin");

  // Intake forms belong to the Governance ("main") module only. Global pages
  // (Settings, Event tracker) keep the module the user came from.
  const activeModule = useSelector((state: RootState) => state.ui.appModule?.active ?? "main");
  const isGovernanceModule = useMemo(
    () =>
      (isGlobalPath(location.pathname) ? activeModule : getAppModuleFromPath(location.pathname)) ===
      "main",
    [location.pathname, activeModule],
  );

  const shouldHide = (hideOnMainDashboard && isMainDashboard) || isSuperAdminRoute;

  const handleOpenCommandPalette = useCallback(() => {
    const event = new KeyboardEvent("keydown", {
      key: "k",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(event);
  }, []);

  const baseStyles = {
    "width": "32px",
    "height": "32px",
    "borderRadius": radiusPx.sm,
    "transition": "all 0.2s ease",
    "&:hover svg": {
      animation: "icon-shake 400ms ease-in-out",
    },
  };

  const [totalApprovalCount, setTotalApprovalCount] = useState(0);

  // A decision made in the modal also takes the request off Home.
  const queryClient = useQueryClient();

  // Function to fetch approval counts
  const fetchApprovalCounts = useCallback(async () => {
    try {
      const [approvalsResponse, myRequestsResponse] = await Promise.all([
        getPendingApprovals(),
        getMyApprovalRequests(),
      ]);

      const approvalsCount = approvalsResponse?.data?.length || 0;
      const myRequestsCount = myRequestsResponse?.data?.length || 0;

      setTotalApprovalCount(approvalsCount + myRequestsCount);
    } catch (error) {
      console.error("Failed to fetch approval counts:", error);
      setTotalApprovalCount(0);
    }
  }, []);

  const handleApprovalsRefresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: HOME_QUEUE_QUERY_KEY });
    return fetchApprovalCounts();
  }, [queryClient, fetchApprovalCounts]);

  // Initial fetch on mount (skip on super-admin routes — no org context)
  useEffect(() => {
    if (isSuperAdminRoute) return;
    fetchApprovalCounts();
  }, [fetchApprovalCounts, isSuperAdminRoute]);

  // A request decided outside this bar's own modal (Approval workflows page,
  // opened from a Home link) changes the count too.
  useEffect(() => {
    if (isSuperAdminRoute) return undefined;
    return onApprovalRequestsChanged(fetchApprovalCounts);
  }, [fetchApprovalCounts, isSuperAdminRoute]);

  return (
    <Stack
      direction="row"
      spacing={1}
      sx={{
        alignItems: "center",
        visibility: shouldHide ? "hidden" : "visible",
        opacity: shouldHide ? 0 : 1,
        pointerEvents: shouldHide ? "none" : "auto",
        transition: "opacity 0.2s ease",
      }}
    >
      {/* Wise Search */}
      <VWTooltip
        header="Wise Search"
        content={<WiseSearchTooltipContent isMac={isMac} />}
        placement="bottom"
        maxWidth={280}
      >
        <IconButton
          size="small"
          onClick={handleOpenCommandPalette}
          aria-label="Open Wise Search"
          sx={{ ...baseStyles, ...actionButtonsStyles.search }}
        >
          <Search size={16} />
        </IconButton>
      </VWTooltip>

      {/* Notifications Bell */}
      <NotificationBell />

      <ApprovalButton
        label="Approval requests"
        count={totalApprovalCount}
        onClick={() => {
          setIsRequestModalOpen(true);
          // Refresh count when modal is opened to ensure it's up-to-date
          fetchApprovalCounts();
        }}
      />

      {/* Approval workflows */}
      {canManageWorkflows && (
        <VWTooltip
          header="Approval Workflows"
          content={
            "Define multi-step review and sign-off chains that run automatically when items need approval."
          }
          placement="bottom"
          maxWidth={200}
        >
          <span>
            <IconButton
              size="small"
              onClick={() => navigate("/approval-workflows")}
              aria-label="Approval workflows"
              sx={{ ...baseStyles, ...actionButtonsStyles.approval_workflows }}
            >
              <WorkflowIcon size={16} strokeWidth={2} />
            </IconButton>
          </span>
        </VWTooltip>
      )}

      {/* Intake forms (Governance module only) */}
      {canManageIntake && isGovernanceModule && (
        <VWTooltip
          header="Intake forms"
          content={"Create and manage intake forms for external submissions."}
          placement="bottom"
          maxWidth={200}
        >
          <span>
            <IconButton
              size="small"
              onClick={() => navigate("/intake-forms")}
              aria-label="Intake forms"
              sx={{ ...baseStyles, ...actionButtonsStyles.approval_workflows }}
            >
              <ClipboardList size={16} strokeWidth={2} />
            </IconButton>
          </span>
        </VWTooltip>
      )}

      {/* Extensions */}
      <VWTooltip
        header="Extensions"
        content={
          canManageExtensions
            ? "Enable or disable extensions for your organization."
            : "Admin access required."
        }
        placement="bottom"
        maxWidth={200}
      >
        <span>
          <IconButton
            size="small"
            onClick={canManageExtensions ? () => navigate("/extensions") : undefined}
            disabled={!canManageExtensions}
            aria-label="Extensions"
            sx={{ ...baseStyles, ...actionButtonsStyles.integrations }}
          >
            <Package size={16} />
          </IconButton>
        </span>
      </VWTooltip>

      {/* Automations */}
      <VWTooltip
        header="Automations"
        content="Set up automated workflows."
        placement="bottom"
        maxWidth={200}
      >
        <IconButton
          size="small"
          onClick={() => navigate("/automations")}
          aria-label="Automations"
          sx={{ ...baseStyles, ...actionButtonsStyles.automations }}
        >
          <Zap size={16} />
        </IconButton>
      </VWTooltip>

      <RequestorApprovalModal
        isOpen={isRequestModalOpen}
        onClose={() => setIsRequestModalOpen(false)}
        onRefresh={handleApprovalsRefresh}
      />
    </Stack>
  );
});

DashboardActionButtons.displayName = "DashboardActionButtons";
