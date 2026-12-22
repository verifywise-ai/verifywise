/* eslint-disable @typescript-eslint/no-explicit-any */
import type { LucideIcon } from "lucide-react";
import type { VendorRiskExposure } from "../../../domain/interfaces/i.riskLink";
import { VendorModel } from "../../../domain/models/Common/vendor/vendor.model";
import { RiskModel } from "../../../domain/models/Common/risks/risk.model";
import { FileModel } from "../../../domain/models/Common/file/file.model";
import { User } from "../../../domain/types/User";
import { VendorRisk } from "../../../domain/types/VendorRisk";
import { ITask } from "../../../domain/interfaces/i.task";
import { IUser } from "../../../domain/interfaces/i.user";
import { EventModel } from "../../../domain/models/Common/evenTracker/eventTracker.model";
import { CustomSelectOptionWithIcon } from "../../../domain/types/widget.types";
import type { JiraIncidentLink } from "../../../application/repository/jiraIncidents.repository";
import { FileColumn } from "../../../application/hooks/useFileColumnVisibility";
import type { ResearchAlert } from "../../../application/utils/vendorResearchAlerts";
import { ApprovalWorkflowModel } from "src/domain/models/Common/approvalWorkflow/approvalWorkflow.model";
import { TrainingRegistarModel } from "src/domain/models/Common/trainingRegistar/trainingRegistar.model";
import { AIIncidentManagementModel } from "src/domain/models/Common/incidentManagement/incidentManagement.model";
import type { TrainingAssignmentSummary } from "../../../application/repository/trainingAssignment.repository";

export interface IAITrustCenterTableColumn {
  id: string;
  label: string;
}
export interface IAITrustCenterTableProps<T> {
  data: T[];
  columns: IAITrustCenterTableColumn[];
  isLoading?: boolean;
  paginated?: boolean;
  emptyStateText?: string;
  emptyStateIcon?: LucideIcon;
  renderRow: (
    item: T,
    sortConfig?: { key: string; direction: "asc" | "desc" | null },
  ) => React.ReactNode;
  onRowClick?: (item: T) => void;
  tableId?: string;
  disabled?: boolean;
  hidePagination?: boolean;
  flashRowId?: number | string | null;
}

export interface IAuditRiskTableProps {
  risks: number[];
  deletedRisks: number[];
  checkedRows: number[];
  setCheckedRows: (checkedRows: number[]) => void;
}

export type ITypeRisk = {
  id: number;
  title: string;
  status: string;
  severity: string;
};

export interface IAuditRiskTableBodyProps {
  rows: ITypeRisk[];
  page: number;
  setCurrentPagingation: (pageNo: number) => void;
  deletedRisks: number[];
  checkedRows: number[];
  setCheckedRows: (checkedRows: number[]) => void;
}

export interface IExperimentRow {
  id: string;
  name?: string;
  model: string;
  judge?: string;
  dataset: string;
  prompts?: number;
  linkedModel?: number | null;
  date?: string;
  status: "In Progress" | "Completed" | "Failed" | "Pending" | "Running" | "Available";
  /** Why a failed experiment failed (shown as a tooltip on failed rows) */
  errorMessage?: string;
}

export interface IExperimentTableBodyProps {
  rows: IExperimentRow[];
  page: number;
  rowsPerPage: number;
  onRowClick: (experiment: IExperimentRow) => void;
  onRerun?: (experiment: IExperimentRow) => void;
  onDownload?: (experiment: IExperimentRow) => void;
  onCopy?: (experiment: IExperimentRow) => void;
  onDelete?: (id: string) => void;
  /** When true, hides the LINKED MODEL column and the ACTION column. */
  compact?: boolean;
}

export interface IExperimentTableProps {
  rows: IExperimentRow[];
  onRowClick: (experiment: IExperimentRow) => void;
  onRerun?: (experiment: IExperimentRow) => void;
  onDownload?: (experiment: IExperimentRow) => void;
  onCopy?: (experiment: IExperimentRow) => void;
  onDelete?: (id: string) => void;
  loading?: boolean;
  hidePagination?: boolean;
  /** When true, hides the LINKED MODEL column and the ACTION column. */
  compact?: boolean;
}

export interface IEventsTableProps {
  data: EventModel[];
  users?: IUser[];
  isLoading?: boolean;
  paginated?: boolean;
  /** When provided, rows are already paginated and sorted by the server. */
  serverPagination?: {
    sort: { key: string; direction: "asc" | "desc" | null };
    onSortChange: (sort: { key: string; direction: "asc" | "desc" | null }) => void;
    totalCount: number;
    page: number;
    rowsPerPage: number;
    onPageChange: (page: number) => void;
    onRowsPerPageChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  };
}

export interface IColumn {
  id: number;
  name: keyof FileModel | string;
  sx?: object;
}

export type FileBulkActionResult =
  | { type: "move_to_folder"; folderId: number; count: number }
  | { type: "update_tags"; mode: "set" | "add" | "remove"; count: number };

export interface IFileBasicTableProps {
  data: {
    rows: any[];
    cols: IColumn[];
  };
  bodyData: FileModel[];
  paginated?: boolean;
  table: string;
  onFileDeleted?: (fileId: string) => void | Promise<void>;
  hidePagination?: boolean;
  onAssignToFolder?: (fileId: number) => void;
  onPreview?: (fileId: number | string) => void | Promise<void>;
  onEditMetadata?: (fileId: number | string) => void | Promise<void>;
  onViewHistory?: (fileId: number | string) => void;
  /** Column keys that are visible (for conditional cell rendering) */
  visibleColumnKeys?: FileColumn[];
  /** Whether the current user can run bulk actions (Admin/Editor). Defaults to false. */
  canRunBulkActions?: boolean;
  /** Called after a successful bulk action so the parent can refetch and surface a notification. */
  onBulkActionSuccess?: (result: FileBulkActionResult) => void;
}

export interface IFileTableProps {
  cols: any[];
  files: FileModel[];
  onFileDeleted?: (fileId: string) => void | Promise<void>;
  hidePagination?: boolean;
  onAssignToFolder?: (fileId: number) => void;
  onPreview?: (fileId: number | string) => void | Promise<void>;
  onEditMetadata?: (fileId: number | string) => void | Promise<void>;
  onViewHistory?: (fileId: number | string) => void;
  /** Column keys that are visible (for conditional cell rendering) */
  visibleColumnKeys?: FileColumn[];
  canRunBulkActions?: boolean;
  onBulkActionSuccess?: (result: FileBulkActionResult) => void;
  /** Override the empty-state message; defaults to the standard "no files" copy. */
  emptyMessage?: string;
}

export interface IProjectRiskTableBodyProps {
  rows: RiskModel[];
  page: number;
  setCurrentPagingation: (pageNo: number) => void;
  currentRisks: number[];
  checkedRows: number[];
  setCheckedRows: (checkedRows: number[]) => void;
  deletedRisks: number[];
  setDeletedRisks: (deletedRisks: number[]) => void;
}

export interface ILinkedRisksTableProps {
  projectRisksGroup: RiskModel[];
  filteredRisksGroup: RiskModel[];
  currentRisks: number[];
  checkedRows: number[];
  setCheckedRows: (checkedRows: number[]) => void;
  deletedRisks: number[];
  setDeletedRisks: (deletedRisks: number[]) => void;
}

export interface LinkedRisksModalProps {
  onClose: () => void;
  currentRisks: number[];
  setSelectecRisks: (selectedRisks: number[]) => void;
  _setDeletedRisks: (deletedRisks: number[]) => void;
  projectId?: number; // Optional project ID to override URL search params
  frameworkId?: number; // Optional framework ID for organizational projects
  isOrganizational?: boolean; // Flag to determine which endpoint to use
}

export interface ITableProps {
  data: {
    rows: any[];
    cols: { id: string; name: string }[];
  };
  bodyData?: any[];
  paginated?: boolean;
  reversed?: boolean;
  table?: string;
  onRowClick?: (id: string) => void;
  label?: string;
  setSelectedRow: (row: any) => void;
  setAnchorEl: (element: HTMLElement | null) => void;
  renderRow?: (
    row: any,
    sortConfig?: { key: string; direction: "asc" | "desc" | null },
  ) => React.ReactNode;
  hidePagination?: boolean;
  flashRowId?: number | string | null;
  /** When provided, renders a leading checkbox column in the header. */
  selection?: {
    allSelected: boolean;
    someSelected: boolean;
    onToggleAll: () => void;
    ariaLabel?: string;
  };
}

export interface IReportTableProps {
  rows: any[];
  onRemoveReport: (id: number) => void;
  page: number;
  rowsPerPage: number;
  sortConfig?: {
    key: string;
    direction: "asc" | "desc" | null;
  };
  visibleColumns?: Set<string>;
}

export interface IReportTablePropsExtended {
  columns: any[];
  rows: any[];
  removeReport: (id: number) => void;
  page: number;
  setCurrentPagingation: (pageNo: number) => void;
  hidePagination?: boolean;
  visibleColumns?: Set<string>;
}

export interface IRiskTableProps {
  users: User[];
  vendors: VendorModel[];
  vendorRisks: VendorRisk[];
  onDelete: (riskId: number) => void;
  onEdit: (riskId: number) => void;
  isDeletingAllowed?: boolean;
  hidePagination?: boolean;
  visibleColumns?: Set<string>;
  /** Blast radius per vendor risk id, for the "Inherited by" column. */
  exposure?: Map<number, VendorRiskExposure>;
  /** Opens a vendor risk on its Linked risks tab; falls back to onEdit. */
  onOpenLinks?: (riskId: number) => void;
  /** Restores a deleted vendor risk; deleted rows offer it when set. */
  onRestore?: (riskId: number) => void;
  /** Shown instead of the first-run empty state when a search or filter hides every risk. */
  noMatchesMessage?: string;
}

export interface ITasksTableProps {
  tasks: ITask[];
  users: User[];
  onArchive: (taskId: number) => void;
  onEdit: (task: ITask) => void;
  onStatusChange: (taskId: number) => (newStatus: string) => Promise<boolean>;
  statusOptions: string[];
  isUpdateDisabled?: boolean;
  onRowClick?: (task: ITask) => void;
  hidePagination?: boolean;
  flashRowId?: number | string | null;
  // Task archive/restore/hard delete props
  onRestore?: (taskId: number) => void;
  onHardDelete?: (taskId: number) => void;
  // Priority change props
  onPriorityChange: (taskId: number) => (newPriority: string) => Promise<boolean>;
  priorityOptions: Array<string | CustomSelectOptionWithIcon>;
  /** Optional set of visible column keys, controls which columns are shown */
  visibleColumns?: Set<string>;
  /** Whether the current user can run bulk actions (Admin or Editor). Defaults to false. */
  canRunBulkActions?: boolean;
  /** Called after a successful bulk action so the parent can refetch and surface a notification. */
  onBulkActionSuccess?: (action: "mark_complete" | "set_categories", count: number) => void;
}

export interface ITableWithPlaceholderProps {
  vendors: VendorModel[];
  users: User[];
  onDelete: (vendorId?: number) => void;
  onEdit: (vendorId?: number) => void;
  hidePagination?: boolean;
  vendorRisks?: VendorRisk[];
  visibleColumns?: Set<string>;
  /**
   * Shows the page's alert for a message from a row action. The research action on each row
   * is only shown when this is given, since it has nowhere to say what happened otherwise.
   */
  onNotify?: (alert: ResearchAlert) => void;
  /** Shown instead of the first-run empty state when a search or filter hides every vendor. */
  noMatchesMessage?: string;
}

export interface TrainingTableProps {
  data: TrainingRegistarModel[];
  isLoading?: boolean;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  paginated?: boolean;
  visibleColumns?: Set<string>;
}

export interface TrainingTableProps {
  data: TrainingRegistarModel[];
  isLoading?: boolean;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  paginated?: boolean;
  visibleColumns?: Set<string>;
  /** Assignment counts keyed by training id. */
  assignmentSummaries?: Map<number, TrainingAssignmentSummary>;
  onOpenAssignments?: (training: TrainingRegistarModel) => void;
}

export interface IncidentTableProps {
  data: AIIncidentManagementModel[];
  isLoading?: boolean;
  onEdit?: (id: string, mode: string) => void;
  onView?: (id: string, mode: string) => void;
  onArchive?: (id: string, mode: string) => void;
  /** Restores an archived incident; offered on archived rows with incident.edit. */
  onRestore?: (id: string) => void;
  /** The page's archive view, for the empty state: "archived" lists only archived incidents. */
  archiveView?: "active" | "all" | "archived";
  /** Whether the organization has any archived incident (before filters and search). */
  hasArchivedIncidents?: boolean;
  /**
   * A search, status card or filter is narrowing the list. An empty table
   * then says nothing matches (with onClearFilters) instead of "no incidents
   * reported yet".
   */
  isFiltered?: boolean;
  /** Clears the search, status card and filters (not the archive view). */
  onClearFilters?: () => void;
  /** False hides edit, archive and restore in the row menu (no incident.edit). */
  canEdit?: boolean;
  /**
   * The role may record approval (incident.approve). Without incident.edit the
   * row menu then offers "Record approval", which opens the drawer with only
   * the approval fields editable.
   */
  canApprove?: boolean;
  paginated?: boolean;
  archivedId?: string | null;
  visibleColumns?: Set<string>;
  /** Jira issue links by incident id (Jira incidents extension); a chip shows next to the incident ID. */
  jiraLinks?: Map<number, JiraIncidentLink>;
}
export interface ApprovalWorkflowTableProps {
  data: ApprovalWorkflowModel[];
  isLoading?: boolean;
  onEdit?: (id: string) => void;
  onArchive?: (id: string) => void;
  archivedId?: string | null;
  visibleColumns?: Set<string>;
}
