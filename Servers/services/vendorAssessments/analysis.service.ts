/**
 * The AI analysis of a submitted vendor questionnaire: an optional step, on only when an Admin
 * chose it in the extension's configuration. One structured model call reads the answers and
 * suggests risks; code keeps a suggestion only when it quotes an answer that holds the quote,
 * drops what the vendor's register or earlier suggestions already say, and stores at most ten
 * as pending `vendor_risk_findings`. A person accepts or dismisses each.
 *
 * The analysis is not a status of the assessment. It runs in the background and its state is
 * in `vendor_assessments.analysis`, so a slow or failed call never holds up the review.
 */
import { z } from "zod";
import { generateObjectWithSelfCorrection, GenerateObjectImpl } from "../../advisor/llmSelfCorrect";
import { createModelFromKey, LLMKeyRow, resolveModelId } from "../../advisor/llmModelFactory";
import {
  NotificationEntityType,
  NotificationType,
} from "../../domain.layer/interfaces/i.notification";
import {
  IVendorAnswer,
  VENDOR_RISK_LIKELIHOODS,
  VENDOR_RISK_SEVERITIES,
  VendorRiskLikelihood,
  VendorRiskSeverity,
} from "../../domain.layer/interfaces/i.vendorAssessment";
import {
  ConflictException,
  NotFoundException,
} from "../../domain.layer/exceptions/custom.exception";
import { sequelize } from "../../database/db";
import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import { getLLMKeyWithKeyByIdQuery } from "../../utils/llmKey.utils";
import logger from "../../utils/logger/fileLogger";
import { calculateRiskLevel } from "../../utils/riskLevel.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { getFindingsForVendorQuery } from "../../utils/vendorResearch.utils";
import { getVendorRisksByVendorIdQuery } from "../../utils/vendorRisk.utils";
import { listPortalFilesQuery } from "../../utils/vendorAssessments/portal.utils";
import {
  AnalysisContext,
  AnalysisStatus,
  AssessmentAnalysis,
  getAnalysisContextQuery,
  getNewestLlmKeyIdQuery,
  getRoundAnswersQuery,
  insertQuestionnaireFindingsQuery,
  NewQuestionnaireFinding,
  setAnalysisQuery,
} from "../../utils/vendorAssessments/suggestions.utils";
import { sendInAppNotification } from "../inAppNotification.service";
import { ACTIVE_RISK_THRESHOLD, PRIOR_FINDING_THRESHOLD } from "../vendorResearch/dedupe";
import { cleanText } from "../vendorResearch/text";
import { jaccard, tokenise } from "../vendors/textSimilarity";
import {
  AnalysisAnswer,
  ANALYSIS_PROMPT_VERSION,
  buildAnalysisAnswers,
  buildAnalysisSystemPrompt,
  buildAnalysisUserPrompt,
  newDelimiterNonce,
} from "./analysisPrompt";
import { enqueueAssessmentAnalysis, VendorAssessmentAnalysisJobData } from "./analysisQueue";
import { VENDOR_ASSESSMENT_ENTITY } from "./portalAudit.service";
import { assessmentPath } from "./submissionNotice.service";
import { isLlmAnalysisOn } from "./suggestions.service";

export const MAX_AI_SUGGESTIONS = 10;
/** A pending or running analysis older than this is taken for lost and may be started again. */
export const ANALYSIS_STALE_MS = 10 * 60 * 1000;
const CALL_TIMEOUT_MS = 120_000;
const MAX_TEXT = 1000;

/** What the page shows for a failed analysis. Never the provider's own message. */
export const ANALYSIS_FAILED_MESSAGE = "The AI analysis could not be completed";

// Likelihood and severity are plain strings here and checked in code, so one value outside
// the register's lists costs one suggestion and not the whole answer.
const analysisOutputSchema = z
  .object({
    suggestions: z
      .array(
        z
          .object({
            description: z.string(),
            impact: z.string(),
            actionPlan: z.string(),
            likelihood: z.string(),
            severity: z.string(),
            rationale: z.string(),
            evidence: z
              .array(z.object({ questionId: z.string(), quote: z.string() }).strict())
              .max(5),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();

export type AnalysisOutput = z.infer<typeof analysisOutputSchema>;

const normalise = (value: string): string => value.replace(/\s+/g, " ").trim().toLowerCase();

/** Model text as it is stored: cleaned, trimmed, and null when empty or too long. */
const stored = (value: string): string | null => {
  const cleaned = cleanText(value).trim();
  return cleaned === "" || cleaned.length > MAX_TEXT ? null : cleaned;
};

/**
 * The suggestions that hold up against the answers. One is dropped when a text is empty or
 * too long, the likelihood or severity is not one of the register's, it cites nothing, it
 * cites a question the model was not shown, or a quote is not in that answer's text or note.
 * The level is computed from the pair with the register's own function.
 */
export function validSuggestions(
  output: AnalysisOutput,
  answers: AnalysisAnswer[],
): NewQuestionnaireFinding[] {
  const textById = new Map(
    answers.map((answer) => [answer.questionId, normalise(`${answer.text}\n${answer.note ?? ""}`)]),
  );
  const kept: NewQuestionnaireFinding[] = [];
  for (const suggestion of output.suggestions) {
    const description = stored(suggestion.description);
    const impact = stored(suggestion.impact);
    const actionPlan = stored(suggestion.actionPlan);
    const rationale = stored(suggestion.rationale);
    if (!description || !impact || !actionPlan || !rationale) continue;
    if (!(VENDOR_RISK_LIKELIHOODS as readonly string[]).includes(suggestion.likelihood)) continue;
    if (!(VENDOR_RISK_SEVERITIES as readonly string[]).includes(suggestion.severity)) continue;
    const level = calculateRiskLevel(suggestion.likelihood, suggestion.severity);
    if (level === null) continue;
    if (suggestion.evidence.length === 0) continue;
    const holds = suggestion.evidence.every((entry) => {
      const quote = normalise(entry.quote);
      const text = textById.get(entry.questionId);
      return quote !== "" && text !== undefined && text.includes(quote);
    });
    if (!holds) continue;
    kept.push({
      risk_description: description,
      impact_description: impact,
      action_plan: actionPlan,
      likelihood: suggestion.likelihood as VendorRiskLikelihood,
      risk_severity: suggestion.severity as VendorRiskSeverity,
      risk_level: level,
      rationale,
      sources: suggestion.evidence.map((entry) => ({
        questionId: entry.questionId,
        quote: cleanText(entry.quote).trim(),
      })),
    });
  }
  return kept;
}

interface Known {
  risk_description: string | null;
  impact_description: string | null;
}

const tokensOf = (known: Known): Set<string> =>
  tokenise(`${known.risk_description ?? ""} ${known.impact_description ?? ""}`);

/**
 * The candidates that say something new: not what an active risk of the vendor says, not what
 * an earlier suggestion or research finding of the vendor says (whatever became of it, so a
 * dismissed one does not return), and not what a candidate kept before it says. The measure
 * and the thresholds are those of vendor research (services/vendorResearch/dedupe.ts).
 */
export function dropKnown(
  candidates: NewQuestionnaireFinding[],
  existingRisks: Known[],
  earlier: Known[],
): NewQuestionnaireFinding[] {
  const risks = existingRisks.map(tokensOf);
  const priors = earlier.map(tokensOf);
  const kept: NewQuestionnaireFinding[] = [];
  const keptTokens: Array<Set<string>> = [];
  for (const candidate of candidates) {
    const tokens = tokensOf(candidate);
    if (risks.some((other) => jaccard(tokens, other) >= ACTIVE_RISK_THRESHOLD)) continue;
    if (priors.some((other) => jaccard(tokens, other) >= PRIOR_FINDING_THRESHOLD)) continue;
    if (keptTokens.some((other) => jaccard(tokens, other) >= PRIOR_FINDING_THRESHOLD)) continue;
    kept.push(candidate);
    keptTokens.push(tokens);
  }
  return kept;
}

export interface AnalysisModel {
  model: ReturnType<typeof createModelFromKey>;
  /** The model's name as the provider knows it; stored with the analysis. */
  name: string;
}

export interface AnalysisDeps {
  /** The LLM key as a model, or null when the organization has no such key. */
  getModel: (llmKeyId: number, organizationId: number) => Promise<AnalysisModel | null>;
  generateImpl?: GenerateObjectImpl;
  now: () => Date;
}

const defaultDeps: AnalysisDeps = {
  getModel: async (llmKeyId, organizationId) => {
    const row = await getLLMKeyWithKeyByIdQuery(llmKeyId, organizationId);
    if (!row) return null;
    const key = row as unknown as LLMKeyRow;
    return { model: createModelFromKey(key), name: resolveModelId(key) };
  },
  now: () => new Date(),
};

async function notifyAssignee(
  organizationId: number,
  context: AnalysisContext,
  count: number,
): Promise<void> {
  if (context.assignee === null || count === 0) return;
  try {
    await sendInAppNotification(organizationId, {
      user_id: context.assignee,
      type: NotificationType.VENDOR_ASSESSMENT_ANALYSIS_READY,
      titleKey: "Suggested risks are ready",
      messageKey:
        'The AI analysis of the questionnaire of "{vendorName}" is ready. Suggested risks: {count}.',
      messageVars: { vendorName: context.vendor_name, count },
      entity_type: NotificationEntityType.VENDOR,
      entity_id: context.vendor_id,
      entity_name: context.vendor_name,
      action_url: assessmentPath(context.id),
      metadata: { assessment_id: context.id },
    });
  } catch (error) {
    logger.error(`Vendor assessment analysis: notice for assessment ${context.id} failed:`, error);
  }
}

/**
 * Runs the analysis of one round. It does nothing when the assessment has moved on: another
 * round was submitted, or another worker took the job. Every outcome is written to
 * `analysis`; nothing is thrown for a model that fails, so the queue does not repeat a call
 * that costs money. A person starts it again with the retry.
 */
export async function runAssessmentAnalysis(
  data: VendorAssessmentAnalysisJobData,
  deps: Partial<AnalysisDeps> = {},
): Promise<void> {
  const d: AnalysisDeps = { ...defaultDeps, ...deps };
  const { organizationId, assessmentId, round } = data;

  await inOrganizationQueryScope(organizationId, async () => {
    const context = await getAnalysisContextQuery(organizationId, assessmentId);
    if (!context) return;
    if (context.analysis.status !== "pending" || context.analysis.round !== round) return;

    const base = { round, stageStartedAt: d.now().toISOString() };
    const finish = (analysis: AssessmentAnalysis): Promise<boolean> =>
      setAnalysisQuery(organizationId, assessmentId, analysis, { from: ["running"] });

    const claimed = await setAnalysisQuery(
      organizationId,
      assessmentId,
      { status: "running", ...base },
      { from: ["pending"] },
    );
    if (!claimed) return;

    const keyId = context.llm_key_id ?? (await getNewestLlmKeyIdQuery(organizationId));
    const model = keyId === null ? null : await d.getModel(keyId, organizationId);
    if (!model) {
      await finish({ status: "ai_not_configured", ...base });
      return;
    }

    let candidates: NewQuestionnaireFinding[];
    try {
      const [rounds, files] = await Promise.all([
        getRoundAnswersQuery(organizationId, assessmentId, round),
        listPortalFilesQuery(organizationId, assessmentId),
      ]);
      const current = rounds.find((entry) => entry.round === round);
      if (!current) throw new Error("the round has no submitted answers");
      const before = rounds.find((entry) => entry.round === round - 1);
      const answers = buildAnalysisAnswers({
        questions: context.questions_snapshot,
        answers: current.answers as Record<string, IVendorAnswer>,
        previousAnswers: before ? (before.answers as Record<string, IVendorAnswer>) : null,
        files,
      });
      if (answers.length === 0) {
        candidates = [];
      } else {
        const nonce = newDelimiterNonce();
        const result = await generateObjectWithSelfCorrection(
          {
            model: model.model,
            schema: analysisOutputSchema,
            system: buildAnalysisSystemPrompt(nonce),
            prompt: buildAnalysisUserPrompt(
              { vendorName: context.vendor_name, aiAppName: context.ai_app_name, answers },
              nonce,
            ),
            temperature: 0.2,
            innerMaxRetries: 1,
            maxSelfCorrectionAttempts: 1,
            timeoutMs: CALL_TIMEOUT_MS,
          },
          d.generateImpl,
        );
        candidates = validSuggestions(result.object, answers);
      }
    } catch (error) {
      // The message only: never the prompt, the answers or the key.
      logger.warn(
        `Vendor assessment analysis failed for assessment ${assessmentId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      await finish({ status: "ai_failed", error: ANALYSIS_FAILED_MESSAGE, ...base });
      return;
    }

    const [existingRisks, earlier] = await Promise.all([
      getVendorRisksByVendorIdQuery(context.vendor_id, organizationId, "active"),
      getFindingsForVendorQuery(organizationId, context.vendor_id),
    ]);
    const kept = dropKnown(candidates, existingRisks, earlier).slice(0, MAX_AI_SUGGESTIONS);

    const done = await sequelize.transaction(async (transaction) => {
      const completed = await setAnalysisQuery(
        organizationId,
        assessmentId,
        {
          status: "complete",
          model: model.name,
          promptVersion: ANALYSIS_PROMPT_VERSION,
          suggestionCount: kept.length,
          ...base,
        },
        { from: ["running"], transaction },
      );
      // A newer submit or a retry took the analysis over: its suggestions are not stored twice.
      if (!completed) return false;
      await insertQuestionnaireFindingsQuery(
        { organizationId, vendorId: context.vendor_id, assessmentId, round, findings: kept },
        transaction,
      );
      return true;
    });
    if (!done) return;

    try {
      await appendToAuditLedger({
        organizationId,
        entryType: "event_log",
        userId: null,
        eventType: "Create",
        entityType: VENDOR_ASSESSMENT_ENTITY,
        entityId: assessmentId,
        description: `AI analysis of round ${round} stored ${kept.length} suggested risks (model ${model.name}, prompt ${ANALYSIS_PROMPT_VERSION})`,
      });
    } catch (error) {
      logger.error(`Vendor assessment analysis: ledger entry for ${assessmentId} failed:`, error);
    }
    await notifyAssignee(organizationId, context, kept.length);
  });
}

const RETRY_FROM: AnalysisStatus[] = ["off", "ai_failed", "ai_not_configured"];

/**
 * Queues the analysis of the submitted round again: after a failure, after a key was added,
 * or when the AI analysis was switched on after the vendor submitted. A pending or running
 * analysis can be started again only once it is old enough to be taken for lost.
 *
 * @throws NotFoundException when the organization has no such assessment
 * @throws ConflictException when the AI analysis is off, the assessment is not waiting for a
 *   decision, or its analysis is complete or still running
 */
export async function retryAssessmentAnalysis(
  organizationId: number,
  assessmentId: number,
  now: Date = new Date(),
): Promise<AssessmentAnalysis> {
  const context = await getAnalysisContextQuery(organizationId, assessmentId);
  if (!context)
    throw new NotFoundException("Assessment not found", "vendor_assessment", assessmentId);
  if (!(await isLlmAnalysisOn(organizationId))) {
    throw new ConflictException(
      "The AI analysis is switched off for vendor assessments",
      "vendor_assessment",
      "analysis",
    );
  }
  if (context.status !== "submitted") {
    throw new ConflictException(
      "Only a submitted assessment can be analysed",
      "vendor_assessment",
      "status",
    );
  }
  const { status, stageStartedAt } = context.analysis;
  const started = stageStartedAt ? Date.parse(stageStartedAt) : NaN;
  const lost =
    (status === "pending" || status === "running") &&
    (Number.isNaN(started) || now.getTime() - started > ANALYSIS_STALE_MS);
  if (!RETRY_FROM.includes(status) && !lost) {
    throw new ConflictException(
      status === "complete"
        ? "The AI analysis of this round is complete"
        : "The AI analysis is still running",
      "vendor_assessment",
      "analysis",
    );
  }
  const analysis: AssessmentAnalysis = {
    status: "pending",
    round: context.current_round,
    stageStartedAt: now.toISOString(),
  };
  const set = await setAnalysisQuery(organizationId, assessmentId, analysis, { from: [status] });
  if (!set) {
    throw new ConflictException(
      "The AI analysis is still running",
      "vendor_assessment",
      "analysis",
    );
  }
  await enqueueAssessmentAnalysis({ organizationId, assessmentId, round: context.current_round });
  return analysis;
}
