export interface AgentPrimitiveRow {
  id: number;
  source_system: string;
  primitive_type: string;
  external_id: string;
  display_name: string;
  owner_id: string | null;
  permissions: Array<string | Record<string, unknown>>;
  permission_categories: string[];
  last_activity: string | null;
  metadata: Record<string, unknown> & { notes?: string };
  review_status: string;
  reviewed_by: number | null;
  reviewed_at: string | null;
  linked_model_inventory_id: number | null;
  /** The use case (project) the agent belongs to, if any. */
  linked_project_id?: number | null;
  /** Title of the linked use case, joined in by the list and detail reads. */
  linked_project_title?: string | null;
  description?: string | null;
  is_stale: boolean;
  is_manual: boolean;
  created_at: string;
  updated_at: string;
  // All accountable owners (user ids). The first is the primary owner, mirrored
  // in owner_id for backward compatibility.
  owner_ids?: number[];
}

export interface AgentAuditLogEntry {
  id: number;
  agent_primitive_id: number;
  action: string;
  field_changed: string | null;
  old_value: string | null;
  new_value: string | null;
  performed_by: number | null;
  created_at: string;
}

// The lifecycle a single agent moves through, derived from review_status +
// is_stale (no dedicated backend column). Rejected is terminal; stale is a
// warning branch off the active (confirmed) state.
export type AgentLifecycleStage = "added" | "under_review" | "confirmed" | "active" | "rejected";

export interface AgentTableProps {
  agents: AgentPrimitiveRow[];
  isLoading: boolean;
  onRowClick: (agent: AgentPrimitiveRow) => void;
  /** Opens the review drawer (every agent). */
  onReview: (agent: AgentPrimitiveRow) => void;
  /** Opens the edit form. Only offered for manually added agents. */
  onEdit: (agent: AgentPrimitiveRow) => void;
  onDelete: (agent: AgentPrimitiveRow) => void;
  /**
   * Whether the current user may change agents (Admin only on the server):
   * shows Edit, Delete, Sync and Add agent.
   */
  canManage?: boolean;
  onSync?: () => void;
  onAddAgent?: () => void;
  isSyncing?: boolean;
  visibleColumns?: Set<string>;
}
