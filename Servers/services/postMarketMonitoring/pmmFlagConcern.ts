/**
 * Flag one question of a monitoring cycle for concern.
 *
 * The single flag path for `POST /pmm/cycles/:cycleId/flag` and the advisor's
 * `agent_flag_pmm_concern` tool: it saves the flagged response, moves a
 * pending cycle to in progress and emails the escalation contact when the
 * question was not flagged before (once per flag per cycle). Everything is
 * scoped to the organization; a question that is not one of the cycle's is
 * refused by savePMMResponsesQuery with a NotFoundException.
 */

import {
  getCycleByIdQuery,
  getPMMResponsesQuery,
  markCycleInProgressQuery,
  savePMMResponsesQuery,
} from "../../utils/postMarketMonitoring.utils";
import { notifyFlaggedConcerns } from "./pmmNotifications";
import { findNewlyFlagged } from "./pmmNotificationContent";

export type FlagConcernResult =
  | { status: "flagged"; newlyFlagged: boolean }
  | { status: "cycle_not_found" }
  | { status: "cycle_completed" };

export async function flagPMMConcern(params: {
  cycleId: number;
  questionId: number;
  /** The answer to save with the flag. Omitted: the saved answer is kept. */
  responseValue?: unknown;
  /** Free text from the person flagging, shown in the email. */
  concernText?: string;
  userId: number;
  organizationId: number;
}): Promise<FlagConcernResult> {
  const { cycleId, questionId, responseValue, concernText, userId, organizationId } = params;

  const cycle = await getCycleByIdQuery(cycleId, organizationId);
  if (!cycle) return { status: "cycle_not_found" };
  if (cycle.status === "completed") return { status: "cycle_completed" };

  const previousResponses = await getPMMResponsesQuery(cycleId, organizationId);
  const savedAnswer = previousResponses.find((r) => r.question_id === questionId)?.response_value;
  const flaggedResponse = {
    question_id: questionId,
    response_value: responseValue !== undefined ? responseValue : (savedAnswer ?? null),
    is_flagged: true,
  };

  await savePMMResponsesQuery(cycleId, [flaggedResponse], organizationId);
  await markCycleInProgressQuery(cycleId, organizationId);

  const newlyFlagged = findNewlyFlagged(previousResponses, [flaggedResponse]);
  await notifyFlaggedConcerns({
    cycle,
    flagged: newlyFlagged,
    flaggedByUserId: userId,
    organizationId,
    ...(concernText ? { concernText } : {}),
  });

  return { status: "flagged", newlyFlagged: newlyFlagged.length > 0 };
}
