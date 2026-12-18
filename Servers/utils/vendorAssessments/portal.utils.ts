/**
 * Data access of the vendor portal: the invitation, the sign-in code, the round the contact
 * is answering and its evidence files.
 *
 * `findInvitationByTokenHashQuery` is the one statement that does not name an organization:
 * a link holds no organization, so the token hash is what finds it. Everything else takes
 * the organization and the assessment from the invitation or from the portal session, never
 * from a request.
 *
 * Writes are conditional on the invitation still working and, for answers and files, on the
 * assessment being open, so a request that lost a race with a revoke, a cancel or a submit
 * changes nothing.
 */
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import {
  IVendorAnswer,
  IVendorClarifications,
  IVendorQuestionnaireSchema,
  VENDOR_WRITABLE_STATUSES,
  VendorAssessmentStatus,
} from "../../domain.layer/interfaces/i.vendorAssessment";

/** The invitation columns of an assessment. Never part of an answer to a client. */
export interface PortalInvitation {
  id: number;
  organization_id: number;
  status: VendorAssessmentStatus;
  contact_email: string | null;
  contact_ref: string;
  token_hash: string | null;
  token_expires_at: Date | null;
  token_revoked_at: Date | null;
}

const INVITATION_COLUMNS = `id, organization_id, status, contact_email, contact_ref, token_hash,
  token_expires_at, token_revoked_at`;

/** The invitation still opens the portal: not revoked, not expired, of this link. */
const LIVE_INVITATION = `token_hash = :tokenHash AND token_revoked_at IS NULL
  AND token_expires_at > now()`;

export const findInvitationByTokenHashQuery = async (
  tokenHash: string,
): Promise<PortalInvitation | null> => {
  // org-scope: the invitation link holds no organization; its token hash (unique) finds the
  // assessment, and the organization of every later statement is read from this row
  const rows = await sequelize.query<PortalInvitation>(
    `SELECT ${INVITATION_COLUMNS} FROM vendor_assessments WHERE token_hash = :tokenHash`,
    { replacements: { tokenHash }, type: QueryTypes.SELECT },
  );
  return rows[0] ?? null;
};

export const getInvitationQuery = async (
  organizationId: number,
  assessmentId: number,
): Promise<PortalInvitation | null> => {
  const rows = await sequelize.query<PortalInvitation>(
    `SELECT ${INVITATION_COLUMNS} FROM vendor_assessments
      WHERE organization_id = :organizationId AND id = :assessmentId`,
    { replacements: { organizationId, assessmentId }, type: QueryTypes.SELECT },
  );
  return rows[0] ?? null;
};

/**
 * Records that the link was opened. Answers whether this was the first time for this link,
 * which is when the audit ledger gets its entry.
 */
export const markInvitationOpenedQuery = async (
  organizationId: number,
  assessmentId: number,
  tokenHash: string,
): Promise<boolean> => {
  const rows = await sequelize.query<{ id: number }>(
    `UPDATE vendor_assessments SET last_opened_at = now()
      WHERE organization_id = :organizationId AND id = :assessmentId AND ${LIVE_INVITATION}
        AND last_opened_at IS NULL
      RETURNING id`,
    { replacements: { organizationId, assessmentId, tokenHash }, type: QueryTypes.SELECT },
  );
  return rows.length > 0;
};

/**
 * Stores a new sign-in code and counts it against the invitation's hour. False when the
 * invitation no longer works or its hour is used up; nothing is stored then.
 */
export const storeCodeQuery = async (
  organizationId: number,
  assessmentId: number,
  input: { tokenHash: string; codeHash: string; expiresAt: Date; maxPerHour: number },
): Promise<boolean> => {
  const rows = await sequelize.query<{ id: number }>(
    `UPDATE vendor_assessments
        SET code_hash = :codeHash, code_expires_at = :expiresAt, code_attempts = 0,
            codes_sent_count = CASE
              WHEN codes_sent_window_start IS NULL
                OR codes_sent_window_start <= now() - INTERVAL '1 hour' THEN 1
              ELSE codes_sent_count + 1 END,
            codes_sent_window_start = CASE
              WHEN codes_sent_window_start IS NULL
                OR codes_sent_window_start <= now() - INTERVAL '1 hour' THEN now()
              ELSE codes_sent_window_start END
      WHERE organization_id = :organizationId AND id = :assessmentId AND ${LIVE_INVITATION}
        AND (codes_sent_window_start IS NULL
             OR codes_sent_window_start <= now() - INTERVAL '1 hour'
             OR codes_sent_count < :maxPerHour)
      RETURNING id`,
    { replacements: { organizationId, assessmentId, ...input }, type: QueryTypes.SELECT },
  );
  return rows.length > 0;
};

export type CodeCheck =
  /** The code was right; it is used up. */
  | { status: "ok" }
  /** A wrong code; `remaining` tries are left. */
  | { status: "wrong"; remaining: number }
  /** The last allowed wrong code: the code is void. */
  | { status: "locked" }
  /** There is no code to check: none was sent, it expired, or it was voided or used. */
  | { status: "no_code" };

/**
 * Checks a sign-in code under a row lock, so two requests cannot both spend the same try.
 * `matches` compares the stored hash with the hash of what was typed. A right code is
 * cleared (it works once); a wrong one is counted, and the `maxAttempts`-th voids the code.
 */
export const checkCodeQuery = async (
  organizationId: number,
  assessmentId: number,
  tokenHash: string,
  maxAttempts: number,
  matches: (storedHash: string) => boolean,
): Promise<CodeCheck> =>
  sequelize.transaction(async (transaction) => {
    const replacements = { organizationId, assessmentId, tokenHash };
    const rows = await sequelize.query<{
      code_hash: string | null;
      code_attempts: number;
      live: boolean;
    }>(
      `SELECT code_hash, code_attempts, (code_expires_at > now()) AS live
         FROM vendor_assessments
        WHERE organization_id = :organizationId AND id = :assessmentId AND ${LIVE_INVITATION}
          FOR UPDATE`,
      { replacements, type: QueryTypes.SELECT, transaction },
    );
    const row = rows[0];
    if (!row?.code_hash || !row.live) return { status: "no_code" };

    const clear = `code_hash = NULL, code_expires_at = NULL, code_attempts = 0`;
    if (matches(row.code_hash)) {
      await sequelize.query(
        `UPDATE vendor_assessments SET ${clear}
          WHERE organization_id = :organizationId AND id = :assessmentId`,
        {
          replacements,
          transaction,
        },
      );
      return { status: "ok" };
    }
    const attempts = row.code_attempts + 1;
    if (attempts >= maxAttempts) {
      await sequelize.query(
        `UPDATE vendor_assessments SET ${clear}
          WHERE organization_id = :organizationId AND id = :assessmentId`,
        {
          replacements,
          transaction,
        },
      );
      return { status: "locked" };
    }
    await sequelize.query(
      `UPDATE vendor_assessments SET code_attempts = :attempts
        WHERE organization_id = :organizationId AND id = :assessmentId`,
      {
        replacements: { ...replacements, attempts },
        transaction,
      },
    );
    return { status: "wrong", remaining: maxAttempts - attempts };
  });

/** What the portal shows of an assessment, with the two names a verified contact may see. */
export interface PortalAssessment {
  id: number;
  status: VendorAssessmentStatus;
  current_round: number;
  template_name: string;
  questions_snapshot: IVendorQuestionnaireSchema | null;
  contact_name: string | null;
  due_date: string | null;
  submitted_at: Date | null;
  decided_at: Date | null;
  shared_note: string | null;
  vendor_name: string;
  organization_name: string;
}

export const getPortalAssessmentQuery = async (
  organizationId: number,
  assessmentId: number,
): Promise<PortalAssessment | null> => {
  const rows = await sequelize.query<PortalAssessment>(
    `SELECT a.id, a.status, a.current_round, a.template_name, a.questions_snapshot,
            a.contact_name, to_char(a.due_date, 'YYYY-MM-DD') AS due_date, a.submitted_at,
            a.decided_at, a.shared_note, v.vendor_name, o.name AS organization_name
       FROM vendor_assessments a
       JOIN vendors v ON v.id = a.vendor_id AND v.organization_id = a.organization_id
       JOIN organizations o ON o.id = a.organization_id
      WHERE a.organization_id = :organizationId AND a.id = :assessmentId`,
    { replacements: { organizationId, assessmentId }, type: QueryTypes.SELECT },
  );
  return rows[0] ?? null;
};

export interface PortalRound {
  id: number;
  round: number;
  answers: Record<string, IVendorAnswer>;
  clarifications: IVendorClarifications | null;
  status: "draft" | "submitted";
  submitted_at: Date | null;
  updated_at: Date;
}

const ROUND_COLUMNS = `id, round, answers, clarifications, status, submitted_at, updated_at`;

export const getRoundQuery = async (
  organizationId: number,
  assessmentId: number,
  round: number,
  transaction?: Transaction,
): Promise<PortalRound | null> => {
  const rows = await sequelize.query<PortalRound>(
    `SELECT ${ROUND_COLUMNS} FROM vendor_assessment_responses
      WHERE organization_id = :organizationId AND assessment_id = :assessmentId AND round = :round`,
    { replacements: { organizationId, assessmentId, round }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0] ?? null;
};

/**
 * Locks an open assessment for a write by the contact and marks it in progress. Null when
 * the assessment is not open (submitted, decided or cancelled meanwhile).
 */
const lockOpenAssessment = async (
  organizationId: number,
  assessmentId: number,
  transaction: Transaction,
): Promise<{ current_round: number; questions_snapshot: IVendorQuestionnaireSchema } | null> => {
  const rows = await sequelize.query<{
    current_round: number;
    questions_snapshot: IVendorQuestionnaireSchema;
  }>(
    `UPDATE vendor_assessments SET status = 'in_progress', updated_at = now()
      WHERE organization_id = :organizationId AND id = :assessmentId AND status IN (:open)
      RETURNING current_round, questions_snapshot`,
    {
      replacements: { organizationId, assessmentId, open: VENDOR_WRITABLE_STATUSES },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return rows[0] ?? null;
};

/**
 * Replaces the answers of the round being drafted. Null when the assessment is not open.
 * `check` turns what the contact sent into what is stored, against the questions of this
 * assessment; it throws when an answer does not fit its question, and nothing is saved.
 */
export const saveDraftAnswersQuery = async (
  organizationId: number,
  assessmentId: number,
  check: (questions: IVendorQuestionnaireSchema) => Record<string, IVendorAnswer>,
): Promise<{ saved_at: Date } | null> =>
  sequelize.transaction(async (transaction) => {
    const open = await lockOpenAssessment(organizationId, assessmentId, transaction);
    if (!open) return null;
    const answers = check(open.questions_snapshot);
    const rows = await sequelize.query<{ saved_at: Date }>(
      `UPDATE vendor_assessment_responses
          SET answers = CAST(:answers AS JSONB), updated_at = now()
        WHERE organization_id = :organizationId AND assessment_id = :assessmentId
          AND round = :round AND status = 'draft'
        RETURNING updated_at AS saved_at`,
      {
        replacements: {
          organizationId,
          assessmentId,
          round: open.current_round,
          answers: JSON.stringify(answers),
        },
        type: QueryTypes.SELECT,
        transaction,
      },
    );
    if (!rows[0]) throw new Error("an open assessment has no draft round");
    return rows[0];
  });

/** An evidence file as the portal lists it. `id` is the link row's, never the files row's. */
export interface PortalFile {
  id: number;
  question_id: string;
  round: number;
  filename: string;
  type: string | null;
  size: number;
  created_at: Date;
}

const FILE_SELECT = `
  SELECT af.id, af.question_id, r.round, f.filename, f.type, COALESCE(f.size, 0)::int AS size,
         af.created_at
    FROM vendor_assessment_files af
    JOIN vendor_assessment_responses r
      ON r.id = af.response_id AND r.organization_id = af.organization_id
    JOIN files f ON f.id = af.file_id AND f.organization_id = af.organization_id
   WHERE af.organization_id = :organizationId AND af.assessment_id = :assessmentId`;

export const listPortalFilesQuery = async (
  organizationId: number,
  assessmentId: number,
  transaction?: Transaction,
): Promise<PortalFile[]> =>
  sequelize.query<PortalFile>(`${FILE_SELECT} ORDER BY r.round, af.question_id, af.id`, {
    replacements: { organizationId, assessmentId },
    type: QueryTypes.SELECT,
    transaction,
  });

/** The files row behind an evidence link of this assessment, or null. */
export const getEvidenceFileIdQuery = async (
  organizationId: number,
  assessmentId: number,
  linkId: number,
): Promise<{ file_id: number; round: number; submitted: boolean } | null> => {
  const rows = await sequelize.query<{ file_id: number; round: number; submitted: boolean }>(
    `SELECT af.file_id, r.round, (r.status = 'submitted') AS submitted
       FROM vendor_assessment_files af
       JOIN vendor_assessment_responses r
         ON r.id = af.response_id AND r.organization_id = af.organization_id
      WHERE af.organization_id = :organizationId AND af.assessment_id = :assessmentId
        AND af.id = :linkId`,
    { replacements: { organizationId, assessmentId, linkId }, type: QueryTypes.SELECT },
  );
  return rows[0] ?? null;
};

export type EvidenceRefusal = "not_open" | "unknown_question" | "question_full" | "assessment_full";

export interface EvidenceLimits {
  maxBytesPerAssessment: number;
  maxFilesPerQuestion: number;
}

/**
 * Adds an evidence file to the round being drafted. The assessment row is locked first, so
 * two uploads cannot both pass the size check. `store` inserts the files row inside the
 * transaction and answers its id.
 */
export const addEvidenceFileQuery = async (
  organizationId: number,
  assessmentId: number,
  input: { questionId: string; size: number; contactRef: string },
  limits: EvidenceLimits,
  acceptsEvidence: (questions: IVendorQuestionnaireSchema, questionId: string) => boolean,
  store: (transaction: Transaction) => Promise<number>,
): Promise<{ file: PortalFile } | { refused: EvidenceRefusal }> =>
  sequelize.transaction(async (transaction) => {
    const open = await lockOpenAssessment(organizationId, assessmentId, transaction);
    if (!open) return { refused: "not_open" };
    if (!acceptsEvidence(open.questions_snapshot, input.questionId)) {
      return { refused: "unknown_question" };
    }
    const round = await getRoundQuery(
      organizationId,
      assessmentId,
      open.current_round,
      transaction,
    );
    if (!round || round.status !== "draft") return { refused: "not_open" };

    const [usage] = await sequelize.query<{ bytes: string; on_question: number }>(
      `SELECT COALESCE(SUM(f.size), 0) AS bytes,
              COUNT(*) FILTER (
                WHERE af.response_id = :responseId AND af.question_id = :questionId
              )::int AS on_question
         FROM vendor_assessment_files af
         JOIN files f ON f.id = af.file_id AND f.organization_id = af.organization_id
        WHERE af.organization_id = :organizationId AND af.assessment_id = :assessmentId`,
      {
        replacements: {
          organizationId,
          assessmentId,
          responseId: round.id,
          questionId: input.questionId,
        },
        type: QueryTypes.SELECT,
        transaction,
      },
    );
    if (usage.on_question >= limits.maxFilesPerQuestion) return { refused: "question_full" };
    if (Number(usage.bytes) + input.size > limits.maxBytesPerAssessment) {
      return { refused: "assessment_full" };
    }

    const fileId = await store(transaction);
    const [link] = await sequelize.query<{ id: number }>(
      `INSERT INTO vendor_assessment_files
         (organization_id, assessment_id, response_id, question_id, file_id, uploaded_by_contact_ref)
       VALUES (:organizationId, :assessmentId, :responseId, :questionId, :fileId, :contactRef)
       RETURNING id`,
      {
        replacements: {
          organizationId,
          assessmentId,
          responseId: round.id,
          questionId: input.questionId,
          fileId,
          contactRef: input.contactRef,
        },
        type: QueryTypes.SELECT,
        transaction,
      },
    );
    const [file] = await sequelize.query<PortalFile>(`${FILE_SELECT} AND af.id = :linkId`, {
      replacements: { organizationId, assessmentId, linkId: link.id },
      type: QueryTypes.SELECT,
      transaction,
    });
    return { file };
  });

/**
 * Removes an evidence file of the round being drafted, with its files row. `remove` deletes
 * the files row inside the transaction. "not_found" for a file of another assessment or one
 * that does not exist; "not_open" for a file of a submitted round or a closed assessment.
 */
export const removeEvidenceFileQuery = async (
  organizationId: number,
  assessmentId: number,
  linkId: number,
  remove: (fileId: number, transaction: Transaction) => Promise<unknown>,
): Promise<{ question_id: string; round: number } | "not_found" | "not_open"> =>
  sequelize.transaction(async (transaction) => {
    const rows = await sequelize.query<{
      file_id: number;
      question_id: string;
      round: number;
      round_status: string;
      current_round: number;
      status: VendorAssessmentStatus;
    }>(
      `SELECT af.file_id, af.question_id, r.round, r.status AS round_status, a.current_round,
              a.status
         FROM vendor_assessment_files af
         JOIN vendor_assessment_responses r
           ON r.id = af.response_id AND r.organization_id = af.organization_id
         JOIN vendor_assessments a
           ON a.id = af.assessment_id AND a.organization_id = af.organization_id
        WHERE af.organization_id = :organizationId AND af.assessment_id = :assessmentId
          AND af.id = :linkId
          FOR UPDATE OF a, af`,
      {
        replacements: { organizationId, assessmentId, linkId },
        type: QueryTypes.SELECT,
        transaction,
      },
    );
    const row = rows[0];
    if (!row) return "not_found";
    if (
      !VENDOR_WRITABLE_STATUSES.includes(row.status) ||
      row.round_status !== "draft" ||
      row.round !== row.current_round
    ) {
      return "not_open";
    }
    // The link row goes with the files row (ON DELETE CASCADE).
    await remove(row.file_id, transaction);
    return { question_id: row.question_id, round: row.round };
  });

export interface SubmitProblem {
  questionId: string;
  problem: "answer_required" | "evidence_required" | "answer_invalid";
}

export type SubmitResult =
  | { status: "submitted"; round: number; answersHash: string; submittedAt: Date }
  | { status: "incomplete"; problems: SubmitProblem[] }
  | { status: "not_open" };

/**
 * Submits the round being drafted: the round is frozen with the hash of its answers and the
 * assessment becomes `submitted`, in one transaction under a lock on the assessment, so a
 * save or an upload cannot slip in between the check and the freeze. `review` decides from
 * the stored answers and files whether the round is complete and what its hash is.
 */
export const submitRoundQuery = async (
  organizationId: number,
  assessmentId: number,
  contactRef: string,
  review: (
    questions: IVendorQuestionnaireSchema,
    answers: Record<string, IVendorAnswer>,
    files: PortalFile[],
    round: number,
  ) => { problems: SubmitProblem[] } | { answersHash: string },
  /**
   * Runs in the same transaction once the round is frozen, with the assessment still locked:
   * what it writes is committed with the submit or not at all.
   */
  afterFreeze?: (
    frozen: {
      vendorId: number;
      round: number;
      questions: IVendorQuestionnaireSchema;
      answers: Record<string, IVendorAnswer>;
    },
    transaction: Transaction,
  ) => Promise<void>,
): Promise<SubmitResult> =>
  sequelize.transaction(async (transaction) => {
    const replacements = { organizationId, assessmentId };
    const locked = await sequelize.query<{
      vendor_id: number;
      current_round: number;
      questions_snapshot: IVendorQuestionnaireSchema;
    }>(
      `SELECT vendor_id, current_round, questions_snapshot FROM vendor_assessments
        WHERE organization_id = :organizationId AND id = :assessmentId AND status IN (:open)
          FOR UPDATE`,
      {
        replacements: { ...replacements, open: VENDOR_WRITABLE_STATUSES },
        type: QueryTypes.SELECT,
        transaction,
      },
    );
    const open = locked[0];
    if (!open) return { status: "not_open" };
    const round = await getRoundQuery(
      organizationId,
      assessmentId,
      open.current_round,
      transaction,
    );
    if (!round || round.status !== "draft") return { status: "not_open" };

    // Files of every round: evidence uploaded before a clarification still stands for its
    // question, so the contact is not asked for the same document twice.
    const files = await listPortalFilesQuery(organizationId, assessmentId, transaction);
    const verdict = review(open.questions_snapshot, round.answers, files, round.round);
    if ("problems" in verdict) return { status: "incomplete", problems: verdict.problems };

    const [frozen] = await sequelize.query<{ submitted_at: Date }>(
      `UPDATE vendor_assessment_responses
          SET status = 'submitted', submitted_at = now(), submitted_by_contact_ref = :contactRef,
              answers_hash = :answersHash, updated_at = now()
        WHERE organization_id = :organizationId AND id = :responseId AND status = 'draft'
        RETURNING submitted_at`,
      {
        replacements: {
          organizationId,
          responseId: round.id,
          contactRef,
          answersHash: verdict.answersHash,
        },
        type: QueryTypes.SELECT,
        transaction,
      },
    );
    await sequelize.query(
      `UPDATE vendor_assessments SET status = 'submitted', submitted_at = :submittedAt,
              updated_at = now()
        WHERE organization_id = :organizationId AND id = :assessmentId`,
      { replacements: { ...replacements, submittedAt: frozen.submitted_at }, transaction },
    );
    if (afterFreeze) {
      await afterFreeze(
        {
          vendorId: open.vendor_id,
          round: round.round,
          questions: open.questions_snapshot,
          answers: round.answers,
        },
        transaction,
      );
    }
    return {
      status: "submitted",
      round: round.round,
      answersHash: verdict.answersHash,
      submittedAt: frozen.submitted_at,
    };
  });

/** Who hears that a round was submitted: the assessment's creator and the vendor's assignee. */
export const getSubmissionRecipientsQuery = async (
  organizationId: number,
  assessmentId: number,
): Promise<{ vendor_id: number; vendor_name: string; user_ids: number[] } | null> => {
  const rows = await sequelize.query<{
    vendor_id: number;
    vendor_name: string;
    created_by: number | null;
    assignee: number | null;
  }>(
    `SELECT v.id AS vendor_id, v.vendor_name, a.created_by, v.assignee
       FROM vendor_assessments a
       JOIN vendors v ON v.id = a.vendor_id AND v.organization_id = a.organization_id
      WHERE a.organization_id = :organizationId AND a.id = :assessmentId`,
    { replacements: { organizationId, assessmentId }, type: QueryTypes.SELECT },
  );
  const row = rows[0];
  if (!row) return null;
  const ids = [row.created_by, row.assignee].filter((id): id is number => id != null);
  return { vendor_id: row.vendor_id, vendor_name: row.vendor_name, user_ids: [...new Set(ids)] };
};

/**
 * Daily cleanup: forgets sign-in codes that expired and the hash of links that expired or
 * were revoked more than `graceDays` ago. Assessment data is never touched. Deployment-wide
 * on purpose: it runs as a job, and the rows it changes are found by their dates alone.
 */
export const clearExpiredInvitationSecretsQuery = async (
  graceDays: number,
): Promise<{ codes: number; tokens: number }> => {
  // org-scope: a maintenance statement over every organization; it only forgets expired secrets
  const codes = await sequelize.query<{ id: number }>(
    `UPDATE vendor_assessments
        SET code_hash = NULL, code_expires_at = NULL, code_attempts = 0
      WHERE code_hash IS NOT NULL AND code_expires_at <= now()
      RETURNING id`,
    { type: QueryTypes.SELECT },
  );
  // org-scope: as above
  const tokens = await sequelize.query<{ id: number }>(
    `UPDATE vendor_assessments
        SET token_hash = NULL
      WHERE token_hash IS NOT NULL
        AND LEAST(token_expires_at, COALESCE(token_revoked_at, token_expires_at))
              <= now() - make_interval(days => :graceDays)
      RETURNING id`,
    { replacements: { graceDays }, type: QueryTypes.SELECT },
  );
  return { codes: codes.length, tokens: tokens.length };
};
