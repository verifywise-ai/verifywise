/**
 * SQL for the risks suggested from a vendor's questionnaire answers. They are rows of
 * `vendor_risk_findings` with `source = 'questionnaire'`, read, accepted and dismissed by the
 * vendor research findings code (utils/vendorResearch.utils.ts); this file writes them and
 * keeps the state of the AI analysis on the assessment.
 */
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import {
  IVendorAnswer,
  IVendorAssessmentAnalysis,
  IVendorQuestionnaireSchema,
  VendorAnalysisStatus,
  VendorAssessmentStatus,
} from "../../domain.layer/interfaces/i.vendorAssessment";
import {
  IVendorRiskFinding,
  QUESTIONNAIRE_CATEGORY,
  QuestionnaireFindingSource,
} from "../../domain.layer/interfaces/i.vendorResearch";

/** A suggestion before it is stored. */
export type NewQuestionnaireFinding = Pick<
  IVendorRiskFinding,
  | "risk_description"
  | "impact_description"
  | "action_plan"
  | "likelihood"
  | "risk_severity"
  | "risk_level"
  | "rationale"
> & { sources: QuestionnaireFindingSource[] };

/** Where the AI analysis of an assessment stands. Stored in `vendor_assessments.analysis`. */
export type AnalysisStatus = VendorAnalysisStatus;
export type AssessmentAnalysis = IVendorAssessmentAnalysis;

/** What the suggestions already stored for an assessment say, to tell a repeat. */
export const listAssessmentSuggestionKeysQuery = async (
  organizationId: number,
  assessmentId: number,
  transaction?: Transaction,
): Promise<Array<{ risk_description: string; sources: QuestionnaireFindingSource[] }>> =>
  sequelize.query<{ risk_description: string; sources: QuestionnaireFindingSource[] }>(
    `SELECT risk_description, sources FROM vendor_risk_findings
      WHERE organization_id = :organizationId AND assessment_id = :assessmentId
        AND source = 'questionnaire'`,
    { replacements: { organizationId, assessmentId }, type: QueryTypes.SELECT, transaction },
  );

/** Stores suggestions as pending, in input order. Answers how many were stored. */
export const insertQuestionnaireFindingsQuery = async (
  input: {
    organizationId: number;
    vendorId: number;
    assessmentId: number;
    round: number;
    findings: NewQuestionnaireFinding[];
  },
  transaction: Transaction,
): Promise<number> => {
  for (const finding of input.findings) {
    await sequelize.query(
      `INSERT INTO vendor_risk_findings
         (organization_id, vendor_id, source, assessment_id, round, category, risk_description,
          impact_description, action_plan, likelihood, risk_severity, risk_level, rationale,
          sources)
       VALUES
         (:organizationId, :vendorId, 'questionnaire', :assessmentId, :round, :category,
          :riskDescription, :impactDescription, :actionPlan, :likelihood, :riskSeverity,
          :riskLevel, :rationale, CAST(:sources AS JSONB))`,
      {
        replacements: {
          organizationId: input.organizationId,
          vendorId: input.vendorId,
          assessmentId: input.assessmentId,
          round: input.round,
          category: QUESTIONNAIRE_CATEGORY,
          riskDescription: finding.risk_description,
          impactDescription: finding.impact_description,
          actionPlan: finding.action_plan,
          likelihood: finding.likelihood,
          riskSeverity: finding.risk_severity,
          riskLevel: finding.risk_level,
          rationale: finding.rationale,
          sources: JSON.stringify(finding.sources),
        },
        type: QueryTypes.INSERT,
        transaction,
      },
    );
  }
  return input.findings.length;
};

/** How many suggestions of a round are stored, for the notice to staff. */
export const countRoundSuggestionsQuery = async (
  organizationId: number,
  assessmentId: number,
  round: number,
): Promise<number> => {
  const rows = await sequelize.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM vendor_risk_findings
      WHERE organization_id = :organizationId AND assessment_id = :assessmentId
        AND source = 'questionnaire' AND round = :round`,
    { replacements: { organizationId, assessmentId, round }, type: QueryTypes.SELECT },
  );
  return rows[0]?.count ?? 0;
};

export interface AnalysisContext {
  id: number;
  vendor_id: number;
  vendor_name: string;
  ai_app_name: string | null;
  assignee: number | null;
  llm_key_id: number | null;
  status: VendorAssessmentStatus;
  current_round: number;
  questions_snapshot: IVendorQuestionnaireSchema;
  analysis: AssessmentAnalysis;
}

/**
 * What the analysis reads of an assessment. No contact name, email or reference: none of
 * them may reach the model, so none is selected.
 */
export const getAnalysisContextQuery = async (
  organizationId: number,
  assessmentId: number,
): Promise<AnalysisContext | null> => {
  const rows = await sequelize.query<AnalysisContext>(
    `SELECT a.id, a.vendor_id, v.vendor_name, app.name AS ai_app_name, v.assignee,
            a.llm_key_id, a.status, a.current_round, a.questions_snapshot, a.analysis
       FROM vendor_assessments a
       JOIN vendors v ON v.id = a.vendor_id AND v.organization_id = a.organization_id
       LEFT JOIN ai_apps app
         ON app.id = a.ai_app_id AND app.organization_id = a.organization_id
      WHERE a.organization_id = :organizationId AND a.id = :assessmentId`,
    { replacements: { organizationId, assessmentId }, type: QueryTypes.SELECT },
  );
  return rows[0] ?? null;
};

/** The submitted answers of one round, and of the round before it when there is one. */
export const getRoundAnswersQuery = async (
  organizationId: number,
  assessmentId: number,
  round: number,
): Promise<Array<{ round: number; answers: Record<string, IVendorAnswer> }>> =>
  sequelize.query<{ round: number; answers: Record<string, IVendorAnswer> }>(
    `SELECT round, answers FROM vendor_assessment_responses
      WHERE organization_id = :organizationId AND assessment_id = :assessmentId
        AND status = 'submitted' AND round IN (:round, :before)
      ORDER BY round DESC`,
    {
      replacements: { organizationId, assessmentId, round, before: round - 1 },
      type: QueryTypes.SELECT,
    },
  );

/**
 * Sets the analysis state. With `from`, only while the state is one of those and the analysis
 * is of the same round (or of none yet): of two workers, or a worker and a newer submit, one
 * wins. Answers whether a row changed.
 */
export const setAnalysisQuery = async (
  organizationId: number,
  assessmentId: number,
  analysis: AssessmentAnalysis,
  options: { from?: AnalysisStatus[]; transaction?: Transaction } = {},
): Promise<boolean> => {
  const guard = options.from ? `AND analysis->>'status' IN (:from)` : "";
  const rows = await sequelize.query<{ id: number }>(
    `UPDATE vendor_assessments SET analysis = CAST(:analysis AS JSONB), updated_at = now()
      WHERE organization_id = :organizationId AND id = :assessmentId ${guard}
      RETURNING id`,
    {
      replacements: {
        organizationId,
        assessmentId,
        analysis: JSON.stringify(analysis),
        ...(options.from ? { from: options.from } : {}),
      },
      type: QueryTypes.SELECT,
      transaction: options.transaction,
    },
  );
  return rows.length > 0;
};

/** Whether the organization's vendor assessments extension is on, and its configuration. */
export const getExtensionStateQuery = async (
  organizationId: number,
  extensionKey: string,
): Promise<{ enabled: boolean; configuration: Record<string, unknown> | null } | null> => {
  const rows = await sequelize.query<{
    enabled: boolean;
    configuration: Record<string, unknown> | null;
  }>(
    `SELECT en.enabled, en.configuration
       FROM extension_enablements en
       JOIN extensions e ON e.id = en.extension_id
      WHERE e.key = :extensionKey AND en.organization_id = :organizationId`,
    { replacements: { organizationId, extensionKey }, type: QueryTypes.SELECT },
  );
  return rows[0] ?? null;
};

/** The organization's newest LLM key, without the key itself, or null when it has none. */
export const getNewestLlmKeyIdQuery = async (organizationId: number): Promise<number | null> => {
  const rows = await sequelize.query<{ id: number }>(
    `SELECT id FROM llm_keys WHERE organization_id = :organizationId
      ORDER BY created_at DESC, id DESC LIMIT 1`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  );
  return rows[0]?.id ?? null;
};
