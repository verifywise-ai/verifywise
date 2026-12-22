/**
 * A reviewer's side of a vendor assessment: the decision on a submitted round, the history
 * of rounds, and starting a reassessment.
 *
 * - A decision is one of approve, reject or clarify, and only a submitted assessment takes
 *   one. The status change is a conditional update, so of two reviewers deciding at once
 *   one decides and the other is answered 409.
 * - Approve and reject write the outcome onto the vendor (review status, and on approval
 *   the reviewer and the next review date) in the same transaction, with change history.
 * - Clarify opens the next round, filled with the answers of the round it sends back, and
 *   stores what the reviewer asked on that round. No submitted round is ever changed.
 * - The contact is told by email after the decision is stored. A decision stands when that
 *   email cannot be sent; the caller learns it from `contact_notified`.
 */
import { sequelize } from "../../database/db";
import {
  ConflictException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";
import {
  IVendorAssessmentWithNames,
  IVendorClarifications,
  IVendorQuestionnaireSchema,
} from "../../domain.layer/interfaces/i.vendorAssessment";
import {
  recordMultipleFieldChanges,
  trackEntityChanges,
} from "../../utils/changeHistory.base.utils";
import { logStructuredError } from "../../utils/logger/fileLogger";
import {
  aiAppBelongsToVendorQuery,
  getOrganizationNameQuery,
  listResponsesQuery,
  listSubmittedFilesQuery,
} from "../../utils/vendorAssessments/assessment.utils";
import {
  ChainEntry,
  decideAssessmentQuery,
  getSubmittedAnswersQuery,
  insertClarificationRoundQuery,
  insertReassessmentQuery,
  listEarlierAssessmentsQuery,
  lockVendorReviewQuery,
  requestClarificationQuery,
  setVendorReviewQuery,
} from "../../utils/vendorAssessments/review.utils";
import { getTemplateByIdQuery } from "../../utils/vendorAssessments/template.utils";
import { AssessmentResponse, requireAssessment, toAssessmentResponse } from "./assessment.service";
import { sendClarificationEmail, sendDecisionEmail } from "./email.service";
import { createInvitation, portalLink } from "./invitation.service";
import { canonicalJson } from "./response.service";

const FILE_NAME = "vendorAssessments/review.service.ts";
export const MAX_REVIEW_NOTE = 5000;
export const MAX_CLARIFICATION_MESSAGE = 2000;
/** How far an assessment's chain of earlier assessments is followed. */
const MAX_CHAIN = 50;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export type DecisionOutcome = "approve" | "reject" | "clarify";

export type Decision =
  | { outcome: "approve"; note: string | null; sharedNote: string | null; reviewDate: string }
  | { outcome: "reject"; note: string; sharedNote: string | null }
  | { outcome: "clarify"; message: string; questions: IVendorClarifications["questions"] };

const notDecidable = () =>
  new ConflictException(
    "Only a submitted assessment can be decided. Reload it and try again.",
    "vendor_assessment",
    "status",
  );

/** Trimmed text of at most `max` characters, or null when nothing was written. */
function optionalText(value: unknown, max: number, message: string, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > max) {
    throw new ValidationException(message, field);
  }
  return value.trim() === "" ? null : value.trim();
}

const toDateString = (date: Date): string => date.toISOString().slice(0, 10);

/** The same calendar day `months` later; the last day of the month when that day is missing. */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(date, lastDay));
  return toDateString(target);
}

/** A real calendar date after today, or the default of 12 months from today. */
function parseReviewDate(value: unknown, now: Date): string {
  const today = toDateString(now);
  if (value === undefined || value === null || value === "") return addMonths(today, 12);
  const match = typeof value === "string" ? DATE_PATTERN.exec(value) : null;
  if (match) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() === month - 1 && date.getUTCDate() === day && match[0] > today) {
      return match[0];
    }
  }
  throw new ValidationException("The next review date must be a date after today", "reviewDate");
}

function parseClarificationQuestions(value: unknown): IVendorClarifications["questions"] {
  if (value === undefined || value === null) return [];
  const invalid = () =>
    new ValidationException("The questions to clarify are not valid", "clarifications");
  if (!Array.isArray(value)) throw invalid();
  const seen = new Set<string>();
  return value.map((entry) => {
    const { questionId, message } = (entry ?? {}) as { questionId?: unknown; message?: unknown };
    if (
      typeof questionId !== "string" ||
      typeof message !== "string" ||
      message.trim() === "" ||
      message.length > MAX_CLARIFICATION_MESSAGE ||
      seen.has(questionId)
    ) {
      throw invalid();
    }
    seen.add(questionId);
    return { questionId, message: message.trim() };
  });
}

/** Reads the body of a decision. Which questions exist is checked against the assessment later. */
export function parseDecision(body: Record<string, unknown>, now: Date = new Date()): Decision {
  const noteProblem = "The note is too long";
  switch (body.outcome) {
    case "approve":
      return {
        outcome: "approve",
        note: optionalText(body.note, MAX_REVIEW_NOTE, noteProblem, "note"),
        sharedNote: optionalText(body.sharedNote, MAX_REVIEW_NOTE, noteProblem, "sharedNote"),
        reviewDate: parseReviewDate(body.reviewDate, now),
      };
    case "reject": {
      const note = optionalText(body.note, MAX_REVIEW_NOTE, noteProblem, "note");
      if (!note) throw new ValidationException("Say why the assessment is rejected", "note");
      return {
        outcome: "reject",
        note,
        sharedNote: optionalText(body.sharedNote, MAX_REVIEW_NOTE, noteProblem, "sharedNote"),
      };
    }
    case "clarify": {
      const clarifications = (body.clarifications ?? {}) as Record<string, unknown>;
      const message = optionalText(
        clarifications.message,
        MAX_CLARIFICATION_MESSAGE,
        "The message is too long",
        "clarifications",
      );
      if (!message) {
        throw new ValidationException("Write a message for the vendor", "clarifications");
      }
      return {
        outcome: "clarify",
        message,
        questions: parseClarificationQuestions(clarifications.questions),
      };
    }
    default:
      throw new ValidationException("Choose approve, reject or clarify", "outcome");
  }
}

export interface DecisionResult extends AssessmentResponse {
  /** False when the decision is stored but its email to the contact could not be sent. */
  contact_notified: boolean;
}

/** Runs an email after a stored decision. A failure is logged and reported, never thrown. */
async function notifyContact(send: () => Promise<void>): Promise<boolean> {
  try {
    await send();
    return true;
  } catch (error) {
    logStructuredError(
      "a vendor assessment decision was stored but its email was not sent",
      error,
      "notifyContact",
      FILE_NAME,
    );
    return false;
  }
}

async function approveOrReject(
  current: IVendorAssessmentWithNames,
  userId: number,
  decision: Extract<Decision, { outcome: "approve" | "reject" }>,
): Promise<void> {
  const organizationId = current.organization_id;
  const decided = await sequelize.transaction(async (transaction) => {
    const row = await decideAssessmentQuery(
      organizationId,
      current.id,
      {
        status: decision.outcome === "approve" ? "approved" : "rejected",
        userId,
        note: decision.note,
        sharedNote: decision.sharedNote,
      },
      transaction,
    );
    if (!row) return false;

    const before = await lockVendorReviewQuery(organizationId, current.vendor_id, transaction);
    if (!before) return true;
    const after =
      decision.outcome === "approve"
        ? {
            review_status: "Reviewed",
            reviewer: userId,
            review_date: new Date(`${decision.reviewDate}T00:00:00.000Z`),
          }
        : { review_status: "Requires follow-up" };
    await setVendorReviewQuery(
      organizationId,
      current.vendor_id,
      decision.outcome === "approve"
        ? { reviewStatus: "Reviewed", reviewer: userId, reviewDate: decision.reviewDate }
        : { reviewStatus: "Requires follow-up" },
      transaction,
    );
    const changes = await trackEntityChanges("vendor", before, after, {
      organizationId,
      transaction,
    });
    if (changes.length > 0) {
      await recordMultipleFieldChanges(
        "vendor",
        current.vendor_id,
        userId,
        organizationId,
        changes,
        transaction,
      );
    }
    return true;
  });
  if (!decided) throw notDecidable();
}

/** The reviewer's questions must be about questions of this assessment. */
function requireKnownQuestions(
  snapshot: IVendorQuestionnaireSchema | null,
  questions: IVendorClarifications["questions"],
): void {
  const known = new Set((snapshot?.fields ?? []).map((field) => field.id));
  if (questions.some((question) => !known.has(question.questionId))) {
    throw new ValidationException("The questions to clarify are not valid", "clarifications");
  }
}

/**
 * Decides a submitted assessment. Throws a conflict when it is not (or no longer) waiting
 * for a decision.
 */
export async function decideAssessment(
  organizationId: number,
  userId: number,
  id: number,
  decision: Decision,
  now: Date = new Date(),
): Promise<DecisionResult> {
  const current = await requireAssessment(organizationId, id);
  if (current.status !== "submitted") throw notDecidable();
  const organizationName =
    (await getOrganizationNameQuery(organizationId)) ?? "A VerifyWise customer";
  const contact = {
    organizationId,
    to: current.contact_email ?? "",
    contactName: current.contact_name ?? "",
    organizationName,
    vendorName: current.vendor_name,
    templateName: current.template_name,
  };
  let contactNotified: boolean;

  if (decision.outcome === "clarify") {
    requireKnownQuestions(current.questions_snapshot, decision.questions);
    const invitation = createInvitation(now);
    const clarifications: IVendorClarifications = {
      message: decision.message,
      questions: decision.questions,
      requested_by: userId,
      requested_at: now.toISOString(),
    };
    const opened = await sequelize.transaction(async (transaction) => {
      const moved = await requestClarificationQuery(
        organizationId,
        id,
        { tokenHash: invitation.tokenHash, tokenExpiresAt: invitation.expiresAt },
        transaction,
      );
      if (!moved) return false;
      const answers = await getSubmittedAnswersQuery(
        organizationId,
        id,
        moved.current_round - 1,
        transaction,
      );
      await insertClarificationRoundQuery(
        organizationId,
        id,
        moved.current_round,
        answers ?? {},
        clarifications,
        transaction,
      );
      return true;
    });
    if (!opened) throw notDecidable();
    contactNotified = await notifyContact(() =>
      sendClarificationEmail({
        ...contact,
        message: decision.message,
        questionCount: decision.questions.length,
        expiresAt: invitation.expiresAt,
        portalUrl: portalLink(invitation.token),
      }),
    );
  } else {
    await approveOrReject(current, userId, decision);
    contactNotified = await notifyContact(() =>
      sendDecisionEmail({
        ...contact,
        outcome: decision.outcome === "approve" ? "approved" : "rejected",
        sharedNote: decision.sharedNote,
      }),
    );
  }

  return {
    ...toAssessmentResponse(await requireAssessment(organizationId, id)),
    contact_notified: contactNotified,
  };
}

export interface HistoryRound {
  round: number;
  status: "draft" | "submitted";
  submitted_at: Date | null;
  answers_hash: string | null;
  clarifications: IVendorClarifications | null;
  /**
   * The questions whose answer or note differs from the round before, or that got a new
   * file in this round. Empty for the first round and for a round still being drafted.
   */
  changed_question_ids: string[];
}

export interface AssessmentHistory {
  rounds: HistoryRound[];
  /** The assessments this one follows, nearest first. */
  earlier_assessments: ChainEntry[];
}

/** The rounds of an assessment with what changed in each, and the assessments before it. */
export async function getAssessmentHistory(
  organizationId: number,
  id: number,
): Promise<AssessmentHistory> {
  await requireAssessment(organizationId, id);
  const [responses, files, earlier] = await Promise.all([
    listResponsesQuery(organizationId, id),
    listSubmittedFilesQuery(organizationId, id),
    listEarlierAssessmentsQuery(organizationId, id, MAX_CHAIN),
  ]);
  const rounds = responses.map((response, index): HistoryRound => {
    const before = index > 0 ? responses[index - 1] : null;
    const changed = new Set<string>();
    if (before && response.status === "submitted") {
      for (const questionId of new Set([
        ...Object.keys(before.answers),
        ...Object.keys(response.answers),
      ])) {
        if (
          canonicalJson(before.answers[questionId] ?? null) !==
          canonicalJson(response.answers[questionId] ?? null)
        ) {
          changed.add(questionId);
        }
      }
      for (const file of files) {
        if (file.round === response.round) changed.add(file.question_id);
      }
    }
    return {
      round: response.round,
      status: response.status,
      submitted_at: response.submitted_at,
      answers_hash: response.answers_hash,
      clarifications: response.clarifications,
      changed_question_ids: [...changed],
    };
  });
  return { rounds, earlier_assessments: earlier };
}

/**
 * Starts a reassessment: a draft for the same vendor and contact, linked to the decided
 * assessment it follows. Its first round is filled from the earlier answers when it is sent.
 * The questionnaire and the AI app are kept when they still exist; an editor can change
 * every field of the draft before sending.
 */
export async function reassess(
  organizationId: number,
  userId: number,
  id: number,
): Promise<AssessmentResponse> {
  const previous = await requireAssessment(organizationId, id);
  if (previous.status !== "approved" && previous.status !== "rejected") {
    throw new ConflictException(
      "Only an approved or rejected assessment can be reassessed",
      "vendor_assessment",
      "status",
    );
  }
  const template =
    previous.template_id === null
      ? null
      : await getTemplateByIdQuery(organizationId, previous.template_id);
  const keepsApp =
    previous.ai_app_id !== null &&
    (await aiAppBelongsToVendorQuery(organizationId, previous.ai_app_id, previous.vendor_id));
  const created = await insertReassessmentQuery(organizationId, {
    previousId: previous.id,
    vendorId: previous.vendor_id,
    aiAppId: keepsApp ? previous.ai_app_id : null,
    templateId: template && !template.archived_at ? template.id : null,
    templateName: template && !template.archived_at ? template.name : previous.template_name,
    contactName: previous.contact_name,
    contactEmail: previous.contact_email,
    contactRef: previous.contact_ref,
    createdBy: userId,
  });
  return toAssessmentResponse(await requireAssessment(organizationId, created.id));
}
