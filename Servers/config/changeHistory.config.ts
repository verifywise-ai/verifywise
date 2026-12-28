/**
 * Change History Configuration
 *
 * This file defines the configuration for each entity that supports change history tracking.
 * When adding a new entity, simply add its configuration here and create the corresponding
 * database table using the migration template.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import logger from "../utils/logger/fileLogger";
import { formatHighRiskRoles } from "../utils/highRiskRoles.utils";

/**
 * User query result type for formatters
 */
interface UserQueryResult {
  id: number;
  name: string | null;
  surname: string | null;
  email: string | null;
}

/**
 * Framework object type for formatters
 */
interface FrameworkObject {
  name?: string;
  framework_id?: number;
  id?: number;
}

/**
 * Entity type enum - add new entity types here
 */
export type EntityType =
  | "model_inventory"
  | "vendor"
  | "use_case"
  | "ai_app"
  | "evidence_hub"
  | "control_eu"
  | "subcontrol_eu"
  | "annex_category"
  | "risk"
  | "vendor_risk"
  | "policy"
  | "incident"
  | "file"
  | "task"
  | "training"
  | "model_risk"
  | "dataset"
  | "ai_gateway_endpoint"
  | "ai_gateway_guardrail"
  | "agent_skill";

/**
 * Field formatter function type
 */
export type FieldFormatter = (value: unknown, context?: FormatterContext) => Promise<string>;

/**
 * What a formatter that looks rows up needs to stay inside one tenant and,
 * while an update holds a row lock, on the update's own connection.
 */
export interface FormatterContext {
  /** Lookups only resolve ids that belong to this organization. */
  organizationId?: number;
  /** Run lookups on this transaction instead of a separate pool connection. */
  transaction?: Transaction;
}

let savepointSeq = 0;

/**
 * Runs `work` on a caller's transaction inside its own SAVEPOINT: Postgres
 * aborts the whole transaction on any error, so without one a failed history
 * statement would make the caller's own write fail. On success the savepoint
 * is released; on failure it is rolled back to and released, the error is
 * rethrown, and the caller's transaction goes on. Without a transaction the
 * work just runs.
 *
 * The SQL is issued explicitly because a sequelize v6 nested transaction
 * never releases its savepoint on commit.
 */
export const runInSavepoint = async <T>(
  work: () => Promise<T>,
  transaction?: Transaction,
  name = "history_write",
): Promise<T> => {
  if (!transaction) return work();
  savepointSeq += 1;
  const savepoint = `${name}_${savepointSeq}`;
  await sequelize.query(`SAVEPOINT ${savepoint}`, { transaction });
  try {
    const result = await work();
    await sequelize.query(`RELEASE SAVEPOINT ${savepoint}`, { transaction });
    return result;
  } catch (error) {
    await sequelize.query(`ROLLBACK TO SAVEPOINT ${savepoint}`, { transaction });
    await sequelize.query(`RELEASE SAVEPOINT ${savepoint}`, { transaction });
    throw error;
  }
};

/**
 * Runs a formatter's lookup SELECT, in a savepoint when on a caller's
 * transaction, so a failed name lookup falls back to the id label instead of
 * failing the caller's write.
 */
const selectInSavepoint = async <T extends object>(
  sql: string,
  replacements: Record<string, unknown>,
  transaction?: Transaction,
): Promise<T[]> =>
  runInSavepoint(
    () => sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT, transaction }),
    transaction,
    "history_lookup",
  );

/**
 * Formatter for an id that references a row by name: resolves `id` with
 * `sql` (selecting a `name` column, filtered by `:id` and `:organizationId`),
 * or falls back to `${label} #id`. Used for incident foreign keys so history
 * shows names, like the user formatter.
 *
 * The lookup is always tenant-scoped: without an organizationId in the
 * context it does not query at all and shows the fallback, so a name from
 * another organization can never be disclosed.
 */
const namedRowFormatter =
  (sql: string, label: string): FieldFormatter =>
  async (value: unknown, context?: FormatterContext): Promise<string> => {
    if (value === null || value === undefined || value === "") return "-";
    const id = Number(value);
    if (!Number.isInteger(id)) return String(value);
    if (context?.organizationId === undefined) return `${label} #${id}`;
    try {
      const rows = await selectInSavepoint<{ name: string | null }>(
        sql,
        { id, organizationId: context.organizationId },
        context.transaction,
      );
      return rows[0]?.name || `${label} #${id}`;
    } catch (error) {
      logger.error(`Error fetching ${label} for ID ${id}: ${error}`);
      return `${label} #${id}`;
    }
  };

/**
 * Formatter for an incident user column (owner, reporter, approver): the
 * user's name, looked up in the organization. Ids may arrive as strings.
 */
const incidentUserFormatter: FieldFormatter = async (
  value: unknown,
  context?: FormatterContext,
): Promise<string> =>
  GENERIC_FORMATTERS.user(value === null || value === "" ? value : Number(value), context);

/** The integer ids in a list value (an array, or one id), without repeats, ascending. */
const idList = (value: unknown): number[] => {
  const raw = Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];
  return [...new Set(raw.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))].sort(
    (a, b) => a - b,
  );
};

/**
 * Formatter for a list of ids that reference rows by name, like
 * namedRowFormatter for one id: names in id order, joined, "-" for none.
 * `sql` selects `id` and `name` filtered by `:ids` (and `:organizationId`
 * when `scoped`). A scoped lookup without an organization in the context
 * does not query and shows the `${label} #id` fallbacks.
 */
const namedRowsFormatter =
  (sql: string, label: string, scoped = true): FieldFormatter =>
  async (value: unknown, context?: FormatterContext): Promise<string> => {
    const ids = idList(value);
    if (ids.length === 0) return "-";
    const fallback = (id: number) => `${label} #${id}`;
    if (scoped && context?.organizationId === undefined) return ids.map(fallback).join(", ");
    try {
      const rows = await selectInSavepoint<{ id: number; name: string | null }>(
        sql,
        { ids, organizationId: context?.organizationId ?? null },
        context?.transaction,
      );
      const names = new Map(rows.map((row) => [Number(row.id), row.name]));
      return ids.map((id) => names.get(id) || fallback(id)).join(", ");
    } catch (error) {
      logger.error(`Error fetching ${label} names for IDs ${JSON.stringify(ids)}: ${error}`);
      return ids.map(fallback).join(", ");
    }
  };

/** Comparison key for a list of ids: the set, so a reorder records nothing. */
const idSetKey = (value: unknown): string => idList(value).join(",");

/** Comparison key for a nullable id column: "" for none, else the number as text. */
const nullableIdKey = (value: unknown): string =>
  value === null || value === undefined || value === "" || Number(value) === 0
    ? ""
    : String(Number(value));

/**
 * Entity configuration interface
 */
export interface EntityConfig {
  tableName: string;
  foreignKeyField: string;
  fieldsToTrack: string[];
  fieldLabels: { [key: string]: string };
  fieldFormatters?: { [key: string]: FieldFormatter };
  /**
   * Per-field comparison key. When set, a change is recorded only if the key
   * differs between the old and new value, instead of the formatted strings.
   * For fields whose formatted value is a lossy summary (e.g. a text excerpt).
   */
  fieldComparators?: { [key: string]: (value: unknown) => string };
}

/** Longest excerpt of rich text kept in a history entry. */
export const HISTORY_EXCERPT_LENGTH = 120;

/** Tags that separate words; any other tag (b, i, span, a...) is dropped without a space. */
const BLOCK_TAG =
  /<\/?(?:p|div|li|ul|ol|br|hr|h[1-6]|tr|td|th|table|thead|tbody|blockquote|pre|section|article|header|footer)\b[^<>]*>/gi;

const BASIC_ENTITIES: { [key: string]: string } = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
};

/**
 * Strip the HTML's tags until none is left, so removing one can't join the
 * rest into a new tag. A tag can't contain "<", so each match stops at the
 * next one: linear work per pass even with many unclosed "<".
 */
const stripTags = (html: string): string => {
  let previous: string;
  let text = html;
  do {
    previous = text;
    text = text.replace(BLOCK_TAG, " ").replace(/<[^<>]*>/g, "");
  } while (text !== previous);
  return text;
};

/**
 * A readable one-line plain-text excerpt of an HTML value: tags stripped,
 * then basic entities decoded in one pass (so nothing is decoded twice),
 * whitespace collapsed, cut to HISTORY_EXCERPT_LENGTH characters with a
 * trailing ellipsis when cut. The excerpt is text, not HTML: an encoded
 * "&lt;" in the policy becomes "<" and must be shown as text. An empty
 * result is "-".
 */
export const htmlExcerpt = (value: unknown): string => {
  const text = stripTags(String(value ?? ""))
    .replace(/&(?:nbsp|amp|lt|gt|quot|apos|#39);/g, (m) => BASIC_ENTITIES[m])
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "-";
  return text.length > HISTORY_EXCERPT_LENGTH ? `${text.slice(0, HISTORY_EXCERPT_LENGTH)}…` : text;
};

/** The HTML as stored, compared without surrounding whitespace; null equals empty. */
const normalizedHtml = (value: unknown): string => String(value ?? "").trim();

/**
 * Formats lists of user ids as names in the given order, "-" for an empty
 * list, with one lookup for all the lists. With an organization in the context
 * only its members are named; anyone else shows as "User #id".
 */
export const formatUserLists = async (
  lists: number[][],
  context?: FormatterContext,
): Promise<string[]> => {
  const userIds = [...new Set(lists.flat())];
  const names = new Map<number, string>();
  if (userIds.length > 0) {
    try {
      const scoped = context?.organizationId !== undefined;
      const users = await selectInSavepoint<UserQueryResult>(
        `SELECT u.id, u.name, u.surname, u.email FROM users u${
          scoped
            ? " JOIN organization_members om ON om.user_id = u.id AND om.organization_id = :organizationId"
            : ""
        } WHERE u.id IN (:userIds)`,
        { userIds, organizationId: context?.organizationId ?? null },
        context?.transaction,
      );
      for (const u of users) {
        const name = u.name && u.surname ? `${u.name} ${u.surname}` : u.email;
        if (name) names.set(u.id, name);
      }
    } catch (error) {
      logger.error(`Error fetching users for IDs ${JSON.stringify(userIds)}: ${error}`);
    }
  }
  return lists.map((ids) => ids.map((id) => names.get(id) ?? `User #${id}`).join(", ") || "-");
};

/**
 * Generic field formatters that can be reused across entities
 */
export const GENERIC_FORMATTERS: { [key: string]: FieldFormatter } = {
  // Boolean formatter
  boolean: async (value: unknown): Promise<string> => {
    if (value === null || value === undefined) return "-";
    // Multipart form fields arrive as the strings "true"/"false".
    if (typeof value === "string") {
      return ["false", "0", "no", "off"].includes(value.trim().toLowerCase()) ? "No" : "Yes";
    }
    return value ? "Yes" : "No";
  },

  // Date formatter
  date: async (value: unknown): Promise<string> => {
    if (value === null || value === undefined || value === "") return "-";
    if (value instanceof Date) {
      return value.toISOString().split("T")[0];
    }
    if (typeof value === "string") {
      if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
      // Other date strings (e.g. dayjs toString()) are parsed, so the same day
      // formats the same however the client sent it.
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString().slice(0, 10);
    }
    return String(value);
  },

  // Calendar-date formatter for TIMESTAMP (no time zone) columns that hold a
  // day, e.g. a policy's next review date. Policy reads return it as a
  // "YYYY-MM-DDT00:00:00.000Z" string (POLICY_REVIEW_DATE_SQL), which the date
  // formatter slices. A raw node-pg read is a Date at local midnight; its local
  // date parts are the stored day on any server time zone, where toISOString()
  // would give the previous day east of UTC and record a change on every save.
  calendarDate: async (value: unknown): Promise<string> => {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      const pad = (n: number) => String(n).padStart(2, "0");
      return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
    }
    return GENERIC_FORMATTERS.date(value);
  },

  // Array formatter (preserves order - IMPORTANT for tracking reordering)
  array: async (value: unknown): Promise<string> => {
    if (!value) return "-";
    if (Array.isArray(value)) {
      if (value.length === 0) return "-";
      // DO NOT SORT - order may be meaningful!
      return value.map((item) => String(item).trim()).join(", ");
    }
    // Handle string representations of arrays
    if (typeof value === "string" && (value.startsWith("[") || value.includes(","))) {
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) {
          // DO NOT SORT - order may be meaningful!
          return parsed.map((item) => String(item).trim()).join(", ");
        }
      } catch {
        const items = value
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);
        if (items.length > 1) {
          // DO NOT SORT - order may be meaningful!
          return items.join(", ");
        }
      }
    }
    return String(value);
  },

  // User lookup formatter (resolves user ID to name)
  // With an organizationId in the context the lookup is tenant-scoped and a
  // user from another organization shows as "User #id". Callers that pass no
  // context keep the previous unscoped lookup.
  user: async (value: unknown, context?: FormatterContext): Promise<string> => {
    if (!value) return "-";
    if (typeof value === "number") {
      try {
        const scoped = context?.organizationId !== undefined;
        const users = await selectInSavepoint<UserQueryResult>(
          `SELECT u.id, u.name, u.surname, u.email FROM users u${
            scoped
              ? " JOIN organization_members om ON om.user_id = u.id AND om.organization_id = :organizationId"
              : ""
          } WHERE u.id = :userId`,
          { userId: value, organizationId: context?.organizationId ?? null },
          context?.transaction,
        );

        if (users && users.length > 0) {
          const user = users[0];
          if (user.name && user.surname) {
            return `${user.name} ${user.surname}`;
          } else if (user.email) {
            return user.email;
          }
        }
        // User not found
        return `User #${value}`;
      } catch (error) {
        // Database error - log and return fallback
        logger.error(`Error fetching user for ID ${value}: ${error}`);
        return `User #${value}`;
      }
    }
    return String(value);
  },

  // Default text formatter
  text: async (value: unknown): Promise<string> => {
    if (value === null || value === undefined || value === "") {
      return "-";
    }
    return String(value);
  },

  // User array formatter (resolves array of user IDs to names)
  userArray: async (value: unknown): Promise<string> => {
    if (!value) return "-";

    let userIds: number[] = [];
    if (Array.isArray(value)) {
      userIds = value.filter((id): id is number => typeof id === "number");
    } else if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) {
          userIds = parsed.filter((id): id is number => typeof id === "number");
        }
      } catch {
        return value;
      }
    }

    if (userIds.length === 0) return "-";

    // Unscoped: callers that track members pass no organization.
    return (await formatUserLists([userIds]))[0];
  },

  // Framework array formatter (formats project frameworks)
  frameworkArray: async (value: unknown): Promise<string> => {
    if (!value) return "-";

    let frameworks: FrameworkObject[] = [];
    if (Array.isArray(value)) {
      frameworks = value;
    } else if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) {
          frameworks = parsed;
        }
      } catch {
        return value;
      }
    }

    if (frameworks.length === 0) return "-";

    // Extract framework names from the array of framework objects
    const frameworkNames = frameworks
      .map((f) => {
        if (typeof f === "object" && f !== null) {
          return f.name || `Framework #${f.framework_id || f.id || "unknown"}`;
        }
        return String(f);
      })
      .filter(Boolean);

    return frameworkNames.length > 0 ? frameworkNames.join(", ") : "-";
  },
};

/**
 * Entity configurations
 * Add new entity configurations here when adding change history to new entities
 */
export const ENTITY_CONFIGS: { [key in EntityType]: EntityConfig } = {
  model_inventory: {
    tableName: "model_inventory_change_history",
    foreignKeyField: "model_inventory_id",
    fieldsToTrack: [
      "provider",
      "model",
      "version",
      "approver",
      "capabilities",
      "security_assessment",
      "status",
      "status_date",
      "type",
      "reference_link",
      "biases",
      "limitations",
      "hosting_provider",
      "intended_use",
    ],
    fieldLabels: {
      provider: "Provider",
      model: "Model",
      version: "Version",
      approver: "Approver",
      capabilities: "Capabilities",
      security_assessment: "Security assessment",
      status: "Status",
      status_date: "Status date",
      type: "Type",
      reference_link: "Reference link",
      biases: "Biases",
      limitations: "Limitations",
      hosting_provider: "Hosting provider",
      intended_use: "Intended use",
    },
    fieldFormatters: {
      security_assessment: GENERIC_FORMATTERS.boolean,
      status_date: GENERIC_FORMATTERS.date,
      approver: GENERIC_FORMATTERS.user,
      capabilities: GENERIC_FORMATTERS.array,
    },
  },

  vendor: {
    tableName: "vendor_change_history",
    foreignKeyField: "vendor_id",
    fieldsToTrack: [
      "vendor_name",
      "vendor_provides",
      "website",
      "vendor_contact_person",
      "assignee",
      "reviewer",
      "review_status",
      "review_result",
      "review_date",
      "data_sensitivity",
      "business_criticality",
      "past_issues",
      "regulatory_exposure",
      "risk_score",
      "other_names",
      "country",
      "registration_number",
      "lei",
      "sec_cik",
      "projects",
    ],
    fieldLabels: {
      vendor_name: "Vendor name",
      vendor_provides: "Vendor provides",
      website: "Website",
      vendor_contact_person: "Contact person",
      assignee: "Assignee",
      reviewer: "Reviewer",
      review_status: "Review status",
      review_result: "Review result",
      review_date: "Review date",
      data_sensitivity: "Data sensitivity",
      business_criticality: "Business criticality",
      past_issues: "Past issues",
      regulatory_exposure: "Regulatory exposure",
      risk_score: "Risk score",
      other_names: "Other names",
      country: "Country",
      registration_number: "Registration number",
      lei: "LEI",
      sec_cik: "SEC CIK",
      projects: "Use cases",
    },
    fieldFormatters: {
      review_date: GENERIC_FORMATTERS.date,
      reviewer: GENERIC_FORMATTERS.user,
      assignee: GENERIC_FORMATTERS.user,
      // A count, not names: every vendor viewer reads this history, and
      // most of them can't see every use case a vendor is linked to.
      projects: async (value: unknown): Promise<string> => {
        const linked = idList(value).length;
        if (linked === 0) return "-";
        return linked === 1 ? "1 use case" : `${linked} use cases`;
      },
    },
    // The links as stored before and after the write (vendor.ctrl.ts), as a
    // set: a swap records a change even when the count stays the same.
    fieldComparators: { projects: idSetKey },
  },

  use_case: {
    tableName: "use_case_change_history",
    foreignKeyField: "use_case_id",
    fieldsToTrack: [
      "project_title",
      "owner",
      "external_owner_name",
      "external_owner_email",
      "members",
      "start_date",
      "geography",
      "ai_risk_classification",
      "high_risk_roles",
      "goal",
      "target_industry",
      "description",
      "use_case_category",
      "use_case_purpose",
      "use_case_audience",
      "deployment_context",
      "status",
      "framework",
      "monitored_regulations_and_standards",
      "approval_workflow_id",
    ],
    fieldLabels: {
      project_title: "Name",
      owner: "Owner",
      external_owner_name: "External owner name",
      external_owner_email: "External owner email",
      members: "Team members",
      start_date: "Start date",
      geography: "Geography",
      ai_risk_classification: "AI risk classification",
      high_risk_roles: "High-risk roles",
      goal: "Goal",
      target_industry: "Target industry",
      description: "Description",
      use_case_category: "Use case category",
      use_case_purpose: "Use case purpose",
      use_case_audience: "Use case audience",
      deployment_context: "Deployment context",
      status: "Status",
      framework: "Frameworks",
      monitored_regulations_and_standards: "Monitored regulations and standards",
      approval_workflow_id: "Approval workflow",
      // Recorded by resubmitUseCaseApproval (controllers/project.ctrl.ts).
      approval_status: "Approval status",
      // Lifecycle (#5187); recorded by controllers/useCaseLifecycle.ctrl.ts.
      lifecycle_stage: "Lifecycle stage",
      go_live_date: "Go-live date",
      last_confirmed_at: "Confirmed still live",
      department: "Department",
    },
    fieldFormatters: {
      owner: GENERIC_FORMATTERS.user,
      members: GENERIC_FORMATTERS.userArray,
      start_date: GENERIC_FORMATTERS.date,
      // Compared as a set: the formatter sorts Provider first, so a reorder
      // formats the same and records nothing.
      high_risk_roles: async (value: unknown): Promise<string> => formatHighRiskRoles(value) || "-",
      framework: GENERIC_FORMATTERS.frameworkArray,
      monitored_regulations_and_standards: GENERIC_FORMATTERS.array,
      // Clearing or replacing the workflow ends or restarts the review, so the
      // change is part of the record (audit U-H2).
      approval_workflow_id: namedRowFormatter(
        "SELECT workflow_title AS name FROM approval_workflows WHERE id = :id AND organization_id = :organizationId",
        "Approval workflow",
      ),
    },
    // By id, not by title: two workflows may share a title, and an unchanged
    // save (also "5" for 5) looks no name up.
    fieldComparators: { approval_workflow_id: nullableIdKey },
  },

  // AI apps (#5193). Written by the lifecycle actions
  // (controllers/lifecycle.ctrl.ts); other AI app edits are not tracked yet.
  ai_app: {
    tableName: "ai_app_change_history",
    foreignKeyField: "ai_app_id",
    fieldsToTrack: ["lifecycle_stage", "go_live_date", "last_confirmed_at"],
    fieldLabels: {
      lifecycle_stage: "Lifecycle stage",
      go_live_date: "Go-live date",
      last_confirmed_at: "Confirmed still live",
    },
  },

  evidence_hub: {
    tableName: "evidence_hub_change_history",
    foreignKeyField: "evidence_hub_id",
    fieldsToTrack: ["evidence_name", "evidence_type", "description"],
    fieldLabels: {
      evidence_name: "Name",
      evidence_type: "Type",
      description: "Description",
    },
  },

  // EU AI Act controls and subcontrols (issue #4977). Edits arrive through
  // PATCH /api/eu-ai-act/saveControls/:id, which bulk-updates one control and
  // its subcontrols in one transaction.
  control_eu: {
    tableName: "control_eu_change_history",
    foreignKeyField: "control_eu_id",
    fieldsToTrack: ["status", "owner", "reviewer", "approver", "due_date", "risk_review"],
    fieldLabels: {
      status: "Status",
      owner: "Owner",
      reviewer: "Reviewer",
      approver: "Approver",
      due_date: "Due date",
      risk_review: "Risk review",
    },
    fieldFormatters: {
      owner: GENERIC_FORMATTERS.user,
      reviewer: GENERIC_FORMATTERS.user,
      approver: GENERIC_FORMATTERS.user,
      due_date: GENERIC_FORMATTERS.date,
    },
  },

  subcontrol_eu: {
    tableName: "subcontrol_eu_change_history",
    foreignKeyField: "subcontrol_eu_id",
    fieldsToTrack: [
      "status",
      "implementation_details",
      "evidence_description",
      "feedback_description",
    ],
    fieldLabels: {
      status: "Status",
      implementation_details: "Implementation details",
      evidence_description: "Evidence description",
      feedback_description: "Feedback description",
    },
  },

  // ISO 42001 annex categories (issue #4977). Edits arrive through
  // PATCH /api/iso-42001/saveAnnexes/:id.
  annex_category: {
    tableName: "annex_category_change_history",
    foreignKeyField: "annex_category_id",
    fieldsToTrack: [
      "is_applicable",
      "justification_for_exclusion",
      "implementation_description",
      "status",
      "owner",
      "reviewer",
      "approver",
      "due_date",
      "auditor_feedback",
    ],
    fieldLabels: {
      is_applicable: "Applicable",
      justification_for_exclusion: "Justification for exclusion",
      implementation_description: "Implementation description",
      status: "Status",
      owner: "Owner",
      reviewer: "Reviewer",
      approver: "Approver",
      due_date: "Due date",
      auditor_feedback: "Auditor feedback",
    },
    fieldFormatters: {
      is_applicable: GENERIC_FORMATTERS.boolean,
      owner: GENERIC_FORMATTERS.user,
      reviewer: GENERIC_FORMATTERS.user,
      approver: GENERIC_FORMATTERS.user,
      due_date: GENERIC_FORMATTERS.date,
    },
  },

  risk: {
    tableName: "project_risk_change_history",
    foreignKeyField: "project_risk_id",
    fieldsToTrack: [
      "risk_name",
      "risk_owner",
      "ai_lifecycle_phase",
      "risk_description",
      "risk_category",
      "impact",
      "likelihood",
      "severity",
      "risk_level_autocalculated",
      "review_notes",
      "mitigation_status",
      "current_risk_level",
      "deadline",
      "mitigation_plan",
      "implementation_strategy",
      "likelihood_mitigation",
      "risk_severity",
      "final_risk_level",
      "risk_approval",
      "approval_status",
      "date_of_assessment",
    ],
    fieldLabels: {
      risk_name: "Risk name",
      risk_owner: "Risk owner",
      ai_lifecycle_phase: "AI lifecycle phase",
      risk_description: "Risk description",
      risk_category: "Risk category",
      impact: "Impact",
      likelihood: "Likelihood",
      severity: "Severity",
      risk_level_autocalculated: "Risk level (auto-calculated)",
      review_notes: "Review notes",
      mitigation_status: "Mitigation status",
      current_risk_level: "Current risk level",
      deadline: "Deadline",
      mitigation_plan: "Mitigation plan",
      implementation_strategy: "Implementation strategy",
      likelihood_mitigation: "Likelihood (mitigation)",
      risk_severity: "Risk severity",
      final_risk_level: "Final risk level",
      risk_approval: "Risk approver",
      approval_status: "Approval status",
      date_of_assessment: "Date of assessment",
    },
    fieldFormatters: {
      risk_owner: GENERIC_FORMATTERS.user,
      risk_approval: GENERIC_FORMATTERS.user,
      deadline: GENERIC_FORMATTERS.date,
      date_of_assessment: GENERIC_FORMATTERS.date,
      risk_category: GENERIC_FORMATTERS.array,
    },
  },

  vendor_risk: {
    tableName: "vendor_risk_change_history",
    foreignKeyField: "vendor_risk_id",
    fieldsToTrack: [
      "risk_description",
      "impact_description",
      "impact",
      "likelihood",
      "risk_severity",
      "action_plan",
      "action_owner",
      "risk_level",
      "vendor_id",
      "frameworks",
    ],
    fieldLabels: {
      risk_description: "Risk description",
      impact_description: "Impact description",
      impact: "Impact",
      likelihood: "Likelihood",
      risk_severity: "Risk severity",
      action_plan: "Action plan",
      action_owner: "Action owner",
      risk_level: "Risk level",
      vendor_id: "Vendor",
      frameworks: "Frameworks",
    },
    fieldFormatters: {
      action_owner: GENERIC_FORMATTERS.user,
      vendor_id: namedRowFormatter(
        "SELECT vendor_name AS name FROM vendors WHERE id = :id AND organization_id = :organizationId",
        "Vendor",
      ),
      // Frameworks are shared by every organization.
      frameworks: namedRowsFormatter(
        "SELECT id, name FROM frameworks WHERE id IN (:ids)",
        "Framework",
        false,
      ),
    },
    fieldComparators: { vendor_id: nullableIdKey, frameworks: idSetKey },
  },

  policy: {
    tableName: "policy_change_history",
    foreignKeyField: "policy_id",
    fieldsToTrack: [
      "title",
      "status",
      "tags",
      "next_review_date",
      "policy_owner_id",
      "assigned_reviewer_ids",
      "content_html",
    ],
    fieldLabels: {
      title: "Title",
      content_html: "Content",
      status: "Status",
      tags: "Tags",
      next_review_date: "Next review date",
      policy_owner_id: "Policy owner",
      assigned_reviewer_ids: "Assigned reviewers",
    },
    fieldFormatters: {
      tags: GENERIC_FORMATTERS.array,
      next_review_date: GENERIC_FORMATTERS.calendarDate,
      policy_owner_id: GENERIC_FORMATTERS.user,
      assigned_reviewer_ids: GENERIC_FORMATTERS.userArray,
      content_html: async (value: unknown): Promise<string> => htmlExcerpt(value),
    },
    // The excerpt is a summary: compare the HTML so an edit past the excerpt
    // is still recorded.
    fieldComparators: { content_html: normalizedHtml },
  },

  incident: {
    tableName: "incident_change_history",
    foreignKeyField: "incident_id",
    fieldsToTrack: [
      "ai_project",
      "type",
      "severity",
      "status",
      "occurred_date",
      "date_detected",
      "reporter",
      "categories_of_harm",
      "affected_persons_groups",
      "description",
      "relationship_causality",
      "immediate_mitigations",
      "planned_corrective_actions",
      "model_system_version",
      "interim_report",
      "archived",
      "approval_status",
      "approved_by",
      "approval_date",
      "approval_notes",
      "model_inventory_id",
      "project_id",
      "assignee_id",
      "reporter_id",
      "approved_by_id",
    ],
    fieldLabels: {
      ai_project: "AI use case or framework",
      type: "Incident type",
      severity: "Severity",
      status: "Status",
      occurred_date: "Occurred date",
      date_detected: "Detected date",
      reporter: "Reporter",
      categories_of_harm: "Categories of harm",
      affected_persons_groups: "Affected persons / groups",
      description: "Description",
      relationship_causality: "Relationship / causality",
      immediate_mitigations: "Immediate mitigations",
      planned_corrective_actions: "Planned corrective actions",
      model_system_version: "Model / system version",
      interim_report: "Interim report",
      archived: "Archived",
      approval_status: "Approval status",
      approved_by: "Approved by",
      approval_date: "Approval date",
      approval_notes: "Approval notes",
      model_inventory_id: "Affected model",
      project_id: "Linked use case",
      assignee_id: "Owner",
      // The same people as the reporter / approved_by text, recorded as
      // users: the service writes one row per change (see
      // incidentHistoryColumns), so they share the text columns' labels.
      reporter_id: "Reporter",
      approved_by_id: "Approved by",
    },
    fieldFormatters: {
      model_inventory_id: namedRowFormatter(
        "SELECT CONCAT_WS(' ', provider, model) AS name FROM model_inventories WHERE id = :id AND organization_id = :organizationId",
        "Model",
      ),
      project_id: namedRowFormatter(
        "SELECT project_title AS name FROM projects WHERE id = :id AND organization_id = :organizationId",
        "Use case",
      ),
      assignee_id: incidentUserFormatter,
      reporter_id: incidentUserFormatter,
      approved_by_id: incidentUserFormatter,
      // DATE columns: read back as "YYYY-MM-DD" strings, recorded as is.
      occurred_date: GENERIC_FORMATTERS.date,
      date_detected: GENERIC_FORMATTERS.date,
      approval_date: GENERIC_FORMATTERS.date,
      interim_report: GENERIC_FORMATTERS.boolean,
      archived: GENERIC_FORMATTERS.boolean,
      categories_of_harm: GENERIC_FORMATTERS.array,
    },
  },

  file: {
    tableName: "file_change_history",
    foreignKeyField: "file_id",
    fieldsToTrack: ["filename", "version", "review_status", "tags", "expiry_date", "description"],
    fieldLabels: {
      filename: "Filename",
      version: "Version",
      review_status: "Review status",
      tags: "Tags",
      expiry_date: "Expiry date",
      description: "Description",
    },
    fieldFormatters: {
      tags: GENERIC_FORMATTERS.array,
      expiry_date: GENERIC_FORMATTERS.date,
    },
  },

  task: {
    tableName: "task_change_history",
    foreignKeyField: "task_id",
    fieldsToTrack: ["title", "description", "status", "priority", "due_date", "categories"],
    fieldLabels: {
      title: "Title",
      description: "Description",
      status: "Status",
      priority: "Priority",
      due_date: "Due date",
      categories: "Categories",
    },
    fieldFormatters: {
      due_date: GENERIC_FORMATTERS.date,
      categories: GENERIC_FORMATTERS.array,
    },
  },

  training: {
    tableName: "training_change_history",
    foreignKeyField: "training_id",
    fieldsToTrack: [
      "training_name",
      "duration",
      "provider",
      "department",
      "status",
      "people",
      "description",
    ],
    fieldLabels: {
      training_name: "Training name",
      duration: "Duration",
      provider: "Provider",
      department: "Department",
      status: "Status",
      people: "Number of people",
      description: "Description",
    },
  },

  model_risk: {
    tableName: "model_risk_change_history",
    foreignKeyField: "model_risk_id",
    fieldsToTrack: [
      "risk_name",
      "risk_category",
      "risk_level",
      "status",
      "owner",
      "target_date",
      "description",
      "mitigation_plan",
      "impact",
      "likelihood",
      "severity",
      "model_id",
    ],
    fieldLabels: {
      risk_name: "Risk name",
      risk_category: "Risk category",
      risk_level: "Risk level",
      status: "Status",
      owner: "Owner",
      target_date: "Next review date",
      description: "Description",
      mitigation_plan: "Mitigation plan",
      impact: "Impact",
      likelihood: "Likelihood",
      severity: "Severity",
      model_id: "Associated model",
    },
    fieldFormatters: {
      target_date: GENERIC_FORMATTERS.date,
      // Provider and model, as the incident's affected model is named.
      model_id: namedRowFormatter(
        "SELECT CONCAT_WS(' ', provider, model) AS name FROM model_inventories WHERE id = :id AND organization_id = :organizationId",
        "Model",
      ),
    },
    // Compared by id: two models can share a name, and a move between them
    // is still a change.
    fieldComparators: { model_id: (value: unknown) => String(value ?? "") },
  },

  dataset: {
    tableName: "dataset_change_histories",
    foreignKeyField: "dataset_id",
    fieldsToTrack: [
      "name",
      "description",
      "version",
      "owner",
      "type",
      "function",
      "source",
      "license",
      "format",
      "classification",
      "contains_pii",
      "pii_types",
      "status",
      "known_biases",
      "bias_mitigation",
      "collection_method",
      "preprocessing_steps",
    ],
    fieldLabels: {
      name: "Name",
      description: "Description",
      version: "Version",
      owner: "Owner",
      type: "Type",
      function: "Function",
      source: "Source",
      license: "License",
      format: "Format",
      classification: "Classification",
      contains_pii: "Contains PII",
      pii_types: "PII types",
      status: "Status",
      known_biases: "Known biases",
      bias_mitigation: "Bias mitigation",
      collection_method: "Collection method",
      preprocessing_steps: "Preprocessing steps",
    },
    fieldFormatters: {
      contains_pii: GENERIC_FORMATTERS.boolean,
      pii_types: GENERIC_FORMATTERS.array,
    },
  },
  ai_gateway_endpoint: {
    tableName: "ai_gateway_endpoint_change_history",
    foreignKeyField: "endpoint_id",
    fieldsToTrack: [
      "display_name",
      "slug",
      "provider",
      "model",
      "api_key_id",
      "max_tokens",
      "temperature",
      "system_prompt",
      "rate_limit_rpm",
      "is_active",
      "fallback_endpoint_id",
      "allowed_role_ids",
    ],
    fieldLabels: {
      display_name: "Display name",
      slug: "Slug",
      provider: "Provider",
      model: "Model",
      api_key_id: "API key",
      max_tokens: "Max tokens",
      temperature: "Temperature",
      system_prompt: "System prompt",
      rate_limit_rpm: "Rate limit (RPM)",
      is_active: "Active",
      fallback_endpoint_id: "Fallback endpoint",
      allowed_role_ids: "Allowed roles",
    },
    fieldFormatters: {
      is_active: GENERIC_FORMATTERS.boolean,
      allowed_role_ids: GENERIC_FORMATTERS.array,
    },
  },

  ai_gateway_guardrail: {
    tableName: "ai_gateway_guardrail_change_history",
    foreignKeyField: "guardrail_id",
    fieldsToTrack: ["name", "guardrail_type", "action", "scope", "is_active", "config"],
    fieldLabels: {
      name: "Name",
      guardrail_type: "Type",
      action: "Action",
      scope: "Scope",
      is_active: "Active",
      config: "Configuration",
    },
    fieldFormatters: {
      is_active: GENERIC_FORMATTERS.boolean,
    },
  },

  // The skill text (content) is not tracked here: its versions hold it, and a
  // tracked field would copy up to 100,000 characters into the history.
  agent_skill: {
    tableName: "agent_skill_change_history",
    foreignKeyField: "agent_skill_id",
    fieldsToTrack: ["name", "owner_id", "description", "source_url", "tools"],
    fieldLabels: {
      name: "Name",
      owner_id: "Owner",
      description: "Description",
      source_url: "Source link",
      tools: "Tools",
    },
    fieldFormatters: {
      owner_id: GENERIC_FORMATTERS.user,
      tools: GENERIC_FORMATTERS.array,
    },
    // A tool name can hold a comma, so the formatted lists can look the same.
    fieldComparators: { tools: (value: unknown) => JSON.stringify(value) },
  },
};

/**
 * Get entity configuration by type
 */
export const getEntityConfig = (entityType: EntityType): EntityConfig => {
  const config = ENTITY_CONFIGS[entityType];
  if (!config) {
    throw new Error(`No configuration found for entity type: ${entityType}`);
  }
  return config;
};
