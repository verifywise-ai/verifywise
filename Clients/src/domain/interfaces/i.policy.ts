import { User } from "../types/User";
import { PolicyManagerModel } from "../models/Common/policy/policyManager.model";

export interface PolicyTableProps {
  data: PolicyManagerModel[];
  onOpen: (id: number) => void;
  onDelete: (id: number) => void;
  onLinkedObjects: (id: number) => void;
  onRefresh?: () => void;
  isLoading?: boolean;
  error?: Error | null;
  hidePagination?: boolean;
  flashRowId?: number | string | null;
}

export interface PolicyInput {
  title: string;
  status: string;
  tags?: string[];
  content_html: string;
  /** Date-only, "YYYY-MM-DD". */
  next_review_date?: string;
  policy_owner_id?: number | null;
  assigned_reviewer_ids?: number[];
}

/**
 * Form data structure for policy editing
 */
export interface PolicyFormData {
  title: string;
  status: string;
  tags: string[];
  nextReviewDate?: string;
  policyOwner: User | null;
  assignedReviewers: User[];
  content: string;
}

/**
 * Policy template structure
 */
export interface PolicyTemplate {
  title: string;
  tags: string[];
  content: string;
}

/**
 * Form validation errors structure
 */
export interface PolicyFormErrors {
  title?: string;
  status?: string;
  tags?: string;
  nextReviewDate?: string;
  policyOwner?: string;
  assignedReviewers?: string;
  content?: string;
}

// Note: Presentation-specific interfaces (PolicyTableProps, PolicyStatusCardProps,
// PolicyDetailModalProps, PolicyFormProps, PolicyManagerProps, PolicyTemplatesProps)
// have been moved to: presentation/types/interfaces/i.policy.ts

/** A workflow that can approve policies in the organization (GET /v1/policies/:id/approval). */
export interface PolicyUsableWorkflow {
  id: number;
  workflow_title: string;
  step_count: number;
}

/** The policy's pending approval request, if any. */
export interface PolicyPendingApprovalRequest {
  id: number;
  workflow_id: number;
  workflow_title: string;
  current_step: number;
  total_steps: number;
  requested_by: number;
  requested_by_name: string | null;
  created_at: string;
}

/** Approval state of one policy, as GET /api/v1/policies/:id/approval returns it. */
export interface PolicyApprovalState {
  usable_workflows: PolicyUsableWorkflow[];
  pending_request: PolicyPendingApprovalRequest | null;
  review_status: "pending_review" | "approved" | "changes_requested" | null;
  review_comment: string | null;
  reviewed_by: number | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  can_submit: boolean;
  can_approve_directly: boolean;
  can_withdraw: boolean;
}

// ── Policy clauses (api/v1/policies/:id/clauses) ──────────────────────

export type PolicyClauseLinkType =
  | "ai_gateway_guardrail"
  | "agent_control_key"
  | "shadow_ai_rule"
  | "approval_workflow"
  | "training";

/** Which "Carried out by" wording a clause shows; decided by the server. */
export type PolicyClauseState =
  | "guardrail_blocks"
  | "guardrail_masks"
  | "guardrail_on"
  | "guardrail_off"
  | "agent_key_enforce"
  | "agent_key_monitor"
  | "agent_key_off"
  | "shadow_rule_on"
  | "shadow_rule_off"
  | "approval_workflow"
  | "training"
  | "written_only";

/**
 * Why a clause is written only: no link stored, the item is gone, or its
 * table could not be read (the stored link is kept and may still be valid).
 */
export type PolicyClauseUnlinkedReason = "not_linked" | "missing" | "unavailable";

export interface PolicyClauseStatus {
  state: PolicyClauseState;
  linked: boolean;
  /** Set for a written-only clause; null when linked. */
  reason: PolicyClauseUnlinkedReason | null;
  /** action ("block" or "mask") and guardrail_type are set for a guardrail only. */
  target: {
    type: PolicyClauseLinkType;
    id: number;
    name: string;
    action?: string | null;
    guardrail_type?: string | null;
  } | null;
  /** Guardrails only: masked and blocked log rows in the last 30 days. */
  last_30_days: { masked: number; blocked: number } | null;
}

export interface PolicyClause {
  id: number;
  policy_id: number;
  text: string;
  link_type: PolicyClauseLinkType | null;
  link_id: number | null;
  position: number;
  status: PolicyClauseStatus;
}

export interface PolicyClauseList {
  clauses: PolicyClause[];
  total: number;
  linked: number;
}

export interface PolicyClauseInput {
  text: string;
  link_type: PolicyClauseLinkType | null;
  link_id: number | null;
}

export interface PolicyClauseLinkOptionGroup {
  type: PolicyClauseLinkType;
  available: boolean;
  options: Array<{ id: number; name: string }>;
}

export type PolicyClauseCounts = Record<number, { total: number; linked: number }>;
