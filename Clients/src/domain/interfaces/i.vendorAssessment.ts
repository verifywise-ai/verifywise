/**
 * Vendor assessments extension: questionnaire templates and assessments as the staff API
 * returns them (`Servers/domain.layer/interfaces/i.vendorAssessment.ts`).
 */

export const VENDOR_ASSESSMENTS_EXTENSION_KEY = "vendor-assessments";

export const VENDOR_QUESTION_TYPES = [
  "text",
  "textarea",
  "select",
  "multiselect",
  "checkbox",
  "date",
  "number",
] as const;
export type VendorQuestionType = (typeof VENDOR_QUESTION_TYPES)[number];

export type VendorEvidenceMode = "none" | "allowed" | "required";

/** The likelihoods and severities of the vendor risk register, as it spells them. */
export const VENDOR_RISK_LIKELIHOODS = [
  "Rare",
  "Unlikely",
  "Possible",
  "Likely",
  "Almost certain",
] as const;
export const VENDOR_RISK_SEVERITIES = [
  "Negligible",
  "Minor",
  "Moderate",
  "Major",
  "Catastrophic",
] as const;

/** The vendor risk an answer option suggests when the vendor picks it. Staff only. */
export interface VendorOptionRisk {
  description: string;
  impact: string;
  actionPlan: string;
  likelihood: (typeof VENDOR_RISK_LIKELIHOODS)[number];
  severity: (typeof VENDOR_RISK_SEVERITIES)[number];
}

export interface VendorQuestionOption {
  value: string;
  label: string;
  risk?: VendorOptionRisk;
}

export interface VendorQuestionSection {
  id: string;
  title: string;
}

export interface VendorQuestion {
  id: string;
  type: VendorQuestionType;
  label: string;
  order: number;
  sectionId?: string;
  helpText?: string;
  placeholder?: string;
  validation?: { required?: boolean };
  options?: VendorQuestionOption[];
  evidence: VendorEvidenceMode;
  /** With required evidence: the option values that make a file mandatory. Absent: always. */
  evidenceRequiredFor?: string[];
  evidenceHint?: string;
  /** Framework references, shown to staff only. */
  clauses?: string[];
}

export interface VendorQuestionnaireSchema {
  version: string;
  sections: VendorQuestionSection[];
  fields: VendorQuestion[];
}

export interface VendorQuestionnaireTemplateSummary {
  id: number;
  name: string;
  description: string | null;
  is_system: boolean;
  archived_at: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
  question_count: number;
  assessment_count: number;
}

export interface VendorQuestionnaireTemplate extends Omit<
  VendorQuestionnaireTemplateSummary,
  "question_count" | "assessment_count"
> {
  schema: VendorQuestionnaireSchema;
}

export interface VendorQuestionnaireTemplateInput {
  name: string;
  description?: string | null;
  schema: VendorQuestionnaireSchema;
}

export const VENDOR_ASSESSMENT_STATUSES = [
  "draft",
  "sent",
  "in_progress",
  "submitted",
  "clarification_requested",
  "approved",
  "rejected",
  "cancelled",
] as const;
export type VendorAssessmentStatus = (typeof VENDOR_ASSESSMENT_STATUSES)[number];

/** The statuses in which the vendor contact may still write, and so an invitation is of use. */
export const VENDOR_WRITABLE_STATUSES: readonly VendorAssessmentStatus[] = [
  "sent",
  "in_progress",
  "clarification_requested",
];

export const VENDOR_CANCELLABLE_STATUSES: readonly VendorAssessmentStatus[] = [
  "draft",
  ...VENDOR_WRITABLE_STATUSES,
];

export type VendorInvitationState = "none" | "active" | "expired" | "revoked";

export interface VendorAssessmentSummary {
  id: number;
  vendor_id: number;
  vendor_name: string;
  ai_app_id: number | null;
  ai_app_name: string | null;
  template_id: number | null;
  template_name: string;
  contact_name: string | null;
  contact_email: string | null;
  status: VendorAssessmentStatus;
  current_round: number;
  /** A calendar date, `YYYY-MM-DD`. */
  due_date: string | null;
  sent_at: string | null;
  submitted_at: string | null;
  decided_at: string | null;
  /** The reviewer's note for staff. Never shown to the vendor. */
  decision_note: string | null;
  /** The reviewer's note for the vendor contact. */
  shared_note: string | null;
  /** The assessment this one follows, when it is a reassessment. */
  previous_assessment_id: number | null;
  created_at: string;
  updated_at: string;
  invitation: {
    state: VendorInvitationState;
    expires_at: string | null;
    last_opened_at: string | null;
  };
}

export interface VendorAnswer {
  value?: string | number | boolean | string[] | null;
  note?: string;
}

/** What a reviewer asked when they sent a submitted round back to the vendor. */
export interface VendorClarifications {
  message: string;
  questions: Array<{ questionId: string; message: string }>;
  requested_by: number | null;
  requested_at: string;
}

export interface VendorAssessmentRound {
  round: number;
  /** The request that opened this round; `null` for the first round. */
  clarifications: VendorClarifications | null;
  status: "draft" | "submitted";
  /** `null` while the vendor is still writing the round. */
  answers: Record<string, VendorAnswer> | null;
  submitted_at: string | null;
  answers_hash: string | null;
  updated_at: string;
}

export interface VendorAssessmentFile {
  id: number;
  round: number;
  question_id: string;
  filename: string;
  type: string | null;
  size: number | null;
  created_at: string;
}

/** Where the AI analysis of a submitted round stands. It runs in the background. */
export type VendorAnalysisStatus =
  "off" | "pending" | "running" | "complete" | "ai_not_configured" | "ai_failed";

export interface VendorAssessmentAnalysis {
  status: VendorAnalysisStatus;
  /** The round the analysis is of. */
  round?: number;
  model?: string;
  suggestionCount?: number;
  stageStartedAt?: string;
}

export interface VendorAssessmentDetail extends VendorAssessmentSummary {
  /** Absent in an answer cached before the field existed; read as off. */
  analysis?: VendorAssessmentAnalysis;
  /** Whether the organization has the AI analysis of submitted answers switched on. */
  analysis_enabled?: boolean;
  /** The questions as they were when the assessment was sent; `null` on a draft. */
  questions_snapshot: VendorQuestionnaireSchema | null;
  rounds: VendorAssessmentRound[];
  files: VendorAssessmentFile[];
}

export type VendorDecisionInput =
  | { outcome: "approve"; note?: string; sharedNote?: string; reviewDate?: string }
  | { outcome: "reject"; note: string; sharedNote?: string }
  | {
      outcome: "clarify";
      clarifications: { message: string; questions: VendorClarifications["questions"] };
    };

export interface VendorDecisionResult extends VendorAssessmentSummary {
  /** False when the decision is stored but its email to the contact could not be sent. */
  contact_notified: boolean;
}

export interface VendorAssessmentHistory {
  rounds: Array<{
    round: number;
    status: "draft" | "submitted";
    submitted_at: string | null;
    answers_hash: string | null;
    clarifications: VendorClarifications | null;
    /** The questions whose answer, note or files changed against the round before. */
    changed_question_ids: string[];
  }>;
  /** The assessments this one follows, nearest first. */
  earlier_assessments: Array<{
    id: number;
    template_name: string;
    status: VendorAssessmentStatus;
    sent_at: string | null;
    submitted_at: string | null;
    decided_at: string | null;
    created_at: string;
  }>;
}

export interface VendorAssessmentInput {
  vendor_id: number;
  template_id: number;
  ai_app_id?: number | null;
  contact_name?: string | null;
  contact_email?: string | null;
  due_date?: string | null;
}

export interface VendorAssessmentFilters {
  vendorId?: number;
  status?: VendorAssessmentStatus;
  due?: "overdue";
}
