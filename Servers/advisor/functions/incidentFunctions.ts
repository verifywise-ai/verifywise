import {
  AIIncidentManagementStatus,
  AIIncidentManagementApprovalStatus,
  Severity,
  IncidentType,
} from "../../domain.layer/enums/ai-incident-management.enum";
import { getAllIncidentsQuery, getIncidentMemberName } from "../../utils/incidentManagement.utils";
import { AIIncidentManagementModel } from "../../domain.layer/models/incidentManagement/incidemtManagement.model";
import { createWriteToolFn } from "../confirmation/createWriteTool";
import {
  createIncident,
  deleteIncident,
  IncidentCreateValidationError,
  IncidentUpdateValidationError,
  setIncidentArchived,
  updateIncident,
} from "../../services/incidentManagement.service";
import logger from "../../utils/logger/fileLogger";
import { getRequestClientDate } from "../../utils/context/context";
import {
  incidentCalendarDay,
  incidentToday,
} from "../../utils/validations/incidentManagementValidation.utils";
import { REQUESTER_CLIENT_DATE_PARAM } from "../approval/types";
import { userHasPermission } from "../../utils/userPermission.utils";
import { actingRequesterId } from "./actingRequester";

/** Reporter of an Advisor-created incident when no requesting user is known. */
const ADVISOR_REPORTER = "AI Advisor";

export interface FetchIncidentsParams {
  type?:
    | "Malfunction"
    | "Unexpected behavior"
    | "Model drift"
    | "Misuse"
    | "Data corruption"
    | "Security breach"
    | "Performance degradation";
  severity?: "Minor" | "Serious" | "Very serious";
  status?: "Open" | "Investigating" | "Mitigated" | "Closed" | "Suspended" | "Emergency action";
  approval_status?: "Approved" | "Rejected" | "Pending" | "Not required";
  ai_project?: string;
  archived?: boolean;
  limit?: number;
}

const fetchIncidents = async (
  params: FetchIncidentsParams,
  organizationId: number,
): Promise<Partial<AIIncidentManagementModel>[]> => {
  let incidents: AIIncidentManagementModel[] = [];

  try {
    incidents = (await getAllIncidentsQuery(organizationId)) as AIIncidentManagementModel[];

    // Apply filters
    if (params.archived !== undefined) {
      incidents = incidents.filter((i) => i.archived === params.archived);
    } else {
      // Default to non-archived incidents
      incidents = incidents.filter((i) => !i.archived);
    }

    // Case-insensitive severity mapping (LLM may send "high", "critical", etc.)
    const severityMap: Record<string, string> = {
      low: "Minor",
      minor: "Minor",
      medium: "Serious",
      moderate: "Serious",
      serious: "Serious",
      high: "Serious",
      critical: "Very serious",
      "very serious": "Very serious",
      major: "Very serious",
    };
    const statusMap: Record<string, string> = {
      open: "Open",
      investigating: "Investigating",
      mitigated: "Mitigated",
      closed: "Closed",
      suspended: "Suspended",
      "emergency action": "Emergency action",
      resolved: "Mitigated",
    };

    // Skip empty string filters (LLM sometimes sends "" as default)
    const hasValue = (v: unknown) => v !== undefined && v !== null && v !== "";

    if (hasValue(params.type)) {
      incidents = incidents.filter(
        (i) => i.type?.toLowerCase() === (params.type as string).toLowerCase(),
      );
    }
    if (hasValue(params.severity)) {
      const mapped = severityMap[(params.severity as string).toLowerCase()] || params.severity;
      incidents = incidents.filter((i) => i.severity === mapped);
    }
    if (hasValue(params.status)) {
      const mapped = statusMap[(params.status as string).toLowerCase()] || params.status;
      incidents = incidents.filter((i) => i.status === mapped);
    }
    if (hasValue(params.approval_status)) {
      incidents = incidents.filter(
        (i) =>
          i.approval_status?.toLowerCase() === (params.approval_status as string).toLowerCase(),
      );
    }
    if (hasValue(params.ai_project)) {
      incidents = incidents.filter(
        (i) =>
          i.ai_project && i.ai_project.toLowerCase().includes(params.ai_project!.toLowerCase()),
      );
    }

    // Limit results
    if (params.limit && params.limit > 0) {
      incidents = incidents.slice(0, params.limit);
    }

    // Return lightweight projections — exclude verbose text fields
    return incidents.map((i) => ({
      id: i.id,
      incident_id: i.incident_id,
      ai_project: i.ai_project,
      type: i.type,
      severity: i.severity,
      status: i.status,
      occurred_date: i.occurred_date,
      date_detected: i.date_detected,
      approval_status: i.approval_status,
      categories_of_harm: i.categories_of_harm,
      archived: i.archived,
      created_at: i.createdAt ?? i.created_at,
    }));
  } catch (error) {
    logger.error("Error fetching incidents:", error);
    throw new Error(
      `Failed to fetch incidents: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

export interface IncidentAnalytics {
  typeDistribution: {
    [type: string]: number;
  };
  severityDistribution: {
    [severity: string]: number;
  };
  statusDistribution: {
    [status: string]: number;
  };
  approvalStatusDistribution: {
    [status: string]: number;
  };
  incidentsByProject: Array<{
    project: string;
    count: number;
    seriousCount: number;
  }>;
  categoriesOfHarmDistribution: Array<{
    category: string;
    count: number;
    percentage: number;
  }>;
  totalIncidents: number;
  activeIncidents: number;
  archivedIncidents: number;
}

const getIncidentAnalytics = async (
  params: { includeArchived?: boolean },
  organizationId: number,
): Promise<IncidentAnalytics> => {
  try {
    let incidents = (await getAllIncidentsQuery(organizationId)) as AIIncidentManagementModel[];

    const archivedIncidents = incidents.filter((i) => i.archived).length;
    const activeIncidents = incidents.filter((i) => !i.archived).length;

    // Filter by archived status if specified
    if (!params.includeArchived) {
      incidents = incidents.filter((i) => !i.archived);
    }

    const totalIncidents = incidents.length;

    // 1. Type Distribution
    const typeDistribution: { [type: string]: number } = {};
    Object.values(IncidentType).forEach((type) => {
      typeDistribution[type] = 0;
    });

    incidents.forEach((incident) => {
      if (incident.type) {
        typeDistribution[incident.type] = (typeDistribution[incident.type] || 0) + 1;
      }
    });

    // 2. Severity Distribution
    const severityDistribution: { [severity: string]: number } = {};
    Object.values(Severity).forEach((severity) => {
      severityDistribution[severity] = 0;
    });

    incidents.forEach((incident) => {
      if (incident.severity) {
        severityDistribution[incident.severity] =
          (severityDistribution[incident.severity] || 0) + 1;
      }
    });

    // 3. Status Distribution
    const statusDistribution: { [status: string]: number } = {};
    Object.values(AIIncidentManagementStatus).forEach((status) => {
      statusDistribution[status] = 0;
    });

    incidents.forEach((incident) => {
      if (incident.status) {
        statusDistribution[incident.status] = (statusDistribution[incident.status] || 0) + 1;
      }
    });

    // 4. Approval Status Distribution
    const approvalStatusDistribution: { [status: string]: number } = {};
    Object.values(AIIncidentManagementApprovalStatus).forEach((status) => {
      approvalStatusDistribution[status] = 0;
    });

    incidents.forEach((incident) => {
      if (incident.approval_status) {
        approvalStatusDistribution[incident.approval_status] =
          (approvalStatusDistribution[incident.approval_status] || 0) + 1;
      }
    });

    // 5. Incidents by Project
    const projectMap = new Map<string, { count: number; seriousCount: number }>();
    incidents.forEach((incident) => {
      if (incident.ai_project) {
        const existing = projectMap.get(incident.ai_project) || { count: 0, seriousCount: 0 };
        existing.count++;
        if (incident.severity === Severity.SERIOUS || incident.severity === Severity.VERY_SERIOUS) {
          existing.seriousCount++;
        }
        projectMap.set(incident.ai_project, existing);
      }
    });

    const incidentsByProject = Array.from(projectMap.entries())
      .map(([project, data]) => ({
        project,
        count: data.count,
        seriousCount: data.seriousCount,
      }))
      .sort((a, b) => b.count - a.count);

    // 6. Categories of Harm Distribution
    const harmCategoryMap = new Map<string, number>();
    incidents.forEach((incident) => {
      if (incident.categories_of_harm && Array.isArray(incident.categories_of_harm)) {
        incident.categories_of_harm.forEach((category: string) => {
          harmCategoryMap.set(category, (harmCategoryMap.get(category) || 0) + 1);
        });
      }
    });

    const categoriesOfHarmDistribution = Array.from(harmCategoryMap.entries())
      .map(([category, count]) => ({
        category,
        count,
        percentage: totalIncidents > 0 ? Math.round((count / totalIncidents) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    return {
      typeDistribution,
      severityDistribution,
      statusDistribution,
      approvalStatusDistribution,
      incidentsByProject,
      categoriesOfHarmDistribution,
      totalIncidents,
      activeIncidents,
      archivedIncidents,
    };
  } catch (error) {
    logger.error("Error getting incident analytics:", error);
    throw new Error(
      `Failed to get incident analytics: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

export interface IncidentExecutiveSummary {
  totalIncidents: number;
  activeIncidents: number;
  openIncidents: number;
  investigatingIncidents: number;
  mitigatedIncidents: number;
  closedIncidents: number;
  minorIncidents: number;
  seriousIncidents: number;
  verySeriousIncidents: number;
  pendingApproval: number;
  incidentsNeedingAttention: Array<{
    id: number;
    ai_project: string;
    type: string;
    severity: string;
    status: string;
    occurred_date: Date | string;
    daysSinceOccurrence: number;
  }>;
  topIncidentTypes: Array<{
    type: string;
    count: number;
  }>;
  resolutionProgress: {
    resolved: number;
    total: number;
    percentage: number;
  };
  recentIncidents: Array<{
    id: number;
    ai_project: string;
    type: string;
    severity: string;
    occurred_date: Date | string;
  }>;
}

const getIncidentExecutiveSummary = async (
  params: { includeArchived?: boolean },
  organizationId: number,
): Promise<IncidentExecutiveSummary> => {
  try {
    let incidents = (await getAllIncidentsQuery(organizationId)) as AIIncidentManagementModel[];

    const activeIncidents = incidents.filter((i) => !i.archived).length;

    // Filter by archived status if specified
    if (!params.includeArchived) {
      incidents = incidents.filter((i) => !i.archived);
    }

    const totalIncidents = incidents.length;

    // Count by status
    const openIncidents = incidents.filter(
      (i) => i.status === AIIncidentManagementStatus.OPEN,
    ).length;
    const investigatingIncidents = incidents.filter(
      (i) => i.status === AIIncidentManagementStatus.INVESTIGATING,
    ).length;
    const mitigatedIncidents = incidents.filter(
      (i) => i.status === AIIncidentManagementStatus.MITIGATED,
    ).length;
    const closedIncidents = incidents.filter(
      (i) => i.status === AIIncidentManagementStatus.CLOSED,
    ).length;

    // Count by severity
    const minorIncidents = incidents.filter((i) => i.severity === Severity.MINOR).length;
    const seriousIncidents = incidents.filter((i) => i.severity === Severity.SERIOUS).length;
    const verySeriousIncidents = incidents.filter(
      (i) => i.severity === Severity.VERY_SERIOUS,
    ).length;

    // Pending approval
    const pendingApproval = incidents.filter(
      (i) => i.approval_status === AIIncidentManagementApprovalStatus.PENDING,
    ).length;

    // Incidents needing attention (open or investigating, serious or very serious)
    const now = new Date();
    const incidentsNeedingAttention = incidents
      .filter(
        (i) =>
          (i.status === AIIncidentManagementStatus.OPEN ||
            i.status === AIIncidentManagementStatus.INVESTIGATING) &&
          (i.severity === Severity.SERIOUS || i.severity === Severity.VERY_SERIOUS),
      )
      .map((i) => {
        const occurredDate = i.occurred_date ? new Date(i.occurred_date) : now;
        const daysSinceOccurrence = Math.floor(
          (now.getTime() - occurredDate.getTime()) / (1000 * 60 * 60 * 24),
        );

        return {
          id: i.id || 0,
          ai_project: i.ai_project,
          type: i.type,
          severity: i.severity,
          status: i.status,
          occurred_date: i.occurred_date,
          daysSinceOccurrence,
        };
      })
      .sort((a, b) => b.daysSinceOccurrence - a.daysSinceOccurrence)
      .slice(0, 5);

    // Top incident types
    const typeMap = new Map<string, number>();
    incidents.forEach((incident) => {
      if (incident.type) {
        typeMap.set(incident.type, (typeMap.get(incident.type) || 0) + 1);
      }
    });

    const topIncidentTypes = Array.from(typeMap.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // Resolution progress
    const resolved = mitigatedIncidents + closedIncidents;
    const resolutionProgress = {
      resolved,
      total: totalIncidents,
      percentage: totalIncidents > 0 ? Math.round((resolved / totalIncidents) * 100) : 0,
    };

    // Recent incidents (last 5)
    const recentIncidents = incidents
      .sort((a, b) => {
        const dateA = a.occurred_date ? new Date(a.occurred_date).getTime() : 0;
        const dateB = b.occurred_date ? new Date(b.occurred_date).getTime() : 0;
        return dateB - dateA;
      })
      .slice(0, 5)
      .map((i) => ({
        id: i.id || 0,
        ai_project: i.ai_project,
        type: i.type,
        severity: i.severity,
        occurred_date: i.occurred_date,
      }));

    return {
      totalIncidents,
      activeIncidents,
      openIncidents,
      investigatingIncidents,
      mitigatedIncidents,
      closedIncidents,
      minorIncidents,
      seriousIncidents,
      verySeriousIncidents,
      pendingApproval,
      incidentsNeedingAttention,
      topIncidentTypes,
      resolutionProgress,
      recentIncidents,
    };
  } catch (error) {
    logger.error("Error getting incident executive summary:", error);
    throw new Error(
      `Failed to get incident executive summary: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

// ── Write Tools (Human Confirmation Flow) ──────────────────────────

// The REST routes' gates (routes/aiIncidentManagement.route.ts), held by the
// user who asked, else the approver. Checked when the write is proposed and
// again when it runs, since roles can change while an approval waits. The
// tools change incident details only, so updates need incident.edit; holding
// only incident.approve is not enough. A created incident starts Pending,
// with no approver, as the REST create does for a caller without
// incident.approve.
const INCIDENT_REFUSAL = {
  "incident.create": "your role does not allow reporting incidents",
  "incident.edit": "your role does not allow editing or archiving incidents",
  "incident.delete": "your role does not allow deleting incidents",
} as const;

type IncidentPermission = keyof typeof INCIDENT_REFUSAL;

async function incidentPermissionRefusal(
  permission: IncidentPermission,
  params: Record<string, unknown>,
  organizationId: number,
): Promise<string | null> {
  if (await userHasPermission(organizationId, actingRequesterId(params), permission)) return null;
  return `Not done: ${INCIDENT_REFUSAL[permission]}.`;
}

const precheckIncident =
  (permission: IncidentPermission) => (params: Record<string, unknown>, organizationId: number) =>
    incidentPermissionRefusal(permission, params, organizationId);

/**
 * Who the change history names: the person who asked, or null for the system.
 * The incident services also stamp a recorded approval with this user, but no
 * Advisor tool may record one (canApprove is false for all of them).
 */
const historyUserId = (params: Record<string, unknown>): number | null =>
  actingRequesterId(params) ?? null;

const agentCreateIncident = createWriteToolFn({
  toolName: "agent_create_incident",
  warningLevel: "warning",
  descriptionFn: (params) =>
    `Create incident "${params.title}"${params.severity ? ` (${params.severity})` : ""}`,
  precheckFn: precheckIncident("incident.create"),
  executeFn: async (params, organizationId) => {
    const refusal = await incidentPermissionRefusal("incident.create", params, organizationId);
    if (refusal) return { success: false, message: refusal };
    // The incident's reporter is the user who asked for it: as a user when
    // they are a member of the organization (the incident then shows their
    // full name and stays theirs if they are renamed), else as text only
    // ("User #<id>"), so a reporter_id the create path would refuse is never
    // sent.
    const requesterId = actingRequesterId(params);
    const requesterName = requesterId
      ? await getIncidentMemberName(requesterId, organizationId)
      : null;
    const reporter = requesterId ? (requesterName ?? `User #${requesterId}`) : ADVISOR_REPORTER;
    // The requester's own calendar day: the one captured when they asked
    // (an approver may run this later, from another time zone), else the
    // current request's (X-Client-Date), else today in UTC.
    const today =
      incidentCalendarDay(params[REQUESTER_CLIENT_DATE_PARAM]) ??
      incidentToday(getRequestClientDate());
    const input: Record<string, unknown> = {
      ai_project: (params.title as string) || "",
      // Required by the tool schema; the create path enforces the length rule.
      description: params.description as string,
      type: (params.type as string) || "Malfunction",
      severity: (params.severity as string) || "Minor",
      status: "Open",
      occurred_date: today,
      date_detected: today,
      reporter,
      categories_of_harm: [],
    };
    if (requesterId && requesterName !== null) input.reporter_id = requesterId;
    // The use case the tool schema offers; checked against the organization.
    if (params.project_id !== undefined && params.project_id !== null) {
      input.project_id = params.project_id;
    }
    const userId = historyUserId(params);
    try {
      // The console's create path: validation, reference checks, creation
      // history (as the user, or the system without one) and the critical
      // incident workflow. The Advisor never records approval, so the
      // incident starts Pending.
      const result = await createIncident(organizationId, input, {
        userId,
        canApprove: false,
        changedBySystem: userId === null,
      });
      return {
        id: result.id,
        incident_id: result.incident_id,
        ai_project: result.ai_project,
        project_id: result.project_id ?? null,
        status: result.status,
      };
    } catch (error) {
      if (error instanceof IncidentCreateValidationError) {
        throw new Error(error.errors.map((e) => e.message).join(" "));
      }
      throw error;
    }
  },
});

/**
 * Applies `fields` to an incident on behalf of an advisor write tool through
 * the shared incident write path (reopen approval reset, change history).
 * History is recorded as the person who asked, or as the system when the
 * execution carries no user id. No expectedUpdatedAt: the tool is a
 * background writer, not an editor holding a loaded copy.
 *
 * Callers have checked incident.edit for the user who asked. The tools only
 * change incident details and never record approval (there is no Advisor
 * approval tool), so the write path gets edit access without approval: an
 * approval field reaching it would be refused.
 */
async function applyIncidentUpdate(
  params: Record<string, unknown>,
  organizationId: number,
  fields: Record<string, unknown>,
) {
  const incidentId = params.incident_id as number;
  const userId = historyUserId(params);
  let result;
  try {
    result = await updateIncident(organizationId, incidentId, fields, userId, {
      changedBySystem: userId === null,
      access: { canEdit: true, canApprove: false },
    });
  } catch (error) {
    // Surface the field messages (for example the description length rule)
    // as the tool error instead of the generic summary.
    if (error instanceof IncidentUpdateValidationError) {
      throw new Error(error.errors.map((e) => e.message).join(" "));
    }
    throw error;
  }
  if (!result) {
    throw new Error(`Incident #${incidentId} not found`);
  }
  return { id: result.id, ai_project: result.ai_project, status: result.status };
}

const agentUpdateIncident = createWriteToolFn({
  toolName: "agent_update_incident",
  warningLevel: "warning",
  descriptionFn: (params) =>
    `Update incident #${params.incident_id}${params.title ? ` title to "${params.title}"` : ""}`,
  precheckFn: precheckIncident("incident.edit"),
  executeFn: async (params, organizationId) => {
    const refusal = await incidentPermissionRefusal("incident.edit", params, organizationId);
    if (refusal) return { success: false, message: refusal };
    const fields: Record<string, unknown> = {};
    if (params.title !== undefined) fields.ai_project = params.title;
    if (params.description !== undefined) fields.description = params.description;
    if (params.type !== undefined) fields.type = params.type;
    if (params.severity !== undefined) fields.severity = params.severity;
    if (params.status !== undefined) fields.status = params.status;
    return applyIncidentUpdate(params, organizationId, fields);
  },
});

const agentUpdateIncidentStatus = createWriteToolFn({
  toolName: "agent_update_incident_status",
  warningLevel: "warning",
  descriptionFn: (params) => `Update incident #${params.incident_id} status to "${params.status}"`,
  precheckFn: precheckIncident("incident.edit"),
  executeFn: async (params, organizationId) => {
    const refusal = await incidentPermissionRefusal("incident.edit", params, organizationId);
    if (refusal) return { success: false, message: refusal };
    return applyIncidentUpdate(params, organizationId, { status: params.status });
  },
});

const agentArchiveIncident = createWriteToolFn({
  toolName: "agent_archive_incident",
  warningLevel: "danger",
  descriptionFn: (params) => `Archive incident #${params.incident_id}`,
  precheckFn: precheckIncident("incident.edit"),
  executeFn: async (params, organizationId) => {
    const refusal = await incidentPermissionRefusal("incident.edit", params, organizationId);
    if (refusal) return { success: false, message: refusal };
    const incidentId = params.incident_id as number;
    const userId = historyUserId(params);
    // The shared update path: row lock, change history, automations.
    const result = await setIncidentArchived(organizationId, incidentId, true, userId, {
      changedBySystem: userId === null,
    });
    if (!result) throw new Error(`Incident #${incidentId} not found`);
    return { id: result.id, ai_project: result.ai_project, archived: true };
  },
});

const agentDeleteIncident = createWriteToolFn({
  toolName: "agent_delete_incident",
  warningLevel: "danger",
  descriptionFn: (params) => `Permanently delete incident #${params.incident_id}`,
  precheckFn: precheckIncident("incident.delete"),
  executeFn: async (params, organizationId) => {
    const refusal = await incidentPermissionRefusal("incident.delete", params, organizationId);
    if (refusal) return { success: false, message: refusal };
    const incidentId = params.incident_id as number;
    const userId = historyUserId(params);
    // Records the deletion in history and sends incident_deleted after commit.
    const deleted = await deleteIncident(organizationId, incidentId, userId, {
      changedBySystem: userId === null,
    });
    if (!deleted) {
      // Nothing deleted, nothing sent: reported like the other refusals.
      return { success: false, message: `Incident #${incidentId} not found.` };
    }
    return { deleted: true, incident_id: incidentId, ai_project: deleted.ai_project };
  },
});

const availableIncidentTools: any = {
  fetch_incidents: fetchIncidents,
  get_incident_analytics: getIncidentAnalytics,
  get_incident_executive_summary: getIncidentExecutiveSummary,
  agent_create_incident: agentCreateIncident,
  agent_update_incident: agentUpdateIncident,
  agent_update_incident_status: agentUpdateIncidentStatus,
  agent_archive_incident: agentArchiveIncident,
  agent_delete_incident: agentDeleteIncident,
};

export { availableIncidentTools };
