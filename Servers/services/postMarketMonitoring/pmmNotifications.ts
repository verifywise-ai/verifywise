/**
 * Post-Market Monitoring event emails
 *
 * The scheduler sends the time-based emails (initial, reminder, escalation).
 * This module sends the two that follow a user action:
 * - flagged concern: to the configuration's escalation contact, when a
 *   response is newly flagged (saved draft, submit or the flag endpoint)
 * - completed: to the cycle's assigned stakeholder, when the cycle is submitted
 *
 * Both are queued on the automation queue as `send_pmm_notification`, the same
 * job the scheduler uses, and rendered by the worker from the existing MJML
 * templates. Every lookup is scoped to the organization. A failure to queue is
 * logged and never fails the request that triggered it: the answers and the
 * submission are already saved.
 */

import {
  getPMMEscalationContactQuery,
  getPMMQuestionsByIdsQuery,
} from "../../utils/postMarketMonitoring.utils";
import { getOrganizationByIdQuery } from "../../utils/organization.utils";
import { getUserByIdQuery } from "../../utils/user.utils";
import {
  IPMMCompletedData,
  IPMMCycleWithDetails,
  IPMMFlaggedConcernData,
  IPMMResponseSave,
} from "../../domain.layer/interfaces/i.postMarketMonitoring";
import { enqueueAutomationAction } from "../automations/automationProducer";
import { buildFlaggedQuestionsHtml, formatResponseValue } from "./pmmNotificationContent";
import { frontendBaseUrl } from "../../utils/frontendUrl.utils";
import logger from "../../utils/logger/fileLogger";

const formatDate = (date: Date): string =>
  date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

async function userDisplayName(userId: number, organizationId: number): Promise<string> {
  try {
    const user = await getUserByIdQuery(userId, null, organizationId);
    const name = `${user?.name ?? ""} ${user?.surname ?? ""}`.trim();
    return name || "A team member";
  } catch {
    return "A team member";
  }
}

async function organizationName(organizationId: number): Promise<string> {
  const organization = await getOrganizationByIdQuery(organizationId);
  return organization?.name || "Organization";
}

/** What happened to a flagged-concern email, for callers that report it. */
export type FlaggedEmailOutcome = "queued" | "no_contact" | "nothing_new" | "failed";

/**
 * Queue the flagged-concern email for responses that were newly flagged.
 * Skipped (and logged) when the configuration has no escalation contact.
 */
export async function notifyFlaggedConcerns(params: {
  cycle: IPMMCycleWithDetails;
  flagged: IPMMResponseSave[];
  flaggedByUserId: number;
  organizationId: number;
}): Promise<FlaggedEmailOutcome> {
  const { cycle, flagged, flaggedByUserId, organizationId } = params;
  if (flagged.length === 0) return "nothing_new";

  try {
    const contact = await getPMMEscalationContactQuery(cycle.config_id, organizationId);
    if (!contact?.email) {
      logger.warn(
        `No escalation contact for PMM config ${cycle.config_id}, skipping flagged-concern email for cycle ${cycle.id}`,
      );
      return "no_contact";
    }

    const questions = await getPMMQuestionsByIdsQuery(
      flagged.map((r) => r.question_id),
      organizationId,
    );
    const flaggedByQuestion = new Map(flagged.map((r) => [r.question_id, r]));
    const items = questions.map((q) => ({
      question_text: q.question_text,
      response: formatResponseValue(flaggedByQuestion.get(q.id!)?.response_value),
      reason: flaggedByQuestion.get(q.id!)?.flag_reason,
    }));
    if (items.length === 0) return "nothing_new";

    // While the cycle is open the form shows the answers; once it is
    // submitted they are in the report, so link to the report archive.
    const monitoringLink =
      cycle.status === "completed"
        ? `${frontendBaseUrl()}/monitoring/reports?projectId=${cycle.project_id}`
        : `${frontendBaseUrl()}/monitoring/cycle/${cycle.id}`;

    const data: IPMMFlaggedConcernData = {
      recipient_name: `${contact.name ?? ""} ${contact.surname ?? ""}`.trim() || "there",
      escalation_contact_email: contact.email,
      stakeholder_name: await userDisplayName(flaggedByUserId, organizationId),
      use_case_title: cycle.project_title || "Unknown use case",
      cycle_number: cycle.cycle_number,
      flagged_at: formatDate(new Date()),
      flagged_questions_html: buildFlaggedQuestionsHtml(items),
      monitoring_link: monitoringLink,
      organization_name: await organizationName(organizationId),
    };

    await enqueueAutomationAction("send_pmm_notification", {
      type: "flagged",
      data,
      organizationId,
    });
    logger.info(
      `Queued PMM flagged-concern email for cycle ${cycle.id} (${items.length} question(s))`,
    );
    return "queued";
  } catch (error) {
    logger.error(`Failed to queue PMM flagged-concern email for cycle ${cycle.id}:`, error);
    return "failed";
  }
}

/**
 * Queue the completion email to the cycle's assigned stakeholder.
 * Skipped (and logged) when the cycle has no stakeholder with an email.
 */
export async function notifyCycleCompleted(params: {
  cycle: IPMMCycleWithDetails;
  completedByName: string;
  flaggedCount: number;
  organizationId: number;
}): Promise<void> {
  const { cycle, completedByName, flaggedCount, organizationId } = params;

  try {
    if (!cycle.stakeholder_email) {
      logger.warn(`No stakeholder email for PMM cycle ${cycle.id}, skipping completion email`);
      return;
    }

    const data: IPMMCompletedData = {
      stakeholder_name: cycle.stakeholder_name || "Team member",
      stakeholder_email: cycle.stakeholder_email,
      use_case_title: cycle.project_title || "Unknown use case",
      cycle_number: cycle.cycle_number,
      completed_by_name: completedByName,
      completed_at: formatDate(new Date()),
      flagged_count: flaggedCount,
      report_link: `${frontendBaseUrl()}/monitoring/reports?projectId=${cycle.project_id}`,
      organization_name: await organizationName(organizationId),
    };

    await enqueueAutomationAction("send_pmm_notification", {
      type: "completed",
      data,
      organizationId,
    });
    logger.info(`Queued PMM completion email for cycle ${cycle.id}`);
  } catch (error) {
    logger.error(`Failed to queue PMM completion email for cycle ${cycle.id}:`, error);
  }
}
