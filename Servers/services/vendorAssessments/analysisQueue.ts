/**
 * Queueing for the AI analysis of a submitted vendor questionnaire. Kept apart from the job
 * itself, so the portal's submit can queue it without loading the analysis code.
 */
import { automationQueue } from "../automations/automationProducer";

export const VENDOR_ASSESSMENT_ANALYSIS_JOB = "vendor_assessment_analysis";

export interface VendorAssessmentAnalysisJobData {
  organizationId: number;
  assessmentId: number;
  round: number;
}

/** Queues the analysis of one round. A round that is already queued is not queued twice. */
export async function enqueueAssessmentAnalysis(
  data: VendorAssessmentAnalysisJobData,
): Promise<void> {
  await automationQueue.add(VENDOR_ASSESSMENT_ANALYSIS_JOB, data, {
    // BullMQ rejects a custom id with ":" unless it has exactly 3 ":"-parts.
    jobId: `vendor-assessment:${data.organizationId}:${data.assessmentId}-${data.round}`,
    removeOnComplete: true,
    removeOnFail: true,
  });
}
