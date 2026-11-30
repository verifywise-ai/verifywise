import { Box, Stack } from "@mui/material";
import { PageHeaderExtended } from "../../components/Layout/PageHeaderExtended";
import ApprovalWorkflowsTable from "./ApprovalWorkflowsTable";
import { useState, useMemo, useEffect, useCallback } from "react";
import { ApprovalWorkflowModel } from "../../../domain/models/Common/approvalWorkflow/approvalWorkflow.model";
import { logEngine } from "../../../application/tools/log.engine";
import { addNewWorkflowButton, workflowMainStack, filterSearchContainer } from "./style";
import { CustomizableButton } from "../../components/button/customizable-button";
import { ReactComponent as AddCircleOutlineIcon } from "../../assets/icons/plus-circle-white.svg";
import CreateNewApprovalWorkflow from "../../components/Modals/NewApprovalWorkflow";
import RequestorApprovalModal from "../../components/Modals/RequestorApprovalModal";
import { useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useCan } from "../../../application/hooks/useCan";
import { HOME_QUEUE_QUERY_KEY } from "../../../application/hooks/useHomeQueue";
import {
  useCaseApprovalWorkflowKeys,
  useCaseApprovalWorkflowsQueryKey,
} from "../../../application/hooks/useUseCaseApprovalWorkflows";
import { dispatchApprovalRequestsChanged } from "../../../application/events/approvalRequestEvents";
import { ApprovalStatus } from "../../../domain/enums/aiApprovalWorkflow.enum";
import { FilterColumn } from "../../components/Table/FilterBy";
import { TableFilter } from "../../components/Table/TableFilter";
import { useFilterBy } from "../../../application/hooks/useFilterBy";
import { SearchBox } from "../../components/Search";
import { ColumnSelector } from "../../components/Table/ColumnSelector";
import { useColumnVisibility, ColumnConfig } from "../../../application/hooks/useColumnVisibility";
import {
  getAllApprovalWorkflows,
  getApprovalWorkflowById,
  saveApprovalWorkflow,
  deleteApprovalWorkflow,
} from "../../../application/repository/approvalWorkflow.repository";
import type { ApprovalWorkflowFormData } from "../../../application/utils/approvalWorkflowBody";

type ApprovalWorkflowColumnKey =
  "workflow_title" | "entity_name" | "steps" | "date_updated" | "actions";

const APPROVAL_WORKFLOW_TABLE_COLUMNS: ColumnConfig<ApprovalWorkflowColumnKey>[] = [
  { key: "workflow_title", label: "Title", defaultVisible: true, alwaysVisible: true },
  { key: "entity_name", label: "Entity", defaultVisible: true },
  { key: "steps", label: "Steps count", defaultVisible: true },
  { key: "date_updated", label: "Date updated", defaultVisible: true },
  { key: "actions", label: "Actions", defaultVisible: true, alwaysVisible: true },
];

const ApprovalWorkflows: React.FC = () => {
  const [workflowData, setWorkflowData] = useState<ApprovalWorkflowModel[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectWorkflow, setSelectWorkflow] = useState<ApprovalWorkflowModel | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [isNewWorkflowModalOpen, setIsNewWorkflowModalOpen] = useState(false);
  const [archivedId, setArchivedId] = useState<string | null>(null);

  // `?request=<id>` (Home queue links) opens the approval requests modal on
  // that request; closing it drops the parameter.
  const [searchParams, setSearchParams] = useSearchParams();
  const requestParam = searchParams.get("request");
  const linkedRequestId =
    requestParam && /^[1-9]\d*$/.test(requestParam) ? Number(requestParam) : null;
  const handleCloseLinkedRequest = useCallback(() => {
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        next.delete("request");
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);
  // A decision here removes the request from Home and changes the top-bar count.
  const queryClient = useQueryClient();
  // The use case workflow select (create form, use case overview) caches
  // its list; a saved or archived workflow must show up there at once.
  // The overview's attached workflow shows the title and archived state too.
  const invalidateUseCaseWorkflows = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: useCaseApprovalWorkflowsQueryKey }),
        queryClient.invalidateQueries({ queryKey: useCaseApprovalWorkflowKeys.all }),
      ]),
    [queryClient],
  );
  const handleLinkedRequestDecided = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: HOME_QUEUE_QUERY_KEY });
    dispatchApprovalRequestsChanged();
  }, [queryClient]);

  // Column visibility
  const {
    visibleColumns: workflowVisibleColumns,
    allColumns: allWorkflowColumns,
    toggleColumn: toggleWorkflowColumn,
    resetToDefaults: resetWorkflowColumns,
  } = useColumnVisibility({
    tableId: "approval-workflows-table",
    columns: APPROVAL_WORKFLOW_TABLE_COLUMNS,
  });

  // FilterBy - Filter columns configuration
  const workflowFilterColumns: FilterColumn[] = useMemo(
    () => [
      {
        id: "workflow_title",
        label: "Title",
        type: "text" as const,
      },
      {
        id: "entity",
        label: "Entity",
        type: "select" as const,
        options: [
          { value: "1", label: "Use case" },
          { value: "2", label: "File / Evidence" },
        ],
      },
      {
        id: "approval_status",
        label: "Approval Status",
        type: "select" as const,
        options: [
          { value: ApprovalStatus.PENDING, label: "Pending" },
          { value: ApprovalStatus.APPROVED, label: "Approved" },
          { value: ApprovalStatus.REJECTED, label: "Rejected" },
        ],
      },
    ],
    [],
  );

  // FilterBy - Field value getter
  const getWorkflowFieldValue = useCallback(
    (item: ApprovalWorkflowModel, fieldId: string): string | number | Date | null | undefined => {
      switch (fieldId) {
        case "workflow_title":
          return item.workflow_title;
        case "entity":
          return item.entity?.toString();
        case "approval_status":
          return item.approval_status;
        default:
          return null;
      }
    },
    [],
  );

  // FilterBy - Initialize hook
  const {
    filterData: filterWorkflowData,
    handleFilterChange: handleWorkflowFilterChange,
    conditions: workflowFilterConditions,
    logic: workflowFilterLogic,
  } = useFilterBy<ApprovalWorkflowModel>(getWorkflowFieldValue);

  /** -------------------- FILTERING -------------------- */
  const filteredData = useMemo(() => {
    // Apply FilterBy conditions
    let result = filterWorkflowData(workflowData);

    // Apply search filter
    if (searchTerm) {
      const search = searchTerm.toLowerCase();
      result = result.filter(
        (w) =>
          (w.workflow_title || "").toLowerCase().includes(search) ||
          (w.id || "").toString().toLowerCase().includes(search),
      );
    }

    return result;
  }, [filterWorkflowData, workflowData, searchTerm]);

  /** -------------------- FETCHING ON LOAD -------------------- */
  const fetchApprovalWorkflowData = async (showLoading = true) => {
    if (showLoading) setIsLoading(true);
    try {
      const response = await getAllApprovalWorkflows();
      const workflows = response?.data || [];
      setWorkflowData(workflows.map((w: any) => new ApprovalWorkflowModel(w)));
    } catch (error) {
      logEngine({
        type: "error",
        message: `Failed to fetch approval workflows: ${error}`,
      });
    } finally {
      if (showLoading) setIsLoading(false);
    }
  };

  /** -------------------- FETCHING BY SELECTED ID -------------------- */
  const fetchWorkflowDataById = async (id: string) => {
    try {
      setIsLoading(true);

      // First check if workflow is already in state
      const workflowFromState = workflowData.find((w) => w.id?.toString() === id);
      if (workflowFromState) {
        setSelectWorkflow(workflowFromState);
        setIsLoading(false);
        return workflowFromState;
      }

      // Fetch from API if not in state
      const response = await getApprovalWorkflowById({ id: parseInt(id, 10) });
      const fetchedWorkflow = response?.data;

      if (fetchedWorkflow) {
        const workflow = new ApprovalWorkflowModel(fetchedWorkflow);
        setSelectWorkflow(workflow);
        setIsLoading(false);
        return workflow;
      }

      logEngine({
        type: "error",
        message: "No workflow data found for this ID.",
      });
      setIsLoading(false);
      return null;
    } catch (error) {
      logEngine({
        type: "error",
        message: `Failed to fetch workflow by ID: ${error}`,
      });
      setIsLoading(false);
      return null;
    }
  };

  /** -------------------- INITIAL LOAD -------------------- */
  useEffect(() => {
    fetchApprovalWorkflowData();
  }, []);

  /** -------------------- WORKFLOW MODAL HANDLERS -------------------- */
  // Saving a workflow needs this permission; approvers arriving from Home often lack it.
  const canManageWorkflows = useCan("approvalWorkflow.admin");
  const handleNewWorkflowClick = () => setIsNewWorkflowModalOpen(true);

  const handleEditWorkflowClick = async (id: string) => {
    await fetchWorkflowDataById(id);
    // Open modal even if workflow fetch has issues - the modal will show error state
    setIsNewWorkflowModalOpen(true);
  };

  const handleWorkflowSuccess = async (formData: ApprovalWorkflowFormData) => {
    try {
      await saveApprovalWorkflow({ id: selectWorkflow?.id ?? undefined, formData });
      logEngine({
        type: "info",
        message: selectWorkflow
          ? "Workflow updated successfully!"
          : "Workflow created successfully!",
      });
      handleCloseModal();
      void invalidateUseCaseWorkflows();
      await fetchApprovalWorkflowData(false);
    } catch (error) {
      logEngine({
        type: "error",
        message: `Failed to save workflow: ${error}`,
      });
      // The modal keeps the input and shows the message.
      throw error;
    }
  };

  const handleCloseModal = () => {
    setIsNewWorkflowModalOpen(false);
    setSelectWorkflow(null);
  };

  const handleArchiveWorkflow = async (id: string) => {
    try {
      setArchivedId(id);

      await deleteApprovalWorkflow({ id: parseInt(id, 10) });
      void invalidateUseCaseWorkflows();

      logEngine({
        type: "info",
        message: "Workflow archived successfully!",
      });

      // Remove from local state after successful deletion
      setTimeout(() => {
        setWorkflowData((prev) => prev.filter((w) => w.id?.toString() !== id));
        setArchivedId(null);
      }, 500);

      await fetchApprovalWorkflowData(false);
    } catch (error) {
      setArchivedId(null);
      logEngine({
        type: "error",
        message: `Failed to archive workflow: ${error}`,
      });
    }
  };

  // Stable between renders, so the modal does not reset what the user typed.
  const workflowInitialData = useMemo(
    () =>
      selectWorkflow
        ? {
            workflow_title: selectWorkflow.workflow_title || "",
            entity: selectWorkflow.entity ?? 0,
            steps: selectWorkflow.steps || [],
            auto_approve_max_risk: selectWorkflow.auto_approve_max_risk ?? null,
          }
        : undefined,
    [selectWorkflow],
  );

  /** -------------------- RENDER -------------------- */
  return (
    <PageHeaderExtended
      title="Approval Workflows"
      description="A structured overview of all approval processes, including steps, conditions, and current status."
    >
      <Stack sx={workflowMainStack}>
        <Stack
          direction="row"
          spacing={2}
          sx={[
            {
              justifyContent: "space-between",
              alignItems: "center",
            },
            ...(Array.isArray(filterSearchContainer)
              ? filterSearchContainer
              : [filterSearchContainer]),
          ]}
        >
          <Stack
            direction="row"
            spacing={2}
            sx={{
              alignItems: "center",
            }}
          >
            <TableFilter
              columns={workflowFilterColumns}
              onFilterChange={handleWorkflowFilterChange}
              defaultConditions={workflowFilterConditions}
              defaultLogic={workflowFilterLogic}
              data={workflowData}
              getFieldValue={getWorkflowFieldValue}
            />
            <ColumnSelector
              columns={allWorkflowColumns}
              visibleColumns={workflowVisibleColumns}
              onToggleColumn={toggleWorkflowColumn}
              onResetToDefaults={resetWorkflowColumns}
            />
            <SearchBox
              placeholder="Search workflows..."
              value={searchTerm}
              onChange={setSearchTerm}
              inputProps={{ "aria-label": "Search workflows" }}
              fullWidth={false}
            />
          </Stack>
          {canManageWorkflows && (
            <Box data-joyride-id="add-workflow-button">
              <CustomizableButton
                variant="contained"
                sx={addNewWorkflowButton}
                text="Add new workflow"
                icon={<AddCircleOutlineIcon />}
                onClick={handleNewWorkflowClick}
              />
            </Box>
          )}
        </Stack>
        {/* Approval Table */}
        <ApprovalWorkflowsTable
          data={filteredData}
          isLoading={isLoading}
          onEdit={canManageWorkflows ? handleEditWorkflowClick : undefined}
          onArchive={canManageWorkflows ? handleArchiveWorkflow : undefined}
          archivedId={archivedId}
          visibleColumns={workflowVisibleColumns}
        />
      </Stack>
      <CreateNewApprovalWorkflow
        isOpen={isNewWorkflowModalOpen}
        setIsOpen={handleCloseModal}
        initialData={workflowInitialData}
        isEdit={!!selectWorkflow}
        onSuccess={handleWorkflowSuccess}
      />
      <RequestorApprovalModal
        isOpen={linkedRequestId !== null}
        onClose={handleCloseLinkedRequest}
        onRefresh={handleLinkedRequestDecided}
        initialRequestId={linkedRequestId}
      />
    </PageHeaderExtended>
  );
};

export default ApprovalWorkflows;
