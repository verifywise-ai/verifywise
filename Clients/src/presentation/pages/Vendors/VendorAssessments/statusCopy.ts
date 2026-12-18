import type { ChipVariant } from "../../../types/interfaces/i.chip";
import {
  VENDOR_WRITABLE_STATUSES,
  VendorAssessmentStatus,
  VendorAssessmentSummary,
  VendorInvitationState,
} from "../../../../domain/interfaces/i.vendorAssessment";

/** Whole words per status, so each one translates as a whole. */
export const STATUS_LABEL: Record<VendorAssessmentStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  in_progress: "In progress",
  submitted: "Submitted",
  clarification_requested: "Clarification requested",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

export const STATUS_VARIANT: Record<VendorAssessmentStatus, ChipVariant> = {
  draft: "default",
  sent: "info",
  in_progress: "info",
  submitted: "warning",
  clarification_requested: "warning",
  approved: "success",
  rejected: "error",
  cancelled: "default",
};

export const INVITATION_LABEL: Record<VendorInvitationState, string> = {
  none: "Not sent",
  active: "Link active",
  expired: "Link expired",
  revoked: "Link revoked",
};

/** Today as a calendar date in the browser's time zone, `YYYY-MM-DD`. */
export const todayDate = (now: Date = new Date()): string => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/** Past its due date while the vendor still has to answer. */
export const isOverdue = (
  assessment: Pick<VendorAssessmentSummary, "status" | "due_date">,
  today: string = todayDate(),
): boolean =>
  assessment.due_date !== null &&
  assessment.due_date < today &&
  VENDOR_WRITABLE_STATUSES.includes(assessment.status);

/** The actions an editor has on an assessment in its present state. */
export interface AvailableActions {
  edit: boolean;
  send: boolean;
  resend: boolean;
  revoke: boolean;
  cancel: boolean;
}

export const availableActions = (
  assessment: Pick<VendorAssessmentSummary, "status" | "invitation">,
): AvailableActions => {
  const open = VENDOR_WRITABLE_STATUSES.includes(assessment.status);
  return {
    edit: assessment.status === "draft",
    send: assessment.status === "draft",
    resend: open,
    revoke: open && assessment.invitation.state === "active",
    cancel: assessment.status === "draft" || open,
  };
};
