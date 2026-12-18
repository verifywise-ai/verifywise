/**
 * Data access for vendor_assessments and its rounds and files, as staff routes use them.
 * Every statement names the organization. Status changes are conditional updates
 * (`WHERE status IN (...)`), so a transition that lost a race changes nothing and returns
 * null. The hashes of the link token and of the sign-in code are never selected here.
 */
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import {
  IVendorAssessment,
  IVendorAssessmentFile,
  IVendorAssessmentResponse,
  IVendorAssessmentWithNames,
  IVendorQuestionnaireSchema,
  VENDOR_CANCELLABLE_STATUSES,
  VENDOR_WRITABLE_STATUSES,
  VendorAssessmentStatus,
} from "../../domain.layer/interfaces/i.vendorAssessment";

const columns = (alias: string) => `
  ${alias}.id, ${alias}.organization_id, ${alias}.vendor_id, ${alias}.ai_app_id,
  ${alias}.template_id, ${alias}.template_name, ${alias}.questions_snapshot,
  ${alias}.contact_name, ${alias}.contact_email, ${alias}.contact_ref, ${alias}.status,
  ${alias}.current_round, to_char(${alias}.due_date, 'YYYY-MM-DD') AS due_date,
  ${alias}.sent_at, ${alias}.submitted_at, ${alias}.decided_by, ${alias}.decided_at,
  ${alias}.decision_note, ${alias}.shared_note, ${alias}.previous_assessment_id,
  ${alias}.llm_key_id, ${alias}.analysis, (${alias}.token_hash IS NOT NULL) AS has_token,
  ${alias}.token_expires_at, ${alias}.token_revoked_at, ${alias}.last_opened_at,
  ${alias}.created_by, ${alias}.created_at, ${alias}.updated_at`;

const RETURNING = `RETURNING ${columns("vendor_assessments")}`;

const WITH_NAMES = `
  SELECT ${columns("a")}, v.vendor_name, app.name AS ai_app_name
    FROM vendor_assessments a
    JOIN vendors v ON v.id = a.vendor_id AND v.organization_id = a.organization_id
    LEFT JOIN ai_apps app ON app.id = a.ai_app_id AND app.organization_id = a.organization_id`;

export interface AssessmentListFilters {
  vendorId?: number;
  status?: VendorAssessmentStatus;
  /** Open assessments whose due date has passed. */
  overdue?: boolean;
}

export const listAssessmentsQuery = async (
  organizationId: number,
  filters: AssessmentListFilters,
): Promise<IVendorAssessmentWithNames[]> =>
  sequelize.query<IVendorAssessmentWithNames>(
    `${WITH_NAMES}
      WHERE a.organization_id = :organizationId
        AND (:vendorId::int IS NULL OR a.vendor_id = :vendorId)
        AND (:status::text IS NULL OR a.status = :status)
        AND (NOT :overdue OR (a.due_date < CURRENT_DATE AND a.status IN (:open)))
      ORDER BY a.created_at DESC, a.id DESC`,
    {
      replacements: {
        organizationId,
        vendorId: filters.vendorId ?? null,
        status: filters.status ?? null,
        overdue: filters.overdue === true,
        open: VENDOR_WRITABLE_STATUSES,
      },
      type: QueryTypes.SELECT,
    },
  );

export const getAssessmentByIdQuery = async (
  organizationId: number,
  id: number,
  transaction?: Transaction,
): Promise<IVendorAssessmentWithNames | null> => {
  const rows = await sequelize.query<IVendorAssessmentWithNames>(
    `${WITH_NAMES} WHERE a.organization_id = :organizationId AND a.id = :id`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0] ?? null;
};

/** The vendor's name, or null when the organization has no such vendor. */
export const getVendorNameQuery = async (
  organizationId: number,
  vendorId: number,
): Promise<string | null> => {
  const rows = await sequelize.query<{ vendor_name: string }>(
    `SELECT vendor_name FROM vendors WHERE organization_id = :organizationId AND id = :vendorId`,
    { replacements: { organizationId, vendorId }, type: QueryTypes.SELECT },
  );
  return rows[0]?.vendor_name ?? null;
};

/** Whether the AI app is one of this vendor's, in this organization. */
export const aiAppBelongsToVendorQuery = async (
  organizationId: number,
  aiAppId: number,
  vendorId: number,
): Promise<boolean> => {
  const rows = await sequelize.query(
    `SELECT 1 FROM ai_apps
      WHERE organization_id = :organizationId AND id = :aiAppId AND vendor_id = :vendorId`,
    { replacements: { organizationId, aiAppId, vendorId }, type: QueryTypes.SELECT },
  );
  return rows.length > 0;
};

export const getOrganizationNameQuery = async (organizationId: number): Promise<string | null> => {
  // org-scope: the organizations table is the tenant root; the id is the caller's organization
  const rows = await sequelize.query<{ name: string }>(
    `SELECT name FROM organizations WHERE id = :organizationId`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  );
  return rows[0]?.name ?? null;
};

export interface DraftFields {
  aiAppId: number | null;
  templateId: number;
  templateName: string;
  /** The contact and the due date may be open in a draft. */
  contactName: string | null;
  contactEmail: string | null;
  dueDate: string | null;
}

export const insertAssessmentQuery = async (
  organizationId: number,
  input: DraftFields & { vendorId: number; contactRef: string; createdBy: number },
): Promise<IVendorAssessment> => {
  const rows = await sequelize.query<IVendorAssessment>(
    `INSERT INTO vendor_assessments
       (organization_id, vendor_id, ai_app_id, template_id, template_name, contact_name,
        contact_email, contact_ref, due_date, created_by)
     VALUES (:organizationId, :vendorId, :aiAppId, :templateId, :templateName, :contactName,
        :contactEmail, :contactRef, :dueDate, :createdBy)
     ${RETURNING}`,
    { replacements: { organizationId, ...input }, type: QueryTypes.SELECT },
  );
  return rows[0];
};

/** Rewrites the editable fields of a draft. Null when the assessment is no longer a draft. */
export const updateDraftQuery = async (
  organizationId: number,
  id: number,
  fields: DraftFields,
): Promise<IVendorAssessment | null> => {
  const rows = await sequelize.query<IVendorAssessment>(
    `UPDATE vendor_assessments
        SET ai_app_id = :aiAppId, template_id = :templateId, template_name = :templateName,
            contact_name = :contactName, contact_email = :contactEmail, due_date = :dueDate,
            updated_at = now()
      WHERE organization_id = :organizationId AND id = :id AND status = 'draft'
      ${RETURNING}`,
    { replacements: { organizationId, id, ...fields }, type: QueryTypes.SELECT },
  );
  return rows[0] ?? null;
};

/**
 * draft -> sent: stores the questions as they are now and the invitation. Null when the
 * assessment is not a draft (sent meanwhile, or cancelled).
 */
export const markSentQuery = async (
  organizationId: number,
  id: number,
  input: { snapshot: IVendorQuestionnaireSchema; tokenHash: string; tokenExpiresAt: Date },
  transaction: Transaction,
): Promise<IVendorAssessment | null> => {
  const rows = await sequelize.query<IVendorAssessment>(
    `UPDATE vendor_assessments
        SET status = 'sent', questions_snapshot = CAST(:snapshot AS JSONB), sent_at = now(),
            token_hash = :tokenHash, token_expires_at = :tokenExpiresAt, token_revoked_at = NULL,
            last_opened_at = NULL, code_hash = NULL, code_expires_at = NULL, code_attempts = 0,
            updated_at = now()
      WHERE organization_id = :organizationId AND id = :id AND status = 'draft'
      ${RETURNING}`,
    {
      replacements: {
        organizationId,
        id,
        snapshot: JSON.stringify(input.snapshot),
        tokenHash: input.tokenHash,
        tokenExpiresAt: input.tokenExpiresAt,
      },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return rows[0] ?? null;
};

/**
 * Takes a send back when its invitation email could not be sent: the assessment is a draft
 * again and its empty first round is removed. Only while it is still `sent` under the token
 * of that send, so nothing a vendor or another editor did meanwhile is undone.
 */
export const revertSendQuery = async (
  organizationId: number,
  id: number,
  tokenHash: string,
): Promise<boolean> =>
  sequelize.transaction(async (transaction) => {
    const rows = await sequelize.query(
      `UPDATE vendor_assessments
          SET status = 'draft', questions_snapshot = NULL, sent_at = NULL, token_hash = NULL,
              token_expires_at = NULL, updated_at = now()
        WHERE organization_id = :organizationId AND id = :id AND status = 'sent'
          AND token_hash = :tokenHash
        RETURNING id`,
      { replacements: { organizationId, id, tokenHash }, type: QueryTypes.SELECT, transaction },
    );
    if (rows.length === 0) return false;
    await sequelize.query(
      `DELETE FROM vendor_assessment_responses
        WHERE organization_id = :organizationId AND assessment_id = :id AND status = 'draft'`,
      { replacements: { organizationId, id }, transaction },
    );
    return true;
  });

/** Opens a round as an empty draft, or prefilled with `answers`. */
export const insertDraftRoundQuery = async (
  organizationId: number,
  assessmentId: number,
  round: number,
  answers: Record<string, unknown>,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `INSERT INTO vendor_assessment_responses (organization_id, assessment_id, round, answers)
     VALUES (:organizationId, :assessmentId, :round, CAST(:answers AS JSONB))`,
    {
      replacements: { organizationId, assessmentId, round, answers: JSON.stringify(answers) },
      transaction,
    },
  );
};

/**
 * Replaces the invitation token of an open assessment: the old link stops working, and any
 * sign-in code under way is dropped. Null when the assessment is not open.
 */
export const replaceTokenQuery = async (
  organizationId: number,
  id: number,
  tokenHash: string,
  tokenExpiresAt: Date,
): Promise<IVendorAssessment | null> => {
  const rows = await sequelize.query<IVendorAssessment>(
    `UPDATE vendor_assessments
        SET token_hash = :tokenHash, token_expires_at = :tokenExpiresAt, token_revoked_at = NULL,
            last_opened_at = NULL, code_hash = NULL, code_expires_at = NULL, code_attempts = 0,
            updated_at = now()
      WHERE organization_id = :organizationId AND id = :id AND status IN (:open)
      ${RETURNING}`,
    {
      replacements: {
        organizationId,
        id,
        tokenHash,
        tokenExpiresAt,
        open: VENDOR_WRITABLE_STATUSES,
      },
      type: QueryTypes.SELECT,
    },
  );
  return rows[0] ?? null;
};

/** Revokes the invitation of an open assessment. Null when there is nothing to revoke. */
export const revokeTokenQuery = async (
  organizationId: number,
  id: number,
): Promise<IVendorAssessment | null> => {
  const rows = await sequelize.query<IVendorAssessment>(
    `UPDATE vendor_assessments
        SET token_revoked_at = now(), code_hash = NULL, code_expires_at = NULL, updated_at = now()
      WHERE organization_id = :organizationId AND id = :id AND status IN (:open)
        AND token_hash IS NOT NULL AND token_revoked_at IS NULL
      ${RETURNING}`,
    {
      replacements: { organizationId, id, open: VENDOR_WRITABLE_STATUSES },
      type: QueryTypes.SELECT,
    },
  );
  return rows[0] ?? null;
};

/** Cancels a draft or an open assessment and revokes its invitation. Null otherwise. */
export const cancelAssessmentQuery = async (
  organizationId: number,
  id: number,
): Promise<IVendorAssessment | null> => {
  const rows = await sequelize.query<IVendorAssessment>(
    `UPDATE vendor_assessments
        SET status = 'cancelled',
            token_revoked_at = CASE WHEN token_hash IS NULL THEN token_revoked_at
                                    ELSE COALESCE(token_revoked_at, now()) END,
            code_hash = NULL, code_expires_at = NULL, updated_at = now()
      WHERE organization_id = :organizationId AND id = :id AND status IN (:cancellable)
      ${RETURNING}`,
    {
      replacements: { organizationId, id, cancellable: VENDOR_CANCELLABLE_STATUSES },
      type: QueryTypes.SELECT,
    },
  );
  return rows[0] ?? null;
};

export const listResponsesQuery = async (
  organizationId: number,
  assessmentId: number,
): Promise<IVendorAssessmentResponse[]> =>
  sequelize.query<IVendorAssessmentResponse>(
    `SELECT id, assessment_id, round, answers, clarifications, status, submitted_by_contact_ref,
            submitted_at, answers_hash, created_at, updated_at
       FROM vendor_assessment_responses
      WHERE organization_id = :organizationId AND assessment_id = :assessmentId
      ORDER BY round`,
    { replacements: { organizationId, assessmentId }, type: QueryTypes.SELECT },
  );

/** The evidence files of the submitted rounds: what a vendor is still drafting is not staff's yet. */
export const listSubmittedFilesQuery = async (
  organizationId: number,
  assessmentId: number,
): Promise<IVendorAssessmentFile[]> =>
  sequelize.query<IVendorAssessmentFile>(
    `SELECT af.id, af.assessment_id, af.response_id, r.round, af.question_id, af.file_id,
            f.filename, f.type, f.size::int AS size, af.created_at
       FROM vendor_assessment_files af
       JOIN vendor_assessment_responses r
         ON r.id = af.response_id AND r.organization_id = af.organization_id
       JOIN files f ON f.id = af.file_id AND f.organization_id = af.organization_id
      WHERE af.organization_id = :organizationId AND af.assessment_id = :assessmentId
        AND r.status = 'submitted'
      ORDER BY r.round, af.question_id, af.id`,
    { replacements: { organizationId, assessmentId }, type: QueryTypes.SELECT },
  );

export const countAssessmentsForVendorQuery = async (
  organizationId: number,
  vendorId: number,
  transaction?: Transaction,
): Promise<number> => {
  const rows = await sequelize.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM vendor_assessments
      WHERE organization_id = :organizationId AND vendor_id = :vendorId`,
    { replacements: { organizationId, vendorId }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0]?.count ?? 0;
};
