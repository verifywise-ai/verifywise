/**
 * Runs the AI analysis of one file for a user and stores it.
 *
 * Shared by POST /api/evidence-ai/analyze/:fileId (controllers/evidenceAi.ctrl.ts)
 * and the "analyze and match" job of framework evidence suggestions, so both
 * apply the same rules: an LLM key is required, another member's analysis is
 * not replaced when either side is private (isAnalysisReplaceBlocked), a file
 * with no extractable text is refused, and a public analysis's suggested EU AI
 * Act / ISO 42001 control links are applied unless applyControlLinks is
 * false (the job passes false, and storeFallback false).
 *
 * File access is the caller's job: pass only ids the user may read. The
 * route checks it with requireFileAccess; the job only passes ids from
 * getUnanalyzedProjectFileIdsQuery, which filters them with
 * buildFileAccessFilter.
 *
 * The queries here take no transaction: under RLS enforcement they run in
 * the caller's organization-scoped transaction, the request's or the one the
 * job opens (runner.ts), through enableRlsQueryScoping.
 */

import { sequelize } from "../database/db";
import logger from "../utils/logger/fileLogger";
import {
  upsertAnalysisQuery,
  getAnalysisAuthorQuery,
  isAnalysisReplaceBlocked,
  applySuggestionsQuery,
} from "../utils/evidenceAi.utils";
import { parseDocument, isSupportedMimeType } from "../advisor/parsers";
import { trackAIContent } from "../middleware/aiContentTracker.middleware";
import { analyzeEvidence, type AnalyzerResult } from "../advisor/evidenceAnalyzer/analyzer.service";
import { resolveFileContent } from "./storage";
import { notVendorEvidence } from "../utils/files/vendorEvidence";
import { getLLMKeysWithKeyQuery, getLLMProviderUrl } from "../utils/llmKey.utils";
import type { LLMProvider } from "../domain.layer/interfaces/i.llmKey";
import type {
  QualityGrade,
  IQualityScore,
  IQualityRationale,
} from "../domain.layer/interfaces/i.evidenceAi";

/** The values evidence_ai_analysis.visibility holds (add-ai-visibility-columns). */
export const ANALYSIS_VISIBILITIES = ["public", "private"] as const;
export type AnalysisVisibility = (typeof ANALYSIS_VISIBILITIES)[number];

/**
 * Why no grade was produced.
 *
 * The analysis refuses an organization with no key long before the heuristic
 * path, so "no LLM key" is never the reason there — the key exists and the
 * call failed. Saying otherwise sent a user who had just configured a key back
 * to configure it again (reported 2026-07-29, where the real cause was a
 * provider returning the object wrapped in prose).
 *
 * getAnalysis serves stored rows, including ones written before the analysis
 * required a key, so the keyless wording still has a caller.
 */
export const NO_KEY_MESSAGE = "AI grading unavailable — no LLM key";
const gradingFailedMessage = (reason: string) =>
  `AI grading unavailable — ${reason || "the LLM call failed"}`;

/**
 * No-LLM-key / LLM-failure fallback. Extracts a deterministic summary and
 * candidate findings (no LLM required) but does NOT fabricate a quality grade —
 * all quality judgement comes from the LLM only. quality_score dims and the
 * overall grade are null, with an explanatory message.
 */
function buildHeuristicResult(documentText: string): {
  summary: string;
  keyFindings: string[];
  complianceAreas: string[];
  qualityScore: null;
  overallGrade: null;
  message: string;
  suggestions: Array<{
    control_id: number;
    control_title: string;
    framework_type: string;
    match_score: number;
    matched_areas: string[];
  }>;
} {
  const complianceKeywords = [
    "risk",
    "audit",
    "compliance",
    "control",
    "policy",
    "regulation",
    "GDPR",
    "ISO",
    "NIST",
    "EU AI Act",
    "security",
    "privacy",
    "assessment",
    "monitoring",
    "incident",
    "training",
    "transparency",
    "accountability",
    "fairness",
    "robustness",
    "data protection",
  ];
  const foundAreas = complianceKeywords.filter((kw) =>
    documentText.toLowerCase().includes(kw.toLowerCase()),
  );
  const sentences = documentText.split(/[.!?]+/).filter((s) => s.trim().length > 20);
  const findingPatterns =
    /\b(must|shall|should|require|recommend|ensure|implement|maintain|document|verify)\b/i;
  const keyFindings = sentences
    .filter((s) => findingPatterns.test(s))
    .slice(0, 10)
    .map((s) => s.trim());
  const summary =
    documentText.length > 500 ? documentText.substring(0, 500).trim() + "..." : documentText.trim();

  return {
    summary,
    keyFindings,
    complianceAreas: foundAreas,
    qualityScore: null,
    overallGrade: null,
    // Overwritten by the caller with the real failure reason; this stands only
    // if buildHeuristicResult ever runs somewhere a key genuinely is absent.
    message: NO_KEY_MESSAGE,
    suggestions: [],
  };
}

/**
 * Map mime type → parse fidelity hint for reliability scoring.
 */
function inferParseFidelity(fileType: string): "high" | "medium" | "low" | undefined {
  const t = fileType.toLowerCase();
  if (
    t.includes("officedocument.wordprocessing") ||
    t.includes("text/plain") ||
    t.includes("text/markdown") ||
    t.includes("text/html")
  ) {
    return "high";
  }
  if (t.includes("pdf")) return "medium";
  if (t.includes("image")) return "low";
  return undefined;
}

export interface AnalyzeFileInput {
  fileId: number;
  organizationId: number;
  userId: number | null;
  visibility: AnalysisVisibility;
  /** The caller may replace anyone's analysis (file.admin). */
  canOverride: boolean;
  /**
   * Turn a public analysis's suggested EU AI Act / ISO 42001 links into
   * file_entity_links, as the analyze button does (default true). False for
   * a user without framework.edit and for callers that must never link a file without a person
   * accepting it, such as framework evidence suggestions' batch analysis.
   */
  applyControlLinks?: boolean;
  /**
   * Store the heuristic-v1 result when the model call fails, as the analyze
   * button always has (default true). False returns analysis_failed and
   * stores nothing, for a batch that should retry later instead of keeping
   * an analysis without a grade.
   */
  storeFallback?: boolean;
}

export type AnalyzeFileOutcome =
  | { kind: "no_llm_key" }
  | { kind: "not_found" }
  /** Another member's analysis may not be replaced; `visibility` is the stored one's. */
  | { kind: "replace_blocked"; visibility: string | undefined }
  | { kind: "no_text" }
  /** The model call failed and storeFallback was false: nothing was stored. */
  | { kind: "analysis_failed"; reason: string }
  | {
      kind: "analyzed";
      analysis: Record<string, unknown>;
      /** Not persisted; returned to the caller of the analysis only. */
      qualityRationale: IQualityRationale | null;
      /** Set only on the no-grade fallback path. */
      message: string | null;
    };

/**
 * Analyze one file and store the result. A database error throws; an LLM
 * failure falls back to heuristic-v1 (summary and findings, no grade).
 */
export async function analyzeFileForUser(input: AnalyzeFileInput): Promise<AnalyzeFileOutcome> {
  const { fileId, organizationId, userId, visibility } = input;
  const applyControlLinks = input.applyControlLinks ?? true;

  // ---- LLM key required ------------------------------------------
  // A DB error here surfaces as a 500 (previously it was swallowed into a
  // heuristic-v1 200 fallback) — documented tradeoff.
  const clients = await getLLMKeysWithKeyQuery(organizationId);
  if (clients.length === 0) return { kind: "no_llm_key" };

  // ---- File metadata + content ---------------------------------
  const [fileRows] = await sequelize.query(
    `SELECT id, filename, type FROM files
     WHERE id = :fileId AND organization_id = :organizationId
       AND ${notVendorEvidence("")}`,
    { replacements: { fileId, organizationId } },
  );
  const file = (fileRows as any[])[0];
  if (!file) return { kind: "not_found" };

  // Another member's analysis is not replaced when either side is private
  // (isAnalysisReplaceBlocked); file.admin may override. Checked before the
  // LLM call so a refused request spends no AI credits, and again in the
  // write in case the row changed meanwhile.
  const replaceGuard = { userId, visibility, canOverride: input.canOverride };
  const existing = await getAnalysisAuthorQuery(fileId, organizationId);
  if (isAnalysisReplaceBlocked(existing, replaceGuard)) {
    return { kind: "replace_blocked", visibility: existing?.visibility };
  }

  const [contentRows] = await sequelize.query(
    `SELECT content, storage_provider, storage_key, octet_length(content) AS size_bytes,
            uploaded_time AS upload_date
     FROM files WHERE id = :fileId AND organization_id = :organizationId
       AND ${notVendorEvidence("")}`,
    { replacements: { fileId, organizationId } },
  );
  const contentRow = (contentRows as any[])[0];

  // Bytes may live in the content column (default) or external storage.
  const storedContent = await resolveFileContent(contentRow ?? {});
  const sizeBytes = contentRow?.size_bytes ?? storedContent?.length ?? null;

  // Optional expiry from evidence row, if linked.
  let expiryDate: string | null = null;
  try {
    // The tables are optional. Checked first: inside a transaction (an RLS
    // scope) a query on a missing table aborts every later query with it.
    const [present] = await sequelize.query(
      `SELECT to_regclass('evidence') IS NOT NULL
              AND to_regclass('evidence_files') IS NOT NULL AS ok`,
    );
    if ((present as Array<{ ok: boolean }>)[0]?.ok) {
      const [eviRows] = await sequelize.query(
        `SELECT e.expiry_date
         FROM evidence e
         JOIN evidence_files ef ON ef.evidence_id = e.id
         WHERE ef.file_id = :fileId AND e.organization_id = :organizationId
         LIMIT 1`,
        { replacements: { fileId, organizationId } },
      );
      if ((eviRows as any[]).length > 0) {
        expiryDate = (eviRows as any[])[0].expiry_date ?? null;
      }
    }
  } catch {
    // Non-critical: the analysis goes on without an expiry date.
  }

  let documentText = "";
  if (storedContent) {
    const buffer = Buffer.isBuffer(storedContent) ? storedContent : Buffer.from(storedContent);
    if (isSupportedMimeType(file.type)) {
      const parsed = await parseDocument(buffer, file.type);
      documentText = parsed.text;
    } else {
      documentText = buffer.toString("utf-8");
    }
  }
  if (!documentText || documentText.trim().length === 0) return { kind: "no_text" };

  // ---- Run the analyzer ------------------------------------------
  let analyzerResult: AnalyzerResult | null = null;
  let usedFallback = false;
  let fallbackReason = "";

  try {
    const llmKey = clients[0];
    const baseURL = llmKey.url || getLLMProviderUrl(llmKey.name as LLMProvider);
    analyzerResult = await analyzeEvidence({
      documentText,
      filename: file.filename,
      fileType: file.type,
      fileSizeBytes: sizeBytes,
      uploadDate: contentRow?.upload_date ?? null,
      expiryDate,
      parseFidelity: inferParseFidelity(file.type),
      llmKey: {
        apiKey: llmKey.key || "",
        baseURL,
        model: llmKey.model,
        provider: llmKey.name as LLMProvider,
        headers: llmKey.custom_headers || undefined,
      },
    });
  } catch (llmErr) {
    logger.warn("[evidenceAnalyzer] LLM analysis failed, falling back to heuristic-v1", llmErr);
    usedFallback = true;
    fallbackReason = (llmErr as Error).message || "LLM error";
  }

  // ---- Fallback path -------------------------------------------
  let summary: string;
  let keyFindings: any;
  let complianceAreas: any;
  let qualityScore: IQualityScore | null;
  let overallGrade: QualityGrade | null;
  let qualityRationale: IQualityRationale | null = null;
  let message: string | null = null;
  let suggestions: any[];
  let modelLabel: string;
  let auditMetadata: any | null = null;

  if ((!analyzerResult || usedFallback) && input.storeFallback === false) {
    return { kind: "analysis_failed", reason: fallbackReason || "no analyzer result" };
  }

  if (analyzerResult && !usedFallback) {
    summary = analyzerResult.summary;
    // Frontend expects key_findings as string[]. Quote-grounded findings
    // are kept in the audit metadata (analyzerResult.audit.findings_with_quotes).
    keyFindings = analyzerResult.key_findings;
    complianceAreas = analyzerResult.compliance_areas;
    qualityScore = analyzerResult.quality_score;
    overallGrade = analyzerResult.overall_quality_grade;
    qualityRationale = analyzerResult.quality_rationale;
    suggestions = analyzerResult.suggested_control_links;
    modelLabel = analyzerResult.analysis_model;
    auditMetadata = analyzerResult.audit;
  } else {
    const h = buildHeuristicResult(documentText);
    summary = h.summary;
    keyFindings = h.keyFindings;
    complianceAreas = h.complianceAreas;
    // No LLM => no grade is computed. dims + overall are null with a message.
    qualityScore = h.qualityScore;
    overallGrade = h.overallGrade;
    // The key is present (no key returned no_llm_key above), so report what
    // actually went wrong rather than sending the user to re-enter a key they
    // already configured.
    message = gradingFailedMessage(fallbackReason);
    suggestions = h.suggestions;
    modelLabel = `heuristic-v1${fallbackReason ? ` (fallback: ${fallbackReason})` : ""}`;
    // Heuristic path leaves audit_metadata null — no rationales available.
  }

  // ---- Persist -------------------------------------------------
  const analysis = await upsertAnalysisQuery(
    fileId,
    organizationId,
    {
      summary,
      key_findings: keyFindings,
      compliance_areas: complianceAreas,
      quality_score: qualityScore,
      overall_quality_grade: overallGrade,
      suggested_control_links: suggestions,
      analysis_model: modelLabel,
      analyzed_by: userId,
      visibility,
      audit_metadata: auditMetadata,
    },
    replaceGuard,
  );
  if (!analysis) {
    // Another user's analysis landed while this one ran.
    const current = await getAnalysisAuthorQuery(fileId, organizationId);
    return { kind: "replace_blocked", visibility: current?.visibility };
  }

  // ---- Auto-apply control links --------------------------------
  // A private analysis is its author's alone, so its suggestions are not
  // turned into organization-wide links.
  if (applyControlLinks && visibility !== "private" && suggestions.length > 0) {
    try {
      await applySuggestionsQuery(
        fileId,
        organizationId,
        suggestions.map((s: any) => ({
          control_id: s.control_id,
          framework_type: s.framework_type,
        })),
        userId ?? undefined,
      );
    } catch (linkErr) {
      logger.warn("Auto-apply suggestions failed (non-critical):", linkErr);
    }
  }

  // ---- AI content tracking -------------------------------------
  trackAIContent(
    organizationId,
    "evidence",
    fileId,
    {
      badgeType: "generated",
      modelUsed: modelLabel,
      modelProvider: usedFallback ? "verifywise" : "llm",
      toolName: "evidence-analysis",
      promptSummary: `Analyzed file ${file.filename}: ${complianceAreas.length} compliance areas, ${
        Array.isArray(keyFindings) ? keyFindings.length : 0
      } findings`,
    },
    userId,
  ).catch(() => {});

  return { kind: "analyzed", analysis, qualityRationale, message };
}
