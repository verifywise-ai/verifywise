/**
 * Flag one question of a monitoring cycle for concern.
 *
 * The single flag path for `POST /pmm/cycles/:cycleId/flag` and the advisor's
 * `agent_flag_pmm_concern` tool. In one transaction, with the cycle row
 * locked so concurrent saves of the cycle cannot interleave, it saves the
 * flagged response (with its reason) and moves a pending cycle to in
 * progress. After the commit it emails the escalation contact when the
 * question was not flagged before (once per flag per cycle). Everything is
 * scoped to the organization; a question that is not one of the cycle's is
 * refused by savePMMResponsesQuery with a NotFoundException.
 */

import { sequelize } from "../../database/db";
import {
  getCycleByIdQuery,
  getPMMResponsesQuery,
  lockCycleForUpdateQuery,
  markCycleInProgressQuery,
  MAX_FLAG_REASON_LENGTH,
  savePMMResponsesQuery,
} from "../../utils/postMarketMonitoring.utils";
import { IPMMResponseSave } from "../../domain.layer/interfaces/i.postMarketMonitoring";
import { FlaggedEmailOutcome, notifyFlaggedConcerns } from "./pmmNotifications";
import { findNewlyFlagged } from "./pmmNotificationContent";

export type FlagConcernResult =
  | { status: "flagged"; newlyFlagged: boolean; email: FlaggedEmailOutcome }
  | { status: "cycle_not_found" }
  | { status: "cycle_completed" }
  | { status: "reason_too_long" };

export async function flagPMMConcern(params: {
  cycleId: number;
  questionId: number;
  /** The answer to save with the flag. Omitted: the saved answer is kept. */
  responseValue?: unknown;
  /** Why the question is flagged. Saved with the flag; shown in the email and report. */
  concernText?: string;
  userId: number;
  organizationId: number;
}): Promise<FlagConcernResult> {
  const { cycleId, questionId, responseValue, userId, organizationId } = params;
  const reason = params.concernText?.trim() || undefined;
  if (reason && reason.length > MAX_FLAG_REASON_LENGTH) return { status: "reason_too_long" };

  const transaction = await sequelize.transaction();
  let newlyFlagged: IPMMResponseSave[];
  try {
    const locked = await lockCycleForUpdateQuery(cycleId, organizationId, transaction);
    if (!locked) {
      await transaction.rollback();
      return { status: "cycle_not_found" };
    }
    if (locked.status === "completed") {
      await transaction.rollback();
      return { status: "cycle_completed" };
    }

    const previousResponses = await getPMMResponsesQuery(cycleId, organizationId, transaction);
    const savedAnswer = previousResponses.find((r) => r.question_id === questionId)?.response_value;
    const flaggedResponse: IPMMResponseSave = {
      question_id: questionId,
      response_value: responseValue !== undefined ? responseValue : (savedAnswer ?? null),
      is_flagged: true,
      ...(reason ? { flag_reason: reason } : {}),
    };

    await savePMMResponsesQuery(cycleId, [flaggedResponse], organizationId, transaction);
    await markCycleInProgressQuery(cycleId, organizationId, transaction);
    newlyFlagged = findNewlyFlagged(previousResponses, [flaggedResponse]);
    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    throw error;
  }

  // After the commit: the flag stands even if the email cannot be queued.
  const cycle = await getCycleByIdQuery(cycleId, organizationId);
  const email: FlaggedEmailOutcome = cycle
    ? await notifyFlaggedConcerns({
        cycle,
        flagged: newlyFlagged,
        flaggedByUserId: userId,
        organizationId,
      })
    : "failed";

  return { status: "flagged", newlyFlagged: newlyFlagged.length > 0, email };
}
