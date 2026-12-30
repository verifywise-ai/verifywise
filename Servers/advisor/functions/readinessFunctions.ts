import { sequelize } from "../../database/db";
import logger from "../../utils/logger/fileLogger";
import {
  FRAMEWORK_NAMES,
  getApplicableControlsWithRequirementsQuery,
  getControlEvidenceMetricsQuery,
} from "../../utils/readiness.utils";
import { buildVisibilityFilter } from "../../utils/visibility.utils";
import { normalizeEvidenceCount, normalizeRecency } from "../scoring/readinessCalculator";

export interface EvaluateEvidenceParams {
  control_id: number;
  framework_type: string;
}

export interface CheckTaskCompletionParams {
  control_id: number;
  framework_type: string;
}

export interface AnalyzeRiskStatusParams {
  control_id: number;
  framework_type: string;
}

export interface GenerateRecommendationsParams {
  framework_type: string;
  project_id?: number;
  limit?: number;
}

/**
 * Evaluate evidence strength for a control:
 * - evidence count
 * - average quality score from evidence_ai_analysis
 * - freshness (days since most recent evidence)
 *
 * Same evidence as the readiness score. Grades and dates come from public
 * analyses and the signed-in user's own private ones.
 */
const evaluateEvidence = async (
  params: EvaluateEvidenceParams,
  organizationId: number,
  userId?: number,
): Promise<any> => {
  try {
    const { control_id, framework_type } = params;

    // Other frameworks have no evidence mapping: no answer, not "no evidence".
    if (!Object.keys(FRAMEWORK_NAMES).includes(framework_type)) {
      return {
        control_id,
        framework_type,
        supported: false,
        message: `Evidence evaluation is available only for: ${Object.keys(FRAMEWORK_NAMES).join(", ")}. This does not mean the control has no evidence.`,
      };
    }

    // The model may pass the id as a string.
    const controlId = Number(control_id);
    const applicable = await getApplicableControlsWithRequirementsQuery(
      framework_type,
      organizationId,
      null,
    );
    const control = applicable.find((c) => c.control_id === controlId) ?? {
      control_id: controlId,
      project_framework_ids: [],
    };
    const metrics = await getControlEvidenceMetricsQuery(
      [control],
      framework_type,
      organizationId,
      { userId: userId ?? null, visibility: "private" },
    );
    const {
      evidence_count: evidenceCount,
      avg_quality: avgQuality,
      days_since_latest: daysSinceLatest,
    } = metrics.get(controlId)!;

    return {
      control_id,
      framework_type,
      evidence_count: evidenceCount,
      evidence_count_score: normalizeEvidenceCount(evidenceCount),
      avg_quality_score: Math.round(avgQuality),
      evidence_recency_score: normalizeRecency(daysSinceLatest),
      days_since_latest: daysSinceLatest,
    };
  } catch (error) {
    logger.error("Error evaluating evidence:", error);
    throw new Error(
      `Failed to evaluate evidence: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

/**
 * Check task completion rate for a control.
 * Looks up tasks linked to the control via entity relationships.
 */
const checkTaskCompletion = async (
  params: CheckTaskCompletionParams,
  organizationId: number,
): Promise<any> => {
  try {
    const { control_id, framework_type } = params;

    // Scope tasks via file_entity_links: tasks sharing files with this control
    const [rows] = await sequelize.query(
      `SELECT
         COUNT(*) AS total_tasks,
         COUNT(*) FILTER (WHERE t.status = 'Completed') AS completed_tasks
       FROM tasks t
       WHERE t.organization_id = :organizationId
         AND t.id IN (
           SELECT fel_t.entity_id FROM file_entity_links fel_t
           WHERE fel_t.entity_type = 'task'
             AND fel_t.organization_id = :organizationId
             AND fel_t.file_id IN (
               SELECT fel_c.file_id FROM file_entity_links fel_c
               WHERE fel_c.entity_type = 'control'
                 AND fel_c.entity_id = :controlId
                 AND fel_c.framework_type = :frameworkType
                 AND fel_c.organization_id = :organizationId
             )
         )`,
      { replacements: { controlId: control_id, frameworkType: framework_type, organizationId } },
    );

    const row = (rows as any[])[0] || {};
    const totalTasks = parseInt(row.total_tasks, 10) || 0;
    const completedTasks = parseInt(row.completed_tasks, 10) || 0;
    const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    return {
      control_id,
      framework_type,
      total_tasks: totalTasks,
      completed_tasks: completedTasks,
      task_completion_score: completionRate,
    };
  } catch (error) {
    logger.error("Error checking task completion:", error);
    throw new Error(
      `Failed to check task completion: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

/**
 * Analyze risk mitigation status for a control.
 */
const analyzeRiskStatus = async (
  params: AnalyzeRiskStatusParams,
  organizationId: number,
): Promise<any> => {
  try {
    const { control_id, framework_type } = params;

    // Scope risks via file_entity_links: risks sharing files with this control
    const [rows] = await sequelize.query(
      `SELECT
         COUNT(*) AS total_risks,
         COUNT(*) FILTER (WHERE r.final_risk_level IS NOT NULL AND LOWER(r.final_risk_level) != 'high') AS mitigated_risks,
         COUNT(*) FILTER (WHERE r.final_risk_level IS NULL OR LOWER(r.final_risk_level) = 'high') AS unmitigated_risks
       FROM risks r
       WHERE r.organization_id = :organizationId
         AND r.is_deleted = false
         AND r.id IN (
           SELECT fel_r.entity_id FROM file_entity_links fel_r
           WHERE fel_r.entity_type = 'risk'
             AND fel_r.organization_id = :organizationId
             AND fel_r.file_id IN (
               SELECT fel_c.file_id FROM file_entity_links fel_c
               WHERE fel_c.entity_type = 'control'
                 AND fel_c.entity_id = :controlId
                 AND fel_c.framework_type = :frameworkType
                 AND fel_c.organization_id = :organizationId
             )
         )`,
      { replacements: { controlId: control_id, frameworkType: framework_type, organizationId } },
    );

    const row = (rows as any[])[0] || {};
    const totalRisks = parseInt(row.total_risks, 10) || 0;
    const mitigatedRisks = parseInt(row.mitigated_risks, 10) || 0;
    const mitigationRate = totalRisks > 0 ? Math.round((mitigatedRisks / totalRisks) * 100) : 100; // no risks = fully mitigated

    return {
      control_id,
      framework_type,
      total_risks: totalRisks,
      mitigated_risks: mitigatedRisks,
      unmitigated_risks: parseInt(row.unmitigated_risks, 10) || 0,
      risk_mitigation_score: mitigationRate,
    };
  } catch (error) {
    logger.error("Error analyzing risk status:", error);
    throw new Error(
      `Failed to analyze risk status: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

/**
 * Generate actionable recommendations by finding the weakest controls
 * and suggesting specific improvements. Reads public scores and the signed-in
 * user's own private ones.
 */
const generateRecommendations = async (
  params: GenerateRecommendationsParams,
  organizationId: number,
  userId?: number,
): Promise<any> => {
  try {
    const { framework_type, project_id, limit = 10 } = params;

    // Get existing readiness scores sorted by weakest
    const projectFilter = project_id ? "AND project_id = :projectId" : "";
    const vis = buildVisibilityFilter(userId ?? null);
    const [weakest] = await sequelize.query(
      `SELECT
         control_id, overall_score, readiness_level,
         requirements_score, evidence_quality_score,
         evidence_count_score, evidence_recency_score, recommendations
       FROM control_readiness_scores
       WHERE framework_type = :frameworkType
         AND organization_id = :organizationId
         ${projectFilter}
         ${vis.clause}
       ORDER BY overall_score ASC
       LIMIT :limit`,
      {
        replacements: {
          frameworkType: framework_type,
          organizationId,
          ...(project_id ? { projectId: project_id } : {}),
          limit,
          ...vis.replacements,
        },
      },
    );

    const controls = weakest as any[];
    const recommendations = controls.map((ctrl) => {
      const actions: string[] = [];

      // requirements_score carries half the control score, so an incomplete
      // control has to say so before any evidence advice — otherwise a control
      // sitting at 50/100 purely on unfinished requirements is told to
      // "continue maintaining current compliance posture".
      if ((ctrl.requirements_score ?? 100) < 100) {
        actions.push("Complete the remaining requirements for this control");
      }
      if ((ctrl.evidence_count_score || 0) < 30) {
        actions.push("Upload evidence documents for this control");
      }
      if ((ctrl.evidence_quality_score || 0) < 50) {
        actions.push("Improve quality of existing evidence (add specifics, recent data)");
      }
      if ((ctrl.evidence_recency_score || 0) < 40) {
        actions.push("Update or replace outdated evidence with recent documents");
      }
      if (actions.length === 0) {
        actions.push("Continue maintaining current compliance posture");
      }

      return {
        control_id: ctrl.control_id,
        overall_score: ctrl.overall_score,
        readiness_level: ctrl.readiness_level,
        priority:
          ctrl.overall_score < 30 ? "critical" : ctrl.overall_score < 60 ? "high" : "medium",
        actions,
        weakest_dimension: getWeakestDimension(ctrl),
      };
    });

    return {
      framework_type,
      total_recommendations: recommendations.length,
      recommendations,
    };
  } catch (error) {
    logger.error("Error generating recommendations:", error);
    throw new Error(
      `Failed to generate recommendations: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

function getWeakestDimension(ctrl: any): string {
  // Ordered by scoring weight, so an exact tie resolves to the dimension that
  // moves the overall score most. A NULL requirements_score (a row written
  // before the column existed) defaults to 100 rather than 0 — an unknown
  // dimension must not win "weakest" unconditionally.
  const dims: Record<string, number> = {
    requirements: ctrl.requirements_score ?? 100,
    evidence_quality: ctrl.evidence_quality_score || 0,
    evidence_count: ctrl.evidence_count_score || 0,
    evidence_recency: ctrl.evidence_recency_score || 0,
  };

  let min = Infinity;
  let minKey = "evidence_quality";
  for (const [key, val] of Object.entries(dims)) {
    if (val < min) {
      min = val;
      minKey = key;
    }
  }
  return minKey;
}

const availableReadinessTools: Record<string, Function> = {
  evaluate_evidence: evaluateEvidence,
  check_task_completion: checkTaskCompletion,
  analyze_risk_status: analyzeRiskStatus,
  generate_recommendations: generateRecommendations,
};

export { availableReadinessTools };
