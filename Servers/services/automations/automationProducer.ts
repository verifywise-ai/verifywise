import { Queue } from "bullmq";
import { REDIS_URL } from "../../database/redis";
import logger from "../../utils/logger/fileLogger";
import { readSiemConfig, SiemConfigError } from "../siemExport/config";

const DAY_SECONDS = 24 * 60 * 60;

/**
 * How long finished jobs stay in Redis for inspection (`age` in seconds, at
 * most `count` jobs). BullMQ keeps a finished job for good unless its options
 * say otherwise, no code reads one back, and the jobs queued without options of
 * their own (the automation emails, manual reports, PMM notifications) carry
 * recipients and message bodies.
 */
const COMPLETED_JOB_RETENTION = { age: DAY_SECONDS, count: 1000 };
/** Also the failed retention of every scheduler template, the Slack queue's included. */
export const FAILED_JOB_RETENTION = { age: 7 * DAY_SECONDS, count: 5000 };

// Create a new queue (connected to Redis using environment variable)
export const automationQueue = new Queue("automation-actions", {
  connection: { url: REDIS_URL },
  // For the jobs that set no retention of their own. The schedulers below keep
  // their failed runs as long.
  defaultJobOptions: {
    removeOnComplete: COMPLETED_JOB_RETENTION,
    removeOnFail: FAILED_JOB_RETENTION,
  },
});

export async function enqueueAutomationAction(
  actionKey: string,
  data: object,
  options: object = {},
) {
  return automationQueue.add(actionKey, data, options);
}

/**
 * Recompute one risk's stored link edges in the background.
 *
 * `jobId` collapses a burst of saves for the same risk into one run. That only
 * works because the job is removed as soon as it settles: BullMQ silently
 * ignores an `add` whose jobId still exists, so a *retained* completed or
 * failed job would suppress every later recompute for that risk forever.
 * Known limitation: a save landing while the job is already active is dropped;
 * the next save or POST /riskLinks/recompute picks it up.
 *
 * Retries because the recompute can lose a deadlock. Two runs share at most the
 * one edge between them, but a triangle of three risks recomputing at once can
 * cycle: the cap makes an edge a keeper for one endpoint and a plain incident
 * row for the other, so the score order does not fix the lock order. That cap
 * asymmetry is the mechanism on its own; `getRecomputeOwnedLinksQuery` having no
 * ORDER BY is a second, independent route, so adding one does not remove the
 * need for this retry. The backfill enqueues every risk in the org at once
 * against a worker running ten at a time, so none of this is exotic.
 * Postgres aborts one side with 40P01, and without a retry that risk would
 * silently keep no links until its next save.
 */
export async function enqueueRiskLinkRecompute(organizationId: number, riskId: number) {
  return automationQueue.add(
    "risk_link_recompute",
    { organizationId, riskId },
    {
      jobId: `risk-link:${organizationId}:${riskId}`,
      removeOnComplete: true,
      removeOnFail: true,
      attempts: 3,
      backoff: { type: "exponential", delay: 1000 },
    },
  );
}

/**
 * The vendor risk counterpart of enqueueRiskLinkRecompute: rebuild the
 * `related_to` suggestions between one vendor risk and the others. Same jobId
 * collapsing, removal on settle and deadlock retry, for the same reasons.
 */
export async function enqueueVendorRiskLinkRecompute(organizationId: number, vendorRiskId: number) {
  return automationQueue.add(
    "vendor_risk_link_recompute",
    { organizationId, vendorRiskId },
    {
      jobId: `vendor-risk-link:${organizationId}:${vendorRiskId}`,
      removeOnComplete: true,
      removeOnFail: true,
      attempts: 3,
      backoff: { type: "exponential", delay: 1000 },
    },
  );
}

/**
 * One job for many risks: the scan for related risks and other bulk rescoring.
 * The batch reads the org's scoring rows once instead of once per risk (see
 * recomputeRiskLinksBatch). `key` names the batch so a second identical
 * request while one is queued collapses into it, as the per-risk jobId does.
 * No retry of its own: a risk that fails is re-queued as a per-risk job, which
 * has one.
 */
export async function enqueueRiskLinkRecomputeBatch(
  organizationId: number,
  riskIds: number[],
  key: string,
) {
  return automationQueue.add(
    "risk_link_recompute_batch",
    { organizationId, riskIds },
    {
      jobId: `risk-link-batch:${organizationId}:${key}`,
      removeOnComplete: true,
      removeOnFail: true,
    },
  );
}

/** The vendor risk counterpart of enqueueRiskLinkRecomputeBatch. */
export async function enqueueVendorRiskLinkRecomputeBatch(
  organizationId: number,
  vendorRiskIds: number[],
  key: string,
) {
  return automationQueue.add(
    "vendor_risk_link_recompute_batch",
    { organizationId, vendorRiskIds },
    {
      jobId: `vendor-risk-link-batch:${organizationId}:${key}`,
      removeOnComplete: true,
      removeOnFail: true,
    },
  );
}

/**
 * One direction pass over one connected component.
 *
 * The jobId is derived from the component's smallest id, which is stable
 * because `connectedComponents` sorts. An admin double-clicking the button, or
 * two admins clicking it at once, therefore costs one LLM call rather than two.
 *
 * `attempts: 3` matches the recompute job, but the failure it covers is
 * different: the service swallows model errors and returns 0, so a retry here
 * only ever re-runs a job that failed on Redis or on a database error, never
 * one that failed on the model's answer.
 */
export async function enqueueRiskLinkDirection(organizationId: number, riskIds: number[]) {
  if (riskIds.length === 0) {
    throw new Error("enqueueRiskLinkDirection requires at least one risk id");
  }
  return automationQueue.add(
    "risk_link_direction",
    { organizationId, riskIds },
    {
      jobId: `risk-link-direction:${organizationId}:${Math.min(...riskIds)}`,
      removeOnComplete: true,
      removeOnFail: true,
      attempts: 3,
      backoff: { type: "exponential", delay: 1000 },
    },
  );
}

export async function scheduleVendorReviewDateNotification() {
  logger.info("Adding Vendor Review Date Notification jobs to the queue...");
  // Vendor Review Date Notification Every day at 12 am
  await automationQueue.upsertJobScheduler(
    "send_vendor_notification",
    // UTC midnight: the sweep matches review dates on UTC days.
    { pattern: "0 0 * * *", tz: "UTC" },
    {
      name: "send_vendor_notification",
      data: { type: "review_date" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

/**
 * Remove the retired 8 AM policy due soon email job (P-H3). Job schedulers
 * live in Redis, so without this a deployment that ran the old code would keep
 * firing it every morning.
 */
export async function removeRetiredPolicyDueSoonScheduler() {
  await automationQueue.removeJobScheduler("send_policy_due_soon_notification");
}

export async function scheduleReportNotification() {
  logger.info("Adding Report Notification jobs to the queue...");
  // Report Notification Every day at 12 am
  await automationQueue.upsertJobScheduler(
    "send_report_notification",
    {
      pattern: "0 0 * * *",
    },
    {
      name: "send_report_notification",
      data: { type: "report_notification" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function schedulePMMHourlyCheck() {
  logger.info("Adding PMM hourly check jobs to the queue...");
  // PMM hourly check - runs every hour at minute 0 to handle timezone-aware notifications
  await automationQueue.upsertJobScheduler(
    "pmm_hourly_check",
    {
      pattern: "0 * * * *", // Every hour at minute 0
    },
    {
      name: "pmm_hourly_check",
      data: { type: "pmm" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleShadowAiJobs() {
  logger.info("Adding Shadow AI scheduled jobs to the queue...");

  // Daily rollup: aggregate yesterday's raw events at 1:00 AM
  await automationQueue.upsertJobScheduler(
    "shadow_ai_daily_rollup",
    { pattern: "0 1 * * *" },
    {
      name: "shadow_ai_daily_rollup",
      data: { type: "shadow_ai" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );

  // Monthly rollup: aggregate last month's daily rollups at 1:00 AM on 1st
  await automationQueue.upsertJobScheduler(
    "shadow_ai_monthly_rollup",
    { pattern: "0 1 1 * *" },
    {
      name: "shadow_ai_monthly_rollup",
      data: { type: "shadow_ai" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );

  // Nightly risk scoring: recalculate all tool risk scores at 1:30 AM
  await automationQueue.upsertJobScheduler(
    "shadow_ai_risk_scoring",
    { pattern: "30 1 * * *" },
    {
      name: "shadow_ai_risk_scoring",
      data: { type: "shadow_ai" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );

  // Purge old events: delete events older than 30 days at 2:00 AM
  await automationQueue.upsertJobScheduler(
    "shadow_ai_purge_events",
    { pattern: "0 2 * * *" },
    {
      name: "shadow_ai_purge_events",
      data: { type: "shadow_ai" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );

  // AI Gateway: monthly budget reset (runs at 00:05 on the 1st of each month)
  await automationQueue.upsertJobScheduler(
    "ai_gateway_budget_reset",
    { pattern: "5 0 1 * *" },
    {
      name: "ai_gateway_budget_reset",
      data: { type: "ai_gateway" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleAgentDiscoverySync() {
  logger.info("Adding Agent Discovery Sync jobs to the queue...");
  // Agent discovery sync every 6 hours
  await automationQueue.upsertJobScheduler(
    "agent_discovery_sync",
    { pattern: "0 */6 * * *" },
    {
      name: "agent_discovery_sync",
      data: { type: "agent_discovery" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleAiDetectionScanCheck() {
  logger.info("Adding AI Detection scheduled scan check jobs to the queue...");
  // Check for due scheduled scans every 5 minutes
  await automationQueue.upsertJobScheduler(
    "ai_detection_scheduled_scan_check",
    { pattern: "*/5 * * * *" },
    {
      name: "ai_detection_scheduled_scan_check",
      data: { type: "ai_detection" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

/** The queue (Redis) did not answer in time, or refused the call. Controllers map it to 503. */
export class BackgroundJobsUnavailableError extends Error {
  constructor(cause?: unknown) {
    super("Background jobs are unavailable");
    this.name = "BackgroundJobsUnavailableError";
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

/** Upper bound for one queue call made on behalf of an HTTP request. */
export const QUEUE_CALL_TIMEOUT_MS = 5000;

/** Run a queue call with QUEUE_CALL_TIMEOUT_MS; any failure becomes BackgroundJobsUnavailableError. */
async function withQueueTimeout<T>(op: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      op(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new BackgroundJobsUnavailableError()),
          QUEUE_CALL_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (err) {
    if (err instanceof BackgroundJobsUnavailableError) throw err;
    throw new BackgroundJobsUnavailableError(err);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const PENDING_JOB_STATES = new Set([
  "waiting",
  "delayed",
  "active",
  "prioritized",
  "waiting-children",
]);

/**
 * Add `name` under a fixed `jobId` unless one is already waiting or running
 * (`queued: false`). A finished job left behind is removed first, because
 * BullMQ ignores an add whose id still exists; if that removal fails, the job
 * is looked up again: gone, the add goes ahead; now waiting, `queued: false`;
 * still there and finished, a genuine queue failure. Throws
 * BackgroundJobsUnavailableError past QUEUE_CALL_TIMEOUT_MS.
 */
async function addSingletonJob(
  name: string,
  jobId: string,
  data: object,
): Promise<{ jobId: string; queued: boolean }> {
  return withQueueTimeout(async () => {
    const existing = await automationQueue.getJob(jobId);
    if (existing) {
      if (PENDING_JOB_STATES.has(await existing.getState())) return { jobId, queued: false };
      try {
        await existing.remove();
      } catch (err) {
        const again = await automationQueue.getJob(jobId);
        if (again) {
          if (PENDING_JOB_STATES.has(await again.getState())) return { jobId, queued: false };
          throw err;
        }
      }
    }
    await automationQueue.add(name, data, {
      jobId,
      attempts: 1,
      removeOnComplete: true,
      removeOnFail: true,
    });
    return { jobId, queued: true };
  });
}

/** One sync-engine job per extension and org at a time: the job id is fixed per pair. */
export function extensionSyncJobId(key: string, organizationId: number): string {
  return `ext-sync-${key}-${organizationId}`;
}

/** Payload of an `extension_sync_run` job. */
export interface ExtensionSyncJobData {
  key: string;
  orgId: number;
  kind: string;
  triggeredBy: number | null;
  payload: unknown;
}

/** True when a sync-engine job for the extension and org is waiting or running. */
export async function hasPendingExtensionSyncJob(
  key: string,
  organizationId: number,
): Promise<boolean> {
  return withQueueTimeout(async () => {
    const job = await automationQueue.getJob(extensionSyncJobId(key, organizationId));
    return !!job && PENDING_JOB_STATES.has(await job.getState());
  });
}

/**
 * Queue one sync-engine run for the worker, which claims it at pickup, so
 * time spent waiting never counts against its heartbeat. A double click or
 * overlapping ticks cannot queue two (`queued: false`). One attempt: a retry
 * is the next tick or click.
 */
export async function enqueueExtensionSyncRun(
  data: ExtensionSyncJobData,
): Promise<{ jobId: string; queued: boolean }> {
  return addSingletonJob("extension_sync_run", extensionSyncJobId(data.key, data.orgId), data);
}

/** The sync engine's tick: every 5 minutes, queue the due scheduled runs of every provider. */
export async function scheduleExtensionSyncTick() {
  logger.info("Adding extension sync tick job to the queue...");
  // No obliterate here: the scheduler upsert is idempotent by scheduler id.
  // The tick replaces the Jira-only check job. Its queued jobs still run (the
  // worker routes the old names to the engine) for one release.
  try {
    await automationQueue.removeJobScheduler("jira_assets_scheduled_sync_check");
  } catch (error) {
    logger.warn(
      `Could not remove the old Jira Assets check scheduler: ${(error as Error).message}`,
    );
  }
  await automationQueue.upsertJobScheduler(
    "extension_sync_tick",
    { pattern: "*/5 * * * *" },
    {
      name: "extension_sync_tick",
      data: {},
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleAiGatewayRiskDetection() {
  logger.info("Adding AI Gateway risk detection jobs to the queue...");
  // Daily risk detection at 6 AM
  await automationQueue.upsertJobScheduler(
    "ai_gateway_risk_detection",
    { pattern: "0 6 * * *" },
    {
      name: "ai_gateway_risk_detection",
      data: { type: "ai_gateway_risk" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleAiGatewayCacheCleanup() {
  logger.info("Adding AI Gateway cache cleanup jobs to the queue...");
  // Daily cache cleanup at 3 AM — purge expired entries
  await automationQueue.upsertJobScheduler(
    "ai_gateway_cache_cleanup",
    { pattern: "0 3 * * *" },
    {
      name: "ai_gateway_cache_cleanup",
      data: { type: "ai_gateway_cache" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleMcpGatewayCleanup() {
  logger.info("Adding MCP Gateway cleanup jobs to the queue...");
  // Daily at 3 AM — purge expired audit logs and decided approval requests
  await automationQueue.upsertJobScheduler(
    "mcp_audit_cleanup",
    { pattern: "0 3 * * *" },
    {
      name: "mcp_audit_cleanup",
      data: { type: "mcp_gateway" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleAiGatewayLogSeal() {
  logger.info("Adding AI Gateway log seal job to the queue...");
  // Every 10 minutes: seal settled AI Gateway logs (spend, guardrail and
  // Agent Control) into hash-chained batches, so later edits are detectable.
  await automationQueue.upsertJobScheduler(
    "ai_gateway_log_seal",
    { pattern: "*/10 * * * *" },
    {
      name: "ai_gateway_log_seal",
      data: { type: "ai_gateway_log_seal" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

/**
 * Deployment-level SIEM export of the AI Gateway audit logs. Off unless
 * SIEM_EXPORT_ENABLED is true: disabled removes any scheduler left from an
 * earlier run, so nothing is scheduled or written. An invalid config logs the
 * message (it names the variable only) and schedules nothing.
 */
export async function scheduleSiemExport() {
  let enabled: boolean;
  try {
    enabled = readSiemConfig().enabled;
  } catch (err) {
    if (err instanceof SiemConfigError) {
      logger.error(`SIEM export not scheduled: ${err.message}`);
      return;
    }
    throw err;
  }
  if (!enabled) {
    await automationQueue.removeJobScheduler("siem_export");
    return;
  }
  logger.info("Adding SIEM export job to the queue...");
  // Every minute; the run holds a lock, so a slow run is never doubled up.
  await automationQueue.upsertJobScheduler(
    "siem_export",
    { pattern: "* * * * *" },
    {
      name: "siem_export",
      data: { type: "siem_export" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleProactiveRiskAnomalyDetection() {
  logger.info("Adding Proactive Risk Anomaly Detection jobs to the queue...");
  // Detect spikes in high/critical risks every 6 hours
  await automationQueue.upsertJobScheduler(
    "proactive_risk_anomaly_detection",
    { pattern: "0 */6 * * *" },
    {
      name: "proactive_risk_anomaly_detection",
      data: { type: "proactive" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleMrmRevalidationSweep() {
  logger.info("Adding MRM revalidation sweep job to the queue...");
  // Daily at 4 AM — sweep open validations whose next_due has passed and fire the
  // scheduled revalidation trigger for each (dedup-safe; annotates already-open
  // tasks). No obliterate here — the repeatable add is idempotent by repeat key.
  await automationQueue.upsertJobScheduler(
    "mrm_revalidation_sweep",
    { pattern: "0 4 * * *" },
    {
      name: "mrm_revalidation_sweep",
      data: { type: "mrm_revalidation" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleProactiveComplianceScoreCheck() {
  logger.info("Adding Proactive Compliance Score Check jobs to the queue...");
  // Weekly compliance score drop check — Mondays at 1 AM
  await automationQueue.upsertJobScheduler(
    "proactive_compliance_score_check",
    { pattern: "0 1 * * 1" },
    {
      name: "proactive_compliance_score_check",
      data: { type: "proactive" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleProactiveTaskOverdueCheck() {
  logger.info("Adding Proactive Task Overdue Check jobs to the queue...");
  // Overdue task escalation — daily at 9 AM
  await automationQueue.upsertJobScheduler(
    "proactive_task_overdue_check",
    { pattern: "0 9 * * *" },
    {
      name: "proactive_task_overdue_check",
      data: { type: "proactive" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleProactiveWeeklyDigest() {
  logger.info("Adding Proactive Weekly Digest jobs to the queue...");
  // Weekly digest — Mondays at 9 AM
  await automationQueue.upsertJobScheduler(
    "proactive_weekly_digest",
    { pattern: "0 9 * * 1" },
    {
      name: "proactive_weekly_digest",
      data: { type: "proactive" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

/**
 * Phase 6 / issue 3813 — schedule the time-based autopilot workflow triggers.
 *  - policy_renewal: daily, fans out per policy due within 30 days
 *  - framework_gap_remediation: daily, one run per org (workflow self-skips)
 *  - audit_preparation: quarterly, one run per org
 */
export async function scheduleReportSchedulerTick() {
  logger.info("Adding Report Scheduler tick jobs to the queue...");
  // Enterprise reporting: find due scheduled reports and run them every 15 minutes
  await automationQueue.upsertJobScheduler(
    "report_scheduler_tick",
    { pattern: "*/15 * * * *" },
    {
      name: "report_scheduler_tick",
      data: { type: "reporting" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleWorkflowAutopilotJobs() {
  logger.info("Adding Autopilot workflow scheduled jobs to the queue...");

  // Policy renewal scan — daily at 7 AM
  await automationQueue.upsertJobScheduler(
    "workflow_policy_renewal",
    { pattern: "0 7 * * *" },
    {
      name: "workflow_policy_renewal",
      data: { type: "workflow" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );

  // Framework gap remediation scan — daily at 7 AM
  await automationQueue.upsertJobScheduler(
    "workflow_framework_gap",
    { pattern: "0 7 * * *" },
    {
      name: "workflow_framework_gap",
      data: { type: "workflow" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );

  // Audit preparation scan — quarterly at 5 AM on the 1st of Jan/Apr/Jul/Oct
  await automationQueue.upsertJobScheduler(
    "workflow_audit_preparation",
    { pattern: "0 5 1 1,4,7,10 *" },
    {
      name: "workflow_audit_preparation",
      data: { type: "workflow" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleMrmRetentionPrune() {
  logger.info("Adding MRM metric retention prune job to the queue...");
  // Daily at 3 AM (the revalidation sweep runs at 4 AM — kept distinct). Prunes
  // benign aged-out mrm_metrics points per org; warn/breach history is never
  // deleted. No obliterate here — the repeatable add is idempotent by repeat key.
  await automationQueue.upsertJobScheduler(
    "mrm_retention_prune",
    { pattern: "0 3 * * *" },
    {
      name: "mrm_retention_prune",
      data: { type: "mrm_retention" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleDataRetentionPrune() {
  logger.info("Adding audit record retention prune job to the queue...");
  // Daily at 3:30 AM, after the 3 AM MRM metric prune. Deletes audit records
  // past each org's retention period. No obliterate here -- the repeatable add
  // is idempotent by repeat key.
  await automationQueue.upsertJobScheduler(
    "data_retention_prune",
    { pattern: "30 3 * * *" },
    {
      name: "data_retention_prune",
      data: { type: "data_retention" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleMcpOAuthCleanup() {
  logger.info("Adding MCP sign-in cleanup job to the queue...");
  // Daily at 3:45 AM, after the 3:30 AM audit record prune. Deletes expired
  // MCP sign-in codes and tokens, dead connections and unused clients
  // (actions/mcpOAuthCleanup.ts). Idempotent by scheduler id; no obliterate.
  await automationQueue.upsertJobScheduler(
    "mcp_oauth_cleanup",
    { pattern: "45 3 * * *" },
    {
      name: "mcp_oauth_cleanup",
      data: { type: "mcp_oauth" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleVendorAssessmentCleanup() {
  logger.info("Adding vendor assessment cleanup job to the queue...");
  // Daily at 3:50 AM, after the MCP sign-in cleanup. Forgets expired vendor portal codes
  // and the hashes of expired or revoked invitation links, never assessment data
  // (actions/vendorAssessmentCleanup.ts). Idempotent by scheduler id; no obliterate.
  await automationQueue.upsertJobScheduler(
    "vendor_assessment_cleanup",
    { pattern: "50 3 * * *" },
    {
      name: "vendor_assessment_cleanup",
      data: { type: "vendor_assessment" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleVendorAssessmentReminders() {
  logger.info("Adding vendor assessment reminders job to the queue...");
  // Daily at 7:10 AM UTC. Emails vendor contacts 3 days before, on and 7 days after the due
  // date of an open assessment, once each, in organizations with the extension enabled
  // (actions/vendorAssessmentReminders.ts). Idempotent by scheduler id; no obliterate.
  await automationQueue.upsertJobScheduler(
    "vendor_assessment_reminders",
    { pattern: "10 7 * * *" },
    {
      name: "vendor_assessment_reminders",
      data: { type: "vendor_assessment_reminders" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleVendorAssessmentRetention() {
  logger.info("Adding vendor assessment retention job to the queue...");
  // Daily at 4:20 AM, after the Copilot usage retention. Deletes closed vendor assessments
  // older than the period an organization chose; organizations that chose none are not
  // touched (actions/vendorAssessmentRetention.ts). Idempotent by scheduler id; no obliterate.
  await automationQueue.upsertJobScheduler(
    "vendor_assessment_retention",
    { pattern: "20 4 * * *" },
    {
      name: "vendor_assessment_retention",
      data: { type: "vendor_assessment_retention" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleCopilotUsageRetention() {
  logger.info("Adding Copilot usage retention job to the queue...");
  // Daily at 4:15 AM, after the other prunes. Deletes expired Copilot usage results of every
  // organization that has a connection row, also while the extension is off or no longer
  // configured (actions/copilotUsageRetention.ts). Idempotent by scheduler id; no obliterate.
  await automationQueue.upsertJobScheduler(
    "copilot_usage_retention",
    { pattern: "15 4 * * *" },
    {
      name: "copilot_usage_retention",
      data: { type: "copilot_usage_retention" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleFileExpirySweep() {
  logger.info("Adding file expiry sweep job to the queue...");
  // Daily at 4:30 AM (2/3/4 AM slots are taken by other jobs — kept distinct).
  // Notifies uploaders when files.expiry_date is within the 7-day pre-expiry
  // window (T-6..T-0). No state written back — the window itself is the dedup.
  // No obliterate here — the repeatable add is idempotent by repeat key.
  // v2.5.x scheduled this sweep as "evidence_expiry_sweep". The worker has no
  // handler for that name, so on an install upgraded from v2.5.x it would fail
  // every day and keep each failed job (its template has removeOnFail: false).
  try {
    await automationQueue.removeJobScheduler("evidence_expiry_sweep");
  } catch (error) {
    logger.warn(
      `Could not remove the old evidence expiry sweep scheduler: ${(error as Error).message}`,
    );
  }
  await automationQueue.upsertJobScheduler(
    "file_expiry_sweep",
    { pattern: "30 4 * * *" },
    {
      name: "file_expiry_sweep",
      data: { type: "file_expiry" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleIntakeConfirmationSweep() {
  logger.info("Adding intake confirmation sweep job to the queue...");
  // Every 5 minutes: intake submitter confirmations whose job and 2-minute
  // cap were lost go out naming the governance team (or the lane's reviewers
  // if routing finished). The claim on confirmation_sent_at keeps it to one
  // email. No obliterate here -- the scheduler upsert is idempotent by id.
  await automationQueue.upsertJobScheduler(
    "intake_confirmation_sweep",
    { pattern: "*/5 * * * *" },
    {
      name: "intake_confirmation_sweep",
      data: { type: "intake_confirmation" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleLifecycleConfirmationSweep() {
  logger.info("Adding lifecycle confirmation sweep job to the queue...");
  // Daily at 6:30 AM, a free slot. Emails owners of live use cases (and later
  // AI apps) that nobody has confirmed within the org's "still live?" interval.
  // Dedup is confirmation_reminded_at, so a re-run does not email twice.
  // No obliterate here — the scheduler upsert is idempotent by scheduler id.
  await automationQueue.upsertJobScheduler(
    "lifecycle_confirmation_sweep",
    { pattern: "30 6 * * *" },
    {
      name: "lifecycle_confirmation_sweep",
      data: { type: "lifecycle_confirmation" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleTrainingAssignmentReminderSweep() {
  logger.info("Adding training assignment reminder sweep job to the queue...");
  // Daily at 8:30 AM, a free slot. Reminds people of open training assignments
  // due within seven days or overdue. Dedup is the *_reminded_at columns, so a
  // re-run does not notify twice. No obliterate here, the scheduler upsert is
  // idempotent by scheduler id.
  await automationQueue.upsertJobScheduler(
    "training_assignment_reminder_sweep",
    { pattern: "30 8 * * *" },
    {
      name: "training_assignment_reminder_sweep",
      data: { type: "training_assignment_reminder" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function schedulePolicyReviewReminderSweep() {
  logger.info("Adding policy review reminder sweep job to the queue...");
  // Daily at 8 AM, the slot of the retired policy due soon job. Reminds owners
  // and reviewers of policies whose review is within seven days or overdue.
  // Dedup is the *_reminded_at columns, so a re-run does not notify twice. No
  // obliterate here, the scheduler upsert is idempotent by scheduler id.
  await automationQueue.upsertJobScheduler(
    "policy_review_reminder_sweep",
    { pattern: "0 8 * * *" },
    {
      name: "policy_review_reminder_sweep",
      data: { type: "policy_review_reminder" },
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleEvidenceFreshnessSweep() {
  logger.info("Adding evidence freshness sweep job to the queue...");
  // Daily at 5 AM -- 3 AM is the MRM retention prune and 4 AM the revalidation
  // sweep, so this slot is free. No obliterate here -- the scheduler upsert is
  // idempotent by scheduler id.
  await automationQueue.upsertJobScheduler(
    "evidence_freshness_sweep",
    { pattern: "0 5 * * *" },
    {
      name: "evidence_freshness_sweep",
      data: {},
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleDeadlineEscalationSweep() {
  logger.info("Adding deadline escalation sweep job to the queue...");
  // Daily at 7 AM, after the 6 AM AI detection scan check and before the 8 AM
  // report notification; the workflow autopilot scans share the slot. No
  // obliterate here -- the scheduler upsert is idempotent by scheduler id.
  await automationQueue.upsertJobScheduler(
    "deadline_escalation_sweep",
    { pattern: "0 7 * * *" },
    {
      name: "deadline_escalation_sweep",
      data: {},
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleStaleInheritanceNotifySweep() {
  logger.info("Adding stale-inheritance notification sweep job to the queue...");
  // Daily at 5:30 AM -- between the 5 AM evidence sweep and the 6 AM AI
  // detection check. No obliterate: the scheduler upsert is idempotent by
  // scheduler id.
  await automationQueue.upsertJobScheduler(
    "stale_inheritance_notify_sweep",
    { pattern: "30 5 * * *" },
    {
      name: "stale_inheritance_notify_sweep",
      data: {},
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleApprovalOverdueSweep() {
  logger.info("Adding approval overdue sweep job to the queue...");
  // Hourly at minute 17 -- off the congested slots (top of hour: PMM check;
  // */5: AI detection scan; */15: report tick). Hourly matches the
  // wall-clock-hour granularity of approval step SLAs. No obliterate here --
  // the scheduler upsert is idempotent by scheduler id.
  await automationQueue.upsertJobScheduler(
    "approval_overdue_sweep",
    { pattern: "17 * * * *" },
    {
      name: "approval_overdue_sweep",
      data: {},
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

export async function scheduleAiTrustIndexSync() {
  logger.info("Adding AI Trust Index weekly sync job to the queue...");
  // Monday 06:00 UTC. jobId keyed weekly is set at runtime is not needed here;
  // the handler self-guards via last_run_week. Repeatable add is idempotent by repeat key.
  await automationQueue.upsertJobScheduler(
    "ai_trust_index_sync",
    { pattern: "0 6 * * 1", tz: "UTC" },
    {
      name: "ai_trust_index_sync",
      data: {},
      opts: {
        removeOnComplete: true,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    },
  );
}

/**
 * The job id of one run of a use case's framework evidence suggestions. It
 * carries the run row's token, so every started run gets its own job: BullMQ
 * ignores add() for an id it still holds (a completed, failed or stalled
 * job), which with a fixed id left a new run "running" with no job. One run
 * at a time is enforced by the run row (startRunQuery), not by the id.
 * BullMQ refuses a custom id containing ":" (unless it has exactly three
 * parts), hence "-".
 */
export const frameworkEvidenceJobId = (data: {
  organizationId: number;
  projectId: number;
  frameworkId: number;
  runToken: string;
}) =>
  `framework-evidence-${data.organizationId}-${data.projectId}-${data.frameworkId}-${data.runToken}`;

/**
 * Queue one run (services/frameworkEvidenceSuggestions/runner.ts). The job
 * is removed when it settles. No retry: the runner records a failure on its
 * run row and the user can start another run from the banner. A job whose
 * run was replaced (its token is no longer the row's) stops at its next file.
 */
export async function enqueueFrameworkEvidenceSuggestions(data: {
  organizationId: number;
  projectId: number;
  frameworkId: number;
  userId: number;
  role: string;
  mode: "match" | "analyze_and_match";
  /** The run row's token: only the job holding it can finish the run. */
  runToken: string;
}) {
  return automationQueue.add("framework_evidence_suggestions", data, {
    jobId: frameworkEvidenceJobId(data),
    removeOnComplete: true,
    removeOnFail: true,
  });
}
