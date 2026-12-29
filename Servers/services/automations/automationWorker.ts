import { gapsMessage } from "../reporting/noticeText";
import { Worker, Job } from "bullmq";
import { REDIS_URL } from "../../database/redis";
import sendEmail from "./actions/sendEmail";
import sendTeamsMessage from "./actions/sendTeamsMessage";
import { withoutTeamsSecrets } from "../../utils/automation/teamsActionParams.utils";
import { resolveProjectOwnerName } from "../../utils/project.utils";
import logger from "../../utils/logger/fileLogger";
import { hookWorkerErrorTracking } from "../../utils/logger/errorTrackingTransport";
import { readSiemConfig } from "../siemExport/config";
import { createOutputs, SiemOutput } from "../siemExport/outputs";
import { runSiemExport } from "../siemExport/runSiemExport.service";
import { getDeploymentName } from "../../observability/otel";
import { getAllOrganizationsQuery } from "../../utils/organization.utils";
import { inOrganizationScope } from "../../utils/rlsScope.utils";
import { sequelize } from "../../database/db";
import { TenantAutomationActionModel } from "../../domain.layer/models/tenantAutomationAction/tenantAutomationAction.model";
import { replaceTemplateVariables } from "../../utils/automation/automation.utils";
import {
  enqueueAutomationAction,
  enqueueRiskLinkRecompute,
  enqueueVendorRiskLinkRecompute,
  FAILED_JOB_RETENTION,
} from "./automationProducer";
import { uploadFile } from "../../utils/fileUpload.utils";
import { mapReportTypeToFileSource } from "../../controllers/reporting.ctrl";
import { buildReportingReplacements } from "../../utils/automation/reporting.automation.utils";
import { logAutomationExecution } from "../../utils/automationExecutionLog.utils";
import { generateReport } from "../reporting";
import { reportScopeErrors } from "../reporting/reportAuthorization";
import { getUserRoleInOrganization } from "../../utils/userPermission.utils";
import type { ReportGenerationRequest } from "../../domain.layer/interfaces/i.reportGeneration";
import { processPMMHourlyCheck } from "../postMarketMonitoring/pmmScheduler";
import {
  runDailyRollup,
  runMonthlyRollup,
  purgeOldEvents,
  runNightlyRiskScoring,
} from "../shadowAiAggregation.service";
import { runAgentDiscoverySync } from "../agentDiscovery/agentDiscoverySync.service";
import { processScheduledAiDetectionScans } from "../aiDetection/scheduledScanProcessor";
import { syncAiTrustIndex } from "./actions/syncAiTrustIndex";
import { runRevalidationSweepAllOrgs } from "./actions/mrmRevalidationSweep";
import { runRetentionPruneAllOrgs } from "./actions/mrmRetentionPrune";
import { runDataRetentionPruneAllOrgs } from "./actions/dataRetentionPrune";
import { runMcpOAuthCleanup } from "./actions/mcpOAuthCleanup";
import { runCopilotUsageRetentionAllOrgs } from "./actions/copilotUsageRetention";
import { runEvidenceFreshnessSweepAllOrgs } from "./actions/evidenceFreshnessSweep";
import { runDeadlineEscalationSweepAllOrgs } from "./actions/deadlineEscalationSweep";
import { runStaleInheritanceNotifySweepAllOrgs } from "./actions/staleInheritanceNotifySweep";
import { runApprovalOverdueSweepAllOrgs } from "./actions/approvalOverdueSweep";
import { recomputeRiskLinks, recomputeRiskLinksBatch } from "../riskLinks/recompute";
import {
  recomputeVendorRiskLinks,
  recomputeVendorRiskLinksBatch,
} from "../riskLinks/vendorRelated";
import { suggestDirectionForComponent } from "../riskLinks/direction/direction.service";
import {
  runFrameworkEvidenceSuggestions,
  type FrameworkEvidenceJobData,
} from "../frameworkEvidenceSuggestions/runner";
import { runFileExpirySweepAllOrgs } from "./actions/fileExpirySweep";
import { runLifecycleConfirmationSweepAllOrgs } from "./actions/lifecycleConfirmationSweep";
import { runTrainingAssignmentReminderSweepAllOrgs } from "./actions/trainingAssignmentReminderSweep";
import { runPolicyReviewReminderSweepAllOrgs } from "./actions/policyReviewReminderSweep";
import { aiGatewayRequest } from "../../utils/aiGatewayInternal.utils";
import { handleExtensionSyncJob, isExtensionSyncJob } from "../../extensions/sync-engine/jobs";
import {
  backfillIntakeAssessments,
  runIntakeAssessment,
  sendIntakeNotificationOnce,
} from "../intakeScoring/assessmentJob";
import type { IntakeAssessmentJobData } from "../intakeScoring/enqueue";
import {
  sweepSubmitterConfirmations,
  trySendSubmitterConfirmation,
} from "../intakeConfirmation/confirmation";

// AI Gateway budget/risk/cleanup jobs call the gateway's internal API. These
// can run for a while, so they get a longer timeout than request-path calls.
const AI_GATEWAY_JOB_TIMEOUT_MS = 120_000;
// The gateway starts no new server after 4 minutes of an MCP tool check.
const AI_GATEWAY_TOOL_CHECK_TIMEOUT_MS = 300_000;

function callAIGatewayJob(method: string, path: string): Promise<any> {
  return aiGatewayRequest(method, path, { timeoutMs: AI_GATEWAY_JOB_TIMEOUT_MS });
}

async function resetAllBudgets(): Promise<void> {
  await callAIGatewayJob("POST", "/internal/budget/reset");
}

async function resetVirtualKeyBudgets(): Promise<void> {
  await callAIGatewayJob("POST", "/internal/virtual-keys/reset-budgets");
}

async function runRiskDetection(): Promise<void> {
  // Get all org IDs with gateway data, then run detection for each
  const orgs = await callAIGatewayJob("GET", "/internal/risk/detection-orgs");
  for (const orgId of orgs.data || []) {
    try {
      await aiGatewayRequest("POST", "/internal/risk/detect", {
        organizationId: orgId,
        userId: 0,
        role: "Admin",
        timeoutMs: AI_GATEWAY_JOB_TIMEOUT_MS,
      });
    } catch (err) {
      console.error(`Risk detection failed for org ${orgId}:`, err);
    }
  }
}
import { compileMjmlToHtml } from "../../tools/mjmlCompiler";
import { readFileSync } from "fs";
import { join } from "path";
import { sendVendorReviewDateNotification } from "./vendorReviewReminders";
import {
  detectRiskAnomaly,
  findOverdueTasks,
  detectComplianceDrop,
  buildWeeklyDigest,
} from "../../utils/proactiveDetection.utils";
import { notifyProactive } from "../proactiveNotify";
import {
  runPolicyRenewalScan,
  runFrameworkGapScan,
  runAuditPreparationScan,
} from "../workflows/triggers";
import { handleReportSchedulerTick } from "../reporting/reportSchedulerJobs";
import { handleManualReportGeneration } from "./reportJobHandlers";
import { MANUAL_REPORT_JOB, ManualReportJobData } from "../reporting/reportJobConstants";
import {
  NotificationType,
  NotificationEntityType,
} from "../../domain.layer/interfaces/i.notification";

const handlers = {
  send_email: sendEmail,
  send_teams_message: sendTeamsMessage,
};

/** What the execution history keeps of an action's result. */
function actionResultData(name: string, data: Record<string, any>) {
  if (name === "send_teams_message") return { subject: data.subject };
  return { recipients: data.to, subject: data.subject };
}

async function generateAndUploadReport(
  reportType: string,
  userId: number,
  target: Pick<
    ReportGenerationRequest,
    "projectId" | "frameworkId" | "projectFrameworkId" | "scope" | "frameworkIds"
  >,
  organizationId: number,
  organizationName: string,
) {
  try {
    // Use the new v2 reporting system
    const result = await generateReport(
      {
        ...target,
        reportType,
        format: "docx",
        branding: {
          organizationName,
        },
      },
      userId,
      organizationId,
    );

    if (!result.success) {
      console.error("Report generation failed:", result.error);
      return undefined;
    }

    if (result.collectionFailures?.length) {
      logger.warn(gapsMessage(result.collectionFailures));
    }

    const docFile = {
      originalname: result.filename,
      buffer: result.content,
      fieldname: "file",
      mimetype: result.mimeType,
    };

    const uploadedFile = await uploadFile(
      docFile,
      userId,
      target.projectId || null,
      mapReportTypeToFileSource(reportType),
      organizationId,
    );
    // Return the in-memory buffer alongside the row: under S3 storage the
    // row's content column is NULL by design, and the scheduled-report email
    // attachment needs the bytes.
    return {
      file: uploadedFile,
      content: result.content,
      filename: result.filename,
      mimetype: result.mimeType,
    };
  } catch (error) {
    console.error("Report generation/upload error:", error);
    return undefined;
  }
}

/** An organization-level report covers every use case, as a report schedule's does. */
function organizationReportTarget(framework: unknown) {
  const id = Number(framework);
  return {
    projectId: 0,
    frameworkId: 0,
    projectFrameworkId: 0,
    scope: "organization" as const,
    // 1 (EU AI Act) is the screen's unset default, not an organization framework.
    frameworkIds: id > 1 ? [`native:${id}`] : undefined,
  };
}

// Exported for tests.
export async function sendReportNotification() {
  const organizations = await getAllOrganizationsQuery();
  for (let org of organizations) {
    const organizationId = org.id!;
    // RLS (verifywise#4618): the automation/project/framework lookups below
    // hit RLS-scoped tables; inOrganizationScope opens the per-org
    // transaction they route through. `return` inside the callback only ends
    // this org's scope, the sweep continues with the next organization.
    await inOrganizationScope(organizationId, async () => {
      const automations = (await sequelize.query(
        `SELECT
          pat.key AS trigger_key,
          paa.key AS action_key,
          a.id AS automation_id,
          a.params AS automation_params,
          a.created_by AS user_id,
          aa.*
        FROM automation_triggers pat
        JOIN automations a ON a.trigger_id = pat.id AND a.organization_id = :organizationId
        JOIN automation_actions_data aa ON a.id = aa.automation_id AND aa.organization_id = :organizationId
        JOIN automation_actions paa ON aa.action_type_id = paa.id
        WHERE pat.key = 'scheduled_report' AND a.is_active
        ORDER BY aa."order" ASC;`,
        { replacements: { organizationId } },
      )) as [
        (TenantAutomationActionModel & {
          trigger_key: string;
          action_key: string;
          automation_id: number;
          automation_params: {
            projectId: string;
            reportLevel?: string;
            framework?: number;
            reportType: string[];
            frequency: string;
            hour?: number;
            minute?: number;
            dayOfWeek?: number;
            dayOfMonth?: number;
          };
          user_id: number;
        })[],
        number,
      ];
      if (automations[0].length === 0) {
        return;
      }
      for (let automation of automations[0]) {
        const params = automation.automation_params || {};
        const today = new Date();
        const frequency = params.frequency || "daily";

        // Rows with empty params exist (the on/off switch used to erase them).
        const isOrganizationReport = params.reportLevel === "organization";
        if (
          !Array.isArray(params.reportType) ||
          (!isOrganizationReport && !parseInt(params.projectId))
        ) {
          logger.warn(
            `Scheduled report automation ${automation.automation_id} has no project or report type. Skipping.`,
          );
          continue;
        }

        let project = null;
        let full_name = "Unknown";
        if (isOrganizationReport) {
          // As for report schedules, the whole organization is for Admins only.
          const creator = await getUserRoleInOrganization(organizationId, automation.user_id);
          const role = creator?.name ?? null;
          if (
            reportScopeErrors({ role, scope: "organization", projectId: null, isMember: false })
              .length
          ) {
            logger.warn(
              `Scheduled report automation ${automation.automation_id}: its creator is not an Admin. Skipping.`,
            );
            continue;
          }
        } else {
          const projectDetails = (await sequelize.query(
            `SELECT
            p.project_title AS project_title,
            p.owner AS owner,
            p.external_owner_name AS external_owner_name,
            pf.framework_id AS framework_id,
            pf.id AS project_framework_id
          FROM projects AS p
          INNER JOIN projects_frameworks AS pf ON p.id = pf.project_id AND pf.organization_id = :organizationId
          WHERE p.organization_id = :organizationId AND p.id = :projectId;`,
            {
              replacements: { organizationId, projectId: parseInt(params.projectId) },
            },
          )) as [
            {
              project_title: string;
              owner: number | null;
              external_owner_name: string | null;
              framework_id: number;
              project_framework_id: number;
            }[],
            number,
          ];
          if (!projectDetails[0][0]) {
            logger.warn(
              `Scheduled report automation ${automation.automation_id}: project ${params.projectId} is gone or has no framework. Skipping.`,
            );
            continue;
          }
          project = projectDetails[0][0];
          full_name = await resolveProjectOwnerName(project, "Unknown");
        }
        const organization_name = org.name;

        if (frequency === "daily") {
          await enqueueAutomationAction(
            "send_report_notification_daily",
            {
              automation,
              organizationId,
              projectDetails: project,
              full_name,
              organization_name,
            },
            {
              runAt: new Date(
                today.getFullYear(),
                today.getMonth(),
                today.getDate(),
                params.hour || 0,
                params.minute || 0,
                0,
                0,
              ),
              removeOnComplete: true,
              // No fixed jobId, so the failed copy (owner name, project details)
              // gets the queue's failed-job cap instead of staying for good.
              removeOnFail: FAILED_JOB_RETENTION,
            },
          );
          continue;
        } else if (frequency === "monthly") {
          // A month shorter than the chosen day sends on its last day.
          const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
          if (today.getDate() !== Math.min(Number(params.dayOfMonth) || 1, lastDay)) {
            continue;
          }
        } else if (frequency === "weekly") {
          if (today.getDay() !== Number(params.dayOfWeek ?? 1)) {
            continue;
          }
        }
        await sendReportNotificationEmail({
          automation,
          organizationId,
          projectDetails: project,
          full_name,
          organization_name,
        });
      }
    });
  }
}

// Exported for unit tests (see __tests__/reportAttachments.test.ts).
export async function sendReportNotificationEmail(jobData: any) {
  const { automation, organizationId, projectDetails, full_name, organization_name } = jobData;
  const [[{ exists }]] = (await sequelize.query(
    `SELECT EXISTS(SELECT 1 FROM automation_actions_data WHERE organization_id = :organizationId AND id = :actionId) AS exists;`,
    {
      replacements: { organizationId, actionId: parseInt(automation.id) },
    },
  )) as [{ exists: boolean }[], number];
  if (!exists) {
    console.log(`Automation action with ID ${automation.id} does not exist. Skipping job.`);
    return;
  }
  const automation_params = automation.automation_params || {};
  const attachments: {
    filename: string;
    content: Buffer;
    contentType: string;
  }[] = [];

  const target =
    automation_params.reportLevel === "organization"
      ? organizationReportTarget(automation_params.framework)
      : {
          projectId: parseInt(automation_params.projectId),
          frameworkId: projectDetails.framework_id,
          projectFrameworkId: projectDetails.project_framework_id,
        };

  for (let reportType of automation_params.reportType) {
    // Use the new v2 reporting system
    const report = await generateAndUploadReport(
      reportType,
      automation.user_id,
      target,
      organizationId,
      organization_name,
    );

    // Add report file as email attachment. The buffer is the one held in
    // memory from generation — the stored row's content column is NULL when
    // external object storage is configured.
    if (report) {
      attachments.push({
        filename: report.file.filename,
        content: report.content,
        contentType: report.file.type,
      });
    }
  }

  // Build reporting replacements for email template
  const replacements = await buildReportingReplacements({
    reportType: automation_params.reportType,
    frequency: automation_params.frequency || "daily",
    organizationId,
    reportLevel: automation_params.reportLevel,
    projectDetails: { ...projectDetails, owner_name: full_name },
  });
  const params = automation.params || {};
  // Replace variables in subject and body
  const processedParams = {
    ...params,
    subject: replaceTemplateVariables(params.subject || "", replacements),
    body: replaceTemplateVariables(params.body || "", replacements),
    attachments: attachments,
    automation_id: automation.automation_id,
  };

  // Enqueue with processed params
  await enqueueAutomationAction(automation.action_key, {
    ...processedParams,
    organizationId,
  });
}

/**
 * Phase 4 / issue 3811 — proactive scheduled job handlers.
 *
 * Each handler iterates every organization, runs an in-house detection
 * (proactiveDetection.utils) and, when the detection is positive, fans the
 * result out via notifyProactive on the requested channels. Per-org failures
 * are isolated so one org never blocks the rest.
 */
export async function handleRiskAnomalyJob() {
  const organizations = await getAllOrganizationsQuery();
  for (const org of organizations) {
    const organizationId = org.id!;
    try {
      // RLS (verifywise#4618): scoped-table queries inside the per-org body
      // route through the transaction inOrganizationScope opens.
      await inOrganizationScope(organizationId, async () => {
        const result = await detectRiskAnomaly(organizationId);
        if (result.isAnomaly) {
          await notifyProactive(organizationId, {
            title: "Risk anomaly detected",
            body: `${result.count24h} high/critical risks created in the last 24h (≈${result.avg30d.toFixed(2)}/day over the prior 30 days).`,
            notification: {
              user_id: 0,
              type: NotificationType.SYSTEM,
              title: "Risk anomaly detected",
              message: `${result.count24h} high/critical risks created in the last 24h.`,
              entity_type: NotificationEntityType.RISK,
            },
            channels: { inApp: true },
            meta: { ...result },
          });
        }
      });
    } catch (error) {
      console.error(`Risk anomaly detection failed for org ${organizationId}:`, error);
    }
  }
}

export async function handleComplianceScoreJob() {
  const organizations = await getAllOrganizationsQuery();
  for (const org of organizations) {
    const organizationId = org.id!;
    try {
      await inOrganizationScope(organizationId, async () => {
        const drops = await detectComplianceDrop(organizationId);
        if (drops.length > 0) {
          const summary = drops
            .map(
              (d) =>
                `${d.framework_type}: -${d.drop} pts (${d.previous_score} → ${d.latest_score})`,
            )
            .join("; ");
          await notifyProactive(organizationId, {
            title: "Compliance score drop detected",
            body: `Framework readiness dropped: ${summary}.`,
            notification: {
              user_id: 0,
              type: NotificationType.SYSTEM,
              title: "Compliance score drop detected",
              message: `Framework readiness dropped: ${summary}.`,
              entity_type: NotificationEntityType.ASSESSMENT,
            },
            channels: {
              slack: { userId: 0, routingType: "compliance" },
            },
            meta: { drops },
          });
        }
      });
    } catch (error) {
      console.error(`Compliance score check failed for org ${organizationId}:`, error);
    }
  }
}

export async function handleTaskOverdueJob() {
  const organizations = await getAllOrganizationsQuery();
  for (const org of organizations) {
    const organizationId = org.id!;
    try {
      await inOrganizationScope(organizationId, async () => {
        const overdueTasks = await findOverdueTasks(organizationId);
        if (overdueTasks.length > 0) {
          await notifyProactive(organizationId, {
            title: "Overdue tasks escalation",
            body: `${overdueTasks.length} task(s) are past their due date and not yet completed.`,
            notification: {
              user_id: 0,
              type: NotificationType.SYSTEM,
              title: "Overdue tasks escalation",
              message: `${overdueTasks.length} task(s) are overdue.`,
              entity_type: NotificationEntityType.TASK,
            },
            channels: {
              slack: { userId: 0, routingType: "escalation" },
            },
            meta: { overdueCount: overdueTasks.length },
          });
        }
      });
    } catch (error) {
      console.error(`Task overdue check failed for org ${organizationId}:`, error);
    }
  }
}

export async function handleWeeklyDigestJob() {
  const organizations = await getAllOrganizationsQuery();
  for (const org of organizations) {
    const organizationId = org.id!;
    try {
      await inOrganizationScope(organizationId, async () => {
        const digest = await buildWeeklyDigest(organizationId);
        const body = `Open risks: ${digest.openRisks}. Overdue tasks: ${digest.overdueTasks.length}. Frameworks tracked: ${digest.frameworkScores.length}.`;
        await notifyProactive(organizationId, {
          title: "Weekly governance digest",
          body,
          notification: {
            user_id: 0,
            type: NotificationType.SYSTEM,
            title: "Weekly governance digest",
            message: body,
          },
          channels: {
            inApp: true,
            email: {
              template: "weekly-digest",
              subject: "Weekly governance digest",
              variables: {
                openRisks: String(digest.openRisks),
                overdueTasks: String(digest.overdueTasks.length),
                frameworksTracked: String(digest.frameworkScores.length),
              },
            },
            slack: { userId: 0, routingType: "digest" },
          },
          meta: { digest },
        });
      });
    } catch (error) {
      console.error(`Weekly digest failed for org ${organizationId}:`, error);
    }
  }
}

// Built once per process and reused: the OTLP output keeps an exporter open.
let siemOutputs: SiemOutput[] | null = null;

async function handleSiemExportJob(): Promise<void> {
  try {
    const config = readSiemConfig();
    if (!config.enabled) return;
    if (!siemOutputs) siemOutputs = createOutputs(config);
    const result = await runSiemExport(config, siemOutputs, getDeploymentName());
    // Runs every minute: log only a run that sent something or recorded an error.
    const sent = Object.values(result.sent).reduce((sum, n) => sum + n, 0);
    if (sent > 0 || result.errors > 0) {
      logger.info(`SIEM export: sent ${JSON.stringify(result.sent)}, ${result.errors} errors`);
    }
  } catch (err) {
    logger.error(`SIEM export failed: ${err instanceof Error ? err.message : "unexpected error"}`);
  }
}

export const createAutomationWorker = () => {
  const automationWorker = new Worker(
    "automation-actions",
    async (job: Job) => {
      const name = job.name;
      console.log(`Received job of type: ${name}`);

      let automationId: number | undefined;
      const startTime = Date.now();

      try {
        if (name === "send_vendor_notification") {
          await sendVendorReviewDateNotification();
        } else if (name === "send_policy_due_soon_notification") {
          // Retired (P-H3): policy_review_reminder_sweep replaced it. Kept so a
          // job queued before the deploy completes without sending anything.
          // Can be removed one release after the sweep ships.
          logger.info("Skipping retired job send_policy_due_soon_notification");
        } else if (name === "send_report_notification") {
          await sendReportNotification();
        } else if (name === "send_report_notification_daily") {
          await sendReportNotificationEmail(job.data);
        } else if (name === "pmm_hourly_check") {
          await processPMMHourlyCheck();
        } else if (name === "shadow_ai_daily_rollup") {
          await runDailyRollup();
        } else if (name === "shadow_ai_monthly_rollup") {
          await runMonthlyRollup();
        } else if (name === "shadow_ai_risk_scoring") {
          await runNightlyRiskScoring();
        } else if (name === "shadow_ai_purge_events") {
          await purgeOldEvents();
        } else if (name === "agent_discovery_sync") {
          await runAgentDiscoverySync();
        } else if (name === "ai_detection_scheduled_scan_check") {
          await processScheduledAiDetectionScans();
        } else if (isExtensionSyncJob(name)) {
          await handleExtensionSyncJob(name, job.data);
        } else if (name === "ai_gateway_budget_reset") {
          await resetAllBudgets();
          await resetVirtualKeyBudgets();
        } else if (name === "ai_gateway_risk_detection") {
          await runRiskDetection();
        } else if (name === "ai_gateway_cache_cleanup") {
          try {
            const result = await callAIGatewayJob("POST", "/internal/cache/purge-expired");
            console.log(`AI Gateway cache cleanup: ${result.deleted ?? 0} expired entries purged`);
          } catch (err) {
            console.error(`AI Gateway cache cleanup failed: ${err}`);
          }
        } else if (name === "ai_trust_index_sync") {
          await syncAiTrustIndex();
        } else if (name === "mrm_revalidation_sweep") {
          await runRevalidationSweepAllOrgs();
        } else if (name === "mrm_retention_prune") {
          await runRetentionPruneAllOrgs();
        } else if (name === "data_retention_prune") {
          await runDataRetentionPruneAllOrgs();
        } else if (name === "mcp_oauth_cleanup") {
          await runMcpOAuthCleanup();
        } else if (name === "copilot_usage_retention") {
          await runCopilotUsageRetentionAllOrgs();
        } else if (name === "evidence_freshness_sweep") {
          await runEvidenceFreshnessSweepAllOrgs();
        } else if (name === "deadline_escalation_sweep") {
          await runDeadlineEscalationSweepAllOrgs();
        } else if (name === "approval_overdue_sweep") {
          await runApprovalOverdueSweepAllOrgs();
        } else if (name === "stale_inheritance_notify_sweep") {
          await runStaleInheritanceNotifySweepAllOrgs();
        } else if (name === "risk_link_recompute") {
          const { organizationId, riskId } = job.data as {
            organizationId: number;
            riskId: number;
          };
          await recomputeRiskLinks(organizationId, riskId);
        } else if (name === "risk_link_recompute_batch") {
          const { organizationId, riskIds } = job.data as {
            organizationId: number;
            riskIds: number[];
          };
          const failed = await recomputeRiskLinksBatch(organizationId, riskIds);
          // Retried one by one, with the per-risk job's backoff.
          await Promise.all(failed.map((id) => enqueueRiskLinkRecompute(organizationId, id)));
        } else if (name === "vendor_risk_link_recompute_batch") {
          const { organizationId, vendorRiskIds } = job.data as {
            organizationId: number;
            vendorRiskIds: number[];
          };
          const failed = await recomputeVendorRiskLinksBatch(organizationId, vendorRiskIds);
          await Promise.all(failed.map((id) => enqueueVendorRiskLinkRecompute(organizationId, id)));
        } else if (name === "vendor_risk_link_recompute") {
          const { organizationId, vendorRiskId } = job.data as {
            organizationId: number;
            vendorRiskId: number;
          };
          await recomputeVendorRiskLinks(organizationId, vendorRiskId);
        } else if (name === "risk_link_direction") {
          const { organizationId, riskIds } = job.data as {
            organizationId: number;
            riskIds: number[];
          };
          await suggestDirectionForComponent(organizationId, riskIds);
        } else if (name === "framework_evidence_suggestions") {
          await runFrameworkEvidenceSuggestions(job.data as FrameworkEvidenceJobData);
        } else if (name === "intake_assessment") {
          await runIntakeAssessment(job.data as IntakeAssessmentJobData);
        } else if (name === "intake_notify_cap") {
          const { organizationId, submissionId, lang, adminFallback } = job.data as {
            organizationId: number;
            submissionId: number;
            lang?: string;
            adminFallback?: boolean;
          };
          // The submitter's confirmation goes too, naming "the governance
          // team" when routing has not picked a lane in time.
          await trySendSubmitterConfirmation(organizationId, submissionId, lang, {
            fallback: true,
          });
          await sendIntakeNotificationOnce(organizationId, submissionId, lang, {
            capReached: true,
            adminFallback,
          });
        } else if (name === "intake_confirmation_sweep") {
          await sweepSubmitterConfirmations();
        } else if (name === "file_expiry_sweep") {
          await runFileExpirySweepAllOrgs();
        } else if (name === "lifecycle_confirmation_sweep") {
          await runLifecycleConfirmationSweepAllOrgs();
        } else if (name === "training_assignment_reminder_sweep") {
          await runTrainingAssignmentReminderSweepAllOrgs();
        } else if (name === "policy_review_reminder_sweep") {
          await runPolicyReviewReminderSweepAllOrgs();
        } else if (name === "mcp_audit_cleanup") {
          try {
            const [auditResult, approvalResult] = await Promise.all([
              callAIGatewayJob("POST", "/internal/mcp/audit/cleanup"),
              callAIGatewayJob("POST", "/internal/mcp/audit/cleanup-approvals"),
            ]);
            console.log(`MCP audit cleanup: ${auditResult.deleted ?? 0} expired logs purged`);
            console.log(
              `MCP approval cleanup: ${approvalResult.deleted ?? 0} expired requests purged`,
            );
          } catch (err) {
            console.error(`MCP Gateway cleanup failed: ${err}`);
          }
        } else if (name === "ai_gateway_log_seal") {
          try {
            const result = await callAIGatewayJob("POST", "/internal/log-integrity/seal");
            const sealed = result?.sealed ?? {};
            const total = Object.values(sealed).reduce(
              (sum: number, n) => sum + (Number(n) || 0),
              0,
            );
            if (total > 0 || result?.errors) {
              logger.info(
                `AI Gateway log seal: ${total} rows sealed, ${result?.errors ?? 0} errors`,
              );
            }
          } catch (err) {
            logger.error(`AI Gateway log seal failed: ${err}`);
          }
        } else if (name === "ai_gateway_mcp_tool_check") {
          try {
            const result = await aiGatewayRequest("POST", "/internal/mcp/tool-check", {
              timeoutMs: AI_GATEWAY_TOOL_CHECK_TIMEOUT_MS,
            });
            if (
              result?.status === "busy" ||
              result?.checked ||
              result?.failed ||
              result?.skipped_example ||
              result?.notices
            ) {
              logger.info(`AI Gateway MCP tool check: ${JSON.stringify(result)}`);
            }
          } catch (err) {
            logger.error(`AI Gateway MCP tool check failed: ${err}`);
          }
        } else if (name === "siem_export") {
          await handleSiemExportJob();
        } else if (name === "proactive_risk_anomaly_detection") {
          await handleRiskAnomalyJob();
        } else if (name === "proactive_compliance_score_check") {
          await handleComplianceScoreJob();
        } else if (name === "proactive_task_overdue_check") {
          await handleTaskOverdueJob();
        } else if (name === "proactive_weekly_digest") {
          await handleWeeklyDigestJob();
        } else if (name === "workflow_policy_renewal") {
          await runPolicyRenewalScan();
        } else if (name === "workflow_framework_gap") {
          await runFrameworkGapScan();
        } else if (name === "workflow_audit_preparation") {
          await runAuditPreparationScan();
        } else if (name === "report_scheduler_tick") {
          await handleReportSchedulerTick();
        } else if (name === MANUAL_REPORT_JOB) {
          await handleManualReportGeneration(job.data as ManualReportJobData);
        } else if (name === "send_pmm_notification") {
          // PMM notification handling - send email using MJML templates
          const { type, data } = job.data;
          const handler = handlers["send_email"];
          if (handler) {
            let subject = "";
            let templateFile = "";
            let recipientEmail = "";

            if (type === "initial") {
              subject = `Post-market monitoring due: ${data.use_case_title}`;
              templateFile = "pmm-initial-notification.mjml";
              recipientEmail = data.stakeholder_email;
            } else if (type === "reminder") {
              subject = `Reminder: Post-market monitoring due soon - ${data.use_case_title}`;
              templateFile = "pmm-reminder.mjml";
              recipientEmail = data.stakeholder_email;
            } else if (type === "escalation") {
              subject = `Escalation: Post-market monitoring overdue - ${data.use_case_title}`;
              templateFile = "pmm-escalation.mjml";
              recipientEmail = data.escalation_contact_email;
            } else if (type === "completed") {
              subject = `Post-market monitoring completed: ${data.use_case_title}`;
              templateFile = "pmm-completed.mjml";
              recipientEmail = data.stakeholder_email;
            } else if (type === "flagged") {
              subject = `Concern flagged: ${data.use_case_title}`;
              templateFile = "pmm-flagged-concern.mjml";
              recipientEmail = data.escalation_contact_email;
            }

            if (templateFile && recipientEmail) {
              // Read and compile MJML template
              const templatePath = join(__dirname, "../../templates", templateFile);
              const mjmlTemplate = readFileSync(templatePath, "utf-8");

              // Convert data values to strings for template replacement
              const templateData: Record<string, string> = {};
              Object.entries(data).forEach(([key, value]) => {
                templateData[key] = String(value ?? "");
              });

              const htmlBody = await compileMjmlToHtml(mjmlTemplate, templateData);

              await handler({
                to: [recipientEmail],
                subject,
                body: htmlBody,
                organizationId: job.data.organizationId,
              });
            }
          }
        } else {
          // For standard automation actions (like send_email triggered by entity changes)
          const handler = handlers[name as keyof typeof handlers];
          if (!handler) {
            throw new Error(`No handler found for action type: ${name}`);
          }

          // Extract automation context from job data if available
          automationId = job.data.automation_id;
          // triggerData = job.data.trigger_data || {};

          const result = await handler(job.data);

          // Log the execution if we have automation context
          if (automationId) {
            await logAutomationExecution(
              automationId,
              withoutTeamsSecrets(job.data),
              [
                {
                  action_type: name,
                  status: result.success ? "success" : "failure",
                  result_data: actionResultData(name, job.data),
                  error_message: result.error,
                },
              ],
              job.data.organizationId,
              startTime,
            );
          }
        }
      } catch (error) {
        // Log failed execution if we have automation context
        if (automationId) {
          await logAutomationExecution(
            automationId,
            withoutTeamsSecrets(job.data),
            [
              {
                action_type: name,
                status: "failure",
                error_message: error instanceof Error ? error.message : "Unknown error",
              },
            ],
            job.data.organizationId,
            startTime,
          );
        }
        throw error;
      }
    },
    { connection: { url: REDIS_URL }, concurrency: 10 },
  );
  automationWorker.on("completed", (job) => {
    console.log(`Job ${job.id} of type ${job.name} has been completed`);
  });
  hookWorkerErrorTracking(automationWorker, "automation-actions", logger);

  // Once per worker start: queue intake assessments that never ran or were
  // lost while pending (Redis flushed, worker down).
  void (async () => {
    try {
      // Intentional owner-level cross-org listing, NOT wrapped in
      // inOrganizationScope (docs/technical/security/tenant-isolation.md
      // §4.3): backfillIntakeAssessments runs
      // getSubmissionsNeedingAssessmentQuery, a single cross-org SELECT over
      // the RLS-scoped intake_submissions table — the same class as
      // listScanOrganizationsQuery. Under RLS enforcement it requires the
      // owner role; the per-submission work it queues runs later, in
      // request/job scope.
      const queued = await backfillIntakeAssessments();
      logger.info(`Intake assessment backfill: ${queued} submission(s) queued`);
    } catch (error) {
      logger.error("Intake assessment backfill failed:", error);
    }
    try {
      const confirmed = await sweepSubmitterConfirmations();
      logger.info(`Intake confirmation sweep at start: ${confirmed} submitter email(s) sent`);
    } catch (error) {
      logger.error("Intake confirmation sweep at start failed:", error);
    }
  })();

  return automationWorker;
};
