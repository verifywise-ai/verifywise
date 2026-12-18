/**
 * Vendor assessments extension: the questionnaire schema and the template record.
 *
 * The schema is the intake form builder's field schema (`{ version, fields }`) with what a
 * vendor questionnaire adds: sections, evidence settings, framework clauses for staff, and a
 * prepared risk on an answer option. Intake-only keys (visibility rules, formulas, entity
 * mappings, LLM field guidance) are not part of it and are dropped when a template is saved.
 */

export const VENDOR_ASSESSMENTS_EXTENSION_KEY = "vendor-assessments";

/** The field types a vendor questionnaire offers. */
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

export const VENDOR_EVIDENCE_MODES = ["none", "allowed", "required"] as const;
export type VendorEvidenceMode = (typeof VENDOR_EVIDENCE_MODES)[number];

/** The vendor risk register's own values (enum_vendorrisks_likelihood, _risk_severity). */
export const VENDOR_RISK_LIKELIHOODS = [
  "Rare",
  "Unlikely",
  "Possible",
  "Likely",
  "Almost certain",
] as const;
export type VendorRiskLikelihood = (typeof VENDOR_RISK_LIKELIHOODS)[number];

export const VENDOR_RISK_SEVERITIES = [
  "Negligible",
  "Minor",
  "Moderate",
  "Major",
  "Catastrophic",
] as const;
export type VendorRiskSeverity = (typeof VENDOR_RISK_SEVERITIES)[number];

/** The vendor risk suggested when the vendor picks the option that carries it. */
export interface IVendorOptionRisk {
  description: string;
  impact: string;
  actionPlan: string;
  likelihood: VendorRiskLikelihood;
  severity: VendorRiskSeverity;
}

export interface IVendorQuestionOption {
  value: string;
  label: string;
  risk?: IVendorOptionRisk;
}

export interface IVendorQuestionSection {
  id: string;
  title: string;
}

export interface IVendorQuestion {
  id: string;
  type: VendorQuestionType;
  label: string;
  order: number;
  /** The section the question is shown in; absent when the questionnaire has no sections. */
  sectionId?: string;
  /** Text shown to the vendor under the question. */
  helpText?: string;
  placeholder?: string;
  validation?: { required?: boolean };
  options?: IVendorQuestionOption[];
  evidence: VendorEvidenceMode;
  /**
   * With `evidence: "required"`: the option values that make a file mandatory. Absent means a
   * file is always mandatory.
   */
  evidenceRequiredFor?: string[];
  /** What to upload, shown to the vendor next to the upload control. */
  evidenceHint?: string;
  /** Framework references shown to staff on the assessment, never in the portal. */
  clauses?: string[];
}

export interface IVendorQuestionnaireSchema {
  version: string;
  sections: IVendorQuestionSection[];
  fields: IVendorQuestion[];
}

/** A row of vendor_questionnaire_templates. */
export interface IVendorQuestionnaireTemplate {
  id: number;
  organization_id: number;
  name: string;
  description: string | null;
  schema: IVendorQuestionnaireSchema;
  is_system: boolean;
  archived_at: Date | null;
  created_by: number | null;
  created_at: Date;
  updated_at: Date;
}

/** A template as a list shows it: no schema, with its question and assessment counts. */
export interface IVendorQuestionnaireTemplateSummary extends Omit<
  IVendorQuestionnaireTemplate,
  "schema" | "organization_id"
> {
  question_count: number;
  assessment_count: number;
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

/** The statuses in which the vendor contact may still write. */
export const VENDOR_WRITABLE_STATUSES: readonly VendorAssessmentStatus[] = [
  "sent",
  "in_progress",
  "clarification_requested",
];

/** The statuses an editor may cancel from. */
export const VENDOR_CANCELLABLE_STATUSES: readonly VendorAssessmentStatus[] = [
  "draft",
  ...VENDOR_WRITABLE_STATUSES,
];

export type VendorAnalysisStatus =
  "off" | "pending" | "running" | "complete" | "ai_not_configured" | "ai_failed";

export interface IVendorAssessmentAnalysis {
  status: VendorAnalysisStatus;
  /** The round the analysis is of. */
  round?: number;
  model?: string;
  promptVersion?: string;
  suggestionCount?: number;
  error?: string;
  stageStartedAt?: string;
}

/**
 * A row of vendor_assessments as staff code reads it. The hashes of the link token and of
 * the sign-in code are not part of it: only the invitation service selects them.
 */
export interface IVendorAssessment {
  id: number;
  organization_id: number;
  vendor_id: number;
  ai_app_id: number | null;
  template_id: number | null;
  template_name: string;
  questions_snapshot: IVendorQuestionnaireSchema | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_ref: string;
  status: VendorAssessmentStatus;
  current_round: number;
  /** A calendar date, `YYYY-MM-DD`. */
  due_date: string | null;
  sent_at: Date | null;
  submitted_at: Date | null;
  decided_by: number | null;
  decided_at: Date | null;
  decision_note: string | null;
  shared_note: string | null;
  previous_assessment_id: number | null;
  llm_key_id: number | null;
  analysis: IVendorAssessmentAnalysis;
  has_token: boolean;
  token_expires_at: Date | null;
  token_revoked_at: Date | null;
  last_opened_at: Date | null;
  created_by: number | null;
  created_at: Date;
  updated_at: Date;
}

/** An assessment with the names a list or a page shows next to it. */
export interface IVendorAssessmentWithNames extends IVendorAssessment {
  vendor_name: string;
  ai_app_name: string | null;
}

export type VendorResponseStatus = "draft" | "submitted";

/** One answer: the value the field type gives, and the vendor's optional note. */
export interface IVendorAnswer {
  value?: string | number | boolean | string[] | null;
  note?: string;
}

/**
 * What a reviewer asked when they sent a submitted round back. Stored on the round the
 * request opened. `requested_by` is a user id and never reaches the vendor.
 */
export interface IVendorClarifications {
  message: string;
  questions: Array<{ questionId: string; message: string }>;
  requested_by: number | null;
  /** ISO time. */
  requested_at: string;
}

export interface IVendorAssessmentResponse {
  id: number;
  assessment_id: number;
  round: number;
  answers: Record<string, IVendorAnswer>;
  clarifications: IVendorClarifications | null;
  status: VendorResponseStatus;
  submitted_by_contact_ref: string | null;
  submitted_at: Date | null;
  answers_hash: string | null;
  created_at: Date;
  updated_at: Date;
}

/** An evidence file of an assessment, with the file's own name, type and size. */
export interface IVendorAssessmentFile {
  id: number;
  assessment_id: number;
  response_id: number;
  round: number;
  question_id: string;
  file_id: number;
  filename: string;
  type: string | null;
  size: number | null;
  created_at: Date;
}
