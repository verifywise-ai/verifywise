/**
 * Data access for a reviewer's decision on a vendor assessment, the round a clarification
 * opens, the chain of reassessments and the reminder sweep. Every statement names the
 * organization. A decision is a conditional update on `status = 'submitted'`, so of two
 * reviewers deciding at once one changes the row and the other gets null.
 */
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import {
  IVendorAnswer,
  IVendorAssessment,
  IVendorClarifications,
  VendorAssessmentStatus,
} from "../../domain.layer/interfaces/i.vendorAssessment";

/** submitted -> approved or rejected. Null when the assessment is not waiting for a decision. */
export const decideAssessmentQuery = async (
  organizationId: number,
  id: number,
  input: {
    status: "approved" | "rejected";
    userId: number;
    note: string | null;
    sharedNote: string | null;
  },
  transaction: Transaction,
): Promise<Pick<IVendorAssessment, "id" | "vendor_id"> | null> => {
  const rows = await sequelize.query<Pick<IVendorAssessment, "id" | "vendor_id">>(
    `UPDATE vendor_assessments
        SET status = :status, decided_by = :userId, decided_at = now(), decision_note = :note,
            shared_note = :sharedNote, updated_at = now()
      WHERE organization_id = :organizationId AND id = :id AND status = 'submitted'
      RETURNING id, vendor_id`,
    { replacements: { organizationId, id, ...input }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0] ?? null;
};

export interface VendorReviewFields {
  review_status: string | null;
  reviewer: number | null;
  review_date: Date | null;
}

/** The vendor's review fields, locked for the decision that is about to change them. */
export const lockVendorReviewQuery = async (
  organizationId: number,
  vendorId: number,
  transaction: Transaction,
): Promise<VendorReviewFields | null> => {
  const rows = await sequelize.query<VendorReviewFields>(
    `SELECT review_status, reviewer, review_date FROM vendors
      WHERE organization_id = :organizationId AND id = :vendorId FOR UPDATE`,
    { replacements: { organizationId, vendorId }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0] ?? null;
};

/**
 * Writes the outcome of a decision onto the vendor. An approval names the reviewer and the
 * next review date; a rejection changes the status only.
 */
export const setVendorReviewQuery = async (
  organizationId: number,
  vendorId: number,
  input:
    | { reviewStatus: "Reviewed"; reviewer: number; reviewDate: string }
    | { reviewStatus: "Requires follow-up" },
  transaction: Transaction,
): Promise<void> => {
  if (input.reviewStatus === "Reviewed") {
    await sequelize.query(
      `UPDATE vendors
          SET review_status = 'Reviewed', reviewer = :reviewer, review_date = :reviewDate::date
        WHERE organization_id = :organizationId AND id = :vendorId`,
      {
        replacements: {
          organizationId,
          vendorId,
          reviewer: input.reviewer,
          reviewDate: input.reviewDate,
        },
        transaction,
      },
    );
    return;
  }
  await sequelize.query(
    `UPDATE vendors SET review_status = 'Requires follow-up'
      WHERE organization_id = :organizationId AND id = :vendorId`,
    { replacements: { organizationId, vendorId }, transaction },
  );
};

/**
 * submitted -> clarification_requested: moves to the next round under a new invitation
 * token, so the contact gets a link that works whatever happened to the first one. Null
 * when the assessment is not waiting for a decision.
 */
export const requestClarificationQuery = async (
  organizationId: number,
  id: number,
  input: { tokenHash: string; tokenExpiresAt: Date },
  transaction: Transaction,
): Promise<{ current_round: number } | null> => {
  const rows = await sequelize.query<{ current_round: number }>(
    `UPDATE vendor_assessments
        SET status = 'clarification_requested', current_round = current_round + 1,
            token_hash = :tokenHash, token_expires_at = :tokenExpiresAt, token_revoked_at = NULL,
            last_opened_at = NULL, code_hash = NULL, code_expires_at = NULL, code_attempts = 0,
            updated_at = now()
      WHERE organization_id = :organizationId AND id = :id AND status = 'submitted'
      RETURNING current_round`,
    { replacements: { organizationId, id, ...input }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0] ?? null;
};

/** The answers of a submitted round, or null when that round was not submitted. */
export const getSubmittedAnswersQuery = async (
  organizationId: number,
  assessmentId: number,
  round: number,
  transaction?: Transaction,
): Promise<Record<string, IVendorAnswer> | null> => {
  const rows = await sequelize.query<{ answers: Record<string, IVendorAnswer> }>(
    `SELECT answers FROM vendor_assessment_responses
      WHERE organization_id = :organizationId AND assessment_id = :assessmentId
        AND round = :round AND status = 'submitted'`,
    { replacements: { organizationId, assessmentId, round }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0]?.answers ?? null;
};

/** The answers of the last round an assessment's contact submitted, or null. */
export const getLastSubmittedAnswersQuery = async (
  organizationId: number,
  assessmentId: number,
): Promise<Record<string, IVendorAnswer> | null> => {
  const rows = await sequelize.query<{ answers: Record<string, IVendorAnswer> }>(
    `SELECT answers FROM vendor_assessment_responses
      WHERE organization_id = :organizationId AND assessment_id = :assessmentId
        AND status = 'submitted'
      ORDER BY round DESC LIMIT 1`,
    { replacements: { organizationId, assessmentId }, type: QueryTypes.SELECT },
  );
  return rows[0]?.answers ?? null;
};

/** Opens the round a clarification asks for: the earlier answers, and what the reviewer asked. */
export const insertClarificationRoundQuery = async (
  organizationId: number,
  assessmentId: number,
  round: number,
  answers: Record<string, IVendorAnswer>,
  clarifications: IVendorClarifications,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `INSERT INTO vendor_assessment_responses
       (organization_id, assessment_id, round, answers, clarifications)
     VALUES (:organizationId, :assessmentId, :round, CAST(:answers AS JSONB),
        CAST(:clarifications AS JSONB))`,
    {
      replacements: {
        organizationId,
        assessmentId,
        round,
        answers: JSON.stringify(answers),
        clarifications: JSON.stringify(clarifications),
      },
      transaction,
    },
  );
};

/** An assessment as the chain of reassessments lists it. */
export interface ChainEntry {
  id: number;
  template_name: string;
  status: VendorAssessmentStatus;
  sent_at: Date | null;
  submitted_at: Date | null;
  decided_at: Date | null;
  created_at: Date;
}

/**
 * The assessments this one follows, nearest first: its `previous_assessment_id`, that one's,
 * and so on. The walk stays inside the organization and stops after `limit` steps.
 */
export const listEarlierAssessmentsQuery = async (
  organizationId: number,
  id: number,
  limit: number,
): Promise<ChainEntry[]> =>
  sequelize.query<ChainEntry>(
    `WITH RECURSIVE chain AS (
       SELECT a.id, a.previous_assessment_id, 0 AS depth
         FROM vendor_assessments a
        WHERE a.organization_id = :organizationId AND a.id = :id
       UNION ALL
       SELECT p.id, p.previous_assessment_id, chain.depth + 1
         FROM chain
         JOIN vendor_assessments p
           ON p.id = chain.previous_assessment_id AND p.organization_id = :organizationId
        WHERE chain.depth < :limit
     )
     SELECT a.id, a.template_name, a.status, a.sent_at, a.submitted_at, a.decided_at, a.created_at
       FROM chain
       JOIN vendor_assessments a ON a.id = chain.id AND a.organization_id = :organizationId
      WHERE chain.depth > 0
      ORDER BY chain.depth`,
    { replacements: { organizationId, id, limit }, type: QueryTypes.SELECT },
  );

/** A draft that follows `previousId`. The contact keeps the reference it had. */
export const insertReassessmentQuery = async (
  organizationId: number,
  input: {
    previousId: number;
    vendorId: number;
    aiAppId: number | null;
    templateId: number | null;
    templateName: string;
    contactName: string | null;
    contactEmail: string | null;
    contactRef: string;
    createdBy: number;
  },
): Promise<{ id: number }> => {
  const rows = await sequelize.query<{ id: number }>(
    `INSERT INTO vendor_assessments
       (organization_id, vendor_id, ai_app_id, template_id, template_name, contact_name,
        contact_email, contact_ref, previous_assessment_id, created_by)
     VALUES (:organizationId, :vendorId, :aiAppId, :templateId, :templateName, :contactName,
        :contactEmail, :contactRef, :previousId, :createdBy)
     RETURNING id`,
    { replacements: { organizationId, ...input }, type: QueryTypes.SELECT },
  );
  return rows[0];
};
