const mockQuery = jest.fn();
jest.mock("../database/db", () => ({
  sequelize: {
    query: (...args: any[]) => mockQuery(...args),
    transaction: (fn: (t: unknown) => unknown) => fn("tx"),
  },
}));

// Visible categories per project framework id; unlisted ids see `[1, 2]`.
let mockVisible: Record<number, number[]> = {};
jest.mock("./eu.utils", () => ({
  getVisibleEuCategoryIdsForProjects: jest.fn(
    async (ids: number[]) => new Map(ids.map((id) => [id, mockVisible[id] ?? [1, 2]])),
  ),
}));

// readiness.utils.ts imports `logger` as a default export from this path.
jest.mock("./logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), debug: jest.fn(), warn: jest.fn() },
}));

jest.mock("./visibility.utils", () => ({
  ...jest.requireActual("./visibility.utils"),
  buildVisibilityFilter: jest.fn(() => ({ clause: "", replacements: {} })),
}));

import {
  getApplicableControlsWithRequirementsQuery,
  getAssessmentCompletionQuery,
  upsertControlScoreQuery,
  upsertFrameworkScoreQuery,
  getWeakestControlsQuery,
  pruneControlScoresQuery,
  getReadinessCalculationQuery,
  deleteReadinessCalculationQuery,
  getOwnCalculationVisibilityQuery,
  getControlEvidenceMetricsQuery,
  upsertControlScoresBulkQuery,
} from "./readiness.utils";
import { getVisibleEuCategoryIdsForProjects } from "./eu.utils";

describe("getApplicableControlsWithRequirementsQuery — EU AI Act", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockVisible = {};
  });

  const mockProjectFramework = () => {
    mockQuery.mockResolvedValueOnce([[{ id: 10 }]]); // projects_frameworks lookup
  };

  it("returns the completion percentage of each applicable control", async () => {
    mockProjectFramework();
    mockQuery.mockResolvedValueOnce([
      [
        { control_id: 1, total: "4", done: "2", pf_ids: [10] },
        { control_id: 2, total: "2", done: "2", pf_ids: [10] },
        { control_id: 3, total: "3", done: "0", pf_ids: [10] },
        { control_id: 4, total: "0", done: "0", pf_ids: [10] }, // control with no requirement rows
      ],
    ]);

    const result = await getApplicableControlsWithRequirementsQuery("eu_ai_act", 1, 7);

    expect(result).toEqual([
      { control_id: 1, requirements_score: 50, project_framework_ids: [10] },
      { control_id: 2, requirements_score: 100, project_framework_ids: [10] },
      { control_id: 3, requirements_score: 0, project_framework_ids: [10] },
      { control_id: 4, requirements_score: 0, project_framework_ids: [10] },
    ]);
  });

  it("keeps controls that have no subcontrol rows in the scored set", async () => {
    mockProjectFramework();
    mockQuery.mockResolvedValueOnce([[]]);

    await getApplicableControlsWithRequirementsQuery("eu_ai_act", 1, 7);

    // A plain JOIN would drop such a control entirely; it must be scored on
    // evidence alone with requirements_score 0.
    expect(mockQuery.mock.calls[1][0]).toContain("LEFT JOIN subcontrols_eu");
  });

  it("counts only subcontrols marked Done, scoped to the project framework", async () => {
    mockProjectFramework();
    mockQuery.mockResolvedValueOnce([[]]);

    await getApplicableControlsWithRequirementsQuery("eu_ai_act", 1, 7);

    const [sql, options] = mockQuery.mock.calls[1];
    expect(sql).toContain("subcontrols_eu");
    expect(sql).toContain("'Done'");
    expect(options.replacements).toMatchObject({
      organizationId: 1,
      pfIds: [10],
      visibleCategoryIds: [1, 2],
    });
  });

  it("restricts the control set to the project's visible categories", async () => {
    mockProjectFramework();
    mockQuery.mockResolvedValueOnce([[]]);

    await getApplicableControlsWithRequirementsQuery("eu_ai_act", 1, 7);

    expect(getVisibleEuCategoryIdsForProjects).toHaveBeenCalledWith([10], 1);
    expect(mockQuery.mock.calls[1][0]).toContain("control_category_id IN (:visibleCategoryIds)");
  });

  it("returns no controls when the project has no visible categories", async () => {
    mockProjectFramework();
    mockVisible = { 10: [] };

    const result = await getApplicableControlsWithRequirementsQuery("eu_ai_act", 1, 7);

    expect(result).toEqual([]);
  });

  it("returns no controls when the project does not have the framework", async () => {
    mockQuery.mockResolvedValueOnce([[]]); // no projects_frameworks row

    const result = await getApplicableControlsWithRequirementsQuery("eu_ai_act", 1, 99);

    expect(result).toEqual([]);
  });
});

describe("getApplicableControlsWithRequirementsQuery — ISO 42001", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("counts Implemented annex categories and excludes non-applicable ones", async () => {
    mockQuery.mockResolvedValueOnce([[{ id: 11 }]]);
    mockQuery.mockResolvedValueOnce([
      [
        { control_id: 5, total: "1", done: "1", pf_ids: [11] },
        { control_id: 6, total: "1", done: "0", pf_ids: [11] },
      ],
    ]);

    const result = await getApplicableControlsWithRequirementsQuery("iso_42001", 1, 7);

    expect(result).toEqual([
      { control_id: 5, requirements_score: 100, project_framework_ids: [11] },
      { control_id: 6, requirements_score: 0, project_framework_ids: [11] },
    ]);

    const sql = mockQuery.mock.calls[1][0];
    expect(sql).toContain("annexcategories_iso");
    expect(sql).toContain("'Implemented'");
    expect(sql).toContain("is_applicable = TRUE");
  });

  it("treats untriaged (is_applicable IS NULL) annex categories as applicable, not excluded", async () => {
    // A real (non-demo) ISO 42001 project inserts every annexcategories_iso
    // row with is_applicable = NULL (utils/iso42001.utils.ts createNewAnnexeCategoriesQuery),
    // not the column's own DEFAULT false. If the query excluded NULL rows the
    // same way it excludes explicit is_applicable = false rows, a fresh
    // project would return an empty control list instead of a zero-scored one.
    mockQuery.mockResolvedValueOnce([[{ id: 12 }]]);
    mockQuery.mockResolvedValueOnce([
      [{ control_id: 5, total: "3", done: "0", pf_ids: [12] }], // untriaged rows counted, none Implemented yet
    ]);

    const result = await getApplicableControlsWithRequirementsQuery("iso_42001", 1, 7);

    expect(result).toEqual([{ control_id: 5, requirements_score: 0, project_framework_ids: [12] }]);

    const sql = mockQuery.mock.calls[1][0];
    expect(sql).toContain("is_applicable IS NULL");
  });
});

describe("getApplicableControlsWithRequirementsQuery — organization-wide", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockVisible = {};
  });

  it("counts project frameworks that see the same categories in one query", async () => {
    mockVisible = { 10: [2, 1], 20: [1, 2] };
    mockQuery.mockResolvedValueOnce([[{ id: 10 }, { id: 20 }]]); // two project frameworks
    mockQuery.mockResolvedValueOnce([[{ control_id: 1, total: "4", done: "2", pf_ids: [10, 20] }]]);

    const result = await getApplicableControlsWithRequirementsQuery("eu_ai_act", 1, null);

    // 2 done of 4 total
    expect(result).toEqual([
      { control_id: 1, requirements_score: 50, project_framework_ids: [10, 20] },
    ]);
    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(mockQuery.mock.calls[1][1].replacements.pfIds).toEqual([10, 20]);
  });

  it("sums completion across project frameworks that see different categories", async () => {
    mockVisible = { 10: [1], 20: [1, 3], 30: [] };
    mockQuery.mockResolvedValueOnce([[{ id: 10 }, { id: 20 }, { id: 30 }]]);
    mockQuery.mockResolvedValueOnce([[{ control_id: 1, total: "2", done: "2", pf_ids: [10] }]]); // pf 10
    mockQuery.mockResolvedValueOnce([
      [
        { control_id: 1, total: "2", done: "0", pf_ids: [20] },
        { control_id: 3, total: "1", done: "1", pf_ids: [20] },
      ],
    ]); // pf 20

    const result = await getApplicableControlsWithRequirementsQuery("eu_ai_act", 1, null);

    expect(result).toEqual([
      { control_id: 1, requirements_score: 50, project_framework_ids: [10, 20] },
      { control_id: 3, requirements_score: 100, project_framework_ids: [20] },
    ]);
    // pf 30 sees nothing and is not queried
    expect(mockQuery).toHaveBeenCalledTimes(3);
    expect(mockQuery.mock.calls[1][1].replacements).toMatchObject({
      pfIds: [10],
      visibleCategoryIds: [1],
    });
    expect(mockQuery.mock.calls[2][1].replacements).toMatchObject({
      pfIds: [20],
      visibleCategoryIds: [1, 3],
    });
  });

  it("reads ISO 42001 completion of every project framework in one query", async () => {
    mockQuery.mockResolvedValueOnce([[{ id: 11 }, { id: 21 }]]);
    mockQuery.mockResolvedValueOnce([[{ control_id: 5, total: "4", done: "3", pf_ids: [11, 21] }]]);

    const result = await getApplicableControlsWithRequirementsQuery("iso_42001", 1, null);

    expect(result).toEqual([
      { control_id: 5, requirements_score: 75, project_framework_ids: [11, 21] },
    ]);
    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(mockQuery.mock.calls[1][1].replacements).toMatchObject({
      organizationId: 1,
      projectFrameworkIds: [11, 21],
    });
  });
});

describe("getControlEvidenceMetricsQuery", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockReset();
  });

  it("runs no query for no controls", async () => {
    const result = await getControlEvidenceMetricsQuery([], "eu_ai_act", 1, {
      userId: 3,
      visibility: "public",
    });

    expect(result.size).toBe(0);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("reads every control in one org-scoped query and defaults the ones with no links", async () => {
    mockQuery.mockResolvedValueOnce([
      [{ control_id: 4, evidence_count: "2", avg_quality: "87.5", days_since_latest: 3 }],
    ]);

    const result = await getControlEvidenceMetricsQuery(
      [
        { control_id: 4, project_framework_ids: [10, 20] },
        { control_id: 9, project_framework_ids: [20] },
      ],
      "eu_ai_act",
      1,
      { userId: 3, visibility: "public" },
    );

    expect(result.get(4)).toEqual({ evidence_count: 2, avg_quality: 87.5, days_since_latest: 3 });
    expect(result.get(9)).toEqual({ evidence_count: 0, avg_quality: 0, days_since_latest: null });
    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toContain("fel.organization_id = :organizationId");
    expect(sql).toContain("eaa.organization_id = :organizationId");
    expect(sql).toContain("GROUP BY ce.requirement_id");
    expect(options.replacements).toEqual({
      controlIds: [4, 9],
      frameworkType: "eu_ai_act",
      organizationId: 1,
      scopeControlIds: [4, 4, 9],
      scopePfIds: [10, 20, 20],
    });
  });
});

describe("upsertControlScoresBulkQuery", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockReset();
  });

  const score = (control_id: number, overall_score = 50) => ({
    control_id,
    evidence_quality_score: 10,
    evidence_count_score: 20,
    evidence_recency_score: 30,
    requirements_score: 40,
    overall_score,
    readiness_level: "needs_work",
    recommendations: control_id % 2 ? ["Upload evidence documents for this control"] : null,
  });
  const scope = { project_id: 7, created_by: 3, visibility: "private" };

  it("upserts all controls in one statement and maps the stored rows by control id", async () => {
    // RETURNING order is not the VALUES order
    mockQuery.mockResolvedValueOnce([
      [
        { control_id: 2, overall_score: 60 },
        { control_id: 1, overall_score: 50 },
      ],
    ]);

    const stored = await upsertControlScoresBulkQuery("eu_ai_act", 1, scope, [
      score(1),
      score(2, 60),
    ]);

    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(stored.get(1)).toEqual({ control_id: 1, overall_score: 50 });
    expect(stored.get(2)).toEqual({ control_id: 2, overall_score: 60 });
    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toContain(
      "ON CONFLICT (control_id, framework_type, COALESCE(project_id, 0), COALESCE(created_by, 0), organization_id)",
    );
    expect(options.replacements).toMatchObject({
      organizationId: 1,
      frameworkType: "eu_ai_act",
      projectId: 7,
      createdBy: 3,
      visibility: "private",
      controlId_0: 1,
      recommendations_0: JSON.stringify(["Upload evidence documents for this control"]),
      controlId_1: 2,
      recommendations_1: null,
    });
  });

  it("keeps the last score of a control given twice", async () => {
    mockQuery.mockResolvedValueOnce([[{ control_id: 1 }]]);

    await upsertControlScoresBulkQuery("eu_ai_act", 1, scope, [score(1, 10), score(1, 90)]);

    const { replacements } = mockQuery.mock.calls[0][1];
    expect(replacements.overallScore_0).toBe(90);
    expect(replacements).not.toHaveProperty("controlId_1");
  });

  it("splits large inputs into chunks", async () => {
    mockQuery.mockResolvedValue([[]]);

    await upsertControlScoresBulkQuery(
      "eu_ai_act",
      1,
      scope,
      Array.from({ length: 1001 }, (_, i) => score(i + 1)),
    );

    expect(mockQuery).toHaveBeenCalledTimes(3);
    expect(mockQuery.mock.calls[2][1].replacements.controlId_0).toBe(1001);
  });

  it("runs no query for no scores", async () => {
    const stored = await upsertControlScoresBulkQuery("eu_ai_act", 1, scope, []);

    expect(stored.size).toBe(0);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe("getAssessmentCompletionQuery", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns the percentage of questions answered Done", async () => {
    mockQuery.mockResolvedValueOnce([[{ total: "70", done: "24" }]]);

    const result = await getAssessmentCompletionQuery(1, 7);

    expect(result).toBe(34);
  });

  it("returns null when the scope has no assessment questions", async () => {
    mockQuery.mockResolvedValueOnce([[{ total: "0", done: "0" }]]);

    const result = await getAssessmentCompletionQuery(1, 7);

    expect(result).toBeNull();
  });

  it("scopes to the project when one is given", async () => {
    mockQuery.mockResolvedValueOnce([[{ total: "10", done: "5" }]]);

    await getAssessmentCompletionQuery(1, 7);

    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toContain("answers_eu");
    expect(options.replacements).toMatchObject({ organizationId: 1, projectId: 7 });
  });

  it("carries its own organization predicate on the projects_frameworks join", async () => {
    mockQuery.mockResolvedValueOnce([[{ total: "10", done: "5" }]]);

    await getAssessmentCompletionQuery(1, 7);

    const sql = mockQuery.mock.calls[0][0];
    expect(sql).toContain("pf.organization_id = a.organization_id");
  });

  it("counts a question only in the framework it belongs to", async () => {
    mockQuery.mockResolvedValueOnce([[{ total: "10", done: "5" }]]);

    await getAssessmentCompletionQuery(1, 7);

    // A use case's old answers to the questions moved to EU AI Act
    // (organization) are not counted; the organizational project's are.
    expect(mockQuery.mock.calls[0][0]).toContain(
      "COALESCE(q.moved_to_framework_id, 1) = pf.framework_id",
    );
  });

  it("covers the whole organization when no project is given", async () => {
    mockQuery.mockResolvedValueOnce([[{ total: "10", done: "5" }]]);

    await getAssessmentCompletionQuery(1, null);

    expect(mockQuery.mock.calls[0][1].replacements).toMatchObject({ projectId: null });
  });
});

describe("upsertControlScoreQuery", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue([[{ id: 1 }]]);
  });

  it("persists the requirements score", async () => {
    await upsertControlScoreQuery(1, "eu_ai_act", 1, {
      project_id: 7,
      created_by: 2,
      visibility: "public",
      requirements_score: 75,
      evidence_quality_score: 80,
      evidence_count_score: 55,
      evidence_recency_score: 100,
      overall_score: 74,
      readiness_level: "needs_work",
      recommendations: ["Complete the remaining requirements for this control"],
    });

    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toContain("requirements_score");
    expect(sql).toContain("requirements_score = EXCLUDED.requirements_score");
    // A recalculation sets the visibility it was asked for, not the first run's.
    expect(sql).toContain("visibility = EXCLUDED.visibility");
    expect(options.replacements).toMatchObject({ requirements: 75, overallScore: 74 });
  });

  it("no longer writes the retired task and risk columns", async () => {
    await upsertControlScoreQuery(1, "eu_ai_act", 1, {
      requirements_score: 0,
      evidence_quality_score: 0,
      evidence_count_score: 0,
      evidence_recency_score: 0,
      overall_score: 0,
      readiness_level: "not_started",
    });

    const sql = mockQuery.mock.calls[0][0];
    expect(sql).not.toContain("task_completion_score");
    expect(sql).not.toContain("risk_mitigation_score");
  });
});

describe("upsertFrameworkScoreQuery", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue([[{ id: 1 }]]);
  });

  it("persists both layers of the framework score", async () => {
    await upsertFrameworkScoreQuery("eu_ai_act", 1, {
      project_id: 7,
      total_controls: 39,
      avg_score: 54,
      controls_avg_score: 60,
      assessment_score: 40,
      ready_count: 1,
      needs_work_count: 2,
      at_risk_count: 3,
      not_started_count: 4,
      weakest_controls: [],
    });

    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toContain("controls_avg_score");
    expect(sql).toContain("assessment_score");
    expect(sql).toContain("visibility = EXCLUDED.visibility");
    expect(options.replacements).toMatchObject({
      avgScore: 54,
      controlsAvgScore: 60,
      assessmentScore: 40,
    });
  });

  it("stores a null assessment score when the framework has no questions", async () => {
    await upsertFrameworkScoreQuery("iso_42001", 1, {
      total_controls: 10,
      avg_score: 60,
      controls_avg_score: 60,
      assessment_score: null,
      ready_count: 0,
      needs_work_count: 0,
      at_risk_count: 0,
      not_started_count: 10,
    });

    expect(mockQuery.mock.calls[0][1].replacements).toMatchObject({ assessmentScore: null });
  });
});

describe("pruneControlScoresQuery", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue([[{ control_id: 5 }, { control_id: 6 }]]);
  });

  it("scopes the delete by every column of the upsert's conflict key except control_id", async () => {
    // uq_ctrl_readiness_full is
    //   (control_id, framework_type, COALESCE(project_id, 0), COALESCE(created_by, 0), organization_id)
    // A looser scope would let one user's recalculation destroy another user's
    // rows, or a project-scoped run destroy the organization-wide rows.
    await pruneControlScoresQuery("eu_ai_act", 1, 7, 2, [1, 2, 3]);

    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toContain("DELETE FROM control_readiness_scores");
    expect(sql).toContain("organization_id = :organizationId");
    expect(sql).toContain("framework_type = :frameworkType");
    expect(sql).toContain("COALESCE(project_id, 0) = COALESCE(:projectId::int, 0)");
    expect(sql).toContain("COALESCE(created_by, 0) = COALESCE(:createdBy::int, 0)");
    expect(options.replacements).toMatchObject({
      organizationId: 1,
      frameworkType: "eu_ai_act",
      projectId: 7,
      createdBy: 2,
    });
  });

  it("excludes the recalculated control ids from the delete", async () => {
    await pruneControlScoresQuery("eu_ai_act", 1, 7, 2, [1, 2, 3]);

    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toContain("control_id NOT IN (:applicableControlIds)");
    expect(options.replacements.applicableControlIds).toEqual([1, 2, 3]);
  });

  it("uses named replacements only — no interpolated ids", async () => {
    await pruneControlScoresQuery("iso_42001", 1, null, null, [11, 12]);

    const sql = mockQuery.mock.calls[0][0];
    expect(sql).not.toContain("11");
    expect(sql).not.toContain("iso_42001");
  });

  it("passes a null project and creator through as null for the organization-wide scope", async () => {
    await pruneControlScoresQuery("eu_ai_act", 1, null, null, [1]);

    expect(mockQuery.mock.calls[0][1].replacements).toMatchObject({
      projectId: null,
      createdBy: null,
    });
  });

  it("deletes nothing when the applicable set is empty", async () => {
    const removed = await pruneControlScoresQuery("eu_ai_act", 1, 7, 2, []);

    expect(mockQuery).not.toHaveBeenCalled();
    expect(removed).toBe(0);
  });

  it("returns the number of rows removed", async () => {
    const removed = await pruneControlScoresQuery("eu_ai_act", 1, 7, 2, [1]);

    expect(removed).toBe(2);
  });
});

describe("getWeakestControlsQuery", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue([[]]);
  });

  it("does not select the retired task and risk columns", async () => {
    await getWeakestControlsQuery(1, 10, null, null, undefined);

    const sql = mockQuery.mock.calls[0][0];
    expect(sql).not.toContain("task_completion_score");
    expect(sql).not.toContain("risk_mitigation_score");
    // still selects the columns getRecommendations and getWeakest actually consume
    expect(sql).toContain("evidence_quality_score");
    expect(sql).toContain("evidence_count_score");
    expect(sql).toContain("evidence_recency_score");
    expect(sql).toContain("recommendations");
  });
});

describe("getReadinessCalculationQuery", () => {
  beforeEach(() => jest.clearAllMocks());

  it("reads the score within the organization only", async () => {
    mockQuery.mockResolvedValueOnce([[{ id: 5, visibility: "public" }]]);
    expect(await getReadinessCalculationQuery(5, 42)).toEqual({ id: 5, visibility: "public" });
    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toContain("organization_id = :organizationId");
    expect(options.replacements).toEqual({ id: 5, organizationId: 42 });
  });

  it("returns null when no row matches", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    expect(await getReadinessCalculationQuery(5, 7)).toBeNull();
  });
});

describe("deleteReadinessCalculationQuery", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue([[]]);
  });

  it("deletes the score, its control scores and its history points, scoped to one person", async () => {
    await deleteReadinessCalculationQuery(
      { id: 5, framework_type: "eu_ai_act", project_id: 49, created_by: 9, visibility: "public" },
      42,
      { ownPrivateRows: true },
    );
    expect(mockQuery).toHaveBeenCalledTimes(3);
    const [scoreSql, controlSql, historySql] = mockQuery.mock.calls.map((c) => c[0] as string);
    expect(scoreSql).toContain("DELETE FROM framework_readiness_scores");
    expect(scoreSql).toContain("id = :id AND organization_id = :organizationId");
    for (const sql of [controlSql, historySql]) {
      expect(sql).toContain("organization_id = :organizationId");
      expect(sql).toContain("COALESCE(project_id, 0) = COALESCE(:projectId::int, 0)");
      expect(sql).toContain("COALESCE(created_by, 0) = COALESCE(:createdBy::int, 0)");
    }
    expect(controlSql).toContain("DELETE FROM control_readiness_scores");
    expect(historySql).toContain("DELETE FROM readiness_history");
    // Every history point of the calculation, whichever visibility it was
    // recorded with: a recalculation can switch it.
    expect(historySql).not.toContain("visibility");
    expect(controlSql).not.toContain("visibility");
    for (const [, options] of mockQuery.mock.calls) {
      expect(options.transaction).toBe("tx");
      expect(options.replacements).toMatchObject({
        organizationId: 42,
        frameworkType: "eu_ai_act",
        projectId: 49,
        createdBy: 9,
      });
    }
  });
});

describe("deleteReadinessCalculationQuery for someone else's public calculation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue([[]]);
  });

  it("leaves the person's private control scores and history points alone", async () => {
    await deleteReadinessCalculationQuery(
      { id: 5, framework_type: "eu_ai_act", project_id: 49, created_by: 9, visibility: "public" },
      42,
      { ownPrivateRows: false },
    );
    const [, controlSql, historySql] = mockQuery.mock.calls.map((c) => c[0] as string);
    expect(controlSql).toContain("AND visibility = 'public'");
    expect(historySql).toContain("AND visibility = 'public'");
  });
});

describe("getOwnCalculationVisibilityQuery", () => {
  beforeEach(() => jest.clearAllMocks());

  it("reads the person's calculation in the scope", async () => {
    mockQuery.mockResolvedValueOnce([[{ visibility: "private" }]]);
    expect(await getOwnCalculationVisibilityQuery("eu_ai_act", 42, 49, 9)).toBe("private");
    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toContain("FROM framework_readiness_scores");
    expect(sql).toContain("COALESCE(project_id, 0) = COALESCE(:projectId::int, 0)");
    expect(sql).toContain("COALESCE(created_by, 0) = COALESCE(:createdBy::int, 0)");
    expect(options.replacements).toEqual({
      organizationId: 42,
      frameworkType: "eu_ai_act",
      projectId: 49,
      createdBy: 9,
    });
  });

  it("answers null when there is none and public for anything not private", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    expect(await getOwnCalculationVisibilityQuery("eu_ai_act", 42, null, 9)).toBeNull();
    mockQuery.mockResolvedValueOnce([[{ visibility: "all" }]]);
    expect(await getOwnCalculationVisibilityQuery("eu_ai_act", 42, null, 9)).toBe("public");
  });
});

describe("EU AI Act (organization) readiness queries", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockVisible = {};
  });

  it("filters controls_struct_eu to framework 29 for eu_ai_act_organization", async () => {
    mockVisible = { 290: [1, 2] };
    mockQuery
      .mockResolvedValueOnce([[{ id: 290 }]])
      .mockResolvedValueOnce([[{ control_id: 101, total: "4", done: "2", pf_ids: [290] }]]);

    const result = await getApplicableControlsWithRequirementsQuery(
      "eu_ai_act_organization",
      1,
      50,
    );

    expect(result).toEqual([
      { control_id: 101, requirements_score: 50, project_framework_ids: [290] },
    ]);
    expect(mockQuery.mock.calls[0][1].replacements).toMatchObject({
      frameworkName: "EU AI Act (organization)",
      projectId: 50,
    });
    const [controlSql] = mockQuery.mock.calls[1];
    expect(controlSql).toContain("COALESCE(cs.moved_to_framework_id, 1) = 29");
  });

  it("reads file_entity_links under framework_type 'eu_ai_act' for eu_ai_act_organization", async () => {
    mockQuery.mockResolvedValueOnce([
      [{ control_id: 101, evidence_count: "2", avg_quality: "80", days_since_latest: "5" }],
    ]);

    const result = await getControlEvidenceMetricsQuery(
      [{ control_id: 101, project_framework_ids: [290] }],
      "eu_ai_act_organization",
      1,
      { userId: 3, visibility: "public" },
    );

    expect(result.get(101)).toEqual({
      evidence_count: 2,
      avg_quality: 80,
      days_since_latest: 5,
    });
    expect(mockQuery.mock.calls[0][1].replacements).toMatchObject({
      frameworkType: "eu_ai_act",
      organizationId: 1,
    });
  });

  it("scopes getAssessmentCompletionQuery to framework 29 when passed", async () => {
    mockQuery.mockResolvedValueOnce([[{ total: "5", done: "3" }]]);

    const score = await getAssessmentCompletionQuery(1, 50, 29);

    expect(score).toBe(60);
    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toContain("pf.framework_id = :frameworkId");
    expect(options.replacements).toEqual({
      organizationId: 1,
      projectId: 50,
      frameworkId: 29,
    });
  });
});
