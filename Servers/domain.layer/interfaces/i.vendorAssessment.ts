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
