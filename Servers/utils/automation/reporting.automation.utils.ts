import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { reportScopeErrors } from "../../services/reporting/reportAuthorization";
import { getOrganizationByIdQuery } from "../organization.utils";
import { getUserRoleInOrganization } from "../userPermission.utils";

export const ORG_REPORT_AUTOMATION_REFUSAL =
  "Organization-level report automations require the Admin role";

export const ORG_REPORT_AUTOMATION_RECREATE =
  "This automation was created by a user who is not an Admin, so its organization-level report would never be sent. Create a new automation instead";

const mayAutomateOrgReport = (role: string | null): boolean =>
  reportScopeErrors({ role, scope: "organization", projectId: null, isMember: false }).length === 0;

/**
 * An organization-level report covers every use case, so, as for report
 * schedules, only an Admin may save one. The job sends it only when the creator
 * is an Admin, so an update is judged by the creator too. Returns why this write
 * must be refused, or null. A write of actions alone (who receives it) is judged
 * by the saved params.
 */
export async function orgReportAutomationRefusal(
  role: string | null,
  organizationId: number,
  write: { id?: number; params?: Record<string, any> | null; actions?: unknown[] },
): Promise<string | null> {
  let saved: { params: Record<string, any> | null; created_by: number | null } | undefined;
  if (write.id && (write.params || write.actions?.length)) {
    [saved] = await sequelize.query<NonNullable<typeof saved>>(
      `SELECT params, created_by FROM automations
        WHERE organization_id = :organizationId AND id = :id`,
      { replacements: { organizationId, id: write.id }, type: QueryTypes.SELECT },
    );
  }
  if ((write.params ?? saved?.params)?.reportLevel !== "organization") return null;
  if (!mayAutomateOrgReport(role)) return ORG_REPORT_AUTOMATION_REFUSAL;
  if (!saved) return null;
  const creator = await getUserRoleInOrganization(organizationId, saved.created_by ?? undefined);
  return mayAutomateOrgReport(creator?.name ?? null) ? null : ORG_REPORT_AUTOMATION_RECREATE;
}

interface ReportingReplacementParams {
  projectDetails?: any;
  reportType: string | string[];
  frequency: string;
  organizationId: number;
  reportLevel?: string;
}

/**
 * Build replacement dictionary for scheduled report emails
 */
export async function buildReportingReplacements(
  params: ReportingReplacementParams,
): Promise<Record<string, any>> {
  const { projectDetails, reportType, frequency, organizationId, reportLevel } = params;

  const replacements: Record<string, any> = {
    date_and_time: new Date().toLocaleString("en-US", {
      dateStyle: "long",
      timeStyle: "short",
    }),
  };

  // Report type
  const reportTypeDisplay = Array.isArray(reportType) ? reportType.join(", ") : reportType;
  replacements["report.type"] = reportTypeDisplay;

  // Schedule information
  replacements["schedule.frequency"] = frequency.charAt(0).toUpperCase() + frequency.slice(1);

  // Organization information
  try {
    const organization = await getOrganizationByIdQuery(organizationId);
    replacements["organization.name"] = organization?.name || "Unknown Organization";
  } catch (error) {
    replacements["organization.name"] = "Unknown Organization";
  }

  // An organization-level report names no use case, but the text may still ask for one.
  if (reportLevel === "organization") {
    replacements["project.title"] = "All use cases";
    for (const field of ["owner", "goal", "start_date", "ai_risk_classification", "status"]) {
      replacements[`project.${field}`] = "Not applicable";
    }
  } else if (projectDetails) {
    replacements["project.title"] = projectDetails.project_title || "Untitled Project";
    replacements["project.owner"] = projectDetails.owner_name || "Unknown";
    replacements["project.goal"] = projectDetails.goal || "Not specified";
    replacements["project.start_date"] = projectDetails.start_date
      ? new Date(projectDetails.start_date).toLocaleDateString("en-US", { dateStyle: "long" })
      : "Not set";
    replacements["project.ai_risk_classification"] =
      projectDetails.ai_risk_classification || "Not classified";
    replacements["project.status"] = projectDetails.status || "Unknown";
  }

  return replacements;
}
