import { sequelize } from "../database/db";
import logger from "./logger/fileLogger";
import { buildVisibilityFilter, buildVisibilityFilterForEvidence } from "./visibility.utils";
import { getVisibleEuCategoryIdsForProjects } from "./eu.utils";
import { buildControlEvidenceSql } from "./evidenceAi.utils";
import { structItemInFrameworkSql } from "./euAiActStructItem.sql";
import { EU_AI_ACT_FRAMEWORK_ID } from "./validations/projectValidation.utils";
import { EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID } from "../structures";

/**
 * Upsert a control readiness score.
 * One row per control, framework, use case and person. A recalculation
 * overwrites the row, visibility included: the latest run decides whether
 * the score is public or private.
 */
export async function upsertControlScoreQuery(
  controlId: number,
  frameworkType: string,
  organizationId: number,
  data: {
    project_id?: number | null;
    created_by?: number | null;
    visibility?: string;
    evidence_quality_score: number;
    evidence_count_score: number;
    evidence_recency_score: number;
    requirements_score: number;
    overall_score: number;
    readiness_level: string;
    recommendations?: string[] | null;
  },
): Promise<any> {
  try {
    const [rows] = await sequelize.query(
      `INSERT INTO control_readiness_scores
        (control_id, framework_type, project_id, created_by, visibility,
         evidence_quality_score, evidence_count_score, evidence_recency_score,
         requirements_score,
         overall_score, readiness_level, recommendations,
         calculated_at, organization_id)
       VALUES
        (:controlId, :frameworkType, :projectId, :createdBy, :visibility,
         :evidenceQuality, :evidenceCount, :evidenceRecency,
         :requirements,
         :overallScore, :readinessLevel, :recommendations,
         NOW(), :organizationId)
       ON CONFLICT (control_id, framework_type, COALESCE(project_id, 0), COALESCE(created_by, 0), organization_id)
       DO UPDATE SET
         evidence_quality_score = EXCLUDED.evidence_quality_score,
         evidence_count_score = EXCLUDED.evidence_count_score,
         evidence_recency_score = EXCLUDED.evidence_recency_score,
         requirements_score = EXCLUDED.requirements_score,
         overall_score = EXCLUDED.overall_score,
         readiness_level = EXCLUDED.readiness_level,
         recommendations = EXCLUDED.recommendations,
         visibility = EXCLUDED.visibility,
         calculated_at = NOW()
       RETURNING *`,
      {
        replacements: {
          controlId,
          frameworkType,
          projectId: data.project_id ?? null,
          createdBy: data.created_by ?? null,
          visibility: data.visibility || "public",
          evidenceQuality: data.evidence_quality_score,
          evidenceCount: data.evidence_count_score,
          evidenceRecency: data.evidence_recency_score,
          requirements: data.requirements_score,
          overallScore: data.overall_score,
          readinessLevel: data.readiness_level,
          recommendations: data.recommendations ? JSON.stringify(data.recommendations) : null,
          organizationId,
        },
      },
    );
    return (rows as any[])[0];
  } catch (error) {
    logger.error("Error upserting control readiness score:", error);
    throw error;
  }
}

export interface ControlEvidenceMetrics {
  evidence_count: number;
  avg_quality: number;
  days_since_latest: number | null;
}

/** A control in scope, and the projects_frameworks rows it applies in. */
export interface ApplicableControl {
  control_id: number;
  requirements_score: number;
  project_framework_ids: number[];
}

/**
 * Evidence metrics for many controls in one grouped query. The framework
 * drawers link files to a requirement of the control, not to the control, so
 * buildControlEvidenceSql maps each link to its control first, and only from
 * use cases the control applies in. A control with no evidence has no row and
 * gets 0, 0, null.
 *
 * The scores are stored with `audience.visibility`, so a public calculation
 * reads public analyses only: one a colleague kept private must not show
 * through the score. A private calculation also reads its creator's own. The
 * file itself counts either way.
 */
export async function getControlEvidenceMetricsQuery(
  controls: Array<Pick<ApplicableControl, "control_id" | "project_framework_ids">>,
  frameworkType: string,
  organizationId: number,
  audience: { userId: number | null; visibility: string },
): Promise<Map<number, ControlEvidenceMetrics>> {
  const controlIds = controls.map((c) => c.control_id);
  const metrics = new Map<number, ControlEvidenceMetrics>();
  for (const id of controlIds) {
    metrics.set(id, { evidence_count: 0, avg_quality: 0, days_since_latest: null });
  }
  // EU AI Act (organization) stores its file_entity_links under framework_type = 'eu_ai_act'
  // (see EVIDENCE_LINK_TYPE in framework.utils.ts).
  const evidenceFrameworkType =
    frameworkType === "eu_ai_act_organization" ? "eu_ai_act" : frameworkType;
  const evidenceSql = buildControlEvidenceSql(evidenceFrameworkType);
  if (controlIds.length === 0 || !evidenceSql) return metrics;

  const scope = controls.flatMap((c) =>
    c.project_framework_ids.map((pfId) => ({ controlId: c.control_id, pfId })),
  );
  const analysisVisibility = buildVisibilityFilterForEvidence(
    audience.userId,
    audience.visibility === "private" ? "all" : "public",
    "eaa",
  );

  const [rows] = await sequelize.query(
    `WITH control_evidence AS (
         ${evidenceSql}
     )
     SELECT
       ce.requirement_id AS control_id,
       COUNT(DISTINCT ce.file_id) AS evidence_count,
       COALESCE(AVG(CASE eaa.overall_quality_grade
         WHEN 'A' THEN 95 WHEN 'B' THEN 80 WHEN 'C' THEN 65
         WHEN 'D' THEN 45 WHEN 'F' THEN 20 END), 0) AS avg_quality,
       EXTRACT(DAY FROM NOW() - MAX(eaa.analyzed_at))::INT AS days_since_latest
     FROM control_evidence ce
     LEFT JOIN evidence_ai_analysis eaa
       ON eaa.file_id = ce.file_id AND eaa.organization_id = :organizationId
       ${analysisVisibility.clause}
     GROUP BY ce.requirement_id`,
    {
      replacements: {
        controlIds,
        scopeControlIds: scope.map((s) => s.controlId),
        scopePfIds: scope.map((s) => s.pfId),
        frameworkType: evidenceFrameworkType,
        organizationId,
        ...analysisVisibility.replacements,
      },
    },
  );
  for (const row of rows as any[]) {
    metrics.set(Number(row.control_id), {
      evidence_count: parseInt(row.evidence_count, 10) || 0,
      avg_quality: parseFloat(row.avg_quality) || 0,
      days_since_latest:
        row.days_since_latest !== null ? parseInt(row.days_since_latest, 10) : null,
    });
  }
  return metrics;
}

export interface ControlScoreRow {
  control_id: number;
  evidence_quality_score: number;
  evidence_count_score: number;
  evidence_recency_score: number;
  requirements_score: number;
  overall_score: number;
  readiness_level: string;
  recommendations: string[] | null;
}

const CONTROL_SCORE_CHUNK = 500;

/**
 * Batched upsertControlScoreQuery: one multi-row INSERT ... ON CONFLICT per
 * chunk, same columns, conflict target and update set. Returns the stored rows
 * keyed by control_id (never by RETURNING position).
 */
export async function upsertControlScoresBulkQuery(
  frameworkType: string,
  organizationId: number,
  scope: { project_id: number | null; created_by: number | null; visibility: string },
  scores: ControlScoreRow[],
): Promise<Map<number, any>> {
  const stored = new Map<number, any>();
  // One statement cannot upsert the same conflict key twice; the per-row
  // version let the last write win, so keep the last row per control.
  const unique = [...new Map(scores.map((row) => [row.control_id, row])).values()];
  try {
    for (let offset = 0; offset < unique.length; offset += CONTROL_SCORE_CHUNK) {
      const chunk = unique.slice(offset, offset + CONTROL_SCORE_CHUNK);
      const replacements: Record<string, unknown> = {
        frameworkType,
        organizationId,
        projectId: scope.project_id ?? null,
        createdBy: scope.created_by ?? null,
        visibility: scope.visibility || "public",
      };
      const values = chunk.map((row, i) => {
        replacements[`controlId_${i}`] = row.control_id;
        replacements[`evidenceQuality_${i}`] = row.evidence_quality_score;
        replacements[`evidenceCount_${i}`] = row.evidence_count_score;
        replacements[`evidenceRecency_${i}`] = row.evidence_recency_score;
        replacements[`requirements_${i}`] = row.requirements_score;
        replacements[`overallScore_${i}`] = row.overall_score;
        replacements[`readinessLevel_${i}`] = row.readiness_level;
        replacements[`recommendations_${i}`] = row.recommendations
          ? JSON.stringify(row.recommendations)
          : null;
        return `(:controlId_${i}, :frameworkType, :projectId, :createdBy, :visibility,
          :evidenceQuality_${i}, :evidenceCount_${i}, :evidenceRecency_${i},
          :requirements_${i},
          :overallScore_${i}, :readinessLevel_${i}, :recommendations_${i},
          NOW(), :organizationId)`;
      });
      const [rows] = await sequelize.query(
        `INSERT INTO control_readiness_scores
          (control_id, framework_type, project_id, created_by, visibility,
           evidence_quality_score, evidence_count_score, evidence_recency_score,
           requirements_score,
           overall_score, readiness_level, recommendations,
           calculated_at, organization_id)
         VALUES ${values.join(",\n")}
         ON CONFLICT (control_id, framework_type, COALESCE(project_id, 0), COALESCE(created_by, 0), organization_id)
         DO UPDATE SET
           evidence_quality_score = EXCLUDED.evidence_quality_score,
           evidence_count_score = EXCLUDED.evidence_count_score,
           evidence_recency_score = EXCLUDED.evidence_recency_score,
           requirements_score = EXCLUDED.requirements_score,
           overall_score = EXCLUDED.overall_score,
           readiness_level = EXCLUDED.readiness_level,
           recommendations = EXCLUDED.recommendations,
           visibility = EXCLUDED.visibility,
           calculated_at = NOW()
         RETURNING *`,
        { replacements },
      );
      for (const row of rows as any[]) stored.set(Number(row.control_id), row);
    }
    return stored;
  } catch (error) {
    logger.error("Error upserting control readiness scores:", error);
    throw error;
  }
}

/**
 * Delete the control readiness rows of a scope that are no longer part of its
 * applicable control set.
 *
 * The applicable set is a moving target — changing a project's risk tier or
 * high-risk role changes the visible EU categories, and marking an ISO annex
 * category not applicable drops it — so without this a recalculation upserts
 * the current set and leaves every previously scored control behind. Those
 * orphans keep their stale score and outrank the live rows in every
 * `ORDER BY overall_score ASC` consumer (weakest controls, recommendations,
 * the heat map).
 *
 * Scoped by exactly the columns of `upsertControlScoreQuery`'s ON CONFLICT key
 * (`uq_ctrl_readiness_full`) minus `control_id`, so a recalculation can only
 * ever remove rows the same recalculation would have overwritten: one user's
 * run cannot destroy another user's scores, and a project-scoped run cannot
 * destroy the organization-wide (`project_id IS NULL`) rows. The `::int` casts
 * are required — a NULL bind inside COALESCE has no inferrable type on the
 * organization-wide path.
 *
 * Returns the number of rows removed.
 */
export async function pruneControlScoresQuery(
  frameworkType: string,
  organizationId: number,
  projectId: number | null,
  createdBy: number | null,
  applicableControlIds: number[],
): Promise<number> {
  // An empty applicable set means the scope was not recalculated at all; the
  // callers skip it. Deleting everything here would be a data loss, and an
  // empty IN list is not valid SQL either.
  if (applicableControlIds.length === 0) return 0;

  try {
    const [rows] = await sequelize.query(
      `DELETE FROM control_readiness_scores
       WHERE organization_id = :organizationId
         AND framework_type = :frameworkType
         AND COALESCE(project_id, 0) = COALESCE(:projectId::int, 0)
         AND COALESCE(created_by, 0) = COALESCE(:createdBy::int, 0)
         AND control_id NOT IN (:applicableControlIds)
       RETURNING control_id`,
      {
        replacements: {
          organizationId,
          frameworkType,
          projectId,
          createdBy,
          applicableControlIds,
        },
      },
    );
    return (rows as unknown[]).length;
  } catch (error) {
    logger.error("Error pruning control readiness scores:", error);
    throw error;
  }
}

/**
 * Upsert a framework readiness score.
 */
export async function upsertFrameworkScoreQuery(
  frameworkType: string,
  organizationId: number,
  data: {
    project_id?: number | null;
    created_by?: number | null;
    visibility?: string;
    total_controls: number;
    avg_score: number;
    controls_avg_score: number;
    assessment_score: number | null;
    ready_count: number;
    needs_work_count: number;
    at_risk_count: number;
    not_started_count: number;
    weakest_controls?: any[] | null;
  },
): Promise<any> {
  try {
    const [rows] = await sequelize.query(
      `INSERT INTO framework_readiness_scores
        (framework_type, project_id, created_by, visibility,
         total_controls, avg_score, controls_avg_score, assessment_score,
         ready_count, needs_work_count, at_risk_count, not_started_count,
         weakest_controls, calculated_at, organization_id)
       VALUES
        (:frameworkType, :projectId, :createdBy, :visibility,
         :totalControls, :avgScore, :controlsAvgScore, :assessmentScore,
         :readyCount, :needsWorkCount, :atRiskCount, :notStartedCount,
         :weakestControls, NOW(), :organizationId)
       ON CONFLICT (framework_type, COALESCE(project_id, 0), COALESCE(created_by, 0), organization_id)
       DO UPDATE SET
         total_controls = EXCLUDED.total_controls,
         avg_score = EXCLUDED.avg_score,
         controls_avg_score = EXCLUDED.controls_avg_score,
         assessment_score = EXCLUDED.assessment_score,
         ready_count = EXCLUDED.ready_count,
         needs_work_count = EXCLUDED.needs_work_count,
         at_risk_count = EXCLUDED.at_risk_count,
         not_started_count = EXCLUDED.not_started_count,
         weakest_controls = EXCLUDED.weakest_controls,
         visibility = EXCLUDED.visibility,
         calculated_at = NOW()
       RETURNING *`,
      {
        replacements: {
          frameworkType,
          projectId: data.project_id ?? null,
          createdBy: data.created_by ?? null,
          visibility: data.visibility || "public",
          totalControls: data.total_controls,
          avgScore: data.avg_score,
          controlsAvgScore: data.controls_avg_score,
          assessmentScore: data.assessment_score,
          readyCount: data.ready_count,
          needsWorkCount: data.needs_work_count,
          atRiskCount: data.at_risk_count,
          notStartedCount: data.not_started_count,
          weakestControls: data.weakest_controls ? JSON.stringify(data.weakest_controls) : null,
          organizationId,
        },
      },
    );
    return (rows as any[])[0];
  } catch (error) {
    logger.error("Error upserting framework readiness score:", error);
    throw error;
  }
}

/**
 * Get all framework readiness scores for an organization.
 */
export async function getFrameworkScoresQuery(
  organizationId: number,
  projectId?: number | null,
  userId?: number | null,
  visibility?: string,
): Promise<any[]> {
  try {
    const projectFilter =
      projectId != null ? "AND project_id = :projectId" : "AND project_id IS NULL";
    const vis = buildVisibilityFilter(userId ?? null, visibility);
    const [rows] = await sequelize.query(
      `SELECT * FROM framework_readiness_scores
       WHERE organization_id = :organizationId
         ${projectFilter}
         ${vis.clause}
       ORDER BY avg_score ASC`,
      {
        replacements: {
          organizationId,
          ...(projectId != null ? { projectId } : {}),
          ...vis.replacements,
        },
      },
    );
    return rows as any[];
  } catch (error) {
    logger.error("Error getting framework scores:", error);
    throw error;
  }
}

/**
 * Get framework readiness score for a specific framework.
 */
export async function getFrameworkScoreByTypeQuery(
  frameworkType: string,
  organizationId: number,
  projectId?: number | null,
  userId?: number | null,
  visibility?: string,
): Promise<any | null> {
  try {
    const projectFilter =
      projectId != null ? "AND project_id = :projectId" : "AND project_id IS NULL";
    const vis = buildVisibilityFilter(userId ?? null, visibility);
    const [rows] = await sequelize.query(
      `SELECT * FROM framework_readiness_scores
       WHERE framework_type = :frameworkType
         AND organization_id = :organizationId
         ${projectFilter}
         ${vis.clause}
       LIMIT 1`,
      {
        replacements: {
          frameworkType,
          organizationId,
          ...(projectId != null ? { projectId } : {}),
          ...vis.replacements,
        },
      },
    );
    return (rows as any[])[0] || null;
  } catch (error) {
    logger.error("Error getting framework score by type:", error);
    throw error;
  }
}

/**
 * Get per-control readiness scores for a framework.
 */
export async function getControlScoresQuery(
  frameworkType: string,
  organizationId: number,
  projectId?: number | null,
  userId?: number | null,
  visibility?: string,
): Promise<any[]> {
  try {
    const projectFilter =
      projectId != null ? "AND project_id = :projectId" : "AND project_id IS NULL";
    const vis = buildVisibilityFilter(userId ?? null, visibility);
    const [rows] = await sequelize.query(
      `SELECT * FROM control_readiness_scores
       WHERE framework_type = :frameworkType
         AND organization_id = :organizationId
         ${projectFilter}
         ${vis.clause}
       ORDER BY overall_score ASC`,
      {
        replacements: {
          frameworkType,
          organizationId,
          ...(projectId != null ? { projectId } : {}),
          ...vis.replacements,
        },
      },
    );
    return rows as any[];
  } catch (error) {
    logger.error("Error getting control scores:", error);
    throw error;
  }
}

/**
 * Get the weakest controls across all frameworks.
 */
export async function getWeakestControlsQuery(
  organizationId: number,
  limit: number = 10,
  projectId?: number | null,
  userId?: number | null,
  visibility?: string,
): Promise<any[]> {
  try {
    const projectFilter =
      projectId != null ? "AND project_id = :projectId" : "AND project_id IS NULL";
    const vis = buildVisibilityFilter(userId ?? null, visibility);
    const [rows] = await sequelize.query(
      `SELECT control_id, framework_type, overall_score, readiness_level,
              evidence_quality_score, evidence_count_score,
              evidence_recency_score,
              recommendations
       FROM control_readiness_scores
       WHERE organization_id = :organizationId
         ${projectFilter}
         ${vis.clause}
       ORDER BY overall_score ASC
       LIMIT :limit`,
      {
        replacements: {
          organizationId,
          limit,
          ...(projectId != null ? { projectId } : {}),
          ...vis.replacements,
        },
      },
    );
    return rows as any[];
  } catch (error) {
    logger.error("Error getting weakest controls:", error);
    throw error;
  }
}

/**
 * Insert a snapshot into readiness_history for trend tracking.
 * Called after each framework score upsert — INSERT-only, never overwritten.
 */
export async function insertReadinessHistoryQuery(
  frameworkType: string,
  organizationId: number,
  data: {
    project_id?: number | null;
    created_by?: number | null;
    visibility?: string;
    avg_score: number;
    total_controls: number;
    ready_count: number;
    needs_work_count: number;
    at_risk_count: number;
    not_started_count: number;
  },
): Promise<void> {
  try {
    await sequelize.query(
      `INSERT INTO readiness_history
        (framework_type, project_id, created_by, visibility, avg_score, total_controls,
         ready_count, needs_work_count, at_risk_count, not_started_count,
         calculated_at, organization_id)
       VALUES
        (:frameworkType, :projectId, :createdBy, :visibility, :avgScore, :totalControls,
         :readyCount, :needsWorkCount, :atRiskCount, :notStartedCount,
         NOW(), :organizationId)`,
      {
        replacements: {
          frameworkType,
          projectId: data.project_id ?? null,
          createdBy: data.created_by ?? null,
          visibility: data.visibility || "public",
          avgScore: data.avg_score,
          totalControls: data.total_controls,
          readyCount: data.ready_count,
          needsWorkCount: data.needs_work_count,
          atRiskCount: data.at_risk_count,
          notStartedCount: data.not_started_count,
          organizationId,
        },
      },
    );
  } catch (error) {
    logger.error("Error inserting readiness history:", error);
    // Non-critical — don't throw
  }
}

/**
 * Get historical readiness scores from the history table for trend chart.
 */
export async function getReadinessHistoryQuery(
  organizationId: number,
  frameworkType?: string,
  projectId?: number | null,
  userId?: number | null,
  visibility?: string,
): Promise<any[]> {
  try {
    const frameworkFilter = frameworkType ? "AND framework_type = :frameworkType" : "";
    const projectFilter =
      projectId != null ? "AND project_id = :projectId" : "AND project_id IS NULL";
    const vis = buildVisibilityFilter(userId ?? null, visibility);
    const [rows] = await sequelize.query(
      `SELECT framework_type, avg_score, calculated_at,
              total_controls, ready_count, needs_work_count, at_risk_count, not_started_count
       FROM readiness_history
       WHERE organization_id = :organizationId
         ${frameworkFilter}
         ${projectFilter}
         ${vis.clause}
       ORDER BY calculated_at DESC
       LIMIT 50`,
      {
        replacements: {
          organizationId,
          ...(frameworkType ? { frameworkType } : {}),
          ...(projectId != null ? { projectId } : {}),
          ...vis.replacements,
        },
      },
    );
    return rows as any[];
  } catch (error) {
    logger.error("Error getting readiness history:", error);
    throw error;
  }
}

/** readiness framework_type → frameworks.name */
export const FRAMEWORK_NAMES: Record<string, string> = {
  eu_ai_act: "EU AI Act",
  eu_ai_act_organization: "EU AI Act (organization)",
  iso_42001: "ISO 42001",
};

/** EU AI Act readiness framework_type → frameworks.id (1 for use cases, 29 for organization). */
export const EU_READINESS_FRAMEWORK_IDS: Record<string, number> = {
  eu_ai_act: EU_AI_ACT_FRAMEWORK_ID,
  eu_ai_act_organization: EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID,
};

/**
 * Resolve the projects_frameworks rows in scope: one row when a project is
 * given, every row of that framework in the organization otherwise.
 */
async function getProjectFrameworkIds(
  frameworkType: string,
  organizationId: number,
  projectId: number | null,
): Promise<number[]> {
  const frameworkName = FRAMEWORK_NAMES[frameworkType];
  if (!frameworkName) return [];

  const [rows] = await sequelize.query(
    `SELECT pf.id
     FROM projects_frameworks pf
     JOIN frameworks f ON f.id = pf.framework_id
     WHERE pf.organization_id = :organizationId
       AND f.name = :frameworkName
       AND (:projectId::int IS NULL OR pf.project_id = :projectId)`,
    { replacements: { organizationId, frameworkName, projectId } },
  );

  return (rows as any[]).map((r) => Number(r.id));
}

/**
 * Per-control requirement completion for the controls a project is actually
 * required to implement.
 *
 * EU AI Act counts subcontrols marked 'Done' within the categories visible for
 * the project's risk tier and role — the same filter the Requirements progress
 * bar uses, so the two can never disagree. ISO 42001 counts annex categories
 * marked 'Implemented' or 'Audited' — Audited is a completed state one step
 * past Implemented, so auditing a category must not regress its completion —
 * excluding only categories explicitly marked not
 * applicable (is_applicable = false). Categories the user has not yet
 * triaged (is_applicable IS NULL — the state every category starts in on a
 * real, non-demo project) are treated as applicable by default so a fresh
 * project scores as zero-done rather than returning no controls at all.
 *
 * Organization-wide (projectId null) sums done/total per control across every
 * project framework, so each project's own applicability still applies.
 */
export async function getApplicableControlsWithRequirementsQuery(
  frameworkType: string,
  organizationId: number,
  projectId: number | null,
): Promise<ApplicableControl[]> {
  try {
    const projectFrameworkIds = await getProjectFrameworkIds(
      frameworkType,
      organizationId,
      projectId,
    );
    if (projectFrameworkIds.length === 0) return [];

    const totals = new Map<number, { done: number; total: number; pfIds: number[] }>();
    const addRows = (rows: any[]) => {
      for (const row of rows) {
        const controlId = Number(row.control_id);
        const current = totals.get(controlId) || { done: 0, total: 0, pfIds: [] };
        current.done += parseInt(row.done, 10) || 0;
        current.total += parseInt(row.total, 10) || 0;
        current.pfIds.push(...(row.pf_ids as number[]));
        totals.set(controlId, current);
      }
    };

    if (frameworkType === "iso_42001") {
      // One query over every pairing: summing per control in SQL gives the
      // same done/total as summing the per-pairing rows.
      const [isoRows] = await sequelize.query(
        `SELECT ac.annexcategory_meta_id AS control_id,
                ARRAY_AGG(DISTINCT ac.projects_frameworks_id) AS pf_ids,
                COUNT(*) AS total,
                COUNT(*) FILTER (WHERE ac.status IN ('Implemented', 'Audited')) AS done
         FROM annexcategories_iso ac
         WHERE ac.organization_id = :organizationId
           AND ac.projects_frameworks_id IN (:projectFrameworkIds)
           AND (ac.is_applicable = TRUE OR ac.is_applicable IS NULL)
         GROUP BY ac.annexcategory_meta_id`,
        { replacements: { organizationId, projectFrameworkIds } },
      );
      addRows(isoRows as any[]);
    } else {
      // Each pairing counts only its own visible categories. Pairings that see
      // the same categories are counted together, one query per distinct set.
      const visibleByPairing = await getVisibleEuCategoryIdsForProjects(
        projectFrameworkIds,
        organizationId,
      );
      const pairingsByVisibleSet = new Map<
        string,
        { visibleCategoryIds: number[]; pfIds: number[] }
      >();
      for (const projectFrameworkId of projectFrameworkIds) {
        const visibleCategoryIds = visibleByPairing.get(projectFrameworkId) ?? [];
        if (visibleCategoryIds.length === 0) continue;
        const key = [...visibleCategoryIds].sort((a, b) => a - b).join(",");
        const group = pairingsByVisibleSet.get(key);
        if (group) group.pfIds.push(projectFrameworkId);
        else pairingsByVisibleSet.set(key, { visibleCategoryIds, pfIds: [projectFrameworkId] });
      }

      const euFrameworkId = EU_READINESS_FRAMEWORK_IDS[frameworkType] ?? EU_AI_ACT_FRAMEWORK_ID;
      for (const { visibleCategoryIds, pfIds } of pairingsByVisibleSet.values()) {
        const [euRows] = await sequelize.query(
          `SELECT c.control_meta_id AS control_id,
                  ARRAY_AGG(DISTINCT c.projects_frameworks_id) AS pf_ids,
                  COUNT(sc.id) AS total,
                  COUNT(*) FILTER (WHERE sc.status = 'Done') AS done
           FROM controls_eu c
           LEFT JOIN subcontrols_eu sc
             ON c.organization_id = sc.organization_id AND c.id = sc.control_id
           JOIN controls_struct_eu cs ON c.control_meta_id = cs.id
           WHERE c.organization_id = :organizationId
             AND c.projects_frameworks_id IN (:pfIds)
             AND cs.control_category_id IN (:visibleCategoryIds)
             AND ${structItemInFrameworkSql("cs", String(euFrameworkId))}
           GROUP BY c.control_meta_id`,
          { replacements: { organizationId, pfIds, visibleCategoryIds } },
        );
        addRows(euRows as any[]);
      }
    }

    return [...totals.entries()].map(([control_id, { done, total, pfIds }]) => ({
      control_id,
      requirements_score: total > 0 ? Math.round((done / total) * 100) : 0,
      project_framework_ids: pfIds,
    }));
  } catch (error) {
    logger.error("Error getting applicable controls with requirements:", error);
    throw error;
  }
}

/**
 * Assessment completion for the scope, as a percentage of questions answered
 * 'Done'. Returns null when there are no questions at all — the caller
 * renormalizes rather than scoring a missing input as zero.
 */
export async function getAssessmentCompletionQuery(
  organizationId: number,
  projectId: number | null,
  frameworkId: number = EU_AI_ACT_FRAMEWORK_ID,
): Promise<number | null> {
  try {
    const [rows] = await sequelize.query(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE ans.status = 'Done') AS done
       FROM assessments a
       JOIN answers_eu ans
         ON a.organization_id = ans.organization_id AND a.id = ans.assessment_id
       JOIN questions_struct_eu q ON q.id = ans.question_id
       JOIN projects_frameworks pf
         ON pf.id = a.projects_frameworks_id AND pf.organization_id = a.organization_id
       WHERE a.organization_id = :organizationId
         AND pf.framework_id = :frameworkId
         AND (:projectId::int IS NULL OR pf.project_id = :projectId)
         AND ${structItemInFrameworkSql("q", "pf.framework_id")}`,
      { replacements: { organizationId, projectId, frameworkId } },
    );

    const row = (rows as any[])[0] || {};
    const total = parseInt(row.total, 10) || 0;
    if (total === 0) return null;

    const done = parseInt(row.done, 10) || 0;
    return Math.round((done / total) * 100);
  } catch (error) {
    logger.error("Error getting assessment completion:", error);
    throw error;
  }
}

/**
 * The visibility of this person's existing calculation of a framework in a
 * scope, or null when there is none. A calculation that does not name a
 * visibility keeps this one, so recalculating never shares a private result
 * by accident.
 */
export async function getOwnCalculationVisibilityQuery(
  frameworkType: string,
  organizationId: number,
  projectId: number | null,
  createdBy: number | null,
): Promise<"public" | "private" | null> {
  const [rows] = await sequelize.query(
    `SELECT visibility FROM framework_readiness_scores
      WHERE organization_id = :organizationId
        AND framework_type = :frameworkType
        AND COALESCE(project_id, 0) = COALESCE(:projectId::int, 0)
        AND COALESCE(created_by, 0) = COALESCE(:createdBy::int, 0)
      LIMIT 1`,
    { replacements: { organizationId, frameworkType, projectId, createdBy } },
  );
  const visibility = (rows as Array<{ visibility: string }>)[0]?.visibility;
  if (visibility === "private") return "private";
  return visibility === undefined ? null : "public";
}

/** The identifying columns of one readiness calculation. */
export interface ReadinessCalculation {
  id: number;
  framework_type: string;
  project_id: number | null;
  created_by: number | null;
  visibility: string;
}

/**
 * One framework readiness score of this organization, or null. A score of
 * another organization is null too, so a caller cannot tell it exists.
 */
export async function getReadinessCalculationQuery(
  id: number,
  organizationId: number,
): Promise<ReadinessCalculation | null> {
  const [rows] = await sequelize.query(
    `SELECT id, framework_type, project_id, created_by, visibility
       FROM framework_readiness_scores
      WHERE id = :id AND organization_id = :organizationId`,
    { replacements: { id, organizationId } },
  );
  return ((rows as ReadinessCalculation[])[0] ?? null) as ReadinessCalculation | null;
}

/**
 * Delete one readiness calculation: the framework score, the control scores
 * it was built from and the history points it recorded. A recalculation can
 * switch visibility, so the person who ran it (`ownPrivateRows`) removes rows
 * of both visibilities; anyone else (an admin deleting a public calculation)
 * removes only public rows and never touches the person's private ones.
 * Every row is matched on the same scope as the upserts (framework, use case,
 * person, organization), so another person's calculation, or the
 * organization-wide one, is never touched.
 */
export async function deleteReadinessCalculationQuery(
  calculation: ReadinessCalculation,
  organizationId: number,
  { ownPrivateRows }: { ownPrivateRows: boolean },
): Promise<void> {
  const replacements = {
    id: calculation.id,
    organizationId,
    frameworkType: calculation.framework_type,
    projectId: calculation.project_id,
    createdBy: calculation.created_by,
  };
  // The ::int casts give a NULL bind a type inside COALESCE (see pruneControlScoresQuery).
  const sameScope = `organization_id = :organizationId
         AND framework_type = :frameworkType
         AND COALESCE(project_id, 0) = COALESCE(:projectId::int, 0)
         AND COALESCE(created_by, 0) = COALESCE(:createdBy::int, 0)${
           ownPrivateRows ? "" : " AND visibility = 'public'"
         }`;
  await sequelize.transaction(async (transaction) => {
    await sequelize.query(
      `DELETE FROM framework_readiness_scores
        WHERE id = :id AND organization_id = :organizationId`,
      { replacements, transaction },
    );
    await sequelize.query(`DELETE FROM control_readiness_scores WHERE ${sameScope}`, {
      replacements,
      transaction,
    });
    await sequelize.query(`DELETE FROM readiness_history WHERE ${sameScope}`, {
      replacements,
      transaction,
    });
  });
}
