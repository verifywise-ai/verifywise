import path from "path";

/**
 * Centralized email template constants
 *
 * Template alias format: entity.action.role
 * Maps semantic aliases to actual MJML template filenames
 */

// Resolve templates directory relative to this constants file
// __dirname points to Servers/constants after transpilation
export const TEMPLATES_DIR = path.resolve(__dirname, "../templates");

export const EMAIL_TEMPLATES = {
  // Account management templates
  ACCOUNT_CREATION: "account-creation-email.mjml",
  PASSWORD_RESET: "password-reset-email.mjml",

  // Project templates
  PROJECT_CREATED_ADMIN: "project-created-admin.mjml",

  // User role templates
  USER_ADDED_PROJECT_ADMIN: "user-added-project-admin.mjml",
  USER_ADDED_PROJECT_AUDITOR: "user-added-project-auditor.mjml",
  USER_ADDED_PROJECT_EDITOR: "user-added-project-editor.mjml",
  USER_ADDED_PROJECT_REVIEWER: "user-added-project-reviewer.mjml",

  // Role change templates
  MEMBER_ROLE_CHANGED_EDITOR_TO_ADMIN: "member-role-changed-editor-to-admin.mjml",

  // Policy templates
  POLICY_REVIEW_REMINDER: "policy-review-reminder.mjml",

  // Task templates
  TASK_ASSIGNED: "task-assigned.mjml",
  TASK_UPDATED: "task-updated.mjml",

  // Review templates
  REVIEW_REQUESTED: "review-requested.mjml",
  REVIEW_APPROVED: "review-approved.mjml",
  REVIEW_REJECTED: "review-rejected.mjml",

  // Approval workflow templates
  APPROVAL_REQUESTED: "approval-requested.mjml",
  APPROVAL_STEP_COMPLETED: "approval-step-completed.mjml",
  APPROVAL_COMPLETE: "approval-complete.mjml",
  APPROVAL_REJECTED: "approval-rejected.mjml",
  APPROVAL_STEP_OVERDUE: "approval-step-overdue.mjml",

  // Training templates
  TRAINING_ASSIGNED: "training-assigned.mjml",
  TRAINING_REMINDER: "training-reminder.mjml",

  // Vendor templates
  VENDOR_REVIEW_DUE: "vendor-review-due.mjml",
  VENDOR_ASSESSMENT_INVITATION: "vendor-assessment-invitation.mjml",
  VENDOR_ASSESSMENT_CODE: "vendor-assessment-code.mjml",
  VENDOR_ASSESSMENT_SUBMITTED: "vendor-assessment-submitted.mjml",
  VENDOR_ASSESSMENT_CLARIFICATION: "vendor-assessment-clarification.mjml",
  VENDOR_ASSESSMENT_DECISION: "vendor-assessment-decision.mjml",
  VENDOR_ASSESSMENT_REMINDER: "vendor-assessment-reminder.mjml",

  // Incident templates
  INCIDENT_CRITICAL_ESCALATION: "incident-critical-escalation.mjml",

  // Risk deadline templates
  RISK_DEADLINE_DUE: "risk-deadline-due.mjml",

  // Shadow AI templates
  SHADOW_AI_ALERT: "shadow-ai-alert.mjml",

  // Copilot usage templates
  COPILOT_USAGE_FINDING: "copilot-usage-finding.mjml",

  // AI Detection templates
  AI_DETECTION_SCAN_ALERT: "ai-detection-scan-alert.mjml",

  // MRM templates
  MRM_BREACH_ALERT: "mrm-breach-alert.mjml",
  MRM_REVALIDATION_DUE: "mrm-revalidation-due.mjml",

  // File lifecycle templates
  FILE_EXPIRING: "file-expiring.mjml",

  // Inventory lifecycle templates
  LIFECYCLE_CONFIRMATION_DUE: "lifecycle-confirmation-due.mjml",

  // External use case owners (no account; email only)
  EXTERNAL_OWNER_NOTICE: "external-owner-notice.mjml",

  // AI Gateway templates
  AI_GATEWAY_BUDGET_WARNING: "ai-gateway-budget-warning.mjml",
  AI_GATEWAY_BUDGET_EXHAUSTED: "ai-gateway-budget-exhausted.mjml",
  AI_GATEWAY_GUARDRAIL_SPIKE: "ai-gateway-guardrail-spike.mjml",
  AI_GATEWAY_CONFIG_CHANGE: "ai-gateway-config-change.mjml",
  AI_GATEWAY_VIRTUAL_KEY_BUDGET_EXHAUSTED: "ai-gateway-virtual-key-budget-exhausted.mjml",

  // Intake form templates
  INTAKE_SUBMISSION_RECEIVED: "intake-submission-received.mjml",
  INTAKE_SUBMISSION_APPROVED: "intake-submission-approved.mjml",
  INTAKE_SUBMISSION_REJECTED: "intake-submission-rejected.mjml",
  INTAKE_NEW_SUBMISSION_ADMIN: "intake-new-submission-admin.mjml",
  INTAKE_SECOND_REVIEW: "intake-second-review.mjml",

  // Assignment notification template
  ASSIGNMENT_NOTIFICATION: "assignment-notification.mjml",

  // AI app bulk assessment: one summary per owner per run
  AI_APP_ASSESSMENTS_ASSIGNED: "ai-app-assessments-assigned.mjml",
} as const;

// Type-safe template keys
export type EmailTemplateKey = keyof typeof EMAIL_TEMPLATES;

// Helper function to get template by key
export const getEmailTemplate = (key: EmailTemplateKey): string => {
  return EMAIL_TEMPLATES[key];
};
