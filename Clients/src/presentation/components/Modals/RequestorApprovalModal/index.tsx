import { Check, ChevronRight, User, Calendar, ClipboardCheck } from "lucide-react";

import {
  Box,
  Divider,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  Tooltip,
  Typography,
  Chip,
  AccordionSummary,
  Accordion,
  AccordionDetails,
} from "@mui/material";
import { CustomizableButton } from "../../button/customizable-button";
import TabContext from "@mui/lab/TabContext";
import TabPanel from "@mui/lab/TabPanel";
import {
  sidebarContainer,
  sidebarMenuStyle,
  sidebarInnerStack,
  listStyle,
  getAccordionStyleWithIndex,
  groupTypographyStyle,
  tooltipStyle,
  listItemButtonStyle,
  listItemTextStyle,
  horizontalDividerStyle,
  verticalDividerStyle,
  timelineContainer,
  stepCircleStyle,
  stepContainerStyle,
  stepDateStyle,
  stepTitleStyle,
  stepDividerStyle,
  stepDetailsStack,
  approverNameStyle,
  commentLabelStyle,
  commentTextStyle,
  commentFieldStyle,
  withdrawalBodyStyle,
} from "./style";
import StandardModal from "../StandardModal";
import { useTheme } from "@mui/material";
import type { FC } from "react";
import React, { useEffect, useRef, useState } from "react";
import {
  ApprovalStatus,
  ApprovalStepStatus,
} from "../../../../domain/enums/aiApprovalWorkflow.enum";
import DualButtonModal from "../../Dialogs/ConfirmationModal";
import Field from "../../Inputs/Field";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import {
  IMenuItemExtended,
  IRequestorApprovalProps,
  ITimelineApprover,
  ITimelineStep,
} from "src/domain/interfaces/i.approvalForkflow";
import TabBar, { TabItem } from "../../TabBar";
import {
  getPendingApprovals,
  getMyApprovalRequests,
  getApprovalRequestById,
  approveRequest,
  rejectRequest,
  withdrawRequest,
} from "../../../../application/repository/approvalRequest.repository";
import { logEngine } from "../../../../application/tools/log.engine";
import { showAlert } from "../../../../application/tools/alertUtils";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { useQueryClient } from "@tanstack/react-query";
import { useCaseApprovalWorkflowKeys } from "../../../../application/hooks/useUseCaseApprovalWorkflows";
import {
  approveMayHaveChangedEntity,
  getApproveOutcome,
  getApproveOutcomeMessage,
  type RequestAfterApprove,
} from "./approveOutcome";
import { EmptyState } from "../../EmptyState";
import DetailField from "./DetailField";
import EntityDetailsSection from "./EntityDetailsSection";
import { extractEntityDetails } from "./entityTypeConfig";
import { dispatchFileApprovalChanged } from "../../../../application/events/fileEvents";
import { dispatchPolicyApprovalChanged } from "../../../../application/events/policyEvents";
import { dispatchAiActionCompleted } from "../../../../application/events/aiActionEvents";
import CustomException from "../../../../infrastructure/exceptions/customException";
import Alert from "../../Alert";

type ValidationFieldError = { field: string; message: string };

function extractApprovalValidationErrors(error: unknown): ValidationFieldError[] {
  const collect = (errors: unknown): ValidationFieldError[] => {
    if (!Array.isArray(errors)) return [];
    return errors.filter(
      (entry): entry is ValidationFieldError =>
        Boolean(entry) &&
        typeof (entry as ValidationFieldError).field === "string" &&
        typeof (entry as ValidationFieldError).message === "string",
    );
  };

  if (error instanceof CustomException && error.status === 400) {
    return collect(error.response?.data?.errors ?? error.response?.errors);
  }

  const axiosBody = (
    error as { response?: { data?: { data?: { errors?: unknown }; errors?: unknown } } }
  )?.response?.data;
  return collect(axiosBody?.data?.errors ?? axiosBody?.errors);
}
import { accent, background, status, text, radiusPx } from "../../../themes/palette";

const getWorkflowChipProps = (value: string) => {
  const styles: Record<string, { bg: string; color: string }> = {
    [ApprovalStatus.APPROVED.toLowerCase()]: {
      bg: status.success.bg,
      color: accent.primary.text,
    },
    [ApprovalStatus.REJECTED.toLowerCase()]: {
      bg: status.error.bg,
      color: status.error.text,
    },
    [ApprovalStatus.PENDING.toLowerCase()]: {
      bg: status.warning.bg,
      color: status.warning.text,
    },
    overdue: {
      bg: status.error.bg,
      color: status.error.text,
    },
    escalated: {
      bg: accent.purple.bg,
      color: accent.purple.text,
    },
    withdrawn: {
      bg: status.default.bg,
      color: status.default.text,
    },
  };

  const style = styles[value.toLowerCase()] || {
    bg: `${background.surface}`,
    color: status.default.text,
  };

  return {
    label: value.charAt(0).toUpperCase() + value.slice(1),
    size: "small" as const,
    sx: {
      "backgroundColor": style.bg,
      "color": style.color,
      "fontWeight": 600,
      "fontSize": "11px",
      "textTransform": "uppercase",
      "letterSpacing": "0.5px",
      "borderRadius": radiusPx.sm,
      "height": "22px",
      "& .MuiChip-label": {
        padding: "0 8px",
      },
    },
  };
};

const RequestorApprovalModal: FC<IRequestorApprovalProps> = ({
  isOpen,
  onClose,
  onRefresh,
  initialRequestId = null,
}) => {
  const formatDate = useFormattedDate();
  const { t } = useTranslation();
  // A decision changes the approval status the use case overview shows.
  const queryClient = useQueryClient();
  const refreshUseCaseWorkflows = () =>
    void queryClient.invalidateQueries({ queryKey: useCaseApprovalWorkflowKeys.all });
  const [selectedItem, setSelectedItem] = useState<IMenuItemExtended | null>(null);
  const [comment, setComment] = useState<string>("");
  const [commentError, setCommentError] = useState<string | undefined>(undefined);
  const [actionToast, setActionToast] = useState<{
    variant: "success" | "info" | "warning" | "error";
    body: string;
  } | null>(null);
  const [isWithdrawConfirmationOpen, setIsWithdrawConfirmationOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    PENDING: true,
    COMPLETED: false,
  });
  const [activeTab, setActiveTab] = useState<string>("approvals");
  const [isProcessing, setIsProcessing] = useState(false);

  const [requestsToApprove, setRequestsToApprove] = useState<IMenuItemExtended[]>([]);
  const [myPendingRequests, setMyPendingRequests] = useState<IMenuItemExtended[]>([]);
  const [timelineData, setTimelineData] = useState<ITimelineStep[]>([]);
  // A linked request (initialRequestId) waits until both lists have loaded
  // since the modal opened: it may be in the second one. Each open is a new
  // load generation; a fetch reports the generation it finished for.
  const pendingInitialId = useRef<number | null>(null);
  const loadGeneration = useRef(0);
  const [loadedGeneration, setLoadedGeneration] = useState(-1);
  const [requestDetails, setRequestDetails] = useState<any>(null);

  const theme = useTheme();

  // Tab configuration
  const tabs: TabItem[] = [
    {
      label: "Pending my approval",
      value: "approvals",
      count: requestsToApprove.filter((r) => r.status === "pending").length,
    },
    {
      label: "My submissions",
      value: "pending",
      count: myPendingRequests.length,
    },
  ];

  const handleTabChange = (_event: React.SyntheticEvent, newValue: string) => {
    setActiveTab(newValue);
    setSelectedItem(null);
    setComment("");
    setCommentError(undefined);
  };

  const getOverallStatus = (): "approved" | "rejected" | "pending" | "withdrawn" => {
    if (selectedItem === undefined || selectedItem === null) {
      return "pending";
    }
    return selectedItem.status || "pending";
  };

  const handleGroupAccordionChange =
    (groupName: string) => (_: React.SyntheticEvent, isExpanded: boolean) => {
      setExpandedGroups((prev) => ({
        ...prev,
        [groupName]: isExpanded,
      }));
    };

  const handleApprovalActionError = (error: unknown, actionLabel: string) => {
    logEngine({
      type: "error",
      message: `Failed to ${actionLabel} request: ${error}`,
    });

    const fieldErrors = extractApprovalValidationErrors(error);
    const commentsError = fieldErrors.find((entry) => entry.field === "comments");
    const idError = fieldErrors.find((entry) => entry.field === "id");

    if (commentsError) {
      setCommentError(commentsError.message);
    }

    if (!commentsError) {
      const fallbackMessage =
        (error instanceof CustomException && error.message) ||
        idError?.message ||
        fieldErrors[0]?.message ||
        `Failed to ${actionLabel} request`;

      setActionToast({
        variant: "error",
        body:
          fallbackMessage === "Bad Request"
            ? `Failed to ${actionLabel} request. Please try again.`
            : fallbackMessage,
      });
    }
  };

  const handleApprove = async () => {
    if (!selectedItem?.id || isProcessing) {
      return;
    }

    const approvedRequestId = selectedItem.id;
    // The step this vote lands on, to tell the approver afterwards whether it
    // finished the step or is still waiting on other approvers.
    const votedStepId = timelineData.find(
      (step) => step.status !== ApprovalStepStatus.Completed,
    )?.id;
    setIsProcessing(true);
    setCommentError(undefined);
    try {
      await approveRequest({
        id: selectedItem.id,
        body: { comments: comment },
      });
    } catch (error) {
      handleApprovalActionError(error, "approve");
      setIsProcessing(false);
      return;
    }

    logEngine({
      type: "info",
      message: "Request approved successfully!",
    });

    // The vote is committed from here on. A failed refresh must not report
    // "Failed to approve": a retry would only get a 409.
    let approvedRequest: RequestAfterApprove | undefined;
    try {
      // Clear selected item before refreshing data so the auto-select picks the next item
      setSelectedItem(null);
      await fetchRequestsData();
      setComment("");
      setCommentError(undefined);

      // Refresh the count in the header
      onRefresh?.();
      refreshUseCaseWorkflows();

      // Check if the request is still pending after approval
      // If not, it means all steps are completed and we should close the modal
      const response = await getApprovalRequestById({ id: approvedRequestId });
      approvedRequest = response?.data;
    } catch (error) {
      logEngine({
        type: "error",
        message: `Refresh after approving request ${approvedRequestId} failed: ${error}`,
      });
    } finally {
      setIsProcessing(false);
    }

    showAlert({
      variant: "success",
      body: getApproveOutcomeMessage(getApproveOutcome(approvedRequest, votedStepId), t),
      isToast: true,
    });

    const entityChanged = approveMayHaveChangedEntity(approvedRequest);

    // If this was a file approval, dispatch event to refresh file lists
    if (entityChanged && requestDetails?.entityType === "file") {
      dispatchFileApprovalChanged({ status: "approved" });
    }

    // A policy's final approval sets it to Approved: refresh the policy pages.
    if (entityChanged && requestDetails?.entityType === "policy") {
      dispatchPolicyApprovalChanged({ policyId: requestDetails?.policyId, status: "approved" });
    }

    // If this was an AI write action (e.g. agent_create_risk), tell
    // any background page showing that entity's table to refetch.
    // The AI executor runs inside the approve transaction that completes
    // the last step, so by the time that call resolves the new row exists.
    if (entityChanged && requestDetails?.entityType === "ai_action") {
      dispatchAiActionCompleted({
        toolName: requestDetails?.aiToolName,
        status: "approved",
      });
    }

    if (approvedRequest?.status?.toLowerCase() === "approved") {
      onClose();
    }
  };

  const handleReject = async () => {
    if (!selectedItem?.id || isProcessing) return;

    setIsProcessing(true);
    setCommentError(undefined);
    try {
      await rejectRequest({
        id: selectedItem.id,
        body: { comments: comment },
      });

      logEngine({
        type: "info",
        message: "Request rejected successfully!",
      });

      // If this was a file rejection, dispatch event to refresh file lists
      if (requestDetails?.entityType === "file") {
        dispatchFileApprovalChanged({ status: "rejected" });
      }

      // A rejected policy request moves the policy back to Draft.
      if (requestDetails?.entityType === "policy") {
        dispatchPolicyApprovalChanged({ policyId: requestDetails?.policyId, status: "rejected" });
      }

      // Rejected AI actions still dispatch — the toolName lets a
      // listener clear any "pending" UI state if it kept any.
      if (requestDetails?.entityType === "ai_action") {
        dispatchAiActionCompleted({
          toolName: requestDetails?.aiToolName,
          status: "rejected",
        });
      }

      fetchRequestsData();
      setComment("");
      setCommentError(undefined);

      // Refresh the count in the header
      onRefresh?.();
      refreshUseCaseWorkflows();

      onClose();
    } catch (error) {
      handleApprovalActionError(error, "reject");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleWithdraw = async () => {
    if (!selectedItem?.id || isProcessing) return;

    setIsProcessing(true);
    try {
      setIsWithdrawConfirmationOpen(false);

      await withdrawRequest({ id: selectedItem.id });

      logEngine({
        type: "info",
        message: "Request withdrawn successfully!",
      });

      // A withdrawn policy request moves the policy back to Draft.
      if (requestDetails?.entityType === "policy") {
        dispatchPolicyApprovalChanged({ policyId: requestDetails?.policyId, status: "withdrawn" });
      }

      fetchRequestsData();

      // Refresh the count in the header
      onRefresh?.();
      refreshUseCaseWorkflows();

      onClose();
    } catch (error) {
      logEngine({
        type: "error",
        message: `Failed to withdraw request: ${error}`,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleWithdrawClick = () => {
    setIsWithdrawConfirmationOpen(true);
  };

  const handleWithdrawCancel = () => {
    setIsWithdrawConfirmationOpen(false);
  };

  const fetchRequestsData = async () => {
    const generation = loadGeneration.current;
    try {
      // Fetch requests to approve
      const approvalsResponse = await getPendingApprovals();
      const approvals = approvalsResponse?.data || [];
      setRequestsToApprove(
        approvals.map((req: any) => ({
          id: req.id,
          name: req.request_name,
          path: `/approval-requests/${req.id}`,
          status: req.status?.toLowerCase() || "pending",
        })),
      );

      // Fetch my pending requests
      const myRequestsResponse = await getMyApprovalRequests();
      const myRequests = myRequestsResponse?.data || [];
      setMyPendingRequests(
        myRequests.map((req: any) => ({
          id: req.id,
          name: req.request_name,
          path: `/approval-requests/${req.id}`,
          status: req.status?.toLowerCase() || "pending",
        })),
      );
      // Only a load that finished can say a linked request is gone: after a
      // failed fetch the lists are empty for another reason.
      setLoadedGeneration(generation);
    } catch (error) {
      logEngine({
        type: "error",
        message: `Failed to fetch approval requests: ${error}`,
      });
    }
  };

  const fetchTimelineData = async (requestId: number) => {
    try {
      const response = await getApprovalRequestById({ id: requestId });
      const requestData = response?.data;

      if (requestData) {
        // Extract entity details using the modular configuration
        const details = extractEntityDetails(requestData);
        setRequestDetails(details);

        if (requestData.steps) {
          // A step is overdue only while it is still the request's current
          // pending step — the first non-completed step in sequence.
          const currentPendingStepId = requestData.steps.find(
            (step: any) => step.status?.toLowerCase() !== ApprovalStepStatus.Completed,
          )?.id;
          const timeline: ITimelineStep[] = requestData.steps.map((step: any, index: number) => ({
            id: step.id,
            title: step.step_name || `Step ${index + 1}`,
            date: step.date_completed || step.date_assigned,
            status:
              step.status?.toLowerCase() === ApprovalStepStatus.Completed
                ? ApprovalStepStatus.Completed
                : ApprovalStepStatus.Pending,
            approvers: (step.approvals ?? []).map((a: any) => ({
              id: a.approver_id,
              name: `${a.name ?? ""} ${a.surname ?? ""}`.trim(),
              result: (a.approval_result?.toLowerCase() ??
                "pending") as ITimelineApprover["result"],
              comment: a.comments || undefined,
            })),
            dueAt: step.due_at ?? null,
            escalatedAt: step.escalated_at ?? null,
            isOverdue:
              !!step.due_at &&
              new Date(step.due_at).getTime() < Date.now() &&
              step.id === currentPendingStepId,
          }));
          setTimelineData(timeline);
        }
      }
    } catch (error) {
      logEngine({
        type: "error",
        message: `Failed to fetch timeline data: ${error}`,
      });
    }
  };

  const renderCustomFooter = () => {
    // Hide footer when there's no data or no selected item
    if (hasNoData || (!selectedItem && !isProcessing)) {
      return null;
    }

    // For "My Requests" tab - show withdraw button only for pending requests
    if (activeTab === "pending") {
      if (selectedItem?.status === "pending") {
        return (
          <>
            <Box />
            <CustomizableButton
              onClick={handleWithdrawClick}
              color="error"
              variant="contained"
              text={isProcessing ? "Processing..." : "Withdraw"}
              isDisabled={isProcessing}
            />
          </>
        );
      }
      return null;
    }

    // For "Requests to Approve" tab - show approve/reject buttons only for pending requests
    if (activeTab === "approvals" && selectedItem?.status === "pending") {
      return (
        <Stack
          direction="row"
          spacing={8}
          sx={{
            justifyContent: "flex-end",
            alignItems: "center",
            width: "100%",
          }}
        >
          <CustomizableButton
            onClick={handleReject}
            color="error"
            variant="contained"
            text={isProcessing ? "Processing..." : "Reject"}
            isDisabled={isProcessing}
          />
          <CustomizableButton
            onClick={handleApprove}
            color="primary"
            variant="contained"
            text={isProcessing ? "Processing..." : "Approve"}
            isDisabled={isProcessing}
          />
        </Stack>
      );
    }

    return null;
  };

  useEffect(() => {
    if (isOpen) {
      pendingInitialId.current = initialRequestId;
      loadGeneration.current += 1;
      fetchRequestsData();
    }
  }, [isOpen, initialRequestId]);

  useEffect(() => {
    // A linked request opens first, in whichever tab lists it. If neither
    // list has it once both have loaded, fall back to the first item.
    const linkedId = pendingInitialId.current;
    if (linkedId !== null) {
      const toApprove = requestsToApprove.find((r) => r.id === linkedId);
      const mine = toApprove ? undefined : myPendingRequests.find((r) => r.id === linkedId);
      if (toApprove || mine) {
        pendingInitialId.current = null;
        setActiveTab(toApprove ? "approvals" : "pending");
        setSelectedItem(toApprove ?? mine ?? null);
        return;
      }
      if (loadedGeneration !== loadGeneration.current) return;
      pendingInitialId.current = null;
      // Decided meanwhile (by someone else, or by the user in another tab).
      showAlert({
        variant: "info",
        body: t("That request is no longer waiting on you."),
        isToast: true,
      });
    }

    // Auto-select first item when data is loaded
    const currentList = activeTab === "approvals" ? requestsToApprove : myPendingRequests;
    if (currentList.length > 0 && !selectedItem) {
      setSelectedItem(currentList[0]);
    }
  }, [activeTab, requestsToApprove, myPendingRequests, selectedItem, loadedGeneration]);

  useEffect(() => {
    if (selectedItem?.id) {
      fetchTimelineData(selectedItem.id);
    } else {
      setRequestDetails(null);
      setTimelineData([]);
    }
  }, [selectedItem]);

  // Get current list based on active tab
  const getCurrentMenuGroups = () => {
    const currentList = activeTab === "approvals" ? requestsToApprove : myPendingRequests;

    // For "Pending my approval" tab - only show pending
    if (activeTab === "approvals") {
      const pending = currentList.filter((item) => item.status === "pending");
      return pending.length > 0
        ? [
            {
              name: "PENDING APPROVALS",
              items: pending,
            },
          ]
        : [];
    }

    // For "My submissions" tab - group by status
    const pending = currentList.filter((item) => item.status === "pending");
    const completed = currentList.filter((item) =>
      ["approved", "rejected", "withdrawn"].includes(item.status),
    );

    const groups = [];

    if (pending.length > 0) {
      groups.push({
        name: "PENDING",
        items: pending,
      });
    }
    if (completed.length > 0) {
      groups.push({
        name: "COMPLETED",
        items: completed,
      });
    }

    return groups;
  };

  const menuGroups = getCurrentMenuGroups();

  // Check if current tab has any data
  const currentList = activeTab === "approvals" ? requestsToApprove : myPendingRequests;
  const hasNoData = currentList.length === 0 || menuGroups.length === 0;

  return (
    <StandardModal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="1000px"
      title="Approval requests"
      description="Review and manage approval requests"
      customFooter={renderCustomFooter()}
      expandedHeight={true}
    >
      <TabContext value={activeTab}>
        <TabBar tabs={tabs} activeTab={activeTab} onChange={handleTabChange} />
        <TabPanel
          value={activeTab}
          sx={{
            padding: "24px 0 0 0",
            height: "480px",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {hasNoData ? (
            <Box sx={{ width: "100%", height: "100%" }}>
              <EmptyState
                message="No approval requests found."
                icon={ClipboardCheck}
                fillContainer
              />
            </Box>
          ) : (
            <Stack direction="row" spacing={12} sx={{ height: "100%", flex: 1 }}>
              <Box
                sx={{
                  width: "240px",
                  ...sidebarContainer,
                  height: "100%",
                  overflowY: "auto",
                  overflowX: "hidden",
                }}
              >
                <Stack>
                  <Stack
                    component="aside"
                    className={`sidebar-menu expanded}`}
                    sx={[
                      {
                        py: theme.spacing(1),
                        gap: theme.spacing(1),
                      },
                      sidebarMenuStyle(theme),
                    ]}
                  >
                    <Stack sx={sidebarInnerStack(theme)}>
                      <Stack
                        direction="row"
                        className="app-title"
                        sx={{
                          alignItems: "center",
                          gap: theme.spacing(4),
                        }}
                      >
                        <List
                          component="nav"
                          aria-labelledby="nested-menu-subheader"
                          disablePadding
                          sx={listStyle(theme)}
                        >
                          {menuGroups.map((group, index) => (
                            <React.Fragment key={group.name}>
                              <Accordion
                                expanded={expandedGroups[group.name] || false}
                                onChange={handleGroupAccordionChange(group.name)}
                                sx={getAccordionStyleWithIndex(theme, index)}
                              >
                                <AccordionSummary
                                  expandIcon={
                                    <ChevronRight
                                      size={16}
                                      strokeWidth={2}
                                      style={{
                                        transition: "transform 0.3s",
                                        transform: expandedGroups[group.name]
                                          ? "rotate(90deg)"
                                          : "rotate(0deg)",
                                        color: theme.palette.text.disabled,
                                      }}
                                    />
                                  }
                                >
                                  <Typography variant="overline" sx={groupTypographyStyle(theme)}>
                                    {group.name} ({group.items.length})
                                  </Typography>
                                </AccordionSummary>
                                <AccordionDetails>
                                  {group.items.map((item) => (
                                    <Tooltip
                                      sx={tooltipStyle}
                                      key={item.path}
                                      placement="right"
                                      title={item.name}
                                      slotProps={{
                                        popper: {
                                          modifiers: [
                                            {
                                              name: "offset",
                                              options: {
                                                offset: [0, -16],
                                              },
                                            },
                                          ],
                                        },
                                      }}
                                      disableInteractive
                                    >
                                      <ListItemButton
                                        disableRipple={
                                          theme.components?.MuiListItemButton?.defaultProps
                                            ?.disableRipple
                                        }
                                        className={
                                          item.id !== undefined && selectedItem?.id === item.id
                                            ? "selected-path"
                                            : "unselected"
                                        }
                                        onClick={() => {
                                          if (item.id !== undefined) {
                                            setSelectedItem(item);
                                            setCommentError(undefined);
                                          }
                                        }}
                                        sx={listItemButtonStyle(
                                          theme,
                                          item.id !== undefined && selectedItem?.id === item.id,
                                        )}
                                      >
                                        <ListItemText
                                          sx={listItemTextStyle}
                                          primary={
                                            <Stack
                                              direction="row"
                                              spacing={1}
                                              sx={{
                                                alignItems: "center",
                                              }}
                                            >
                                              <Typography
                                                sx={{
                                                  fontSize: "13px",
                                                  fontWeight: 500,
                                                  overflow: "hidden",
                                                  textOverflow: "ellipsis",
                                                  whiteSpace: "nowrap",
                                                }}
                                              >
                                                {item.name}
                                              </Typography>
                                              {item.status !== "pending" && (
                                                <Chip
                                                  {...(getWorkflowChipProps(item.status) || {})}
                                                  size="small"
                                                  sx={{
                                                    "height": "18px",
                                                    "fontSize": "9px",
                                                    "& .MuiChip-label": {
                                                      padding: "0 6px",
                                                    },
                                                  }}
                                                />
                                              )}
                                            </Stack>
                                          }
                                        />
                                      </ListItemButton>
                                    </Tooltip>
                                  ))}
                                </AccordionDetails>
                              </Accordion>
                              {index < menuGroups.length - 1 && (
                                <Divider
                                  orientation="horizontal"
                                  flexItem
                                  sx={horizontalDividerStyle(theme)}
                                />
                              )}
                            </React.Fragment>
                          ))}
                        </List>
                      </Stack>
                    </Stack>
                  </Stack>
                </Stack>
              </Box>
              <Divider orientation="vertical" flexItem sx={verticalDividerStyle(theme)} />
              <Stack
                spacing={12}
                direction="column"
                sx={{
                  flex: 1,
                  ...timelineContainer,
                  height: "100%",
                  overflowY: "auto",
                  overflowX: "hidden",
                }}
              >
                {/* Header with status */}
                <Stack
                  direction="row"
                  sx={{
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <Typography
                    sx={{
                      fontWeight: 600,
                      fontSize: 18,
                    }}
                  >
                    Request details
                  </Typography>
                  <Chip {...(getWorkflowChipProps(getOverallStatus()) || {})} />
                </Stack>

                {/* Request metadata */}
                {requestDetails && (
                  <>
                    {/* Request Information */}
                    <Stack
                      spacing={8}
                      sx={{
                        backgroundColor: "background.accent",
                        border: "1px solid status.default.border",
                        borderRadius: radiusPx.lg,
                        padding: "16px",
                      }}
                    >
                      <Typography
                        color={text.primary}
                        sx={{
                          fontWeight: 600,
                          fontSize: 14,
                          mb: 2,
                        }}
                      >
                        Request Information
                      </Typography>
                      {requestDetails.requester && (
                        <DetailField
                          icon={<User size={14} />}
                          label="Requested by"
                          value={requestDetails.requester}
                        />
                      )}
                      {requestDetails.dateCreated && (
                        <DetailField
                          icon={<Calendar size={14} />}
                          label="Created"
                          value={formatDate(requestDetails.dateCreated, { includeTime: true })}
                        />
                      )}
                    </Stack>

                    {/* Entity-specific details - rendered by modular component */}
                    <EntityDetailsSection details={requestDetails} />
                  </>
                )}

                <Divider />

                {/* Timeline header */}
                <Typography
                  sx={{
                    fontWeight: 600,
                    fontSize: 16,
                  }}
                >
                  Approval workflow
                </Typography>

                {/* STEPS */}
                <Stack spacing={6}>
                  {timelineData.map((step, stepIndex, steps) => (
                    <React.Fragment key={step.id}>
                      <Box>
                        <Stack
                          direction="row"
                          spacing={8}
                          sx={{
                            alignItems: "flex-start",
                          }}
                        >
                          <Box
                            sx={stepCircleStyle(
                              theme,
                              step.status === ApprovalStepStatus.Completed,
                            )}
                          >
                            {step.status === ApprovalStepStatus.Completed ? (
                              <Check size={12} color={background.main} />
                            ) : (
                              <Check size={12} color={text.secondary} strokeWidth={3} />
                            )}
                          </Box>
                          <Stack
                            direction="column"
                            sx={[
                              {
                                flex: 1,
                              },
                              ...(Array.isArray(stepContainerStyle)
                                ? stepContainerStyle
                                : [stepContainerStyle]),
                            ]}
                          >
                            <Stack
                              direction="row"
                              sx={{
                                justifyContent: "space-between",
                                alignItems: "center",
                              }}
                            >
                              <Typography sx={stepTitleStyle}>{step.title}</Typography>
                              {step.status === ApprovalStepStatus.Completed && step.date && (
                                <Typography sx={stepDateStyle}>
                                  {formatDate(step.date, { includeTime: true })}
                                </Typography>
                              )}
                              {step.status !== ApprovalStepStatus.Completed && step.dueAt && (
                                <Typography
                                  sx={{
                                    ...stepDateStyle,
                                    ...(step.isOverdue && { color: text.error, fontWeight: 600 }),
                                  }}
                                >
                                  Due {formatDate(step.dueAt, { includeTime: true })}
                                </Typography>
                              )}
                            </Stack>
                            {step.status === ApprovalStepStatus.Completed && (
                              <Chip
                                {...getWorkflowChipProps(ApprovalStatus.APPROVED)}
                                sx={{ mt: 4, alignSelf: "flex-start" }}
                              />
                            )}
                            {step.isOverdue && (
                              <Chip
                                {...(getWorkflowChipProps("overdue") || {})}
                                sx={{ mt: 4, alignSelf: "flex-start" }}
                              />
                            )}
                            {step.escalatedAt && (
                              <Chip
                                {...(getWorkflowChipProps("escalated") || {})}
                                sx={{ mt: 4, alignSelf: "flex-start" }}
                              />
                            )}
                          </Stack>
                        </Stack>
                        <Stack
                          direction="row"
                          sx={{
                            alignItems: "stretch",
                          }}
                        >
                          {stepIndex < steps.length - 1 && (
                            <Divider orientation="vertical" flexItem sx={stepDividerStyle} />
                          )}
                          <Stack
                            spacing={4}
                            sx={[
                              {
                                ml: 2,
                              },
                              ...(Array.isArray(stepDetailsStack)
                                ? stepDetailsStack
                                : [stepDetailsStack]),
                            ]}
                          >
                            {step.approvers.length > 0 && (
                              <Stack spacing="8px">
                                <Typography sx={commentLabelStyle}>
                                  {step.approvers.length > 1 ? "Approvers" : "Approver"}
                                </Typography>
                                {step.approvers.map((approver) => (
                                  <Stack key={approver.id} spacing="4px">
                                    <Stack
                                      direction="row"
                                      spacing="8px"
                                      sx={{
                                        alignItems: "center",
                                      }}
                                    >
                                      <Typography sx={approverNameStyle}>
                                        {approver.name}
                                      </Typography>
                                      <Chip {...getWorkflowChipProps(approver.result)} />
                                    </Stack>
                                    {approver.comment && (
                                      <Typography sx={commentTextStyle}>
                                        {approver.comment}
                                      </Typography>
                                    )}
                                  </Stack>
                                ))}
                              </Stack>
                            )}
                          </Stack>
                        </Stack>
                      </Box>
                    </React.Fragment>
                  ))}
                </Stack>

                {activeTab === "approvals" && selectedItem?.status === "pending" && (
                  <Stack spacing={0}>
                    <Divider sx={{ mb: 8 }} />
                    <Field
                      label="Add comment (optional)"
                      rows={3}
                      type="description"
                      placeholder="Provide additional context or feedback..."
                      value={comment}
                      onChange={(e) => {
                        setComment(e.target.value);
                        if (commentError) {
                          setCommentError(undefined);
                        }
                      }}
                      error={commentError}
                      sx={commentFieldStyle}
                    />
                  </Stack>
                )}
              </Stack>
            </Stack>
          )}
        </TabPanel>
      </TabContext>
      {actionToast && (
        <Alert
          variant={actionToast.variant}
          body={actionToast.body}
          isToast={true}
          onClick={() => setActionToast(null)}
        />
      )}
      <DualButtonModal
        isOpen={isWithdrawConfirmationOpen}
        title="Confirm Withdrawal"
        body={
          <Typography sx={withdrawalBodyStyle}>
            Are you sure you want to withdraw this approval request? This action cannot be undone.
          </Typography>
        }
        cancelText="Cancel"
        proceedText="Withdraw"
        onCancel={handleWithdrawCancel}
        onProceed={handleWithdraw}
        proceedButtonColor="error"
        proceedButtonVariant="contained"
        TitleFontSize={16}
      />
    </StandardModal>
  );
};

export default RequestorApprovalModal;
