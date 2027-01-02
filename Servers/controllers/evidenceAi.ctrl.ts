import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import logger, { logStructured } from "../utils/logger/fileLogger";
import {
  getAnalysisByFileIdQuery,
  getQualityScoresQuery,
  getEvidenceGapsQuery,
  getAdoptedEvidenceFrameworksQuery,
  getSuggestionsQuery,
  applySuggestionsQuery,
  isControlSuggestion,
} from "../utils/evidenceAi.utils";
import { requestHasPermission } from "../utils/rolePermissions.utils";
import {
  analyzeFileForUser,
  ANALYSIS_VISIBILITIES,
  type AnalysisVisibility,
} from "../services/evidenceAnalysis.service";
import type { QualityGrade } from "../domain.layer/interfaces/i.evidenceAi";

const fileName = "evidenceAi.ctrl.ts";

/** Why another user's analysis may not be replaced (isAnalysisReplaceBlocked). */
const replaceBlockedMessage = (existingVisibility: string | undefined) =>
  existingVisibility === "private"
    ? "This file has a private analysis by another user"
    : "A private analysis would replace another user's analysis of this file";

/**
 * POST /api/evidence-ai/analyze/:fileId
 * Trigger AI analysis for a file. Requires an LLM key — returns 400 if
 * none is configured for the organization. Uses the v2 evidence-analyzer
 * (LLM-rubric + deterministic recency/reliability); falls back to
 * heuristic-v1 only if the LLM call itself fails after a key was found.
 * The analysis itself is services/evidenceAnalysis.service.ts.
 */
export async function analyzeFile(req: Request, res: Response) {
  const functionName = "analyzeFile";
  // Parsed and access-checked by requireFileAccess.
  const fileId = req.fileId;

  if (fileId === undefined) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid file ID")));
  }

  const requestedVisibility = req.body?.visibility ?? "public";
  if (!(ANALYSIS_VISIBILITIES as readonly unknown[]).includes(requestedVisibility)) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Visibility must be public or private")));
  }
  const visibility = requestedVisibility as AnalysisVisibility;

  logStructured("processing", `analyzing file ${fileId}`, functionName, fileName);

  try {
    const outcome = await analyzeFileForUser({
      fileId,
      organizationId: req.organizationId!,
      userId: req.userId ? Number(req.userId) : null,
      visibility,
      canOverride: await requestHasPermission(req, "file.admin"),
      // The links are evidence: without framework.edit the file is analyzed
      // and its suggestions stored, but nothing is linked.
      applyControlLinks: await requestHasPermission(req, "framework.edit"),
    });

    switch (outcome.kind) {
      case "no_llm_key":
        return res
          .status(400)
          .json(STATUS_CODE[400](req.t!("No LLM keys configured for this organization.")));
      case "not_found":
        return res.status(404).json(STATUS_CODE[404](req.t!("File not found")));
      case "replace_blocked":
        return res
          .status(409)
          .json(STATUS_CODE[409](req.t!(replaceBlockedMessage(outcome.visibility))));
      case "no_text":
        return res
          .status(422)
          .json(STATUS_CODE[422](req.t!("File has no extractable text content")));
      case "analysis_failed":
        // Not returned here: this route keeps the stored fallback (storeFallback unset).
        throw new Error(outcome.reason);
    }

    const { analysis, qualityRationale, message } = outcome;
    logStructured(
      "successful",
      `file ${fileId} analyzed (${String(analysis.analysis_model)})`,
      functionName,
      fileName,
    );
    // quality_rationale isn't persisted; return it transiently on the analyze
    // response. message is set only on the no-grade fallback path.
    return res.status(200).json(
      STATUS_CODE[200]({
        ...analysis,
        ...(qualityRationale ? { quality_rationale: qualityRationale } : {}),
        ...(message ? { message } : {}),
      }),
    );
  } catch (error) {
    logStructured("error", "failed to analyze file", functionName, fileName);
    logger.error("Error in analyzeFile:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * GET /api/evidence-ai/analysis/:fileId
 * Get analysis results for a file.
 */
export async function getAnalysis(req: Request, res: Response) {
  const functionName = "getAnalysis";
  // Parsed and access-checked by requireFileAccess.
  const fileId = req.fileId;

  if (fileId === undefined) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid file ID")));
  }

  try {
    const visFilter = req.query.visibility ? String(req.query.visibility) : undefined;
    const analysis = await getAnalysisByFileIdQuery(
      fileId,
      req.organizationId!,
      req.userId ? Number(req.userId) : null,
      visFilter,
    );

    if (!analysis) {
      return res.status(204).json(STATUS_CODE[204](null));
    }

    logStructured("successful", `analysis found for file ${fileId}`, functionName, fileName);
    return res.status(200).json(STATUS_CODE[200](analysis));
  } catch (error) {
    logStructured("error", "failed to get analysis", functionName, fileName);
    logger.error("Error in getAnalysis:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * GET /api/evidence-ai/quality-scores
 * Get quality scores for all analyzed files.
 */
export async function getQualityScores(req: Request, res: Response) {
  const functionName = "getQualityScores";

  try {
    const visFilter = req.query.visibility ? String(req.query.visibility) : undefined;
    const scores = await getQualityScoresQuery(
      req.organizationId!,
      req.userId ? Number(req.userId) : null,
      req.role || "",
      visFilter,
    );

    logStructured("successful", "quality scores fetched", functionName, fileName);
    return res.status(200).json(STATUS_CODE[200](scores));
  } catch (error) {
    logStructured("error", "failed to get quality scores", functionName, fileName);
    logger.error("Error in getQualityScores:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * GET /api/evidence-ai/gaps
 * Get evidence gap analysis.
 */
export async function getGaps(req: Request, res: Response) {
  const functionName = "getGaps";

  try {
    const frameworkType = req.query.framework_type
      ? String(
          Array.isArray(req.query.framework_type)
            ? req.query.framework_type[0]
            : req.query.framework_type,
        )
      : undefined;
    // Grades treated as low-quality (a gap). Defaults to D/F; caller may pass
    // ?low_grades=C,D,F to widen the bar. Invalid letters are dropped.
    const validGrades: QualityGrade[] = ["A", "B", "C", "D", "F"];
    const rawLowGrades = req.query.low_grades
      ? String(Array.isArray(req.query.low_grades) ? req.query.low_grades[0] : req.query.low_grades)
          .split(",")
          .map((g) => g.trim().toUpperCase())
          .filter((g): g is QualityGrade => (validGrades as string[]).includes(g))
      : undefined;
    const lowGrades = rawLowGrades && rawLowGrades.length > 0 ? rawLowGrades : undefined;

    // Unfiltered, the view covers only the frameworks the organization uses:
    // otherwise every control of an unused framework reads as a gap.
    const userId = req.userId ? Number(req.userId) : null;
    const gaps = frameworkType
      ? await getEvidenceGapsQuery(
          req.organizationId!,
          frameworkType,
          lowGrades,
          undefined,
          undefined,
          userId,
        )
      : await getEvidenceGapsQuery(
          req.organizationId!,
          undefined,
          lowGrades,
          undefined,
          await getAdoptedEvidenceFrameworksQuery(req.organizationId!),
          userId,
        );

    const noEvidence = gaps.filter((g: any) => g.gap_type === "no_evidence");
    const lowQuality = gaps.filter((g: any) => g.gap_type === "low_quality");

    logStructured("successful", "evidence gaps fetched", functionName, fileName);
    return res.status(200).json(
      STATUS_CODE[200]({
        total_controls: gaps.length,
        controls_without_evidence: noEvidence.length,
        controls_with_low_quality: lowQuality.length,
        controls_adequate: gaps.length - noEvidence.length - lowQuality.length,
        low_grades: lowGrades ?? ["D", "F"],
        gaps: gaps.filter((g: any) => g.gap_type !== "adequate"),
      }),
    );
  } catch (error) {
    logStructured("error", "failed to get evidence gaps", functionName, fileName);
    logger.error("Error in getGaps:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * GET /api/evidence-ai/suggestions/:fileId
 * Get suggested control links for a file.
 */
export async function getSuggestions(req: Request, res: Response) {
  const functionName = "getSuggestions";
  // Parsed and access-checked by requireFileAccess.
  const fileId = req.fileId;

  if (fileId === undefined) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid file ID")));
  }

  try {
    const suggestions = await getSuggestionsQuery(
      fileId,
      req.organizationId!,
      req.userId ? Number(req.userId) : null,
    );

    if (!suggestions) {
      return res.status(204).json(STATUS_CODE[204](null));
    }

    logStructured("successful", `suggestions found for file ${fileId}`, functionName, fileName);
    return res.status(200).json(STATUS_CODE[200](suggestions));
  } catch (error) {
    logStructured("error", "failed to get suggestions", functionName, fileName);
    logger.error("Error in getSuggestions:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * POST /api/evidence-ai/suggestions/:fileId/apply
 * Apply suggested control links.
 */
export async function applySuggestions(req: Request, res: Response) {
  const functionName = "applySuggestions";
  // Parsed and access-checked by requireFileAccess.
  const fileId = req.fileId;

  if (fileId === undefined) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid file ID")));
  }

  try {
    const { suggestions } = req.body;

    if (!suggestions || !Array.isArray(suggestions) || suggestions.length === 0) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Suggestions array is required")));
    }
    if (!suggestions.every(isControlSuggestion)) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid suggestion")));
    }

    const userId = req.userId ? Number(req.userId) : undefined;
    const result = await applySuggestionsQuery(fileId, req.organizationId!, suggestions, userId);

    logStructured(
      "successful",
      `applied ${result.applied_count} suggestions for file ${fileId}`,
      functionName,
      fileName,
    );
    return res.status(200).json(STATUS_CODE[200](result));
  } catch (error) {
    logStructured("error", "failed to apply suggestions", functionName, fileName);
    logger.error("Error in applySuggestions:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}
