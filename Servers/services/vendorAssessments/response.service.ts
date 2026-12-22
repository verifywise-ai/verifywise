/**
 * The vendor's side of an assessment: what the portal shows, saving the round being
 * drafted, and submitting it.
 *
 * Answers are checked against the questions copied onto the assessment when it was sent,
 * never against the template, and only known keys are kept. What the portal receives is
 * built here field by field: it never gets the stored record, so nothing meant for staff
 * (framework clauses, the prepared risk of an answer option, internal notes, suggested
 * risks) can reach a vendor by being added to a table later.
 */
import { createHash } from "node:crypto";
import {
  ConflictException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";
import {
  IVendorAnswer,
  IVendorClarifications,
  IVendorQuestion,
  IVendorQuestionnaireSchema,
  VENDOR_WRITABLE_STATUSES,
} from "../../domain.layer/interfaces/i.vendorAssessment";
import { inOrganizationScope } from "../../utils/rlsScope.utils";
import {
  getPortalAssessmentQuery,
  getRoundQuery,
  listPortalFilesQuery,
  PortalFile,
  saveDraftAnswersQuery,
  SubmitProblem,
  submitRoundQuery,
} from "../../utils/vendorAssessments/portal.utils";
import { PortalSession } from "./portalAccess.service";
import { recordVendorEvent } from "./portalAudit.service";
import { notifyStaffOfSubmission } from "./submissionNotice.service";
import { enqueueAssessmentAnalysis } from "./analysisQueue";
import { isLlmAnalysisOn, ruleSuggestions, withoutStored } from "./suggestions.service";
import {
  insertQuestionnaireFindingsQuery,
  listAssessmentSuggestionKeysQuery,
  setAnalysisQuery,
} from "../../utils/vendorAssessments/suggestions.utils";
import { logStructuredError } from "../../utils/logger/fileLogger";

export const MAX_TEXT_LENGTH = 1000;
export const MAX_TEXTAREA_LENGTH = 10000;
export const MAX_NOTE_LENGTH = 2000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** An answer that does not fit its question. The portal shows it next to the question. */
export class AnswersInvalidError extends ValidationException {
  constructor(public readonly problems: SubmitProblem[]) {
    super("Some answers are not valid", "answers", undefined, {
      i18nKey: "Some answers are not valid",
    });
    Object.setPrototypeOf(this, AnswersInvalidError.prototype);
  }
}

/** The round cannot be submitted yet: required answers or evidence are missing. */
export class SubmissionIncompleteError extends ValidationException {
  constructor(public readonly problems: SubmitProblem[]) {
    super("The questionnaire is not complete", "answers", undefined, {
      i18nKey: "The questionnaire is not complete",
    });
    Object.setPrototypeOf(this, SubmissionIncompleteError.prototype);
  }
}

const notOpen = () =>
  new ConflictException(
    "This questionnaire can no longer be changed",
    "vendor_assessment",
    "status",
    {
      i18nKey: "This questionnaire can no longer be changed",
    },
  );

const isValidDate = (value: string): boolean => {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/** The stored value of one answer; undefined when empty; null when it does not fit. */
function readValue(question: IVendorQuestion, raw: unknown): IVendorAnswer["value"] | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const options = new Set((question.options ?? []).map((option) => option.value));
  switch (question.type) {
    case "text":
    case "textarea": {
      if (typeof raw !== "string") return null;
      const limit = question.type === "text" ? MAX_TEXT_LENGTH : MAX_TEXTAREA_LENGTH;
      if (raw.length > limit) return null;
      return raw.trim() === "" ? undefined : raw;
    }
    case "select":
      return typeof raw === "string" && options.has(raw) ? raw : null;
    case "multiselect": {
      if (!Array.isArray(raw)) return null;
      if (raw.some((value) => typeof value !== "string" || !options.has(value))) return null;
      const unique = [...new Set(raw as string[])];
      return unique.length === 0 ? undefined : unique;
    }
    case "checkbox":
      return typeof raw === "boolean" ? raw : null;
    case "date":
      return typeof raw === "string" && isValidDate(raw) ? raw : null;
    case "number":
      return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    default:
      return null;
  }
}

/**
 * Turns what the portal sent into what is stored: one entry per known question that has a
 * value or a note. Throws AnswersInvalidError naming every answer that does not fit.
 */
export function checkAnswers(
  questions: IVendorQuestionnaireSchema,
  input: unknown,
): Record<string, IVendorAnswer> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new AnswersInvalidError([]);
  }
  const sent = input as Record<string, unknown>;
  const answers: Record<string, IVendorAnswer> = {};
  const problems: SubmitProblem[] = [];
  for (const question of questions.fields) {
    const entry = sent[question.id];
    if (entry === undefined || entry === null) continue;
    if (typeof entry !== "object" || Array.isArray(entry)) {
      problems.push({ questionId: question.id, problem: "answer_invalid" });
      continue;
    }
    const { value: rawValue, note: rawNote } = entry as { value?: unknown; note?: unknown };
    const value = readValue(question, rawValue);
    const noteFits =
      rawNote === undefined ||
      rawNote === null ||
      (typeof rawNote === "string" && rawNote.length <= MAX_NOTE_LENGTH);
    if (value === null || !noteFits) {
      problems.push({ questionId: question.id, problem: "answer_invalid" });
      continue;
    }
    const answer: IVendorAnswer = {};
    if (value !== undefined) answer.value = value;
    if (typeof rawNote === "string" && rawNote.trim() !== "") answer.note = rawNote;
    if (Object.keys(answer).length > 0) answers[question.id] = answer;
  }
  if (problems.length > 0) throw new AnswersInvalidError(problems);
  return answers;
}

/**
 * The earlier answers that still fit these questions, for a reassessment: a question that
 * is gone, or whose type or options changed so the old answer no longer fits, starts empty.
 */
export function carryOverAnswers(
  questions: IVendorQuestionnaireSchema,
  earlier: Record<string, IVendorAnswer>,
): Record<string, IVendorAnswer> {
  const kept: Record<string, IVendorAnswer> = {};
  for (const question of questions.fields) {
    if (earlier[question.id] === undefined) continue;
    try {
      Object.assign(
        kept,
        checkAnswers({ ...questions, fields: [question] }, { [question.id]: earlier[question.id] }),
      );
    } catch (error) {
      if (!(error instanceof AnswersInvalidError)) throw error;
    }
  }
  return kept;
}

/** A required checkbox must be ticked, as in the intake forms; anything else needs a value. */
const isAnswered = (question: IVendorQuestion, answer: IVendorAnswer | undefined): boolean => {
  const value = answer?.value;
  if (value === undefined || value === null) return false;
  if (question.type === "checkbox") return value === true;
  return true;
};

/** Whether this answer makes an evidence file mandatory for its question. */
export function evidenceIsRequired(
  question: IVendorQuestion,
  answer: IVendorAnswer | undefined,
): boolean {
  if (question.evidence !== "required") return false;
  if (!question.evidenceRequiredFor) return true;
  const value = answer?.value;
  const chosen = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  return chosen.some((option) => question.evidenceRequiredFor!.includes(option));
}

/** What still stands between the round and a submit, in the order of the questionnaire. */
export function findSubmitProblems(
  questions: IVendorQuestionnaireSchema,
  answers: Record<string, IVendorAnswer>,
  files: Pick<PortalFile, "question_id">[],
): SubmitProblem[] {
  const withFile = new Set(files.map((file) => file.question_id));
  const problems: SubmitProblem[] = [];
  for (const question of [...questions.fields].sort((a, b) => a.order - b.order)) {
    const answer = answers[question.id];
    if (question.validation?.required && !isAnswered(question, answer)) {
      problems.push({ questionId: question.id, problem: "answer_required" });
    }
    if (evidenceIsRequired(question, answer) && !withFile.has(question.id)) {
      problems.push({ questionId: question.id, problem: "evidence_required" });
    }
  }
  return problems;
}

/** JSON with object keys sorted at every level, so equal answers give equal text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * SHA-256 of a round's answers in canonical JSON. Stored on submit and written to the audit
 * ledger, so the answers shown later can be proved to be the ones submitted.
 */
export const hashAnswers = (answers: Record<string, IVendorAnswer>): string =>
  createHash("sha256").update(canonicalJson(answers)).digest("hex");

/** The questions as a vendor gets them: no clauses, no prepared risks. */
export function toVendorQuestions(questions: IVendorQuestionnaireSchema) {
  return {
    sections: questions.sections.map(({ id, title }) => ({ id, title })),
    fields: questions.fields.map((question) => ({
      id: question.id,
      type: question.type,
      label: question.label,
      order: question.order,
      sectionId: question.sectionId,
      helpText: question.helpText,
      placeholder: question.placeholder,
      required: question.validation?.required === true,
      options: question.options?.map(({ value, label }) => ({ value, label })),
      evidence: question.evidence,
      evidenceRequiredFor: question.evidenceRequiredFor,
      evidenceHint: question.evidenceHint,
    })),
  };
}

/** The statuses a vendor sees. Draft and cancelled never reach the portal. */
const VENDOR_STATUS: Record<string, "open" | "submitted" | "approved" | "rejected"> = {
  sent: "open",
  in_progress: "open",
  clarification_requested: "open",
  submitted: "submitted",
  approved: "approved",
  rejected: "rejected",
};

/** What the reviewer asked, as the vendor gets it: who asked stays with staff. */
export const toVendorClarifications = (clarifications: IVendorClarifications | null) =>
  clarifications && {
    message: clarifications.message,
    questions: clarifications.questions.map(({ questionId, message }) => ({ questionId, message })),
    requested_at: clarifications.requested_at,
  };

export const toVendorFile = (file: PortalFile) => ({
  id: file.id,
  question_id: file.question_id,
  round: file.round,
  filename: file.filename,
  type: file.type,
  size: file.size,
  created_at: file.created_at,
});

/** Everything the portal shows for the session's assessment. Null when it is gone. */
export async function getPortalAssessment(session: PortalSession) {
  const { organizationId, assessmentId } = session;
  return inOrganizationScope(organizationId, async () => {
    const assessment = await getPortalAssessmentQuery(organizationId, assessmentId);
    const status = assessment && VENDOR_STATUS[assessment.status];
    if (!assessment || !status || !assessment.questions_snapshot) return null;
    const [round, files, aiProcessing] = await Promise.all([
      getRoundQuery(organizationId, assessmentId, assessment.current_round),
      listPortalFilesQuery(organizationId, assessmentId),
      isLlmAnalysisOn(organizationId),
    ]);
    const decided = status === "approved" || status === "rejected";
    return {
      status,
      writable: VENDOR_WRITABLE_STATUSES.includes(assessment.status),
      organization_name: assessment.organization_name,
      vendor_name: assessment.vendor_name,
      questionnaire_name: assessment.template_name,
      contact_name: assessment.contact_name,
      due_date: assessment.due_date,
      round: assessment.current_round,
      questions: toVendorQuestions(assessment.questions_snapshot),
      answers: round?.answers ?? {},
      clarifications: toVendorClarifications(round?.clarifications ?? null),
      files: files.map(toVendorFile),
      saved_at: round?.status === "draft" ? round.updated_at : null,
      submitted_at: assessment.submitted_at,
      decided_at: decided ? assessment.decided_at : null,
      shared_note: decided ? assessment.shared_note : null,
      // Whether the organization has an AI system read submitted answers. The portal says so.
      ai_processing: aiProcessing,
    };
  });
}

/**
 * Autosave: replaces the answers of the round being drafted. Throws AnswersInvalidError for
 * an answer that does not fit, and a conflict when the assessment is no longer open.
 */
export async function saveAnswers(
  session: PortalSession,
  input: unknown,
): Promise<{ saved_at: Date }> {
  const { organizationId, assessmentId } = session;
  let invalid: AnswersInvalidError | null = null;
  const saved = await inOrganizationScope(organizationId, async () => {
    try {
      return await saveDraftAnswersQuery(organizationId, assessmentId, (questions) =>
        checkAnswers(questions, input),
      );
    } catch (error) {
      // The save's own transaction rolled back; the scope must not, so the refusal leaves
      // it as a value.
      if (!(error instanceof AnswersInvalidError)) throw error;
      invalid = error;
      return null;
    }
  });
  if (invalid) throw invalid;
  if (!saved) throw notOpen();
  return saved;
}

/**
 * Submits the round. Throws SubmissionIncompleteError listing what is missing, and a
 * conflict when the assessment is no longer open (cancelled, or submitted from another tab).
 */
export async function submitRound(session: PortalSession) {
  const { organizationId, assessmentId, contactRef } = session;
  const { submitted: result, analyse } = await inOrganizationScope(organizationId, async () => {
    // Read before the lock is taken: the switch decides whether the answers go to a model.
    const analyse = await isLlmAnalysisOn(organizationId);
    const submitted = await submitRoundQuery(
      organizationId,
      assessmentId,
      contactRef,
      (questions, answers, files) => {
        const problems = findSubmitProblems(questions, answers, files);
        return problems.length > 0 ? { problems } : { answersHash: hashAnswers(answers) };
      },
      async (frozen, transaction) => {
        // The risks the answer options carry, stored with the submit: no model, no key.
        const findings = withoutStored(
          ruleSuggestions(frozen.questions, frozen.answers),
          await listAssessmentSuggestionKeysQuery(organizationId, assessmentId, transaction),
        );
        await insertQuestionnaireFindingsQuery(
          {
            organizationId,
            vendorId: frozen.vendorId,
            assessmentId,
            round: frozen.round,
            findings,
          },
          transaction,
        );
        await setAnalysisQuery(
          organizationId,
          assessmentId,
          analyse
            ? { status: "pending", round: frozen.round, stageStartedAt: new Date().toISOString() }
            : { status: "off" },
          { transaction },
        );
      },
    );
    return { submitted, analyse };
  });
  if (result.status === "not_open") throw notOpen();
  if (result.status === "incomplete") throw new SubmissionIncompleteError(result.problems);

  if (analyse) {
    // The round is submitted whatever happens here; the page offers a retry.
    try {
      await enqueueAssessmentAnalysis({ organizationId, assessmentId, round: result.round });
    } catch (error) {
      logStructuredError(
        "vendor assessment analysis could not be queued",
        error,
        "submitRound",
        "vendorAssessments/response.service.ts",
      );
    }
  }

  await recordVendorEvent(
    organizationId,
    assessmentId,
    `round ${result.round} was submitted (answers SHA-256 ${result.answersHash})`,
  );
  await notifyStaffOfSubmission(organizationId, assessmentId, result.round);
  return {
    round: result.round,
    submitted_at: result.submittedAt,
    answers_hash: result.answersHash,
  };
}
