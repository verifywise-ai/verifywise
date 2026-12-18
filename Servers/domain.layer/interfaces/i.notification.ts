/**
 * Notification type enum
 * Defines the various notification categories
 */
export enum NotificationType {
  // Task notifications
  TASK_ASSIGNED = "task_assigned",
  TASK_UPDATED = "task_updated",
  TASK_COMPLETED = "task_completed",

  // Review notifications
  REVIEW_REQUESTED = "review_requested",
  REVIEW_APPROVED = "review_approved",
  REVIEW_REJECTED = "review_rejected",

  // Approval workflow notifications
  APPROVAL_REQUESTED = "approval_requested",
  APPROVAL_APPROVED = "approval_approved",
  APPROVAL_REJECTED = "approval_rejected",
  APPROVAL_COMPLETE = "approval_complete",
  APPROVAL_STEP_OVERDUE_ESCALATION = "approval_step_overdue_escalation",
  APPROVAL_AUTO_APPROVED = "approval_auto_approved",

  // Policy notifications
  POLICY_DUE_SOON = "policy_due_soon",
  POLICY_OVERDUE = "policy_overdue",

  // Risk notifications (flag written only by the nightly evidence-freshness sweep)
  EVIDENCE_STALE = "evidence_stale",
  RISK_INHERITANCE_STALE = "risk_inheritance_stale",
  MODEL_RISK_CANDIDATES = "model_risk_candidates",
  USE_CASE_TEMPLATE_ITEMS_ADDED = "use_case_template_items_added",
  VENDOR_RISK_CANDIDATES = "vendor_risk_candidates",
  RISK_DEADLINE_DUE_SOON = "risk_deadline_due_soon",
  MODEL_RISK_DUE_SOON = "model_risk_due_soon",

  // Training notifications
  TRAINING_ASSIGNED = "training_assigned",
  TRAINING_COMPLETED = "training_completed",
  TRAINING_DUE_SOON = "training_due_soon",
  TRAINING_OVERDUE = "training_overdue",

  // Vendor notifications
  VENDOR_REVIEW_DUE = "vendor_review_due",
  VENDOR_RESEARCH_FINDINGS = "vendor_research_findings",
  VENDOR_ASSESSMENT_SUBMITTED = "vendor_assessment_submitted",
  VENDOR_ASSESSMENT_ANALYSIS_READY = "vendor_assessment_analysis_ready",

  // File notifications
  FILE_UPLOADED = "file_uploaded",
  FILE_EXPIRING = "file_expiring",

  // Inventory lifecycle notifications ("still live?" check, #5187)
  LIFECYCLE_CONFIRMATION_DUE = "lifecycle_confirmation_due",

  // Collaboration notifications
  COMMENT_ADDED = "comment_added",
  MENTION = "mention",

  // Shadow AI notifications
  SHADOW_AI_ALERT = "shadow_ai_alert",

  // Copilot usage notifications (extensions/copilot-usage/findingNotifications.service.ts)
  COPILOT_USAGE_FINDING = "copilot_usage_finding",

  // MRM (Model Risk Management) monitoring notifications
  MRM_METRIC_BREACH = "mrm_metric_breach",
  MRM_REVALIDATION_DUE = "mrm_revalidation_due",

  // AI Gateway notifications
  AI_GATEWAY_BUDGET_WARNING = "ai_gateway_budget_warning",
  AI_GATEWAY_BUDGET_EXHAUSTED = "ai_gateway_budget_exhausted",
  AI_GATEWAY_GUARDRAIL_SPIKE = "ai_gateway_guardrail_spike",
  AI_GATEWAY_CONFIG_CHANGE = "ai_gateway_config_change",
  AI_GATEWAY_VIRTUAL_KEY_BUDGET_EXHAUSTED = "ai_gateway_virtual_key_budget_exhausted",
  AI_GATEWAY_APPROVAL_PENDING = "ai_gateway_approval_pending",

  // AI Detection notifications (services/aiDetection/scanNotifications.ts)
  AI_DETECTION_SCAN_COMPLETED = "ai_detection_scan_completed",
  AI_DETECTION_SCAN_FAILED = "ai_detection_scan_failed",
  AI_DETECTION_SCAN_ATTENTION = "ai_detection_scan_attention",

  // System notifications
  SYSTEM = "system",

  // Assignment notifications
  ASSIGNMENT_OWNER = "assignment_owner",
  ASSIGNMENT_REVIEWER = "assignment_reviewer",
  ASSIGNMENT_APPROVER = "assignment_approver",
  ASSIGNMENT_MEMBER = "assignment_member",
  ASSIGNMENT_ASSIGNEE = "assignment_assignee",
  ASSIGNMENT_ACTION_OWNER = "assignment_action_owner",
}

/**
 * Entity type enum
 * Defines the type of entity the notification relates to
 */
export enum NotificationEntityType {
  PROJECT = "project",
  TASK = "task",
  POLICY = "policy",
  VENDOR = "vendor",
  MODEL = "model",
  TRAINING = "training",
  FILE = "file",
  USE_CASE = "use_case",
  AI_APP = "ai_app",
  RISK = "risk",
  ASSESSMENT = "assessment",
  COMMENT = "comment",
  USER = "user",
  SHADOW_AI_TOOL = "shadow_ai_tool",
  AI_GATEWAY = "ai_gateway",
  AI_ACTION = "ai_action",
  EVIDENCE = "evidence",
  AI_DETECTION_SCAN = "ai_detection_scan",
}

/**
 * Notification interface
 * Represents a single notification record
 */
export interface INotification {
  id?: number;
  user_id: number;
  type: NotificationType;
  title: string;
  message: string;
  entity_type?: NotificationEntityType | null;
  entity_id?: number | null;
  entity_name?: string | null;
  action_url?: string | null;
  is_read: boolean;
  read_at?: Date | null;
  created_at?: Date;
  created_by?: number | null;
  metadata?: Record<string, any> | null;
}

/**
 * Notification safe JSON format (for API responses)
 */
export interface INotificationJSON {
  id: number;
  user_id: number;
  type: NotificationType;
  title: string;
  message: string;
  entity_type?: NotificationEntityType | null;
  entity_id?: number | null;
  entity_name?: string | null;
  action_url?: string | null;
  is_read: boolean;
  read_at?: string | null;
  created_at: string;
  created_by?: number | null;
  metadata?: Record<string, any> | null;
}

/**
 * Create notification input
 */
export interface ICreateNotification {
  user_id: number;
  type: NotificationType;
  title: string;
  message: string;
  entity_type?: NotificationEntityType;
  entity_id?: number;
  entity_name?: string;
  action_url?: string;
  created_by?: number;
  metadata?: Record<string, any>;
}

/**
 * Notification with user details (for queries with joins)
 */
export interface INotificationWithUser extends INotification {
  user_name?: string;
  user_surname?: string;
  user_email?: string;
  creator_name?: string;
  creator_surname?: string;
}

/**
 * Notification summary for bell icon badge
 */
export interface INotificationSummary {
  unread_count: number;
  total_count: number;
  recent_notifications: INotificationJSON[];
}

/**
 * Notification filters for querying
 */
export interface INotificationFilters {
  user_id?: number;
  type?: NotificationType | NotificationType[];
  entity_type?: NotificationEntityType;
  entity_id?: number;
  is_read?: boolean;
  from_date?: Date;
  to_date?: Date;
  limit?: number;
  offset?: number;
}

/**
 * Real-time notification payload (sent via SSE)
 */
export interface IRealtimeNotification {
  type: "notification";
  data: INotificationJSON;
}

/**
 * Bulk notification request (for sending to multiple users)
 */
export interface IBulkNotification {
  user_ids: number[];
  type: NotificationType;
  title: string;
  message: string;
  entity_type?: NotificationEntityType;
  entity_id?: number;
  entity_name?: string;
  action_url?: string;
  created_by?: number;
  metadata?: Record<string, any>;
}

/** Values for the {placeholders} in a translation key. */
export type ITranslationVars = Record<string, string | number>;

/**
 * Email notification configuration
 * Used when a notification should also trigger an email.
 *
 * The subject is either fixed English text (`subject`) or a dictionary key
 * (`subjectKey` + `subjectVars`) that sendInAppNotification translates into the
 * recipient's saved language. The template body stays English.
 */
export type IEmailNotificationConfig = {
  template: string;
  variables: Record<string, string>;
} & (
  | { subject: string; subjectKey?: never; subjectVars?: never }
  | { subject?: never; subjectKey: string; subjectVars?: ITranslationVars }
);

/** Title of an in-app notification: English text, or a key translated per recipient. */
export type INotificationTitle =
  | { title: string; titleKey?: never; titleVars?: never }
  | { title?: never; titleKey: string; titleVars?: ITranslationVars };

/** Message of an in-app notification: English text, or a key translated per recipient. */
export type INotificationMessage =
  | { message: string; messageKey?: never; messageVars?: never }
  | { message?: never; messageKey: string; messageVars?: ITranslationVars };

/**
 * What sendInAppNotification accepts. Keys (`titleKey`, `messageKey`, and the
 * email's `subjectKey`) are translated with the recipient's saved language,
 * read once per recipient. A caller that already knows that language (because
 * it needs it for its own vars) passes it as `lang` to skip the lookup.
 */
export type IInAppNotificationInput = Omit<ICreateNotification, "title" | "message"> &
  INotificationTitle &
  INotificationMessage & { lang?: string };

/**
 * Notification with optional email
 * For creating notifications that also send emails
 */
export interface INotificationWithEmail extends ICreateNotification {
  send_email?: boolean;
  email_config?: IEmailNotificationConfig;
}
