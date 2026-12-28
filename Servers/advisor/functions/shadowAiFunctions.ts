import {
  getInsightsSummaryQuery,
  getToolsByEventsQuery,
  getToolsByUsersQuery,
  getUsersByDepartmentQuery,
  getTrendQuery,
  getUserActivityQuery,
} from "../../utils/shadowAiInsights.utils";
import {
  getToolByIdQuery,
  getToolDepartmentsQuery,
  getToolTopUsersQuery,
  updateToolStatusQuery,
} from "../../utils/shadowAiTools.utils";
import {
  getAlertHistoryQuery,
  createRuleQuery,
  withoutAlertUsers,
} from "../../utils/shadowAiRules.utils";
import { createWriteToolFn } from "../confirmation/createWriteTool";
import { actingRequesterId } from "./actingRequester";
import { getUserRoleInOrganization, userHasPermission } from "../../utils/userPermission.utils";
import {
  isShadowAiWriteRole,
  SHADOW_AI_TRIGGER_TYPES,
  ShadowAiTriggerType,
} from "../../domain.layer/interfaces/i.shadowAi";
import logger from "../../utils/logger/fileLogger";

// ============================================================================
// Read Tools
// ============================================================================

// Per-person usage, under the same rule as the REST routes.
const mayViewUsers = (params: object, organizationId: number) =>
  userHasPermission(
    organizationId,
    actingRequesterId(params as Record<string, unknown>),
    "organization.admin",
  );

const getShadowAiSummary = async (
  _params: Record<string, unknown>,
  organizationId: number,
): Promise<unknown> => {
  try {
    const summary = await getInsightsSummaryQuery(organizationId);
    return summary;
  } catch (error) {
    logger.error("Error fetching Shadow AI summary:", error);
    throw new Error(
      `Failed to fetch Shadow AI summary: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getShadowAiToolsByEvents = async (
  params: { limit?: number; time_range?: number },
  organizationId: number,
): Promise<unknown> => {
  try {
    const limit = params.limit || 6;
    const periodDays = params.time_range || 30;
    const tools = await getToolsByEventsQuery(organizationId, periodDays, limit);
    return tools;
  } catch (error) {
    logger.error("Error fetching Shadow AI tools by events:", error);
    throw new Error(
      `Failed to fetch Shadow AI tools by events: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getShadowAiToolsByUsers = async (
  params: { limit?: number; time_range?: number },
  organizationId: number,
): Promise<unknown> => {
  try {
    const limit = params.limit || 6;
    const periodDays = params.time_range || 30;
    const tools = await getToolsByUsersQuery(organizationId, periodDays, limit);
    return tools;
  } catch (error) {
    logger.error("Error fetching Shadow AI tools by users:", error);
    throw new Error(
      `Failed to fetch Shadow AI tools by users: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getShadowAiTrend = async (
  params: { time_range?: number; interval?: "daily" | "weekly" | "monthly" },
  organizationId: number,
): Promise<unknown> => {
  try {
    const periodDays = params.time_range || 90;
    const granularity = params.interval || "daily";
    const trend = await getTrendQuery(organizationId, periodDays, granularity);
    return trend;
  } catch (error) {
    logger.error("Error fetching Shadow AI trend:", error);
    throw new Error(
      `Failed to fetch Shadow AI trend: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getShadowAiUsersByDepartment = async (
  params: { department?: string; limit?: number },
  organizationId: number,
): Promise<unknown> => {
  try {
    let departments = await getUsersByDepartmentQuery(organizationId);

    if (params.department) {
      departments = departments.filter((d) =>
        d.department.toLowerCase().includes(params.department!.toLowerCase()),
      );
    }

    if (params.limit && params.limit > 0) {
      departments = departments.slice(0, params.limit);
    }

    return departments;
  } catch (error) {
    logger.error("Error fetching Shadow AI users by department:", error);
    throw new Error(
      `Failed to fetch Shadow AI users by department: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getShadowAiUserActivity = async (
  params: { user_id: string },
  organizationId: number,
): Promise<unknown> => {
  try {
    if (!(await mayViewUsers(params, organizationId))) {
      return { message: "Your role does not allow viewing Shadow AI user activity" };
    }
    // Without an address the query would answer with the most active person.
    if (!params.user_id) {
      return { message: "Give the email address of the user to look up" };
    }

    const {
      users: [user],
    } = await getUserActivityQuery(organizationId, { email: params.user_id });

    if (!user) {
      return { message: `No activity found for user: ${params.user_id}` };
    }

    return user;
  } catch (error) {
    logger.error("Error fetching Shadow AI user activity:", error);
    throw new Error(
      `Failed to fetch Shadow AI user activity: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getShadowAiToolDetail = async (
  params: { tool_id: number },
  organizationId: number,
): Promise<unknown> => {
  try {
    const tool = await getToolByIdQuery(organizationId, params.tool_id);

    if (!tool) {
      return { message: `Tool with ID ${params.tool_id} not found` };
    }

    // Fetch additional details
    const [departments, topUsers] = await Promise.all([
      getToolDepartmentsQuery(organizationId, params.tool_id),
      (await mayViewUsers(params, organizationId))
        ? getToolTopUsersQuery(organizationId, params.tool_id)
        : [],
    ]);

    return {
      ...tool,
      departments,
      top_users: topUsers,
    };
  } catch (error) {
    logger.error("Error fetching Shadow AI tool detail:", error);
    throw new Error(
      `Failed to fetch Shadow AI tool detail: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getShadowAiAlertHistory = async (
  params: { limit?: number; rule_id?: number },
  organizationId: number,
): Promise<unknown> => {
  try {
    const result = await getAlertHistoryQuery(organizationId, {
      limit: params.limit || 20,
      ruleId: params.rule_id,
    });
    if (!(await mayViewUsers(params, organizationId))) {
      result.alerts = withoutAlertUsers(result.alerts);
    }
    return result;
  } catch (error) {
    logger.error("Error fetching Shadow AI alert history:", error);
    throw new Error(
      `Failed to fetch Shadow AI alert history: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

// ============================================================================
// Write Tools
// ============================================================================

/** The role rule of the REST write routes. */
const shadowAiWriteRefusal = async (
  params: Record<string, unknown>,
  organizationId: number,
): Promise<string | null> => {
  const role = await getUserRoleInOrganization(organizationId, actingRequesterId(params));
  return role && isShadowAiWriteRole(role.name)
    ? null
    : "Your role does not allow changing Shadow AI";
};

const agentUpdateShadowAiToolStatus = createWriteToolFn({
  toolName: "agent_update_shadow_ai_tool_status",
  warningLevel: "warning",
  descriptionFn: (params) =>
    `Update Shadow AI tool #${params.tool_id} status to "${params.status}"`,
  precheckFn: shadowAiWriteRefusal,
  executeFn: async (params, organizationId) => {
    const refusal = await shadowAiWriteRefusal(params, organizationId);
    if (refusal) return { success: false, message: refusal };

    const toolId = params.tool_id as number;
    const status = params.status as "approved" | "blocked" | "under_review";
    const result = await updateToolStatusQuery(organizationId, toolId, status);
    if (!result) {
      throw new Error(`Tool with ID ${toolId} not found`);
    }
    return { id: toolId, status, message: "Tool status updated successfully" };
  },
});

const agentStartShadowAiGovernance = createWriteToolFn({
  toolName: "agent_start_shadow_ai_governance",
  warningLevel: "warning",
  descriptionFn: (params) => `Start governance review for Shadow AI tool #${params.tool_id}`,
  precheckFn: shadowAiWriteRefusal,
  executeFn: async (params, organizationId) => {
    const refusal = await shadowAiWriteRefusal(params, organizationId);
    if (refusal) return { success: false, message: refusal };

    const toolId = params.tool_id as number;

    // Set tool to under_review status
    const result = await updateToolStatusQuery(organizationId, toolId, "under_review");
    if (!result) {
      throw new Error(`Tool with ID ${toolId} not found`);
    }

    return {
      id: toolId,
      status: "under_review",
      message: "Governance review started successfully",
    };
  },
});

/**
 * The rule the tool asks for, shaped as the evaluator reads it, or why it
 * cannot be created. The person who asked is its creator and recipient.
 */
function ruleRequest(params: Record<string, unknown>) {
  const refused = (message: string) => ({ ok: false as const, message });
  const name = typeof params.name === "string" ? params.name.trim() : "";
  if (!name) return refused("name is required");
  const type = params.condition as ShadowAiTriggerType;
  if (!SHADOW_AI_TRIGGER_TYPES.includes(type)) {
    return refused(`condition must be one of: ${SHADOW_AI_TRIGGER_TYPES.join(", ")}`);
  }
  const userId = actingRequesterId(params);
  if (!userId) return refused("Alert rule was not created: the requesting user is unknown");

  // The model can send numbers as text.
  const threshold = params.threshold === undefined ? undefined : Number(params.threshold);
  let config: Record<string, unknown> = {};
  if (type === "usage_threshold_exceeded") {
    const events = threshold ?? 100;
    if (!Number.isInteger(events) || events < 1) {
      return refused("threshold must be a positive whole number");
    }
    config = { event_count_threshold: events };
  } else if (type === "risk_score_exceeded") {
    const score = threshold ?? 70;
    if (!Number.isInteger(score) || score < 1 || score > 100) {
      return refused("threshold must be a whole number between 1 and 100");
    }
    config = { risk_score_min: score };
  } else if (type === "sensitive_department") {
    const departments = (Array.isArray(params.departments) ? params.departments : [])
      .filter((d): d is string => typeof d === "string")
      .map((d) => d.trim())
      .filter(Boolean);
    if (departments.length === 0) return refused("Enter at least one department");
    config = { departments };
  }
  return { ok: true as const, name, type, config, userId };
}

const agentCreateShadowAiAlertRule = createWriteToolFn({
  toolName: "agent_create_shadow_ai_alert_rule",
  warningLevel: "warning",
  descriptionFn: (params) =>
    `Create Shadow AI alert rule "${params.name}" with condition "${params.condition}" that notifies the requester`,
  precheckFn: async (params, organizationId) => {
    const refusal = await shadowAiWriteRefusal(params, organizationId);
    if (refusal) return refusal;
    const request = ruleRequest(params);
    return request.ok ? null : request.message;
  },
  executeFn: async (params, organizationId) => {
    const refusal = await shadowAiWriteRefusal(params, organizationId);
    if (refusal) return { success: false, message: refusal };
    const request = ruleRequest(params);
    if (!request.ok) return { success: false, message: request.message };

    const result = await createRuleQuery(organizationId, {
      name: request.name,
      description: `Auto-created rule: ${request.name}`,
      is_active: true,
      trigger_type: request.type,
      trigger_config: request.config,
      actions: [{ type: "send_alert" }],
      cooldown_minutes: 1440,
      created_by: request.userId,
      notification_user_ids: [request.userId],
    });

    return {
      id: result.id,
      name: result.name,
      trigger_type: result.trigger_type,
      message: "Alert rule created successfully",
    };
  },
});

// ============================================================================
// Export
// ============================================================================

const availableShadowAiTools: any = {
  get_shadow_ai_summary: getShadowAiSummary,
  get_shadow_ai_tools_by_events: getShadowAiToolsByEvents,
  get_shadow_ai_tools_by_users: getShadowAiToolsByUsers,
  get_shadow_ai_trend: getShadowAiTrend,
  get_shadow_ai_users_by_department: getShadowAiUsersByDepartment,
  get_shadow_ai_user_activity: getShadowAiUserActivity,
  get_shadow_ai_tool_detail: getShadowAiToolDetail,
  get_shadow_ai_alert_history: getShadowAiAlertHistory,
  agent_update_shadow_ai_tool_status: agentUpdateShadowAiToolStatus,
  agent_start_shadow_ai_governance: agentStartShadowAiGovernance,
  agent_create_shadow_ai_alert_rule: agentCreateShadowAiAlertRule,
};

export { availableShadowAiTools };
