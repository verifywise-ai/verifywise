export * from "../services/slack/slackProducer";

import {
  notificationQueue,
  removeRetiredSlackPolicyScheduler,
} from "../services/slack/slackProducer";
import { scheduleVendorResearchScan } from "../services/vendorResearch/queue";
import { scheduleVendorRiskDatabaseLoad } from "../services/vendorResearch/vrdb/queue";
import logger from "../utils/logger/fileLogger";
import { removeLegacyRepeatableJobs } from "./legacyRepeatableJobs";
import {
  automationQueue,
  scheduleReportNotification,
  scheduleVendorReviewDateNotification,
  schedulePMMHourlyCheck,
  scheduleShadowAiJobs,
  removeRetiredPolicyDueSoonScheduler,
  schedulePolicyReviewReminderSweep,
  scheduleAgentDiscoverySync,
  scheduleAiDetectionScanCheck,
  scheduleAiGatewayRiskDetection,
  scheduleAiGatewayCacheCleanup,
  scheduleMcpGatewayCleanup,
  scheduleAiGatewayLogSeal,
  scheduleSiemExport,
  scheduleProactiveRiskAnomalyDetection,
  scheduleProactiveComplianceScoreCheck,
  scheduleProactiveTaskOverdueCheck,
  scheduleProactiveWeeklyDigest,
  scheduleWorkflowAutopilotJobs,
  scheduleReportSchedulerTick,
  scheduleMrmRevalidationSweep,
  scheduleMrmRetentionPrune,
  scheduleDataRetentionPrune,
  scheduleMcpOAuthCleanup,
  scheduleVendorAssessmentCleanup,
  scheduleVendorAssessmentReminders,
  scheduleVendorAssessmentRetention,
  scheduleCopilotUsageRetention,
  scheduleFileExpirySweep,
  scheduleIntakeConfirmationSweep,
  scheduleLifecycleConfirmationSweep,
  scheduleTrainingAssignmentReminderSweep,
  scheduleAiTrustIndexSync,
  scheduleEvidenceFreshnessSweep,
  scheduleDeadlineEscalationSweep,
  scheduleStaleInheritanceNotifySweep,
  scheduleExtensionSyncTick,
  scheduleApprovalOverdueSweep,
} from "../services/automations/automationProducer";

async function safeSchedule(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (error) {
    logger.error(`Failed to schedule ${name}:`, error);
    // Do not rethrow: scheduler setup must never prevent the HTTP server from
    // starting or handling requests.
  }
}

export async function addAllJobs(): Promise<void> {
  // bullmq v6 is stricter about scheduler state and may throw in constrained CI
  // environments. Schedule each job independently so one failing scheduler
  // cannot take down the whole server startup sequence.
  //
  // Every start of every backend replica runs this, so nothing here empties a
  // queue: the automation queue also holds one-off jobs (extension sync runs,
  // manual reports, emails, risk link recomputes) that users or other replicas
  // queued or are running. Upserting a scheduler by id is idempotent. A
  // scheduler taken out of the code stays in Redis until it is removed by id, as
  // scheduleExtensionSyncTick does for the old Jira check.
  await safeSchedule("automation-legacy-repeatables", () =>
    removeLegacyRepeatableJobs(automationQueue),
  );
  await safeSchedule("slack-legacy-repeatables", () =>
    removeLegacyRepeatableJobs(notificationQueue),
  );
  await safeSchedule("vendor-review-date-notification", scheduleVendorReviewDateNotification);
  await safeSchedule("report-notification", scheduleReportNotification);
  await safeSchedule("pmm-hourly-check", schedulePMMHourlyCheck);
  await safeSchedule("shadow-ai-jobs", scheduleShadowAiJobs);
  await safeSchedule("agent-discovery-sync", scheduleAgentDiscoverySync);
  await safeSchedule("ai-detection-scan-check", scheduleAiDetectionScanCheck);
  await safeSchedule("ai-gateway-risk-detection", scheduleAiGatewayRiskDetection);
  await safeSchedule("ai-gateway-cache-cleanup", scheduleAiGatewayCacheCleanup);
  await safeSchedule("mcp-gateway-cleanup", scheduleMcpGatewayCleanup);
  await safeSchedule("ai-gateway-log-seal", scheduleAiGatewayLogSeal);
  await safeSchedule("siem-export", scheduleSiemExport);
  await safeSchedule("proactive-risk-anomaly-detection", scheduleProactiveRiskAnomalyDetection);
  await safeSchedule("proactive-compliance-score-check", scheduleProactiveComplianceScoreCheck);
  await safeSchedule("proactive-task-overdue-check", scheduleProactiveTaskOverdueCheck);
  await safeSchedule("proactive-weekly-digest", scheduleProactiveWeeklyDigest);
  await safeSchedule("workflow-autopilot-jobs", scheduleWorkflowAutopilotJobs);
  await safeSchedule("report-scheduler-tick", scheduleReportSchedulerTick);
  await safeSchedule("mrm-revalidation-sweep", scheduleMrmRevalidationSweep);
  await safeSchedule("mrm-retention-prune", scheduleMrmRetentionPrune);
  await safeSchedule("data-retention-prune", scheduleDataRetentionPrune);
  await safeSchedule("mcp-oauth-cleanup", scheduleMcpOAuthCleanup);
  await safeSchedule("vendor-assessment-cleanup", scheduleVendorAssessmentCleanup);
  await safeSchedule("vendor-assessment-reminders", scheduleVendorAssessmentReminders);
  await safeSchedule("vendor-assessment-retention", scheduleVendorAssessmentRetention);
  await safeSchedule("copilot-usage-retention", scheduleCopilotUsageRetention);
  await safeSchedule("file-expiry-sweep", scheduleFileExpirySweep);
  await safeSchedule("intake-confirmation-sweep", scheduleIntakeConfirmationSweep);
  await safeSchedule("lifecycle-confirmation-sweep", scheduleLifecycleConfirmationSweep);
  await safeSchedule("policy-review-reminder-sweep", schedulePolicyReviewReminderSweep);
  // The two jobs the sweep replaced. Their schedulers persist in Redis.
  // Can be removed one release after the policy review reminder sweep ships.
  await safeSchedule("retired-policy-due-soon-notification", removeRetiredPolicyDueSoonScheduler);
  await safeSchedule("retired-slack-policy-notification", removeRetiredSlackPolicyScheduler);
  await safeSchedule("training-assignment-reminder-sweep", scheduleTrainingAssignmentReminderSweep);
  await safeSchedule("evidence-freshness-sweep", scheduleEvidenceFreshnessSweep);
  await safeSchedule("deadline-escalation-sweep", scheduleDeadlineEscalationSweep);
  await safeSchedule("stale-inheritance-notify-sweep", scheduleStaleInheritanceNotifySweep);
  await safeSchedule("approval-overdue-sweep", scheduleApprovalOverdueSweep);
  await safeSchedule("vendor-research-scan", scheduleVendorResearchScan);
  await safeSchedule("vendor-risk-database-load", scheduleVendorRiskDatabaseLoad); // loads the bundled lists; nothing while VENDOR_RESEARCH_RECORDS is false
  await safeSchedule("ai-trust-index-sync", scheduleAiTrustIndexSync);
  await safeSchedule("extension-sync-tick", scheduleExtensionSyncTick);
}

if (require.main === module) {
  addAllJobs()
    .then(() => {
      logger.info("Added All Jobs successfully!!");
      process.exit();
    })
    .catch((_error) => {
      // logFailure({
      //   eventType: "Update",
      //   description: "Added Jobs to the Queue",
      //   functionName: "addAllJobs",
      //   fileName: "producer.ts",
      //   error: error,
      // });
      process.exit(1);
    });
}
