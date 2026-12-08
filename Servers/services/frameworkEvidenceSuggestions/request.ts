/**
 * Starting a framework evidence suggestions run and queueing its job.
 *
 * Every write to the runs table goes through an organization-scoped
 * transaction (app.current_org), as the table's row-level security policy
 * requires once it is enforced; a background job has no request scope.
 */

import { enqueueFrameworkEvidenceSuggestions } from "../automations/automationProducer";
import logger from "../../utils/logger/fileLogger";
import { withOrganizationScope } from "../../utils/slackWebhook.utils";
import { getUseCaseOrgSettings } from "../../utils/useCaseOrgSettings.utils";
import {
  finishRunQuery,
  getRequirementSource,
  recordFollowUpRunQuery,
  startRunQuery,
} from "../../utils/frameworkEvidenceSuggestions.utils";
import type { FrameworkEvidenceRequest } from "./runner";

/**
 * Mark the run as running, with a new token, and return the token. Null when
 * the framework gets no suggestions, or when a run of this use case and
 * framework is already active: that run carries on, and an "Analyze and
 * match" asked for during a match run is recorded so that run's job starts
 * it when it finishes.
 */
export async function startFrameworkEvidenceRun(
  data: FrameworkEvidenceRequest,
): Promise<string | null> {
  if (!getRequirementSource(data.frameworkId)) return null;
  const scope = {
    organizationId: data.organizationId,
    projectId: data.projectId,
    frameworkId: data.frameworkId,
  };
  return withOrganizationScope(data.organizationId, async (transaction) => {
    const token = await startRunQuery(
      { ...scope, mode: data.mode, requestedByUserId: data.userId },
      transaction,
    );
    if (!token && data.mode === "analyze_and_match") {
      await recordFollowUpRunQuery({ ...scope, userId: data.userId, role: data.role }, transaction);
    }
    return token;
  });
}

/**
 * Queue the job of a started run. Throws when the queue refuses it, after
 * recording the run as failed (only while the run is still this token's).
 */
export async function queueFrameworkEvidenceRun(
  data: FrameworkEvidenceRequest,
  runToken: string,
): Promise<void> {
  try {
    await enqueueFrameworkEvidenceSuggestions({ ...data, runToken });
  } catch (error) {
    await withOrganizationScope(data.organizationId, (transaction) =>
      finishRunQuery(
        {
          organizationId: data.organizationId,
          projectId: data.projectId,
          frameworkId: data.frameworkId,
          runToken,
          status: "failed",
        },
        transaction,
      ),
    );
    throw error;
  }
}

/**
 * Start a run and queue its job. False when the framework gets no
 * suggestions (nothing is queued); true otherwise, including when a run was
 * already active (nothing new is queued). Throws when the queue refuses the
 * job, after recording the run as failed.
 */
export async function requestFrameworkEvidenceSuggestions(
  data: FrameworkEvidenceRequest,
): Promise<boolean> {
  if (!getRequirementSource(data.frameworkId)) return false;
  const runToken = await startFrameworkEvidenceRun(data);
  if (runToken) await queueFrameworkEvidenceRun(data, runToken);
  return true;
}

/**
 * After a framework is added to a use case: start a match run only when the
 * organization turned on suggest_evidence_on_add (off by default, since a
 * run spends its LLM key). The run row is marked running before this
 * returns; the job is queued without waiting. Never throws: a failure is
 * logged and must not fail the add.
 */
export async function startEvidenceSuggestionsOnAdd(data: FrameworkEvidenceRequest): Promise<void> {
  const logError = (error: unknown) =>
    logger.error(
      `Could not start evidence suggestions for framework ${data.frameworkId} on project ${data.projectId}`,
      error,
    );
  try {
    if (!getRequirementSource(data.frameworkId)) return;
    const settings = await getUseCaseOrgSettings(data.organizationId);
    if (!settings.suggest_evidence_on_add) return;
    const runToken = await startFrameworkEvidenceRun(data);
    if (runToken) queueFrameworkEvidenceRun(data, runToken).catch(logError);
  } catch (error) {
    logError(error);
  }
}
