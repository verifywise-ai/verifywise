/**
 * @fileoverview Automation Producer Tests
 *
 * Tests for enqueueAutomationAction and schedule* functions.
 *
 * @module tests/automationProducer
 */

jest.mock("bullmq", () => {
  const mockAdd = jest.fn().mockResolvedValue({ id: "job-1" });
  const mockObliterate = jest.fn().mockResolvedValue(undefined);
  const mockUpsertJobScheduler = jest.fn().mockResolvedValue({ id: "job-1" });
  const mockGetJob = jest.fn().mockResolvedValue(undefined);
  const mockRemoveJobScheduler = jest.fn().mockResolvedValue(true);
  return {
    Queue: jest.fn().mockImplementation(() => ({
      add: mockAdd,
      obliterate: mockObliterate,
      upsertJobScheduler: mockUpsertJobScheduler,
      getJob: mockGetJob,
      removeJobScheduler: mockRemoveJobScheduler,
    })),
  };
});

jest.mock("../../../database/redis", () => ({
  REDIS_URL: "redis://localhost:6379",
}));

jest.mock("../../../utils/logger/fileLogger", () => ({
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  __esModule: true,
}));

import { Queue } from "bullmq";
import {
  enqueueAutomationAction,
  enqueueExtensionSyncRun,
  hasPendingExtensionSyncJob,
  extensionSyncJobId,
  scheduleExtensionSyncTick,
  automationQueue,
  scheduleVendorReviewDateNotification,
  schedulePolicyReviewReminderSweep,
  removeRetiredPolicyDueSoonScheduler,
  scheduleReportNotification,
  schedulePMMHourlyCheck,
  scheduleShadowAiJobs,
  scheduleAgentDiscoverySync,
  scheduleAiDetectionScanCheck,
  scheduleAiGatewayRiskDetection,
  scheduleAiGatewayCacheCleanup,
  scheduleMcpGatewayCleanup,
  scheduleAiGatewayLogSeal,
  scheduleFileExpirySweep,
  scheduleIntakeConfirmationSweep,
  scheduleDataRetentionPrune,
  scheduleMcpOAuthCleanup,
  scheduleVendorAssessmentCleanup,
  scheduleVendorAssessmentReminders,
  scheduleVendorAssessmentRetention,
  scheduleCopilotUsageRetention,
  BackgroundJobsUnavailableError,
  QUEUE_CALL_TIMEOUT_MS,
} from "../automationProducer";

const mockAdd = automationQueue.add as jest.MockedFunction<typeof automationQueue.add>;
const mockObliterate = automationQueue.obliterate as jest.MockedFunction<
  typeof automationQueue.obliterate
>;
const mockUpsertJobScheduler = automationQueue.upsertJobScheduler as jest.MockedFunction<
  typeof automationQueue.upsertJobScheduler
>;
// The queue is built when the module loads, before beforeEach clears the mocks.
const automationQueueOptions = (Queue as unknown as jest.Mock).mock.calls[0];

describe("automationProducer", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const expectSchedulerCall = (name: string, data: object, pattern: string, tz?: string) => {
    expect(mockUpsertJobScheduler).toHaveBeenCalledWith(
      name,
      tz ? { pattern, tz } : { pattern },
      expect.objectContaining({
        name,
        data,
        opts: expect.objectContaining({
          removeOnComplete: true,
          removeOnFail: { age: 604_800, count: 5000 }, // a week, at most 5000
        }),
      }),
    );
  };

  describe("automationQueue", () => {
    it("keeps finished jobs that set no retention of their own for a day, failed ones for a week", () => {
      expect(automationQueueOptions).toEqual([
        "automation-actions",
        {
          connection: { url: "redis://localhost:6379" },
          defaultJobOptions: {
            removeOnComplete: { age: 86_400, count: 1000 },
            removeOnFail: { age: 604_800, count: 5000 },
          },
        },
      ]);
    });
  });

  describe("enqueueAutomationAction", () => {
    it("should add a job to the queue", async () => {
      const result = await enqueueAutomationAction("test_action", { key: "value" });

      expect(mockAdd).toHaveBeenCalledWith("test_action", { key: "value" }, {});
      expect(result).toEqual({ id: "job-1" });
    });

    it("should pass options to the queue", async () => {
      await enqueueAutomationAction("test_action", { key: "value" }, { delay: 5000 });

      expect(mockAdd).toHaveBeenCalledWith("test_action", { key: "value" }, { delay: 5000 });
    });
  });

  describe("scheduleVendorReviewDateNotification", () => {
    it("should add a repeating job at midnight without obliterating", async () => {
      await scheduleVendorReviewDateNotification();

      expect(mockObliterate).not.toHaveBeenCalled();
      expectSchedulerCall("send_vendor_notification", { type: "review_date" }, "0 0 * * *", "UTC");
    });
  });

  describe("schedulePolicyReviewReminderSweep", () => {
    it("adds a daily 8 AM sweep without obliterating the queue", async () => {
      await schedulePolicyReviewReminderSweep();

      expect(mockObliterate).not.toHaveBeenCalled();
      expectSchedulerCall(
        "policy_review_reminder_sweep",
        { type: "policy_review_reminder" },
        "0 8 * * *",
      );
    });
  });

  describe("removeRetiredPolicyDueSoonScheduler", () => {
    it("removes the retired policy due soon scheduler from Redis", async () => {
      await removeRetiredPolicyDueSoonScheduler();

      expect(automationQueue.removeJobScheduler).toHaveBeenCalledWith(
        "send_policy_due_soon_notification",
      );
      expect(mockUpsertJobScheduler).not.toHaveBeenCalled();
    });
  });

  describe("scheduleReportNotification", () => {
    it("should add a repeating job at midnight without obliterating", async () => {
      await scheduleReportNotification();

      expect(mockObliterate).not.toHaveBeenCalled();
      expectSchedulerCall("send_report_notification", { type: "report_notification" }, "0 0 * * *");
    });
  });

  describe("schedulePMMHourlyCheck", () => {
    it("should add a repeating job every hour", async () => {
      await schedulePMMHourlyCheck();

      expectSchedulerCall("pmm_hourly_check", { type: "pmm" }, "0 * * * *");
    });
  });

  describe("scheduleShadowAiJobs", () => {
    it("should schedule 5 shadow AI jobs", async () => {
      await scheduleShadowAiJobs();

      expect(mockUpsertJobScheduler).toHaveBeenCalledTimes(5);
      expect(mockUpsertJobScheduler).toHaveBeenCalledWith(
        "shadow_ai_daily_rollup",
        expect.any(Object),
        expect.any(Object),
      );
      expect(mockUpsertJobScheduler).toHaveBeenCalledWith(
        "shadow_ai_monthly_rollup",
        expect.any(Object),
        expect.any(Object),
      );
      expect(mockUpsertJobScheduler).toHaveBeenCalledWith(
        "shadow_ai_risk_scoring",
        expect.any(Object),
        expect.any(Object),
      );
      expect(mockUpsertJobScheduler).toHaveBeenCalledWith(
        "shadow_ai_purge_events",
        expect.any(Object),
        expect.any(Object),
      );
      expect(mockUpsertJobScheduler).toHaveBeenCalledWith(
        "ai_gateway_budget_reset",
        expect.any(Object),
        expect.any(Object),
      );
    });
  });

  describe("scheduleAgentDiscoverySync", () => {
    it("should add a repeating job every 6 hours", async () => {
      await scheduleAgentDiscoverySync();

      expectSchedulerCall("agent_discovery_sync", { type: "agent_discovery" }, "0 */6 * * *");
    });
  });

  describe("scheduleAiDetectionScanCheck", () => {
    it("should add a repeating job every 5 minutes", async () => {
      await scheduleAiDetectionScanCheck();

      expectSchedulerCall(
        "ai_detection_scheduled_scan_check",
        { type: "ai_detection" },
        "*/5 * * * *",
      );
    });
  });

  describe("scheduleAiGatewayRiskDetection", () => {
    it("should add a repeating job at 6 AM daily", async () => {
      await scheduleAiGatewayRiskDetection();

      expectSchedulerCall("ai_gateway_risk_detection", { type: "ai_gateway_risk" }, "0 6 * * *");
    });
  });

  describe("scheduleAiGatewayCacheCleanup", () => {
    it("should add a repeating job at 3 AM daily", async () => {
      await scheduleAiGatewayCacheCleanup();

      expectSchedulerCall("ai_gateway_cache_cleanup", { type: "ai_gateway_cache" }, "0 3 * * *");
    });
  });

  describe("scheduleMcpGatewayCleanup", () => {
    it("should add a repeating job at 3 AM daily", async () => {
      await scheduleMcpGatewayCleanup();

      expectSchedulerCall("mcp_audit_cleanup", { type: "mcp_gateway" }, "0 3 * * *");
    });
  });

  describe("scheduleAiGatewayLogSeal", () => {
    it("should add a repeating job every 10 minutes", async () => {
      await scheduleAiGatewayLogSeal();

      expectSchedulerCall("ai_gateway_log_seal", { type: "ai_gateway_log_seal" }, "*/10 * * * *");
    });
  });

  describe("scheduleDataRetentionPrune", () => {
    it("should add a repeating job at 3:30 AM daily without obliterating", async () => {
      await scheduleDataRetentionPrune();

      expect(mockObliterate).not.toHaveBeenCalled();
      expectSchedulerCall("data_retention_prune", { type: "data_retention" }, "30 3 * * *");
    });
  });

  describe("scheduleMcpOAuthCleanup", () => {
    it("should add a repeating job at 3:45 AM daily without obliterating", async () => {
      await scheduleMcpOAuthCleanup();

      expect(mockObliterate).not.toHaveBeenCalled();
      expectSchedulerCall("mcp_oauth_cleanup", { type: "mcp_oauth" }, "45 3 * * *");
    });
  });

  describe("scheduleVendorAssessmentCleanup", () => {
    it("should add a repeating job at 3:50 AM daily without obliterating", async () => {
      await scheduleVendorAssessmentCleanup();

      expect(mockObliterate).not.toHaveBeenCalled();
      expectSchedulerCall("vendor_assessment_cleanup", { type: "vendor_assessment" }, "50 3 * * *");
    });
  });

  describe("scheduleVendorAssessmentReminders", () => {
    it("should add a repeating job at 7:10 AM daily without obliterating", async () => {
      await scheduleVendorAssessmentReminders();

      expect(mockObliterate).not.toHaveBeenCalled();
      expectSchedulerCall(
        "vendor_assessment_reminders",
        { type: "vendor_assessment_reminders" },
        "10 7 * * *",
      );
    });
  });

  describe("scheduleVendorAssessmentRetention", () => {
    it("should add a repeating job at 4:20 AM daily without obliterating", async () => {
      await scheduleVendorAssessmentRetention();

      expect(mockObliterate).not.toHaveBeenCalled();
      expectSchedulerCall(
        "vendor_assessment_retention",
        { type: "vendor_assessment_retention" },
        "20 4 * * *",
      );
    });
  });

  describe("scheduleCopilotUsageRetention", () => {
    it("should add a repeating job at 4:15 AM daily without obliterating", async () => {
      await scheduleCopilotUsageRetention();

      expect(mockObliterate).not.toHaveBeenCalled();
      expectSchedulerCall(
        "copilot_usage_retention",
        { type: "copilot_usage_retention" },
        "15 4 * * *",
      );
    });
  });

  describe("scheduleFileExpirySweep", () => {
    it("should add a repeating job at 4:30 AM daily without obliterating", async () => {
      await scheduleFileExpirySweep();

      expect(mockObliterate).not.toHaveBeenCalled();
      expectSchedulerCall("file_expiry_sweep", { type: "file_expiry" }, "30 4 * * *");
    });
  });

  describe("scheduleIntakeConfirmationSweep", () => {
    it("should add a repeating job every 5 minutes without obliterating", async () => {
      await scheduleIntakeConfirmationSweep();

      expect(mockObliterate).not.toHaveBeenCalled();
      expectSchedulerCall(
        "intake_confirmation_sweep",
        { type: "intake_confirmation" },
        "*/5 * * * *",
      );
    });
  });

  describe("enqueueExtensionSyncRun (one job per extension and org)", () => {
    const mockGetJob = automationQueue.getJob as unknown as jest.Mock;
    const payload = {
      key: "jira-assets",
      orgId: 5,
      kind: "scheduled",
      triggeredBy: null,
      payload: null,
    };

    beforeEach(() => {
      mockGetJob.mockReset();
      mockGetJob.mockResolvedValue(undefined);
    });

    it("queues one attempt under a fixed per-org job id, removed when done", async () => {
      await expect(enqueueExtensionSyncRun(payload)).resolves.toEqual({
        jobId: "ext-sync-jira-assets-5",
        queued: true,
      });

      expect(mockAdd).toHaveBeenCalledWith("extension_sync_run", payload, {
        jobId: "ext-sync-jira-assets-5",
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: true,
      });
    });

    it("does not queue a second job while one is waiting or running", async () => {
      mockGetJob.mockResolvedValue({ getState: jest.fn().mockResolvedValue("waiting") });

      await expect(enqueueExtensionSyncRun(payload)).resolves.toEqual({
        jobId: "ext-sync-jira-assets-5",
        queued: false,
      });
      expect(mockAdd).not.toHaveBeenCalled();
    });

    it("clears a finished job left behind before queueing", async () => {
      const remove = jest.fn().mockResolvedValue(undefined);
      mockGetJob.mockResolvedValue({ getState: jest.fn().mockResolvedValue("failed"), remove });

      await enqueueExtensionSyncRun(payload);

      expect(remove).toHaveBeenCalled();
      expect(mockAdd).toHaveBeenCalled();
    });

    it("queues anyway when the finished job vanished while being removed (race)", async () => {
      const remove = jest.fn().mockRejectedValue(new Error("Missing key for job"));
      mockGetJob
        .mockResolvedValueOnce({ getState: jest.fn().mockResolvedValue("completed"), remove })
        .mockResolvedValueOnce(undefined); // already cleaned up by someone else

      await expect(enqueueExtensionSyncRun(payload)).resolves.toEqual({
        jobId: "ext-sync-jira-assets-5",
        queued: true,
      });
      expect(mockAdd).toHaveBeenCalled();
    });

    it("reports 'already waiting' when another caller re-queued it during the race", async () => {
      const remove = jest.fn().mockRejectedValue(new Error("Job is locked"));
      mockGetJob
        .mockResolvedValueOnce({ getState: jest.fn().mockResolvedValue("failed"), remove })
        .mockResolvedValueOnce({ getState: jest.fn().mockResolvedValue("waiting") });

      await expect(enqueueExtensionSyncRun(payload)).resolves.toEqual({
        jobId: "ext-sync-jira-assets-5",
        queued: false,
      });
      expect(mockAdd).not.toHaveBeenCalled();
    });

    it("fails as unavailable only when the finished job genuinely cannot be removed", async () => {
      const remove = jest.fn().mockRejectedValue(new Error("ECONNRESET"));
      const finished = { getState: jest.fn().mockResolvedValue("failed"), remove };
      mockGetJob.mockResolvedValueOnce(finished).mockResolvedValueOnce(finished);

      await expect(enqueueExtensionSyncRun(payload)).rejects.toBeInstanceOf(
        BackgroundJobsUnavailableError,
      );
      expect(mockAdd).not.toHaveBeenCalled();
    });

    it("reports pending jobs", async () => {
      mockGetJob.mockResolvedValue({ getState: jest.fn().mockResolvedValue("active") });
      await expect(hasPendingExtensionSyncJob("jira-assets", 5)).resolves.toBe(true);

      mockGetJob.mockResolvedValue(undefined);
      await expect(hasPendingExtensionSyncJob("jira-assets", 5)).resolves.toBe(false);
    });

    it("gives up after QUEUE_CALL_TIMEOUT_MS with BackgroundJobsUnavailableError", async () => {
      jest.useFakeTimers();
      try {
        mockGetJob.mockReturnValue(new Promise(() => undefined)); // Redis never answers
        const pending = enqueueExtensionSyncRun(payload);
        const assertion = expect(pending).rejects.toBeInstanceOf(BackgroundJobsUnavailableError);
        jest.advanceTimersByTime(QUEUE_CALL_TIMEOUT_MS);
        await assertion;
      } finally {
        jest.useRealTimers();
      }
    });

    it("turns a queue error into BackgroundJobsUnavailableError", async () => {
      mockGetJob.mockRejectedValue(new Error("ECONNREFUSED"));

      await expect(enqueueExtensionSyncRun(payload)).rejects.toBeInstanceOf(
        BackgroundJobsUnavailableError,
      );
    });
  });

  describe("extension sync engine jobs", () => {
    const mockGetJob = automationQueue.getJob as unknown as jest.Mock;
    const payload = {
      key: "jira-assets",
      orgId: 5,
      kind: "manual",
      triggeredBy: 8,
      payload: null,
    };

    beforeEach(() => {
      mockGetJob.mockReset();
      mockGetJob.mockResolvedValue(undefined);
    });

    it("fixes the job id per extension and org", () => {
      expect(extensionSyncJobId("jira-assets", 5)).toBe("ext-sync-jira-assets-5");
    });

    it("reports a pending job for the extension and org", async () => {
      mockGetJob.mockResolvedValue({ getState: jest.fn().mockResolvedValue("active") });
      await expect(hasPendingExtensionSyncJob("jira-assets", 5)).resolves.toBe(true);
      expect(mockGetJob).toHaveBeenCalledWith("ext-sync-jira-assets-5");
    });

    it("schedules the tick every 5 minutes without obliterating", async () => {
      await scheduleExtensionSyncTick();
      expect(mockObliterate).not.toHaveBeenCalled();
      expectSchedulerCall("extension_sync_tick", {}, "*/5 * * * *");
    });

    it("retires the old Jira check scheduler before scheduling the tick", async () => {
      const remove = automationQueue.removeJobScheduler as unknown as jest.Mock;
      await scheduleExtensionSyncTick();
      expect(remove).toHaveBeenCalledWith("jira_assets_scheduled_sync_check");
    });

    it("still schedules the tick when retiring the old scheduler fails", async () => {
      const remove = automationQueue.removeJobScheduler as unknown as jest.Mock;
      remove.mockRejectedValueOnce(new Error("redis hiccup"));
      await scheduleExtensionSyncTick();
      expectSchedulerCall("extension_sync_tick", {}, "*/5 * * * *");
    });
  });
});
