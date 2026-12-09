// Mirrors Servers/domain.layer/interfaces/i.orgUseCaseTemplate.ts.

/** A risk an organization template adds to the risk register of each use case made from it. */
export interface OrgUseCaseTemplateRisk {
  id: number;
  risk_name: string;
  risk_description: string | null;
  risk_category: string[];
  likelihood: string | null;
  severity: string | null;
  ai_lifecycle_phase: string | null;
  impact: string | null;
  sort_order: number;
}

/** A risk as sent on create or update: an id keeps an existing risk, none adds one. */
export type OrgUseCaseTemplateRiskInput = Omit<OrgUseCaseTemplateRisk, "id" | "sort_order"> & {
  id?: number;
};

/** A use case template an Admin made for the organization. Text is shown as typed. */
export interface OrgUseCaseTemplate {
  id: number;
  name: string;
  description: string | null;
  goal: string | null;
  target_industry: string | null;
  ai_risk_classification: string | null;
  high_risk_roles: string[];
  frameworks: { id: number; name: string }[];
  risks: OrgUseCaseTemplateRisk[];
  used_by_count: number;
  created_at: string;
  updated_at: string;
}

export interface OrgUseCaseTemplateInput {
  name: string;
  description?: string | null;
  goal?: string | null;
  target_industry?: string | null;
  ai_risk_classification?: string | null;
  high_risk_roles?: string[];
  framework_ids?: number[];
  risks?: OrgUseCaseTemplateRiskInput[];
}

/** A use case made from a template that lacks some of its frameworks or risks. */
export interface UseCaseMissingItems {
  project_id: number;
  project_title: string;
  owner_name: string | null;
  framework_ids: number[];
  template_risk_ids: number[];
}

export interface ApplyMissingItem {
  project_id: number;
  framework_ids: number[];
  template_risk_ids: number[];
}

export type ApplySkipReason =
  | "approval_pending"
  | "approval_rejected"
  | "approval_withdrawn"
  | "retired"
  | "not_linked"
  | "failed";

export interface ApplyMissingResult {
  updated: number;
  skipped: {
    project_id: number;
    project_title: string | null;
    reason: ApplySkipReason;
    /** True when the risks were added but the frameworks skipped (pending approval). */
    frameworks_only: boolean;
    /** On a frameworks-only "failed" skip: the frameworks that were not added. */
    framework_ids?: number[];
  }[];
}
