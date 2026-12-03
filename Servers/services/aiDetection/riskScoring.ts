/**
 * @fileoverview AI Governance Risk Score (AGRS) Engine
 *
 * Calculates a 0-100 governance score (higher = safer) across the governance
 * dimensions, with optional LLM enhancement for contextual analysis.
 *
 * The rule-based score is stored first and is what callers wait for. When LLM
 * analysis is configured it runs afterwards in the background and replaces
 * the stored score when it finishes (details.llm_status tracks it).
 *
 * Dimensions: Data sovereignty, Transparency, Security, Autonomy,
 * Supply chain, License, Accuracy
 *
 * @module services/aiDetection/riskScoring
 */

import logger from "../../utils/logger/fileLogger";
import {
  DimensionKey,
  DIMENSION_DEFINITIONS,
  DEFAULT_DIMENSION_WEIGHTS,
  BASE_PENALTIES,
  CONFIDENCE_MULTIPLIERS,
  RISK_LEVEL_MULTIPLIERS,
  HIGH_RISK_PROVIDERS,
  INVENTORY_FINDING_TYPES,
  getGradeForScore,
  LLM_ADJUSTMENT_CAP,
  LLM_RISK_SCORING_PROMPT,
  RiskGrade,
} from "../../config/riskScoringConfig";
import {
  getRiskScoringConfigQuery,
  getAllFindingsForScoringQuery,
  updateScanRiskScoreQuery,
  FindingForScoring,
} from "../../utils/aiDetectionRiskScoring.utils";
import { getLLMKeysWithKeyQuery } from "../../utils/llmKey.utils";
import { createModelFromKey, resolveModelId } from "../../advisor/llmModelFactory";
import { getProviderSpec } from "../../advisor/llmProviders";
import { randomUUID } from "crypto";
import {
  IServiceContext,
  LlmAnalysisStatus,
  VULNERABILITY_FINDING_TYPES,
} from "../../domain.layer/interfaces/i.aiDetection";

/** Pre-built Set for O(1) lookups in buildLLMPrompt */
const VULNERABILITY_FINDING_TYPES_SET = new Set<string>(VULNERABILITY_FINDING_TYPES);

// ============================================================================
// Types
// ============================================================================

export interface DimensionScore {
  score: number;
  penalty_count: number;
  top_contributors: string[];
}

export interface SuggestedRisk {
  risk_name: string;
  risk_description: string;
  risk_category: string[];
  ai_lifecycle_phase: string;
  likelihood: number;
  severity: number;
  impact: string;
  mitigation_plan: string;
  dimension: DimensionKey;
  finding_refs: string[];
}

export interface RiskScoreDetails {
  dimensions: Record<DimensionKey, DimensionScore>;
  llm_enhanced: boolean;
  llm_narrative: string | null;
  llm_recommendations: string[] | null;
  llm_adjustments: Record<DimensionKey, number> | null;
  llm_suggested_risks: SuggestedRisk[] | null;
  /** State of the background LLM analysis (absent on older scores) */
  llm_status?: LlmAnalysisStatus;
  /** Ties a background LLM write to the rule-based run that started it */
  llm_run_id?: string;
  /**
   * The rule-based grade before any LLM adjustment. Kept on the LLM write so
   * scans can be compared on the same basis (scan notifications' grade-drop
   * check). Absent on scores stored before it was recorded.
   */
  rule_grade?: RiskGrade;
}

export interface RiskScoreResult {
  score: number;
  grade: RiskGrade;
  label: string;
  details: RiskScoreDetails;
}

// ============================================================================
// Dimension Scoring Logic
// ============================================================================

/**
 * Determine which dimensions a finding contributes to.
 * Returns the applicable dimensions for penalty calculation.
 *
 * Inventory items (library, dependency, api_call, model_ref, rag_component,
 * agent) only contribute to dimensions when they have medium or high risk
 * level. Low-risk inventory items are informational and don't penalize any
 * dimension. Actual risk indicators (secrets, vulnerabilities) always
 * contribute regardless of risk level.
 */
function getDimensionsForFinding(finding: FindingForScoring): DimensionKey[] {
  const dimensions: DimensionKey[] = [];
  const { finding_type, provider, risk_level, suppressed, governance_status } = finding;

  // Suppressed (rule-matched) or manually marked as suppressed/accepted_risk
  // findings do not penalize any dimension.
  if (
    suppressed === true ||
    governance_status === "suppressed" ||
    governance_status === "accepted_risk"
  ) {
    return dimensions;
  }

  const isInventory = INVENTORY_FINDING_TYPES.has(finding_type);
  const hasElevatedRisk = risk_level === "high" || risk_level === "medium";

  // Inventory items only penalize dimensions when risk is elevated
  if (isInventory && !hasElevatedRisk) {
    return dimensions;
  }

  // Data sovereignty: api_call to cloud providers, rag_component
  if (finding_type === "api_call" && provider && HIGH_RISK_PROVIDERS.has(provider)) {
    dimensions.push("data_sovereignty");
  }
  if (finding_type === "rag_component") {
    dimensions.push("data_sovereignty");
  }

  // Transparency: model_ref, undocumented libraries
  if (finding_type === "model_ref") {
    dimensions.push("transparency");
  }
  if (finding_type === "library") {
    dimensions.push("transparency");
  }

  // Security: secrets, api_call without secure patterns
  if (finding_type === "secret") {
    dimensions.push("security");
  }
  if (finding_type === "api_call") {
    dimensions.push("security");
  }

  // Autonomy: agents
  if (finding_type === "agent") {
    dimensions.push("autonomy");
  }

  // Supply chain: dependencies, libraries, api_calls
  if (finding_type === "dependency" || finding_type === "library" || finding_type === "api_call") {
    dimensions.push("supply_chain");
  }

  // Vulnerability findings — always penalize regardless of risk level
  if (finding_type === "prompt_injection") {
    dimensions.push("security", "data_sovereignty");
  }
  if (finding_type === "pii_exposure") {
    dimensions.push("data_sovereignty", "security");
  }
  if (finding_type === "excessive_agency") {
    dimensions.push("autonomy", "security");
  }
  if (finding_type === "jailbreak_risk") {
    dimensions.push("security", "transparency");
  }
  if (finding_type === "training_data_poisoning") {
    dimensions.push("security", "supply_chain");
  }
  if (finding_type === "model_dos") {
    dimensions.push("security", "autonomy");
  }
  if (finding_type === "supply_chain") {
    dimensions.push("supply_chain", "security");
  }
  if (finding_type === "insecure_plugin") {
    dimensions.push("security", "autonomy");
  }
  if (finding_type === "overreliance") {
    dimensions.push("autonomy", "transparency");
  }
  if (finding_type === "model_theft") {
    dimensions.push("security", "data_sovereignty");
  }

  return dimensions;
}

/**
 * Calculate the penalty for a single finding in a given dimension.
 */
function calculatePenalty(finding: FindingForScoring): number {
  const basePenalty = BASE_PENALTIES[finding.finding_type] || 3;
  const confidenceMultiplier = CONFIDENCE_MULTIPLIERS[finding.confidence] || 0.6;
  const riskMultiplier = RISK_LEVEL_MULTIPLIERS[finding.risk_level] || 0.6;

  return basePenalty * confidenceMultiplier * riskMultiplier;
}

/**
 * Calculate dimension scores from findings.
 */
export function calculateDimensionScores(
  findings: FindingForScoring[],
): Record<DimensionKey, DimensionScore> {
  const scores: Record<DimensionKey, DimensionScore> = {} as Record<DimensionKey, DimensionScore>;

  // Initialize all dimensions at 100
  for (const dim of DIMENSION_DEFINITIONS) {
    scores[dim.key] = {
      score: 100,
      penalty_count: 0,
      top_contributors: [],
    };
  }

  // No findings = perfect score
  if (findings.length === 0) {
    return scores;
  }

  // Track penalties per dimension for contributor ranking
  const dimensionPenalties: Record<
    DimensionKey,
    { finding: FindingForScoring; penalty: number }[]
  > = {} as Record<DimensionKey, { finding: FindingForScoring; penalty: number }[]>;
  for (const dim of DIMENSION_DEFINITIONS) {
    dimensionPenalties[dim.key] = [];
  }

  // Calculate penalties for each finding
  for (const finding of findings) {
    const penalty = calculatePenalty(finding);
    const dimensions = getDimensionsForFinding(finding);

    for (const dimKey of dimensions) {
      scores[dimKey].penalty_count++;
      dimensionPenalties[dimKey].push({ finding, penalty });
    }
  }

  // Calculate final scores per dimension using diminishing returns.
  // The first findings in a dimension have the most impact; additional findings
  // contribute less. This prevents large repos from always scoring 0.
  // Formula: effective_penalty = raw_penalty * (1 / (1 + decay * index))
  // where findings are sorted by penalty descending, so highest-risk findings
  // get the full weight and lower-risk ones are dampened.
  // Decay of 0.25 ensures that after ~10 findings, each additional finding
  // contributes less than 30% of its raw penalty.
  const DIMINISHING_DECAY = 0.25;

  for (const dim of DIMENSION_DEFINITIONS) {
    const penalties = dimensionPenalties[dim.key];

    // Sort by penalty descending so the most important findings keep full weight
    const sortedPenalties = [...penalties].sort((a, b) => b.penalty - a.penalty);
    let totalPenalty = 0;
    for (let i = 0; i < sortedPenalties.length; i++) {
      const diminishingFactor = 1 / (1 + DIMINISHING_DECAY * i);
      totalPenalty += sortedPenalties[i].penalty * diminishingFactor;
    }

    // Cap the maximum penalty at 85 points — even the worst dimension keeps
    // some score so the overall picture remains meaningful
    totalPenalty = Math.min(totalPenalty, 85);
    scores[dim.key].score = Math.max(0, Math.round((100 - totalPenalty) * 100) / 100);

    // Get top 3 contributors (highest penalty findings)
    const sorted = [...penalties].sort((a, b) => b.penalty - a.penalty);
    scores[dim.key].top_contributors = sorted.slice(0, 3).map((p) => {
      const conf = p.finding.confidence;
      const provider = p.finding.provider ? ` (${p.finding.provider})` : "";
      return `${p.finding.name}${provider} [${conf}]`;
    });
  }

  return scores;
}

/**
 * Compute overall score from dimension scores and weights.
 */
function computeOverallScore(
  dimensionScores: Record<DimensionKey, DimensionScore>,
  weights: Record<DimensionKey, number>,
): number {
  let total = 0;
  for (const dim of DIMENSION_DEFINITIONS) {
    const weight = weights[dim.key] ?? DEFAULT_DIMENSION_WEIGHTS[dim.key];
    total += weight * dimensionScores[dim.key].score;
  }
  return Math.round(total * 100) / 100;
}

// ============================================================================
// LLM Enhancement
// ============================================================================

// Module-level cached dynamic imports to avoid re-importing on every call (Fix 8)
let _generateText: (typeof import("ai"))["generateText"] | null = null;
async function getGenerateText() {
  if (!_generateText) {
    const mod = await import("ai");
    _generateText = mod.generateText;
  }
  return _generateText;
}

// Validation sets for LLM suggested risks (Fix 7 -- hoisted to module scope)
const VALID_CATEGORIES = new Set([
  "Strategic risk",
  "Operational risk",
  "Compliance risk",
  "Financial risk",
  "Cybersecurity risk",
  "Reputational risk",
  "Legal risk",
  "Technological risk",
  "Third-party/vendor risk",
  "Environmental risk",
  "Human resources risk",
  "Geopolitical risk",
  "Fraud risk",
  "Data privacy risk",
  "Health and safety risk",
]);
const VALID_PHASES = new Set([
  "Problem definition & planning",
  "Data collection & processing",
  "Model development & training",
  "Model validation & testing",
  "Deployment & integration",
  "Monitoring & maintenance",
  "Decommissioning & retirement",
]);
const VALID_DIMENSIONS = new Set<string>(DIMENSION_DEFINITIONS.map((d) => d.key));

/**
 * Build the LLM prompt from findings and dimension scores.
 */
function buildLLMPrompt(
  repositoryName: string,
  findings: FindingForScoring[],
  dimensionScores: Record<DimensionKey, DimensionScore>,
): string {
  // Summary by type
  const byType: Record<string, number> = {};
  const byConfidence: Record<string, number> = {};
  const byRiskLevel: Record<string, number> = {};
  for (const f of findings) {
    byType[f.finding_type] = (byType[f.finding_type] || 0) + 1;
    byConfidence[f.confidence] = (byConfidence[f.confidence] || 0) + 1;
    byRiskLevel[f.risk_level] = (byRiskLevel[f.risk_level] || 0) + 1;
  }

  const findingsSummary = [
    `By type: ${Object.entries(byType)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ")}`,
    `By confidence: ${Object.entries(byConfidence)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ")}`,
    `By risk level: ${Object.entries(byRiskLevel)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ")}`,
  ].join("\n");

  // Top 10 findings
  const topFindings = findings
    .slice(0, 10)
    .map((f, i) => {
      const provider = f.provider ? ` (provider: ${f.provider})` : "";
      const license = f.license_risk ? ` [license_risk: ${f.license_risk}]` : "";
      return `${i + 1}. [${f.finding_type}] ${f.name}${provider} - confidence: ${f.confidence}, risk: ${f.risk_level}${license}`;
    })
    .join("\n");

  // Dimension scores
  const dimScores = DIMENSION_DEFINITIONS.map(
    (d) =>
      `${d.label}: ${dimensionScores[d.key].score}/100 (${dimensionScores[d.key].penalty_count} penalties)`,
  ).join("\n");

  // Vulnerability findings summary -- use the canonical VULNERABILITY_FINDING_TYPES set
  const vulnFindings = findings.filter((f) => VULNERABILITY_FINDING_TYPES_SET.has(f.finding_type));
  const vulnerabilityFindings =
    vulnFindings.length > 0
      ? vulnFindings
          .map(
            (f, i) =>
              `${i + 1}. [${f.finding_type}] ${f.name} - confidence: ${f.confidence}, risk: ${f.risk_level}`,
          )
          .join("\n")
      : "No LLM vulnerability findings detected.";

  return LLM_RISK_SCORING_PROMPT.replace("{{repository_name}}", repositoryName)
    .replace("{{total_findings}}", String(findings.length))
    .replace("{{findings_summary}}", findingsSummary)
    .replace("{{top_findings}}", topFindings)
    .replace("{{vulnerability_findings}}", vulnerabilityFindings)
    .replace("{{dimension_scores}}", dimScores);
}

/**
 * Providers whose model this scorer still builds itself: OpenAI on the
 * Responses API, Anthropic on its own URL. Every other registry provider,
 * OpenRouter and Custom included, goes through the registry.
 */
const SCORER_BUILT_PROVIDERS = new Set(["Anthropic", "OpenAI"]);

/**
 * Resolve the LLM key and create the appropriate SDK model instance. (Fix 7)
 * Exported so vulnerabilityAnalyzer can reuse the same provider resolution logic.
 */
export async function resolveLLMModel(
  llmKeyId: number,
  organizationId: number,
): Promise<{ model: Parameters<(typeof import("ai"))["generateText"]>[0]["model"] } | null> {
  const keys = await getLLMKeysWithKeyQuery(organizationId);
  const llmKey = keys.find((k: { id: number }) => k.id === llmKeyId);
  if (!llmKey || !llmKey.key) {
    logger.warn(`LLM key ${llmKeyId} not found for tenant ${organizationId}, skipping enhancement`);
    return null;
  }

  // Registry providers go through the registry: their own URL (the registry
  // default when the row has none), model default, SDK and custom headers.
  const spec = getProviderSpec(llmKey.name);
  if (spec && !SCORER_BUILT_PROVIDERS.has(spec.name)) {
    return {
      model: createModelFromKey({
        name: llmKey.name,
        key: llmKey.key,
        url: llmKey.url || spec.defaultUrl,
        model: llmKey.model,
        custom_headers: llmKey.custom_headers,
      }),
    };
  }

  // Anthropic, OpenAI and free-form legacy names keep this scorer's
  // historical behaviour: substring detection, its own URL, the OpenAI
  // Responses API and its gpt-4 default. Anthropic takes the registry default.
  const providerName = (llmKey.name || "").toLowerCase();
  const isAnthropic = providerName.includes("anthropic");
  let baseURL: string;
  if (isAnthropic) {
    baseURL = llmKey.url || "https://api.anthropic.com/v1";
  } else if (providerName.includes("openrouter")) {
    baseURL = llmKey.url || "https://openrouter.ai/api/v1/";
  } else {
    baseURL = llmKey.url || "https://api.openai.com/v1/";
  }

  return {
    model: createModelFromKey(
      {
        name: isAnthropic ? "Anthropic" : "OpenAI",
        key: llmKey.key,
        url: baseURL,
        model: isAnthropic
          ? resolveModelId({ name: "Anthropic", model: llmKey.model })
          : llmKey.model || "gpt-4",
      },
      { openAiApi: "responses" },
    ),
  };
}

/**
 * Parse and validate the LLM's JSON scoring response. (Fix 7)
 * Returns null if the response is invalid or cannot be parsed.
 */
function parseLLMScoringResponse(text: string): {
  adjustments: Record<DimensionKey, number>;
  narrative: string;
  recommendations: string[];
  correlations: string[];
  suggested_risks: SuggestedRisk[];
} | null {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    logger.warn("LLM response did not contain valid JSON for risk scoring");
    return null;
  }

  // Fix 6: Validate the parsed structure before using it
  const parsed: unknown = JSON.parse(jsonMatch[0]);

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as Record<string, unknown>).adjustments !== "object"
  ) {
    logger.warn("LLM response JSON does not match expected structure for risk scoring");
    return null;
  }

  const response = parsed as Record<string, unknown>;

  // Validate and cap adjustments
  const adjustments: Record<DimensionKey, number> = {} as Record<DimensionKey, number>;
  const rawAdjustments = response.adjustments as Record<string, unknown>;
  for (const dim of DIMENSION_DEFINITIONS) {
    const adj = Number(rawAdjustments?.[dim.key]) || 0;
    adjustments[dim.key] = Math.max(-LLM_ADJUSTMENT_CAP, Math.min(LLM_ADJUSTMENT_CAP, adj));
  }

  // Parse and validate suggested risks
  const suggestedRisks: SuggestedRisk[] = [];
  const rawSuggestedRisks = response.suggested_risks;
  if (Array.isArray(rawSuggestedRisks)) {
    for (const raw of rawSuggestedRisks.slice(0, 5)) {
      try {
        const name = String(raw.risk_name || "").trim();
        const description = String(raw.risk_description || "").trim();
        if (name.length < 5 || name.length > 255 || !description) continue;

        const categories = Array.isArray(raw.risk_category)
          ? raw.risk_category.map(String).filter((c: string) => VALID_CATEGORIES.has(c))
          : [];
        if (categories.length === 0) continue;

        const phase = String(raw.ai_lifecycle_phase || "");
        if (!VALID_PHASES.has(phase)) continue;

        const dimension = String(raw.dimension || "");
        if (!VALID_DIMENSIONS.has(dimension)) continue;

        suggestedRisks.push({
          risk_name: name,
          risk_description: description,
          risk_category: categories,
          ai_lifecycle_phase: phase,
          likelihood: Math.max(1, Math.min(5, Math.round(Number(raw.likelihood) || 3))),
          severity: Math.max(1, Math.min(5, Math.round(Number(raw.severity) || 3))),
          impact: String(raw.impact || ""),
          mitigation_plan: String(raw.mitigation_plan || ""),
          dimension: dimension as DimensionKey,
          finding_refs: Array.isArray(raw.finding_refs) ? raw.finding_refs.map(String) : [],
        });
      } catch {
        // Skip invalid suggestion
      }
    }
  }

  const rawRecommendations = response.recommendations;
  const rawCorrelations = response.correlations;

  return {
    adjustments,
    narrative: String(response.narrative || ""),
    recommendations: Array.isArray(rawRecommendations)
      ? rawRecommendations.map(String).slice(0, 5)
      : [],
    correlations: Array.isArray(rawCorrelations) ? rawCorrelations.map(String).slice(0, 5) : [],
    suggested_risks: suggestedRisks,
  };
}

/**
 * Call the LLM for enhanced scoring.
 * Delegates to resolveLLMModel for key/SDK setup and parseLLMScoringResponse for response validation.
 */
async function enhanceWithLLM(
  repositoryName: string,
  findings: FindingForScoring[],
  dimensionScores: Record<DimensionKey, DimensionScore>,
  llmKeyId: number,
  organizationId: number,
): Promise<{
  adjustments: Record<DimensionKey, number>;
  narrative: string;
  recommendations: string[];
  correlations: string[];
  suggested_risks: SuggestedRisk[];
} | null> {
  try {
    const resolved = await resolveLLMModel(llmKeyId, organizationId);
    if (!resolved) return null;

    const prompt = buildLLMPrompt(repositoryName, findings, dimensionScores);
    const generateText = await getGenerateText();

    const result = await generateText({
      model: resolved.model,
      prompt,
      abortSignal: AbortSignal.timeout(LLM_ANALYSIS_TIMEOUT_MS),
    });

    return parseLLMScoringResponse(result.text.trim());
  } catch (error) {
    logger.error("LLM enhancement failed for risk scoring:", error);
    return null;
  }
}

// ============================================================================
// Main Entry Point
// ============================================================================

/** Upper bound for one LLM scoring call, so a hung provider can't leave it pending */
export const LLM_ANALYSIS_TIMEOUT_MS = 2 * 60 * 1000;

/**
 * A "pending" LLM analysis older than this is reported as failed. Covers a
 * server restart while the background analysis was running.
 */
export const LLM_PENDING_STALE_MS = 10 * 60 * 1000;

/**
 * The LLM status to report for a stored score: a pending analysis that has
 * been running longer than LLM_PENDING_STALE_MS is reported as failed.
 */
export function effectiveLlmStatus(
  status: LlmAnalysisStatus | undefined,
  calculatedAt: Date | string | null | undefined,
  now: number = Date.now(),
): LlmAnalysisStatus | undefined {
  if (status !== "pending" || !calculatedAt) return status;
  const started = new Date(calculatedAt).getTime();
  if (Number.isNaN(started)) return status;
  return now - started > LLM_PENDING_STALE_MS ? "failed" : status;
}

/**
 * Whether a recalculation must wait for the background LLM analysis. A new
 * run while one is pending would start a second paid LLM call and orphan
 * the first one (its run id no longer matches, so its result is dropped).
 * `status` must be the effective status (see effectiveLlmStatus), so an
 * analysis that went stale no longer blocks a recalculation.
 */
export function isLlmAnalysisPending(status: LlmAnalysisStatus | undefined): boolean {
  return status === "pending";
}

interface RuleBasedScore {
  result: RiskScoreResult;
  findings: FindingForScoring[];
  dimensionScores: Record<DimensionKey, DimensionScore>;
  weights: Record<DimensionKey, number>;
  llmKeyId: number | null;
}

function perfectDimensionScores(): Record<DimensionKey, DimensionScore> {
  const dimensions = {} as Record<DimensionKey, DimensionScore>;
  for (const dim of DIMENSION_DEFINITIONS) {
    dimensions[dim.key] = { score: 100, penalty_count: 0, top_contributors: [] };
  }
  return dimensions;
}

/**
 * Calculate the rule-based score from the scan's findings and store it.
 * When LLM analysis is configured and there is something to analyse, the
 * stored details carry llm_status "pending" and a run id.
 */
async function calculateRuleBasedScore(
  scanId: number,
  ctx: IServiceContext,
): Promise<RuleBasedScore> {
  // Suppressed and accepted findings are excluded from scoring and LLM input
  const allFindings = await getAllFindingsForScoringQuery(scanId, ctx.organizationId);
  const findings = allFindings.filter(
    (f) =>
      f.suppressed !== true &&
      f.governance_status !== "suppressed" &&
      f.governance_status !== "accepted_risk",
  );

  const config = await getRiskScoringConfigQuery(ctx.organizationId);
  const weights = config?.dimension_weights ?? DEFAULT_DIMENSION_WEIGHTS;
  const llmKeyId = config?.llm_enabled && config.llm_key_id ? config.llm_key_id : null;

  // No findings = perfect score, nothing for the LLM to analyse
  const dimensionScores =
    findings.length === 0 ? perfectDimensionScores() : calculateDimensionScores(findings);
  const overallScore = findings.length === 0 ? 100 : computeOverallScore(dimensionScores, weights);
  const { grade, label } = getGradeForScore(overallScore);

  const runLlm = llmKeyId !== null && findings.length > 0;
  const details: RiskScoreDetails = {
    dimensions: dimensionScores,
    llm_enhanced: false,
    llm_narrative: null,
    llm_recommendations: null,
    llm_adjustments: null,
    llm_suggested_risks: null,
    llm_status: runLlm ? "pending" : "off",
    ...(runLlm ? { llm_run_id: randomUUID() } : {}),
    rule_grade: grade,
  };

  await updateScanRiskScoreQuery(scanId, overallScore, grade, details, ctx.organizationId);
  logger.info(`Rule-based score for scan ${scanId}: ${overallScore} (${grade})`);

  return {
    result: { score: overallScore, grade, label, details },
    findings,
    dimensionScores,
    weights,
    llmKeyId: runLlm ? llmKeyId : null,
  };
}

/**
 * Run the LLM analysis for a stored rule-based score and store the enhanced
 * score. If the analysis fails, the rule-based score stays and llm_status
 * becomes "failed". The write only applies while the stored score still
 * belongs to the same run (a recalculation in the meantime wins).
 */
async function applyLLMAnalysis(
  scanId: number,
  repositoryName: string,
  ctx: IServiceContext,
  rule: RuleBasedScore,
): Promise<RiskScoreResult> {
  const runId = rule.result.details.llm_run_id;
  const llmResult = rule.llmKeyId
    ? await enhanceWithLLM(
        repositoryName,
        rule.findings,
        rule.dimensionScores,
        rule.llmKeyId,
        ctx.organizationId,
      )
    : null;

  if (!llmResult) {
    const details: RiskScoreDetails = { ...rule.result.details, llm_status: "failed" };
    await updateScanRiskScoreQuery(
      scanId,
      rule.result.score,
      rule.result.grade,
      details,
      ctx.organizationId,
      runId,
    );
    logger.warn(`LLM analysis did not finish for scan ${scanId}; rule-based score kept`);
    return { ...rule.result, details };
  }

  // Positive adjustment = more risk = lower score
  const dimensionScores = {} as Record<DimensionKey, DimensionScore>;
  for (const dim of DIMENSION_DEFINITIONS) {
    const base = rule.dimensionScores[dim.key];
    const adj = llmResult.adjustments[dim.key] || 0;
    dimensionScores[dim.key] = {
      ...base,
      score: Math.max(0, Math.min(100, base.score - adj)),
    };
  }

  const overallScore = computeOverallScore(dimensionScores, rule.weights);
  const { grade, label } = getGradeForScore(overallScore);
  const details: RiskScoreDetails = {
    dimensions: dimensionScores,
    llm_enhanced: true,
    llm_narrative: llmResult.narrative,
    llm_recommendations: llmResult.recommendations,
    llm_adjustments: llmResult.adjustments,
    llm_suggested_risks: llmResult.suggested_risks,
    llm_status: "done",
    llm_run_id: runId,
    // The LLM write replaces the whole details object: carry the rule-based grade over.
    rule_grade: rule.result.details.rule_grade,
  };

  await updateScanRiskScoreQuery(scanId, overallScore, grade, details, ctx.organizationId, runId);
  logger.info(`LLM-enhanced score for scan ${scanId}: ${overallScore} (${grade})`);

  return { score: overallScore, grade, label, details };
}

/**
 * Calculate and store the governance score for a completed scan.
 *
 * Stores the rule-based score and returns it. When LLM analysis is configured
 * it continues in the background; the scan details page polls for the result.
 * Never throws: returns null if the rule-based score could not be stored.
 */
export async function calculateAndStoreRiskScore(
  scanId: number,
  repositoryName: string,
  ctx: IServiceContext,
): Promise<RiskScoreResult | null> {
  let rule: RuleBasedScore;
  try {
    logger.info(`Calculating governance score for scan ${scanId}, tenant ${ctx.organizationId}`);
    rule = await calculateRuleBasedScore(scanId, ctx);
  } catch (error) {
    logger.error(`Failed to calculate governance score for scan ${scanId}:`, error);
    return null;
  }

  if (rule.result.details.llm_status === "pending") {
    applyLLMAnalysis(scanId, repositoryName, ctx, rule).catch(async (error) => {
      logger.error(`Background LLM analysis failed for scan ${scanId}:`, error);
      try {
        await updateScanRiskScoreQuery(
          scanId,
          rule.result.score,
          rule.result.grade,
          { ...rule.result.details, llm_status: "failed" },
          ctx.organizationId,
          rule.result.details.llm_run_id,
        );
      } catch (writeError) {
        logger.error(`Could not record failed LLM analysis for scan ${scanId}:`, writeError);
      }
    });
  }

  return rule.result;
}
