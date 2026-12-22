/**
 * Framework evidence suggestions: SQL.
 *
 * A suggestion pairs one of a use case's files with one requirement of a
 * framework on that use case. The requirement is named the way evidence links
 * name it in file_entity_links (framework_type, entity_type, entity_id = the
 * use case's own row), so accepting a suggestion writes exactly the link a
 * person attaching the file in the requirement's drawer writes:
 *
 * - EU AI Act (framework 1): evidence is attached per subcontrol, so the
 *   requirements are the use case's subcontrols_eu rows of controls that are
 *   still EU AI Act requirements (structItemInEuAiActSql), entity_type
 *   "subcontrol".
 * - A bundled use case framework (Servers/structures, is_organizational
 *   false): its l2 rows, and l3 rows for a three-level framework, entity_type
 *   from the structure's entity_types.
 *
 * Each level has its own matcher key (`matcherKey`): the requirement ids of
 * two levels, or of subcontrols and controls, are separate id spaces, and the
 * matcher and its embedding cache identify a candidate by key and id.
 */

import { createHash, randomUUID } from "node:crypto";
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { getStructureById } from "../structures";
import { structItemInEuAiActSql } from "./euAiActStructItem.sql";
import { buildFileAccessFilter } from "./fileUpload.utils";
import { notVendorEvidence } from "./files/vendorEvidence";
import { buildVisibilityFilterForEvidence } from "./visibility.utils";

export const EU_AI_ACT_FRAMEWORK_ID = 1;

export const SUGGESTION_STATUSES = ["suggested", "accepted", "dismissed"] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

export const RUN_STATUSES = ["running", "done", "failed", "no_llm_key"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
export type RunMode = "match" | "analyze_and_match";

/**
 * A running run whose heartbeat (updated_at, refreshed per file) is older
 * than this is reported as failed and may be replaced by a new run: the
 * worker that held it is gone (a restart mid-run), and nothing else would
 * ever finish it. One file's analysis and match take well under this.
 */
export const STALE_RUN_MINUTES = 30;

/**
 * Version of the batch analysis recorded with a refused file. A file with no
 * extractable text is skipped for good under this version; bump it when the
 * parsers learn new formats, so those files are tried again.
 */
export const BATCH_ANALYZER_VERSION = "evidence-analyzer-1";

/** A file whose batch analysis failed is retried after this many hours. */
export const FAILED_ANALYSIS_RETRY_HOURS = 24;

export type AnalysisAttemptOutcome = "no_text" | "failed";

/**
 * A file whose match failed is retried after this many hours (the same
 * window as a failed analysis), or sooner when its analysis or the
 * requirements change.
 */
export const FAILED_MATCH_RETRY_HOURS = FAILED_ANALYSIS_RETRY_HOURS;

/** One kind of requirement row of a framework on a use case. */
export interface RequirementLevel {
  /** The matcher's framework key for this level; unique per id space. */
  matcherKey: string;
  /** file_entity_links.entity_type of this level. */
  entityType: string;
  /**
   * SELECT struct_id, impl_id, title, description, summary, evidence_examples
   * of the use case's rows, for :organizationId, :projectId and :frameworkId.
   */
  rowsSql: string;
}

export interface RequirementSource {
  frameworkId: number;
  /** file_entity_links.framework_type. */
  frameworkType: string;
  levels: RequirementLevel[];
}

/** The use case's rows of framework :frameworkId, joined through projects_frameworks. */
const projectFrameworkJoin = (implAlias: string) =>
  `JOIN projects_frameworks pf
     ON pf.id = ${implAlias}.projects_frameworks_id
    AND pf.organization_id = ${implAlias}.organization_id
   WHERE ${implAlias}.organization_id = :organizationId
     AND pf.project_id = :projectId
     AND pf.framework_id = :frameworkId`;

const EU_AI_ACT_SOURCE: RequirementSource = {
  frameworkId: EU_AI_ACT_FRAMEWORK_ID,
  frameworkType: "eu_ai_act",
  levels: [
    {
      matcherKey: "eu_ai_act_subcontrol",
      entityType: "subcontrol",
      rowsSql: `SELECT scs.id AS struct_id, sc.id AS impl_id, scs.title,
                       scs.description, NULL::text AS summary, NULL::jsonb AS evidence_examples
                  FROM subcontrols_eu sc
                  JOIN subcontrols_struct_eu scs ON scs.id = sc.subcontrol_meta_id
                  JOIN controls_eu c
                    ON c.id = sc.control_id AND c.organization_id = sc.organization_id
                  JOIN controls_struct_eu cs ON cs.id = c.control_meta_id
                  JOIN projects_frameworks pf
                    ON pf.id = c.projects_frameworks_id
                   AND pf.organization_id = c.organization_id
                 WHERE sc.organization_id = :organizationId
                   AND pf.project_id = :projectId
                   AND pf.framework_id = :frameworkId
                   AND ${structItemInEuAiActSql("cs")}`,
    },
  ],
};

/**
 * Where a framework's requirements are, or null when the framework gets no
 * suggestions: an organizational framework, or one this feature does not
 * cover (ISO 42001, ISO 27001, NIST AI RMF and imported frameworks).
 */
export const getRequirementSource = (frameworkId: number): RequirementSource | null => {
  if (frameworkId === EU_AI_ACT_FRAMEWORK_ID) return EU_AI_ACT_SOURCE;
  const structure = getStructureById(frameworkId);
  if (!structure || structure.seed.is_organizational) return null;

  const { tables, cols, entity_types } = structure;
  const levels: RequirementLevel[] = [
    {
      matcherKey: `${structure.framework_type}_l2`,
      entityType: entity_types.l2_impl,
      rowsSql: `SELECT s.id AS struct_id, i.id AS impl_id, s.title, s.description,
                       s.summary, to_jsonb(s.evidence_examples) AS evidence_examples
                  FROM ${tables.l2_impl} i
                  JOIN ${tables.l2_struct} s ON s.id = i.${cols.l2_impl_meta}
                  ${projectFrameworkJoin("i")}`,
    },
  ];
  if (tables.l3_impl && tables.l3_struct && cols.l3_impl_meta && entity_types.l3_impl) {
    levels.push({
      matcherKey: `${structure.framework_type}_l3`,
      entityType: entity_types.l3_impl,
      rowsSql: `SELECT s.id AS struct_id, i.id AS impl_id, s.title, s.description,
                       s.summary, to_jsonb(s.evidence_examples) AS evidence_examples
                  FROM ${tables.l3_impl} i
                  JOIN ${tables.l3_struct} s ON s.id = i.${cols.l3_impl_meta}
                  ${projectFrameworkJoin("i")}`,
    });
  }
  return { frameworkId, frameworkType: structure.framework_type, levels };
};

/** Every level's rows in one SELECT, each tagged with its entity_type. */
const requirementRowsSql = (source: RequirementSource) =>
  source.levels
    .map(
      (level, i) =>
        `SELECT CAST(:entityType${i} AS varchar) AS entity_type, :matcherKey${i} AS matcher_key, r.*
           FROM (${level.rowsSql}) r`,
    )
    .join("\n UNION ALL \n");

const requirementRowsReplacements = (source: RequirementSource) =>
  source.levels.reduce<Record<string, string>>((acc, level, i) => {
    acc[`entityType${i}`] = level.entityType;
    acc[`matcherKey${i}`] = level.matcherKey;
    return acc;
  }, {});

export interface RequirementRow {
  entity_type: string;
  matcher_key: string;
  struct_id: number;
  impl_id: number;
  title: string;
  description: string | null;
  summary: string | null;
  evidence_examples: string[] | null;
}

/** The use case's requirement rows of the framework (no rows: not on the use case). */
export const getRequirementRowsQuery = async (
  source: RequirementSource,
  organizationId: number,
  projectId: number,
  implFilter?: { entityType: string; implId: number },
  transaction?: Transaction,
): Promise<RequirementRow[]> => {
  const filter = implFilter
    ? "WHERE req.entity_type = :fEntityType AND req.impl_id = :fImplId"
    : "";
  // Ordered, so the candidates (and any chunking of them) are the same on every run.
  return (await sequelize.query(
    `SELECT * FROM (${requirementRowsSql(source)}) req ${filter}
      ORDER BY req.entity_type, req.struct_id, req.impl_id`,
    {
      replacements: {
        organizationId,
        projectId,
        frameworkId: source.frameworkId,
        ...requirementRowsReplacements(source),
        ...(implFilter ? { fEntityType: implFilter.entityType, fImplId: implFilter.implId } : {}),
      },
      type: QueryTypes.SELECT,
      ...(transaction ? { transaction } : {}),
    },
  )) as RequirementRow[];
};

/** The viewer whose analyses and files a query is limited to. */
export interface Viewer {
  userId: number;
  role: string;
}

export interface AnalyzedFile {
  file_id: number;
  filename: string;
  summary: string | null;
  key_findings: unknown;
  compliance_areas: unknown;
  visibility: string;
  analyzed_by: number | null;
  analysis_id: number;
  /**
   * analyzed_at as Postgres text, so it round-trips exactly (a JS Date drops
   * the microseconds, and the file would never compare as unchanged).
   */
  analyzed_at: string | null;
}

/** Which files a run matches: those not yet matched in this state, newest analyses first. */
export interface MatchSelection {
  frameworkId: number;
  /** Hash of the requirements matched against; a change re-matches every file. */
  requirementsHash: string;
  limit: number;
}

/**
 * Identifies the requirements a file was matched against: the use case's
 * rows and their templates. Re-adding a framework gives new rows, so every
 * file is matched again.
 */
export const requirementsHash = (requirements: RequirementRow[]): string =>
  createHash("sha256")
    .update(
      requirements
        .map((r) => `${r.matcher_key}:${r.struct_id}:${r.entity_type}:${r.impl_id}`)
        .sort()
        .join("|"),
    )
    .digest("hex");

/**
 * The use case's files with the newest analysis the viewer can see (a
 * public one, or their own private one), that the viewer may read
 * (buildFileAccessFilter), as rows `a`.
 */
const analyzedFilesSource = (viewer: Viewer) => {
  const vis = buildVisibilityFilterForEvidence(viewer.userId, undefined, "eaa");
  const access = buildFileAccessFilter("f", viewer.userId, viewer.role);
  return {
    sql: `(
       SELECT DISTINCT ON (f.id)
              f.id AS file_id, f.filename, eaa.summary, eaa.key_findings,
              eaa.compliance_areas, eaa.visibility, eaa.analyzed_by,
              eaa.id AS analysis_id, eaa.analyzed_at::text AS analyzed_at,
              eaa.analyzed_at AS analyzed_at_ts
         FROM files f
         JOIN evidence_ai_analysis eaa
           ON eaa.file_id = f.id AND eaa.organization_id = f.organization_id
        WHERE f.organization_id = :organizationId
          AND f.project_id = :projectId
          ${vis.clause}
          ${access.clause}
        ORDER BY f.id, eaa.analyzed_at DESC
     ) a`,
    replacements: { ...vis.replacements, ...access.replacements },
  };
};

/**
 * Rows `a` not yet matched with their current analysis (id and analyzed_at)
 * against the current requirements (:selFrameworkId, :selHash). A file
 * whose match of that same state failed within FAILED_MATCH_RETRY_HOURS
 * counts as handled; after the window it is unmatched again.
 */
const NOT_MATCHED = `NOT EXISTS (
         SELECT 1 FROM framework_evidence_matched_files m
          WHERE m.organization_id = :organizationId
            AND m.project_id = :projectId
            AND m.framework_id = :selFrameworkId
            AND m.file_id = a.file_id
            AND m.analysis_id = a.analysis_id
            AND m.analysis_at IS NOT DISTINCT FROM a.analyzed_at_ts
            AND m.requirements_hash = :selHash
            AND (m.failed_at IS NULL
                 OR m.failed_at >= NOW() - make_interval(hours => :matchRetryHours)))`;

/**
 * The use case's analyzed files (see analyzedFilesSource). With a
 * selection: only those not matched in their current state, newest analyses
 * first, at most `limit`.
 */
export const getAnalyzedProjectFilesQuery = async (
  organizationId: number,
  projectId: number,
  viewer: Viewer,
  selection?: MatchSelection,
  transaction?: Transaction,
): Promise<AnalyzedFile[]> => {
  const source = analyzedFilesSource(viewer);
  const selected = selection
    ? `WHERE ${NOT_MATCHED}
       ORDER BY a.analyzed_at_ts DESC NULLS LAST, a.file_id
       LIMIT :selLimit`
    : "ORDER BY a.file_id";
  return (await sequelize.query(`SELECT * FROM ${source.sql} ${selected}`, {
    replacements: {
      organizationId,
      projectId,
      ...source.replacements,
      ...(selection
        ? {
            selFrameworkId: selection.frameworkId,
            matchRetryHours: FAILED_MATCH_RETRY_HOURS,
            selHash: selection.requirementsHash,
            selLimit: selection.limit,
          }
        : {}),
    },
    type: QueryTypes.SELECT,
    ...(transaction ? { transaction } : {}),
  })) as AnalyzedFile[];
};

/**
 * How many of the viewer's analyzed files (see analyzedFilesSource) were
 * never matched in their current state against these requirements: left
 * over by the per-run cap, failed in their match, or analyzed since.
 */
export const countUnmatchedProjectFilesQuery = async (
  organizationId: number,
  projectId: number,
  viewer: Viewer,
  frameworkId: number,
  hash: string,
  transaction?: Transaction,
): Promise<number> => {
  const source = analyzedFilesSource(viewer);
  const rows = (await sequelize.query(
    `SELECT COUNT(*)::int AS n FROM ${source.sql} WHERE ${NOT_MATCHED}`,
    {
      replacements: {
        organizationId,
        projectId,
        ...source.replacements,
        selFrameworkId: frameworkId,
        selHash: hash,
        matchRetryHours: FAILED_MATCH_RETRY_HOURS,
      },
      type: QueryTypes.SELECT,
      ...(transaction ? { transaction } : {}),
    },
  )) as Array<{ n: number }>;
  return Number(rows[0]?.n ?? 0);
};

/**
 * Record that a file's analysis was matched against the requirements, or,
 * with `failed`, that the match failed (failed_at, retried after
 * FAILED_MATCH_RETRY_HOURS).
 */
export const recordMatchedFileQuery = async (
  r: {
    organizationId: number;
    projectId: number;
    frameworkId: number;
    fileId: number;
    analysisId: number;
    /** The analysis's analyzed_at as Postgres text (AnalyzedFile.analyzed_at). */
    analysisAt: string | null;
    requirementsHash: string;
    failed?: boolean;
  },
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `INSERT INTO framework_evidence_matched_files
       (organization_id, project_id, framework_id, file_id, analysis_id, analysis_at,
        requirements_hash, failed_at)
     VALUES (:organizationId, :projectId, :frameworkId, :fileId, :analysisId,
             CAST(:analysisAt AS timestamptz), :requirementsHash,
             CASE WHEN :failed THEN NOW() END)
     ON CONFLICT (organization_id, project_id, framework_id, file_id)
     DO UPDATE SET analysis_id = EXCLUDED.analysis_id, analysis_at = EXCLUDED.analysis_at,
                   requirements_hash = EXCLUDED.requirements_hash, matched_at = NOW(),
                   failed_at = EXCLUDED.failed_at`,
    { replacements: { ...r, failed: r.failed ?? false }, ...(transaction ? { transaction } : {}) },
  );
};

/**
 * Record a file the batch analysis could not analyze. no_text is skipped
 * for good under BATCH_ANALYZER_VERSION; failed is retried after
 * FAILED_ANALYSIS_RETRY_HOURS.
 */
export const recordAnalysisAttemptQuery = async (
  organizationId: number,
  fileId: number,
  outcome: AnalysisAttemptOutcome,
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `INSERT INTO framework_evidence_analysis_attempts
       (organization_id, file_id, outcome, analyzer_version)
     VALUES (:organizationId, :fileId, :outcome, :version)
     ON CONFLICT (organization_id, file_id)
     DO UPDATE SET outcome = EXCLUDED.outcome, analyzer_version = EXCLUDED.analyzer_version,
                   attempted_at = NOW()`,
    {
      replacements: { organizationId, fileId, outcome, version: BATCH_ANALYZER_VERSION },
      ...(transaction ? { transaction } : {}),
    },
  );
};

/** Forget a file's refused attempt once it is analyzed. */
export const clearAnalysisAttemptQuery = async (
  organizationId: number,
  fileId: number,
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `DELETE FROM framework_evidence_analysis_attempts
      WHERE organization_id = :organizationId AND file_id = :fileId`,
    { replacements: { organizationId, fileId }, ...(transaction ? { transaction } : {}) },
  );
};

/**
 * The use case's files that have no analysis at all and that the viewer may
 * read (buildFileAccessFilter). A file with another member's private
 * analysis is analyzed (and not replaceable by this viewer), so it is not
 * listed. Nor is a file the batch would skip: one with no extractable text
 * (BATCH_ANALYZER_VERSION) or one whose batch analysis failed in the last
 * FAILED_ANALYSIS_RETRY_HOURS. The status counts exactly what the batch
 * would try.
 */
export const getUnanalyzedProjectFileIdsQuery = async (
  organizationId: number,
  projectId: number,
  viewer: Viewer,
  transaction?: Transaction,
): Promise<number[]> => {
  const access = buildFileAccessFilter("f", viewer.userId, viewer.role);
  const rows = (await sequelize.query(
    `SELECT f.id
       FROM files f
      WHERE f.organization_id = :organizationId
        AND f.project_id = :projectId
        AND NOT EXISTS (
          SELECT 1 FROM evidence_ai_analysis eaa
           WHERE eaa.file_id = f.id AND eaa.organization_id = f.organization_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM framework_evidence_analysis_attempts att
           WHERE att.organization_id = f.organization_id
             AND att.file_id = f.id
             AND ((att.outcome = 'no_text' AND att.analyzer_version = :analyzerVersion)
                  OR (att.outcome = 'failed'
                      AND att.attempted_at >= NOW() - make_interval(hours => :retryHours)))
        )
        ${access.clause}
      ORDER BY f.id`,
    {
      replacements: {
        organizationId,
        projectId,
        analyzerVersion: BATCH_ANALYZER_VERSION,
        retryHours: FAILED_ANALYSIS_RETRY_HOURS,
        ...access.replacements,
      },
      type: QueryTypes.SELECT,
      ...(transaction ? { transaction } : {}),
    },
  )) as Array<{ id: number }>;
  return rows.map((r) => Number(r.id));
};

/** `${file_id}|${entity_type}|${entity_id}` of every link the files have in the framework. */
export const getExistingLinkKeysQuery = async (
  organizationId: number,
  frameworkType: string,
  fileIds: number[],
  transaction?: Transaction,
): Promise<Set<string>> => {
  if (fileIds.length === 0) return new Set();
  const rows = (await sequelize.query(
    `SELECT file_id, entity_type, entity_id
       FROM file_entity_links
      WHERE organization_id = :organizationId
        AND framework_type = :frameworkType
        AND file_id IN (:fileIds)`,
    {
      replacements: { organizationId, frameworkType, fileIds },
      type: QueryTypes.SELECT,
      ...(transaction ? { transaction } : {}),
    },
  )) as Array<{ file_id: number; entity_type: string; entity_id: number }>;
  return new Set(rows.map((r) => linkKey(r.file_id, r.entity_type, r.entity_id)));
};

export const linkKey = (fileId: number, entityType: string, entityId: number) =>
  `${fileId}|${entityType}|${entityId}`;

export interface NewSuggestion {
  organizationId: number;
  projectId: number;
  frameworkId: number;
  frameworkType: string;
  entityType: string;
  implId: number;
  structId: number;
  fileId: number;
  matchScore: number;
  rationale: string;
  matchedAreas: string[];
  /** Set when the match came from a private analysis: only this user sees it. */
  privateToUserId: number | null;
  createdByUserId: number | null;
}

/**
 * Store a suggestion. A pair that is already decided keeps its decision (a
 * dismissed suggestion does not come back); one still awaiting a decision
 * takes the new score and rationale. Says whether a new row was inserted, an
 * awaiting one updated, or nothing written.
 */
export const upsertSuggestionQuery = async (
  s: NewSuggestion,
  transaction?: Transaction,
): Promise<"inserted" | "updated" | "unchanged"> => {
  const rows = (await sequelize.query(
    `INSERT INTO framework_evidence_suggestions
       (organization_id, project_id, framework_id, framework_type, entity_type, impl_id,
        struct_id, file_id, match_score, rationale, matched_areas, private_to_user_id,
        created_by_user_id)
     VALUES
       (:organizationId, :projectId, :frameworkId, :frameworkType, :entityType, :implId,
        :structId, :fileId, :matchScore, :rationale, CAST(:matchedAreas AS jsonb),
        :privateToUserId, :createdByUserId)
     ON CONFLICT (organization_id, file_id, framework_type, entity_type, impl_id)
     DO UPDATE SET match_score = EXCLUDED.match_score,
                   rationale = EXCLUDED.rationale,
                   matched_areas = EXCLUDED.matched_areas,
                   private_to_user_id = EXCLUDED.private_to_user_id,
                   updated_at = NOW()
       WHERE framework_evidence_suggestions.status = 'suggested'
     RETURNING id, (xmax = 0) AS inserted`,
    {
      replacements: {
        ...s,
        matchScore: Math.round(s.matchScore),
        matchedAreas: JSON.stringify(s.matchedAreas ?? []),
      },
      type: QueryTypes.SELECT,
      ...(transaction ? { transaction } : {}),
    },
  )) as Array<{ id: number; inserted: boolean }>;
  if (rows.length === 0) return "unchanged";
  return rows[0].inserted ? "inserted" : "updated";
};

/* ------------------------------------------------------------------ */
/* Runs                                                               */
/* ------------------------------------------------------------------ */

const tx = (transaction?: Transaction) => (transaction ? { transaction } : {});

/** A running row whose heartbeat is recent: a job is working on it. */
const ACTIVE_RUN_SQL = `status = 'running'
  AND updated_at >= NOW() - make_interval(mins => :staleMinutes)`;

/**
 * Start a run: the row becomes running with a new run token, which the job
 * carries and needs to finish the row. Null when a run of this use case and
 * framework is already active: the row is left as it is (its token, its
 * requester), and the caller queues nothing. One statement, so two requests
 * at once cannot both start a run.
 */
export const startRunQuery = async (
  r: {
    organizationId: number;
    projectId: number;
    frameworkId: number;
    mode: RunMode;
    requestedByUserId: number | null;
  },
  transaction?: Transaction,
): Promise<string | null> => {
  const rows = (await sequelize.query(
    `INSERT INTO framework_evidence_suggestion_runs AS runs
       (organization_id, project_id, framework_id, status, mode, requested_by_user_id, run_token)
     VALUES (:organizationId, :projectId, :frameworkId, 'running', :mode, :requestedByUserId,
             CAST(:runToken AS uuid))
     ON CONFLICT (organization_id, project_id, framework_id)
     DO UPDATE SET status = 'running', mode = EXCLUDED.mode,
                   requested_by_user_id = EXCLUDED.requested_by_user_id,
                   run_token = EXCLUDED.run_token,
                   files_analyzed = 0, files_checked = 0, suggestions_created = 0,
                   started_at = NOW(), updated_at = NOW(), finished_at = NULL,
                   pending_mode = NULL, pending_user_id = NULL, pending_role = NULL
       WHERE NOT (runs.status = 'running'
                  AND runs.updated_at >= NOW() - make_interval(mins => :staleMinutes))
     RETURNING run_token`,
    {
      replacements: { ...r, runToken: randomUUID(), staleMinutes: STALE_RUN_MINUTES },
      type: QueryTypes.SELECT,
      ...tx(transaction),
    },
  )) as Array<{ run_token: string }>;
  return rows[0]?.run_token ?? null;
};

export interface RunScope {
  organizationId: number;
  projectId: number;
  frameworkId: number;
  runToken: string;
}

const RUN_SCOPE_WHERE = `organization_id = :organizationId
        AND project_id = :projectId
        AND framework_id = :frameworkId
        AND run_token = CAST(:runToken AS uuid)
        AND status = 'running'`;

/** Refresh the run's heartbeat. False when the run is no longer this job's. */
export const heartbeatRunQuery = async (
  r: RunScope,
  transaction?: Transaction,
): Promise<boolean> => {
  const rows = (await sequelize.query(
    `UPDATE framework_evidence_suggestion_runs SET updated_at = NOW()
      WHERE ${RUN_SCOPE_WHERE}
      RETURNING id`,
    { replacements: { ...r }, type: QueryTypes.SELECT, ...tx(transaction) },
  )) as Array<{ id: number }>;
  return rows.length > 0;
};

/**
 * Finish the run. Only the job holding the run's current token can: a job
 * whose run was replaced (it went stale and a new run started) changes
 * nothing. True when the row was finished.
 */
export const finishRunQuery = async (
  r: RunScope & {
    status: Exclude<RunStatus, "running">;
    filesAnalyzed?: number;
    filesChecked?: number;
    suggestionsCreated?: number;
  },
  transaction?: Transaction,
): Promise<boolean> => {
  const rows = (await sequelize.query(
    `UPDATE framework_evidence_suggestion_runs
        SET status = :status, finished_at = NOW(), updated_at = NOW(),
            files_analyzed = :filesAnalyzed, files_checked = :filesChecked,
            suggestions_created = :suggestionsCreated
      WHERE ${RUN_SCOPE_WHERE}
      RETURNING id`,
    {
      replacements: {
        filesAnalyzed: 0,
        filesChecked: 0,
        suggestionsCreated: 0,
        ...r,
      },
      type: QueryTypes.SELECT,
      ...tx(transaction),
    },
  )) as Array<{ id: number }>;
  return rows.length > 0;
};

/**
 * Record an "Analyze and match" asked for while a match run is active, so
 * that run's job starts it when it finishes. False when no match run is
 * active (an active analyze_and_match run already analyzes).
 */
export const recordFollowUpRunQuery = async (
  r: {
    organizationId: number;
    projectId: number;
    frameworkId: number;
    userId: number;
    role: string;
  },
  transaction?: Transaction,
): Promise<boolean> => {
  const rows = (await sequelize.query(
    `UPDATE framework_evidence_suggestion_runs
        SET pending_mode = 'analyze_and_match', pending_user_id = :userId, pending_role = :role
      WHERE organization_id = :organizationId
        AND project_id = :projectId
        AND framework_id = :frameworkId
        AND status = 'running'
        AND mode = 'match'
        AND updated_at >= NOW() - make_interval(mins => :staleMinutes)
      RETURNING id`,
    {
      replacements: { ...r, staleMinutes: STALE_RUN_MINUTES },
      type: QueryTypes.SELECT,
      ...tx(transaction),
    },
  )) as Array<{ id: number }>;
  return rows.length > 0;
};

export interface FollowUpRun {
  userId: number;
  role: string;
}

/**
 * Take (read and clear) the follow-up recorded on the run this job held,
 * once it has finished. Null when there is none or the run is no longer this
 * job's.
 */
export const takeFollowUpRunQuery = async (
  r: RunScope,
  transaction?: Transaction,
): Promise<FollowUpRun | null> => {
  const rows = (await sequelize.query(
    `WITH old AS (
       SELECT id, pending_user_id, pending_role
         FROM framework_evidence_suggestion_runs
        WHERE organization_id = :organizationId
          AND project_id = :projectId
          AND framework_id = :frameworkId
          AND run_token = CAST(:runToken AS uuid)
          AND status <> 'running'
          AND pending_mode IS NOT NULL
        FOR UPDATE
     )
     UPDATE framework_evidence_suggestion_runs runs
        SET pending_mode = NULL, pending_user_id = NULL, pending_role = NULL
       FROM old
      WHERE runs.id = old.id
      RETURNING old.pending_user_id AS user_id, old.pending_role AS role`,
    { replacements: { ...r }, type: QueryTypes.SELECT, ...tx(transaction) },
  )) as Array<{ user_id: number | null; role: string | null }>;
  const row = rows[0];
  // The requester was deleted meanwhile: nobody to run it for.
  if (!row || row.user_id === null) return null;
  return { userId: Number(row.user_id), role: row.role ?? "" };
};

export interface RunRow {
  status: RunStatus;
  mode: RunMode;
  files_analyzed: number;
  files_checked: number;
  suggestions_created: number;
  started_at: Date;
  finished_at: Date | null;
}

/** The last run, with a running run whose heartbeat is stale reported as failed. */
export const getRunQuery = async (
  organizationId: number,
  projectId: number,
  frameworkId: number,
  transaction?: Transaction,
): Promise<RunRow | null> => {
  const rows = (await sequelize.query(
    `SELECT CASE
              WHEN status = 'running' AND NOT (${ACTIVE_RUN_SQL})
              THEN 'failed' ELSE status
            END AS status,
            mode, files_analyzed, files_checked, suggestions_created, started_at, finished_at
       FROM framework_evidence_suggestion_runs
      WHERE organization_id = :organizationId
        AND project_id = :projectId
        AND framework_id = :frameworkId`,
    {
      replacements: { organizationId, projectId, frameworkId, staleMinutes: STALE_RUN_MINUTES },
      type: QueryTypes.SELECT,
      ...tx(transaction),
    },
  )) as RunRow[];
  return rows[0] ?? null;
};

/* ------------------------------------------------------------------ */
/* Reading suggestions                                                */
/* ------------------------------------------------------------------ */

export interface SuggestionRow {
  id: number;
  project_id: number;
  framework_id: number;
  framework_type: string;
  entity_type: string;
  impl_id: number;
  struct_id: number;
  file_id: number;
  file_name: string;
  requirement_title: string;
  match_score: number;
  rationale: string | null;
  matched_areas: string[];
  status: SuggestionStatus;
  decided_by_user_id: number | null;
  decided_at: Date | null;
  created_at: Date;
}

/**
 * The suggestions the viewer sees for a use case and framework: requirement
 * still on the use case, file readable by the viewer, not private to someone
 * else. A suggestion awaiting a decision whose file has meanwhile been linked
 * to the requirement by hand is left out: there is nothing left to decide.
 */
const visibleSuggestionsSql = (source: RequirementSource, accessClause: string) => `
  FROM framework_evidence_suggestions s
  JOIN files f ON f.id = s.file_id AND f.organization_id = s.organization_id
  JOIN (${requirementRowsSql(source)}) req
    ON req.entity_type = s.entity_type AND req.impl_id = s.impl_id
 WHERE s.organization_id = :organizationId
   AND s.project_id = :projectId
   AND s.framework_id = :frameworkId
   AND (s.private_to_user_id IS NULL OR s.private_to_user_id = :viewerId)
   AND (s.status <> 'suggested' OR NOT EXISTS (
         SELECT 1 FROM file_entity_links fel
          WHERE fel.organization_id = s.organization_id
            AND fel.file_id = s.file_id
            AND fel.framework_type = s.framework_type
            AND fel.entity_type = s.entity_type
            AND fel.entity_id = s.impl_id))
   ${accessClause}`;

export const listSuggestionsQuery = async (
  source: RequirementSource,
  organizationId: number,
  projectId: number,
  viewer: Viewer,
  filter: { status: SuggestionStatus; entityType?: string; implId?: number },
): Promise<SuggestionRow[]> => {
  const access = buildFileAccessFilter("f", viewer.userId, viewer.role);
  const requirementFilter =
    filter.entityType !== undefined && filter.implId !== undefined
      ? "AND s.entity_type = :entityType AND s.impl_id = :implId"
      : "";
  return (await sequelize.query(
    `SELECT s.id, s.project_id, s.framework_id, s.framework_type, s.entity_type, s.impl_id,
            s.struct_id, s.file_id, f.filename AS file_name, req.title AS requirement_title,
            s.match_score, s.rationale, s.matched_areas, s.status, s.decided_by_user_id,
            s.decided_at, s.created_at
       ${visibleSuggestionsSql(source, access.clause)}
        AND s.status = :status
        ${requirementFilter}
      ORDER BY s.match_score DESC, s.id ASC`,
    {
      replacements: {
        organizationId,
        projectId,
        frameworkId: source.frameworkId,
        viewerId: viewer.userId,
        status: filter.status,
        entityType: filter.entityType ?? null,
        implId: filter.implId ?? null,
        ...requirementRowsReplacements(source),
        ...access.replacements,
      },
      type: QueryTypes.SELECT,
    },
  )) as SuggestionRow[];
};

export const countSuggestionsQuery = async (
  source: RequirementSource,
  organizationId: number,
  projectId: number,
  viewer: Viewer,
): Promise<Record<SuggestionStatus, number>> => {
  const access = buildFileAccessFilter("f", viewer.userId, viewer.role);
  const rows = (await sequelize.query(
    `SELECT s.status, COUNT(*)::int AS count
       ${visibleSuggestionsSql(source, access.clause)}
      GROUP BY s.status`,
    {
      replacements: {
        organizationId,
        projectId,
        frameworkId: source.frameworkId,
        viewerId: viewer.userId,
        ...requirementRowsReplacements(source),
        ...access.replacements,
      },
      type: QueryTypes.SELECT,
    },
  )) as Array<{ status: SuggestionStatus; count: number }>;
  const counts: Record<SuggestionStatus, number> = { suggested: 0, accepted: 0, dismissed: 0 };
  for (const r of rows) counts[r.status] = Number(r.count);
  return counts;
};

/* ------------------------------------------------------------------ */
/* Deciding                                                           */
/* ------------------------------------------------------------------ */

/** The use case a suggestion belongs to, in the caller's organization only. */
export const getProjectOfSuggestionQuery = async (
  suggestionId: number,
  organizationId: number,
): Promise<number | null> => {
  const rows = (await sequelize.query(
    `SELECT project_id FROM framework_evidence_suggestions
      WHERE id = :suggestionId AND organization_id = :organizationId`,
    { replacements: { suggestionId, organizationId }, type: QueryTypes.SELECT },
  )) as Array<{ project_id: number }>;
  return rows[0] ? Number(rows[0].project_id) : null;
};

export interface StoredSuggestion {
  id: number;
  organization_id: number;
  project_id: number;
  framework_id: number;
  framework_type: string;
  entity_type: string;
  impl_id: number;
  file_id: number;
  status: SuggestionStatus;
  private_to_user_id: number | null;
}

/** The suggestion, locked for the decision in `transaction`. */
export const lockSuggestionQuery = async (
  suggestionId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<StoredSuggestion | null> => {
  const rows = (await sequelize.query(
    `SELECT id, organization_id, project_id, framework_id, framework_type, entity_type,
            impl_id, file_id, status, private_to_user_id
       FROM framework_evidence_suggestions
      WHERE id = :suggestionId AND organization_id = :organizationId
      FOR UPDATE`,
    { replacements: { suggestionId, organizationId }, type: QueryTypes.SELECT, transaction },
  )) as StoredSuggestion[];
  return rows[0] ?? null;
};

export const decideSuggestionQuery = async (
  suggestionId: number,
  organizationId: number,
  status: Exclude<SuggestionStatus, "suggested">,
  decidedByUserId: number,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE framework_evidence_suggestions
        SET status = :status, decided_by_user_id = :decidedByUserId,
            decided_at = NOW(), updated_at = NOW()
      WHERE id = :suggestionId AND organization_id = :organizationId`,
    { replacements: { suggestionId, organizationId, status, decidedByUserId }, transaction },
  );
};

export interface LinkedFile {
  id: number;
  filename: string;
  size: number | null;
  type: string | null;
  upload_date: Date | null;
  uploaded_by: number | null;
  uploader_name: string | null;
  uploader_surname: string | null;
}

/** The file as the requirement's evidence list shows it. */
export const getLinkedFileQuery = async (
  fileId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<LinkedFile | null> => {
  const rows = (await sequelize.query(
    `SELECT f.id, f.filename, f.size, f.type, f.uploaded_time AS upload_date, f.uploaded_by,
            u.name AS uploader_name, u.surname AS uploader_surname
       FROM files f
       LEFT JOIN users u ON u.id = f.uploaded_by
      WHERE f.id = :fileId AND f.organization_id = :organizationId
        AND ${notVendorEvidence("f")}`,
    {
      replacements: { fileId, organizationId },
      type: QueryTypes.SELECT,
      ...(transaction ? { transaction } : {}),
    },
  )) as LinkedFile[];
  return rows[0] ?? null;
};
