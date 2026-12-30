import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import logger, { logStructured } from "../utils/logger/fileLogger";
import {
  calculateReadinessScore,
  normalizeEvidenceCount,
  normalizeRecency,
  aggregateFrameworkScores,
  blendFrameworkScore,
} from "../advisor/scoring/readinessCalculator";
import {
  EU_READINESS_FRAMEWORK_IDS,
  getControlEvidenceMetricsQuery,
  upsertControlScoresBulkQuery,
  ApplicableControl,
  ControlEvidenceMetrics,
  ControlScoreRow,
  upsertFrameworkScoreQuery,
  insertReadinessHistoryQuery,
  getFrameworkScoresQuery,
  getFrameworkScoreByTypeQuery,
  getControlScoresQuery,
  getWeakestControlsQuery,
  getReadinessHistoryQuery,
  getApplicableControlsWithRequirementsQuery,
  getAssessmentCompletionQuery,
  pruneControlScoresQuery,
  getReadinessCalculationQuery,
  getOwnCalculationVisibilityQuery,
  deleteReadinessCalculationQuery,
} from "../utils/readiness.utils";
import { trackAIContent } from "../middleware/aiContentTracker.middleware";
import { roleHasPermission } from "../utils/rolePermissions.utils";
import { toId } from "../utils/validations/validation.utils";

const fileName = "readiness.ctrl.ts";

/** The visibility a calculation asked for, or null when it named none. */
function requestedVisibility(value: unknown): "public" | "private" | null {
  return value === "private" || value === "public" ? value : null;
}

/**
 * The visibility to save a calculation with: the one asked for, else that of
 * the person's existing calculation (so recalculating never shares a private
 * result unasked), else public.
 */
async function resolveVisibility(
  requested: "public" | "private" | null,
  frameworkType: string,
  organizationId: number,
  projectId: number | null,
  userId: number | null,
): Promise<"public" | "private"> {
  if (requested) return requested;
  return (
    (await getOwnCalculationVisibilityQuery(frameworkType, organizationId, projectId, userId)) ??
    "public"
  );
}

/** Weighted score and recommendations of one control, from its metrics. */
export function scoreControl(
  controlId: number,
  requirementsScore: number,
  ev: ControlEvidenceMetrics,
): ControlScoreRow {
  const result = calculateReadinessScore({
    requirements: requirementsScore,
    evidence_quality: ev.avg_quality,
    evidence_count: normalizeEvidenceCount(ev.evidence_count),
    evidence_recency: normalizeRecency(ev.days_since_latest),
  });

  const recommendations: string[] = [];
  if (result.requirements_score < 100)
    recommendations.push("Complete the remaining requirements for this control");
  if (result.evidence_count_score < 30)
    recommendations.push("Upload evidence documents for this control");
  if (ev.days_since_latest === null) {
    // Quality and age come from the file analyses. With none this score may
    // read (not analyzed, or a private analysis) neither is known to be bad.
    if (ev.evidence_count > 0)
      recommendations.push("Linked evidence has no analysis that counts toward this score");
  } else {
    if (result.evidence_quality_score < 50)
      recommendations.push("Improve quality of linked evidence");
    if (result.evidence_recency_score < 40)
      recommendations.push("Update outdated evidence with recent documents");
  }

  return {
    control_id: controlId,
    ...result,
    recommendations: recommendations.length > 0 ? recommendations : null,
  };
}

/**
 * Calculate and persist readiness for every applicable control of a framework:
 * one grouped evidence read, the weighted score per control (requirement
 * completion comes from the caller; tasks and risks no longer feed the score),
 * one batched upsert. Returns the stored scores in the order of `controls`.
 */
async function calculateControlsReadiness(
  controls: ApplicableControl[],
  frameworkType: string,
  organizationId: number,
  projectId: number | null,
  createdBy: number | null,
  visibility: string,
): Promise<Array<{ control_id: number; overall_score: number; readiness_level: any }>> {
  const evidence = await getControlEvidenceMetricsQuery(controls, frameworkType, organizationId, {
    userId: createdBy,
    visibility,
  });
  const stored = await upsertControlScoresBulkQuery(
    frameworkType,
    organizationId,
    { project_id: projectId, created_by: createdBy, visibility },
    controls.map((c) =>
      scoreControl(c.control_id, c.requirements_score, evidence.get(c.control_id)!),
    ),
  );
  return controls.map((c) => {
    const score = stored.get(c.control_id);
    return {
      control_id: c.control_id,
      overall_score: score.overall_score,
      readiness_level: score.readiness_level,
    };
  });
}

/**
 * POST /api/readiness/calculate
 * Trigger readiness calculation for all frameworks.
 */
export async function calculateAll(req: Request, res: Response) {
  const functionName = "calculateAll";
  logStructured("processing", "calculating readiness for all frameworks", functionName, fileName);

  try {
    const organizationId = req.organizationId!;
    const projectId = req.body.project_id ? Number(req.body.project_id) : null;
    const requested = requestedVisibility(req.body.visibility);
    const userId = req.userId ? Number(req.userId) : null;
    const frameworkTypes = ["eu_ai_act", "eu_ai_act_organization", "iso_42001"];
    const results: any[] = [];

    for (const fw of frameworkTypes) {
      const controls = await getApplicableControlsWithRequirementsQuery(
        fw,
        organizationId,
        projectId,
      );
      // No applicable controls means the scope has not installed this
      // framework. Persisting total_controls = 0 / avg_score = 0 would report
      // a real zero for a framework nobody is being measured against —
      // calculateForFramework 404s on the same condition.
      if (controls.length === 0) continue;
      const visibility = await resolveVisibility(requested, fw, organizationId, projectId, userId);

      const controlScores = await calculateControlsReadiness(
        controls,
        fw,
        organizationId,
        projectId,
        userId,
        visibility,
      );

      // Drop the rows of controls that are no longer applicable to this scope,
      // so the weakest-controls and heat map feeds cannot serve scores the
      // current formula never produced.
      await pruneControlScoresQuery(
        fw,
        organizationId,
        projectId,
        userId,
        controls.map((c) => c.control_id),
      );

      const agg = aggregateFrameworkScores(controlScores, fw);
      const euFrameworkId = EU_READINESS_FRAMEWORK_IDS[fw];
      const assessmentScore =
        euFrameworkId !== undefined
          ? await getAssessmentCompletionQuery(organizationId, projectId, euFrameworkId)
          : null;
      const blendedScore = blendFrameworkScore(agg.avg_score, assessmentScore);

      const fwScore = await upsertFrameworkScoreQuery(fw, organizationId, {
        project_id: projectId,
        created_by: userId,
        visibility,
        ...agg,
        controls_avg_score: agg.avg_score,
        assessment_score: assessmentScore,
        avg_score: blendedScore,
      });
      results.push(fwScore);

      // Record snapshot in history table for trend tracking
      await insertReadinessHistoryQuery(fw, organizationId, {
        project_id: projectId,
        created_by: userId,
        visibility,
        avg_score: blendedScore,
        total_controls: agg.total_controls,
        ready_count: agg.ready_count,
        needs_work_count: agg.needs_work_count,
        at_risk_count: agg.at_risk_count,
        not_started_count: agg.not_started_count,
      });

      // Track AI content metadata for each framework score
      if (fwScore?.id) {
        trackAIContent(
          organizationId,
          "readiness_score",
          fwScore.id,
          {
            badgeType: "generated",
            modelUsed: "readiness-calculator-v1",
            modelProvider: "verifywise",
            toolName: "readiness-calculation",
            promptSummary: `Readiness calculated for ${fw}: ${blendedScore}/100 (${agg.total_controls} controls)`,
            visibility,
          },
          userId,
        ).catch(() => {});
      }
    }

    logStructured("successful", "readiness calculated for all frameworks", functionName, fileName);
    return res.status(200).json(STATUS_CODE[200](results));
  } catch (error) {
    logStructured("error", "failed to calculate readiness", functionName, fileName);
    logger.error("Error in calculateAll:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * POST /api/readiness/calculate/:frameworkType
 * Trigger readiness calculation for a specific framework.
 */
export async function calculateForFramework(req: Request, res: Response) {
  const functionName = "calculateForFramework";
  const frameworkType = String(req.params.frameworkType);

  logStructured("processing", `calculating readiness for ${frameworkType}`, functionName, fileName);

  try {
    const organizationId = req.organizationId!;
    const projectId = req.body.project_id ? Number(req.body.project_id) : null;
    const requested = requestedVisibility(req.body.visibility);
    const userId = req.userId ? Number(req.userId) : null;

    const controls = await getApplicableControlsWithRequirementsQuery(
      frameworkType,
      organizationId,
      projectId,
    );
    if (controls.length === 0) {
      return res.status(404).json(STATUS_CODE[404](req.t!("No controls found for framework")));
    }
    const visibility = await resolveVisibility(
      requested,
      frameworkType,
      organizationId,
      projectId,
      userId,
    );

    const controlScores = await calculateControlsReadiness(
      controls,
      frameworkType,
      organizationId,
      projectId,
      userId,
      visibility,
    );

    // Drop the rows of controls that are no longer applicable to this scope,
    // so the weakest-controls and heat map feeds cannot serve scores the
    // current formula never produced.
    await pruneControlScoresQuery(
      frameworkType,
      organizationId,
      projectId,
      userId,
      controls.map((c) => c.control_id),
    );

    const agg = aggregateFrameworkScores(controlScores, frameworkType);
    const euFrameworkId = EU_READINESS_FRAMEWORK_IDS[frameworkType];
    const assessmentScore =
      euFrameworkId !== undefined
        ? await getAssessmentCompletionQuery(organizationId, projectId, euFrameworkId)
        : null;
    const blendedScore = blendFrameworkScore(agg.avg_score, assessmentScore);

    const fwScore = await upsertFrameworkScoreQuery(frameworkType, organizationId, {
      project_id: projectId,
      created_by: userId,
      visibility,
      ...agg,
      controls_avg_score: agg.avg_score,
      assessment_score: assessmentScore,
      avg_score: blendedScore,
    });

    // Record snapshot in history table
    await insertReadinessHistoryQuery(frameworkType, organizationId, {
      project_id: projectId,
      created_by: userId,
      visibility,
      avg_score: blendedScore,
      total_controls: agg.total_controls,
      ready_count: agg.ready_count,
      needs_work_count: agg.needs_work_count,
      at_risk_count: agg.at_risk_count,
      not_started_count: agg.not_started_count,
    });

    // Track AI content metadata
    if (fwScore?.id) {
      trackAIContent(
        organizationId,
        "readiness_score",
        fwScore.id,
        {
          badgeType: "generated",
          modelUsed: "readiness-calculator-v1",
          modelProvider: "verifywise",
          toolName: "readiness-calculation",
          promptSummary: `Readiness calculated for ${frameworkType}: ${blendedScore}/100 (${agg.total_controls} controls)`,
          visibility,
        },
        userId,
      ).catch(() => {});
    }

    logStructured(
      "successful",
      `readiness calculated for ${frameworkType}`,
      functionName,
      fileName,
    );
    return res.status(200).json(STATUS_CODE[200](fwScore));
  } catch (error) {
    logStructured(
      "error",
      `failed to calculate readiness for ${frameworkType}`,
      functionName,
      fileName,
    );
    logger.error("Error in calculateForFramework:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * GET /api/readiness/scores
 * Get all framework readiness scores.
 */
export async function getScores(req: Request, res: Response) {
  const functionName = "getScores";

  try {
    const projectId = req.query.project_id ? Number(req.query.project_id) : undefined;
    const visFilter = req.query.visibility ? String(req.query.visibility) : undefined;
    const scores = await getFrameworkScoresQuery(
      req.organizationId!,
      projectId,
      req.userId ? Number(req.userId) : null,
      visFilter,
    );
    logStructured("successful", "framework scores fetched", functionName, fileName);
    return res.status(200).json(STATUS_CODE[200](scores));
  } catch (error) {
    logStructured("error", "failed to get scores", functionName, fileName);
    logger.error("Error in getScores:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * GET /api/readiness/scores/:frameworkType
 * Get scores for a specific framework.
 */
export async function getScoresByFramework(req: Request, res: Response) {
  const functionName = "getScoresByFramework";
  const frameworkType = String(req.params.frameworkType);

  try {
    const projectId = req.query.project_id ? Number(req.query.project_id) : undefined;
    const visFilter = req.query.visibility ? String(req.query.visibility) : undefined;
    const score = await getFrameworkScoreByTypeQuery(
      frameworkType,
      req.organizationId!,
      projectId,
      req.userId ? Number(req.userId) : null,
      visFilter,
    );
    if (!score) {
      return res.status(204).json(STATUS_CODE[204](null));
    }

    logStructured("successful", `scores fetched for ${frameworkType}`, functionName, fileName);
    return res.status(200).json(STATUS_CODE[200](score));
  } catch (error) {
    logStructured("error", `failed to get scores for ${frameworkType}`, functionName, fileName);
    logger.error("Error in getScoresByFramework:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * GET /api/readiness/controls/:frameworkType
 * Get per-control readiness scores.
 */
export async function getControlScores(req: Request, res: Response) {
  const functionName = "getControlScores";
  const frameworkType = String(req.params.frameworkType);

  try {
    const projectId = req.query.project_id ? Number(req.query.project_id) : undefined;
    const visFilter = req.query.visibility ? String(req.query.visibility) : undefined;
    const scores = await getControlScoresQuery(
      frameworkType,
      req.organizationId!,
      projectId,
      req.userId ? Number(req.userId) : null,
      visFilter,
    );
    logStructured(
      "successful",
      `control scores fetched for ${frameworkType}`,
      functionName,
      fileName,
    );
    return res.status(200).json(STATUS_CODE[200](scores));
  } catch (error) {
    logStructured(
      "error",
      `failed to get control scores for ${frameworkType}`,
      functionName,
      fileName,
    );
    logger.error("Error in getControlScores:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * GET /api/readiness/weakest
 * Get the weakest controls across all frameworks.
 */
export async function getWeakest(req: Request, res: Response) {
  const functionName = "getWeakest";

  try {
    const limit = req.query.limit ? Number(req.query.limit) : 10;
    const projectId = req.query.project_id ? Number(req.query.project_id) : undefined;
    const visFilter = req.query.visibility ? String(req.query.visibility) : undefined;
    const weakest = await getWeakestControlsQuery(
      req.organizationId!,
      limit,
      projectId,
      req.userId ? Number(req.userId) : null,
      visFilter,
    );

    logStructured("successful", "weakest controls fetched", functionName, fileName);
    return res.status(200).json(STATUS_CODE[200](weakest));
  } catch (error) {
    logStructured("error", "failed to get weakest controls", functionName, fileName);
    logger.error("Error in getWeakest:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * GET /api/readiness/recommendations
 * Top improvement recommendations across all frameworks.
 */
export async function getRecommendations(req: Request, res: Response) {
  const functionName = "getRecommendations";

  try {
    const limit = req.query.limit ? Number(req.query.limit) : 10;
    const projectId = req.query.project_id ? Number(req.query.project_id) : undefined;
    const visFilter = req.query.visibility ? String(req.query.visibility) : undefined;
    const weakest = await getWeakestControlsQuery(
      req.organizationId!,
      limit,
      projectId,
      req.userId ? Number(req.userId) : null,
      visFilter,
    );

    const recommendations = weakest.map((ctrl: any) => {
      const recs: string[] = [];
      if ((ctrl.evidence_count_score || 0) < 30) recs.push("Upload evidence documents");
      if ((ctrl.evidence_quality_score || 0) < 50) recs.push("Improve evidence quality");
      if ((ctrl.evidence_recency_score || 0) < 40) recs.push("Update outdated evidence");
      if (recs.length === 0) recs.push("Maintain current posture");

      const parsedRecs = ctrl.recommendations
        ? typeof ctrl.recommendations === "string"
          ? JSON.parse(ctrl.recommendations)
          : ctrl.recommendations
        : recs;

      return {
        control_id: ctrl.control_id,
        framework_type: ctrl.framework_type,
        overall_score: ctrl.overall_score,
        readiness_level: ctrl.readiness_level,
        priority:
          ctrl.overall_score < 30 ? "critical" : ctrl.overall_score < 60 ? "high" : "medium",
        recommendations: parsedRecs,
      };
    });

    logStructured("successful", "recommendations generated", functionName, fileName);
    return res.status(200).json(STATUS_CODE[200](recommendations));
  } catch (error) {
    logStructured("error", "failed to get recommendations", functionName, fileName);
    logger.error("Error in getRecommendations:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * GET /api/readiness/history
 * Historical readiness scores for trend visualization.
 */
export async function getHistory(req: Request, res: Response) {
  const functionName = "getHistory";

  try {
    const frameworkType = req.query.framework_type ? String(req.query.framework_type) : undefined;
    const projectId = req.query.project_id ? Number(req.query.project_id) : undefined;
    const visFilter = req.query.visibility ? String(req.query.visibility) : undefined;

    const history = await getReadinessHistoryQuery(
      req.organizationId!,
      frameworkType,
      projectId,
      req.userId ? Number(req.userId) : null,
      visFilter,
    );

    logStructured("successful", "readiness history fetched", functionName, fileName);
    return res.status(200).json(STATUS_CODE[200](history));
  } catch (error) {
    logStructured("error", "failed to get history", functionName, fileName);
    logger.error("Error in getHistory:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}

/**
 * DELETE /api/v1/readiness/scores/:id
 * Delete one readiness calculation (framework score, its control scores and
 * its history points). Allowed for the person who ran it; a role holding
 * readiness.admin may also delete other people's public calculations. A
 * score of another organization, or another person's private one, answers 404.
 */
export async function deleteCalculation(req: Request, res: Response) {
  const functionName = "deleteCalculation";
  const id = toId(req.params.id);
  if (isNaN(id) || id <= 0) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid ID")));
  }

  try {
    const organizationId = req.organizationId!;
    const calculation = await getReadinessCalculationQuery(id, organizationId);
    if (!calculation) {
      return res.status(404).json(STATUS_CODE[404](req.t!("Readiness score not found")));
    }

    const userId = req.userId ? Number(req.userId) : null;
    const isOwner = userId !== null && calculation.created_by === userId;
    if (!isOwner) {
      // Someone else's private calculation is never visible to the caller, so
      // it answers as missing, even to an admin.
      if (calculation.visibility === "private") {
        return res.status(404).json(STATUS_CODE[404](req.t!("Readiness score not found")));
      }
      const isAdmin =
        !!req.role && (await roleHasPermission(organizationId, req.role, "readiness.admin"));
      if (!isAdmin) {
        return res.status(403).json(STATUS_CODE[403](req.t!("Insufficient permissions")));
      }
    }

    await deleteReadinessCalculationQuery(calculation, organizationId, {
      ownPrivateRows: isOwner,
    });
    logStructured("successful", `readiness calculation ${id} deleted`, functionName, fileName);
    return res.status(200).json(STATUS_CODE[200]({ id }));
  } catch (error) {
    logStructured("error", `failed to delete readiness calculation ${id}`, functionName, fileName);
    logger.error("Error in deleteCalculation:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}
