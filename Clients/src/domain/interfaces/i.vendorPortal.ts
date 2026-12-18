/**
 * The vendor portal's own shapes (`/api/v1/vendor-portal`). The portal shows a vendor contact
 * one assessment; nothing here is a staff record.
 */
import type { VendorAnswer, VendorEvidenceMode, VendorQuestionType } from "./i.vendorAssessment";

export interface PortalInvitation {
  masked_email: string;
  code_minutes: number;
}

export interface PortalSessionGrant {
  session_token: string;
  expires_in_seconds: number;
}

export interface PortalQuestion {
  id: string;
  type: VendorQuestionType;
  label: string;
  order: number;
  sectionId?: string;
  helpText?: string;
  placeholder?: string;
  required: boolean;
  options?: Array<{ value: string; label: string }>;
  evidence: VendorEvidenceMode;
  evidenceRequiredFor?: string[];
  evidenceHint?: string;
}

export interface PortalQuestions {
  sections: Array<{ id: string; title: string }>;
  fields: PortalQuestion[];
}

export interface PortalFile {
  id: number;
  question_id: string;
  round: number;
  filename: string;
  type: string | null;
  size: number | null;
  created_at: string;
}

/** A reviewer's request to look at answers again, as the contact gets it. */
export interface PortalClarifications {
  message: string;
  questions: Array<{ questionId: string; message: string }>;
  requested_at: string;
}

export type PortalStatus = "open" | "submitted" | "approved" | "rejected";

export interface PortalAssessment {
  status: PortalStatus;
  writable: boolean;
  organization_name: string;
  vendor_name: string;
  questionnaire_name: string;
  contact_name: string | null;
  /** A calendar date, `YYYY-MM-DD`. */
  due_date: string | null;
  round: number;
  questions: PortalQuestions;
  answers: Record<string, VendorAnswer>;
  /** What the reviewer asked when this round was opened; `null` in the first round. */
  clarifications: PortalClarifications | null;
  files: PortalFile[];
  saved_at: string | null;
  submitted_at: string | null;
  decided_at: string | null;
  shared_note: string | null;
  /** Whether the organization has the answers analysed by an AI system. Absent means no. */
  ai_processing?: boolean;
}

export type PortalProblemKind = "answer_required" | "evidence_required" | "answer_invalid";

export interface PortalProblem {
  questionId: string;
  problem: PortalProblemKind;
}

export type PortalAnswers = Record<string, VendorAnswer>;
