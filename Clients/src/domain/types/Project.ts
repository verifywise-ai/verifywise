import { LifecycleStage } from "../enums/lifecycleStage.enum";
import { HighRiskRole } from "../enums/highRiskRole.enum";
// this model will be replaced by the one inside structures/new-mock-data/projects.mock.ts directory

export type Project = {
  id: number;
  uc_id?: string;
  project_title: string;
  owner: number | null;
  /** An owner with no account: email notices only, no access (#5256). */
  external_owner_name?: string | null;
  external_owner_email?: string | null;
  members: string[];
  start_date: Date;
  ai_risk_classification: "high risk" | "limited risk" | "minimal risk" | null;
  /** EU AI Act roles, Provider first. Read it with projectHighRiskRoles(). */
  high_risk_roles?: HighRiskRole[];
  /** Deprecated single role derived by the server; read high_risk_roles instead. */
  type_of_high_risk_role?: HighRiskRole | null;
  goal: string;
  last_updated: Date;
  last_updated_by: number;
  framework: {
    project_framework_id: number;
    framework_id: number;
    name: string;
  }[];
  /** Organization-imported frameworks attached to this use case (#5254). */
  imported_frameworks?: {
    project_imported_framework_id: number;
    imported_framework_id: number;
    name: string;
  }[];
  monitored_regulations_and_standards: string[];
  geography?: number;
  target_industry?: string;
  is_demo?: boolean; // flag for demo projects seeded by the auto-driver
  description?: string;
  is_organizational?: boolean;
  /** The organization template the use case was created from, if any. */
  use_case_template_id?: number | null;
  use_case_template_name?: string | null;

  // Regulation-agnostic use-case classification
  use_case_category?: string | null;
  use_case_purpose?: string | null;
  use_case_audience?: "Internal" | "External" | "Both" | string | null;
  deployment_context?: string | null;
  status?:
    | "Not started"
    | "In progress"
    | "Under review"
    | "Completed"
    | "Closed"
    | "On hold"
    | "Rejected";
  /** Lifecycle (#5187), separate from status. */
  lifecycle_stage?: LifecycleStage;
  /** YYYY-MM-DD */
  go_live_date?: string | null;
  retired_at?: string | null;
  last_confirmed_at?: string | null;
  last_confirmed_by?: number | null;
  department?: string | null;
  has_pending_approval?: boolean;
  approval_status?: "pending" | "rejected" | null;
  approval_workflow_id?: number | null;
  _source?: string; // Plugin source identifier (e.g., 'jira-assets')
  // vendors: string[];

  // statistical fields
  doneSubcontrols?: number;
  totalSubcontrols?: number;
  answeredAssessments?: number;
  totalAssessments?: number;
};
