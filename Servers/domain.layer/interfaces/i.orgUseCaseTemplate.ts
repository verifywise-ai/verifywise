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

export type OrgUseCaseTemplateRiskInput = Omit<OrgUseCaseTemplateRisk, "id" | "sort_order"> & {
  id?: number;
};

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
    /**
     * On a frameworks-only "failed" skip: the frameworks the add path refused.
     * Others in the same push may have been added.
     */
    framework_ids?: number[];
  }[];
}
