// Same value as the isolation matrix (shared Postgres instance).
jest.setTimeout(60000);

/**
 * A private readiness score or file analysis belongs to the person who ran
 * it. These are the readers outside the readiness page: each must leave
 * another person's private rows out, and whatever is sent to several people
 * must leave out every private row.
 */

// A key without a network call: the model fails, so the analysis takes the
// fallback path and is stored all the same.
jest.mock("../../utils/llmKey.utils", () => ({
  ...jest.requireActual("../../utils/llmKey.utils"),
  getLLMKeysWithKeyQuery: async () => [
    { name: "OpenAI", key: "test", url: null, model: "test", custom_headers: null },
  ],
}));
jest.mock("../../advisor/evidenceAnalyzer/analyzer.service", () => ({
  ...jest.requireActual("../../advisor/evidenceAnalyzer/analyzer.service"),
  analyzeEvidence: async () => {
    throw new Error("no model in tests");
  },
}));

import { availableEvidenceAiTools } from "../../advisor/functions/evidenceAiFunctions";
import { availableReadinessTools } from "../../advisor/functions/readinessFunctions";
import { sequelize } from "../../database/db";
import { trackAIContent } from "../../middleware/aiContentTracker.middleware";
import { analyzeFileForUser } from "../../services/evidenceAnalysis.service";
import {
  collectEvidenceGapsInput,
  collectReadinessInput,
} from "../../services/reporting/analyzers/collectAnalyzerInputs";
import { frameworkGapWorkflow } from "../../services/workflows/definitions/frameworkGap.workflow";
import { getUnreviewedQuery, markReviewedQuery } from "../../utils/aiContent.utils";
import { getEvidenceGapsQuery } from "../../utils/evidenceAi.utils";
import { buildWeeklyDigest, detectComplianceDrop } from "../../utils/proactiveDetection.utils";
import {
  insertReadinessHistoryQuery,
  upsertControlScoresBulkQuery,
  upsertFrameworkScoreQuery,
} from "../../utils/readiness.utils";
import { createTestFile, createTestFileEntityLink, createTestProject } from "../factories";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";

const migration = require("../../database/migrations/20261230120000-private-ai-content-visibility.js");

const FRAMEWORK = "eu_ai_act";
type Visibility = "public" | "private";

describe("private readiness results", () => {
  let orgId: number;
  let owner: number;
  let colleague: number;
  let projectId: number;

  // evidence_ai_analysis and ai_content_metadata are not reached by cleanup.
  const clean = async () => {
    await sequelize.query(`TRUNCATE TABLE evidence_ai_analysis, ai_content_metadata`);
    await cleanupDatabase();
  };

  beforeEach(async () => {
    await clean();
    orgId = await createTestOrganization("Private results org");
    owner = await createTestUser(orgId, 1, `owner-${Date.now()}@test.com`, "Password123!");
    colleague = await createTestUser(orgId, 1, `colleague-${Date.now()}@test.com`, "Password123!");
    projectId = await createTestProject(orgId, owner);
  });

  afterAll(async () => {
    await clean();
    await sequelize.close();
  });

  /** A stored calculation: one framework score with one control score. */
  const calculation = async (
    visibility: Visibility,
    score: number,
    {
      controlId = 1,
      createdBy = owner,
      project = null as number | null,
      framework = FRAMEWORK,
    } = {},
  ) => {
    const scope = { project_id: project, created_by: createdBy, visibility };
    const counts = {
      total_controls: 1,
      ready_count: 0,
      needs_work_count: 0,
      at_risk_count: 1,
      not_started_count: 0,
    };
    await upsertControlScoresBulkQuery(framework, orgId, scope, [
      {
        control_id: controlId,
        evidence_quality_score: 20,
        evidence_count_score: 20,
        evidence_recency_score: 20,
        requirements_score: 20,
        overall_score: score,
        readiness_level: "at_risk",
        recommendations: null,
      },
    ]);
    const row = await upsertFrameworkScoreQuery(framework, orgId, {
      ...scope,
      ...counts,
      avg_score: score,
      controls_avg_score: score,
      assessment_score: null,
    });
    await insertReadinessHistoryQuery(framework, orgId, { ...scope, ...counts, avg_score: score });
    return row.id as number;
  };

  /** A file with an analysis, linked to a control template. */
  const analyzedFile = async (visibility: Visibility, grade: string, controlId: number) => {
    const file_id = await createTestFile(orgId, owner);
    await createTestFileEntityLink(orgId, {
      file_id,
      framework_type: FRAMEWORK,
      entity_type: "control",
      entity_id: controlId,
    });
    await sequelize.query(
      `INSERT INTO evidence_ai_analysis
         (file_id, organization_id, overall_quality_grade, analyzed_at, analyzed_by, visibility)
       VALUES (:file_id, :orgId, :grade, NOW(), :owner, :visibility)`,
      { replacements: { file_id, orgId, grade, owner, visibility } },
    );
    return file_id;
  };

  const euControl = async () => {
    const [rows] = await sequelize.query(
      `SELECT id FROM controls_struct_eu WHERE moved_to_framework_id IS NULL ORDER BY id LIMIT 1`,
    );
    return (rows as { id: number }[])[0].id;
  };

  it("advisor recommendations: the owner's private scores reach the owner only", async () => {
    await calculation("private", 10, { controlId: 1 });
    await calculation("public", 40, { controlId: 2, createdBy: colleague });
    const controls = async (userId?: number) =>
      (
        await availableReadinessTools.generate_recommendations(
          { framework_type: FRAMEWORK },
          orgId,
          userId,
        )
      ).recommendations.map((r: any) => r.control_id);

    expect(await controls(owner)).toEqual([1, 2]);
    expect(await controls(colleague)).toEqual([2]);
    expect(await controls()).toEqual([2]);
  });

  it("advisor evidence evaluation: a private grade and date reach the owner only", async () => {
    const control = await euControl();
    await analyzedFile("private", "F", control);
    const evaluate = async (userId?: number) =>
      availableReadinessTools.evaluate_evidence(
        { control_id: control, framework_type: FRAMEWORK },
        orgId,
        userId,
      );

    const hidden = { evidence_count: 1, avg_quality_score: 0, days_since_latest: null };
    expect(await evaluate(owner)).toMatchObject({
      evidence_count: 1,
      avg_quality_score: 20,
      days_since_latest: 0,
    });
    expect(await evaluate(colleague)).toMatchObject(hidden);
    expect(await evaluate()).toMatchObject(hidden);

    // A framework without an evidence mapping is not reported as "no evidence".
    const other = await availableReadinessTools.evaluate_evidence(
      { control_id: control, framework_type: "iso_27001" },
      orgId,
      owner,
    );
    expect(other).toMatchObject({ supported: false });
    expect(other).not.toHaveProperty("evidence_count");
  });

  it("evidence gaps: a private grade makes evidence adequate for the owner only", async () => {
    const control = await euControl();
    await analyzedFile("private", "A", control);
    const gapType = (gaps: any[]) => gaps.find((g) => g.control_id === control)?.gap_type;
    const viewedBy = async (userId?: number) =>
      gapType(
        await getEvidenceGapsQuery(orgId, FRAMEWORK, undefined, undefined, undefined, userId),
      );

    expect(await viewedBy(owner)).toBe("adequate");
    expect(await viewedBy(colleague)).toBe("low_quality");
    expect(await viewedBy()).toBe("low_quality");
    expect(gapType((await collectEvidenceGapsInput(1, orgId)).gaps)).toBe("low_quality");

    const advisor = async (userId: number) =>
      JSON.stringify(
        await availableEvidenceAiTools.detect_evidence_gaps(
          { framework_type: FRAMEWORK },
          orgId,
          userId,
        ),
      );
    expect(await advisor(owner)).not.toEqual(await advisor(colleague));
  });

  it("reports carry public scores only, whoever runs them", async () => {
    await calculation("private", 10, { project: projectId });
    expect(await collectReadinessInput(projectId, [1], orgId)).toMatchObject([
      { controlScores: [], frameworkScore: null, failed: false },
    ]);

    await calculation("public", 40, { project: projectId, createdBy: colleague });
    const [report] = await collectReadinessInput(projectId, [1], orgId);
    expect(report.frameworkScore).toMatchObject({ created_by: colleague });
    expect(report.controlScores).toHaveLength(1);
  });

  it("a report carries EU AI Act (organization) scores next to another framework's", async () => {
    const onProject = { project: projectId, createdBy: colleague };
    await calculation("public", 61, { ...onProject, framework: "iso_42001" });
    await calculation("public", 37, { ...onProject, framework: "eu_ai_act_organization" });
    await calculation("private", 5, { project: projectId, framework: "eu_ai_act_organization" });

    const report = await collectReadinessInput(projectId, [2, 29], orgId);
    expect(report.map((r) => [r.framework, Number(r.frameworkScore.avg_score)])).toEqual([
      ["EU AI Act (organization)", 37],
      ["ISO 42001", 61],
    ]);
    expect(report.map((r) => r.controlScores.length)).toEqual([1, 1]);
  });

  it("the framework gap workflow, digest and drop alert ignore private scores", async () => {
    const step = async (id: string) =>
      (await frameworkGapWorkflow.steps
        .find((s) => s.id === id)!
        .handler({ organizationId: orgId, results: {} } as any)) as { output: any[] };

    // As public scores, 90 followed by 10 is a drop worth an alert.
    await calculation("public", 90, { createdBy: colleague });
    await calculation("private", 10);

    expect((await step("scan_frameworks")).output).toEqual([]);
    expect((await step("fetch_weakest_controls")).output.map((c) => c.score)).toEqual([90]);
    expect(await detectComplianceDrop(orgId)).toEqual([]);
    const digest = await buildWeeklyDigest(orgId);
    expect(digest.frameworkScores.map((f) => Number(f.avg_score))).toEqual([90]);
  });

  it("a private AI content item cannot be reviewed, or read, by a colleague", async () => {
    const item = await trackAIContent(
      orgId,
      "readiness_score",
      1,
      { badgeType: "generated", promptSummary: "42/100", visibility: "private" },
      owner,
    );
    const review = (reviewed_by: number) =>
      markReviewedQuery(item.id, orgId, { review_action: "approved", reviewed_by });

    expect(await review(colleague)).toBeNull();
    expect(await review(owner)).toMatchObject({ id: item.id, human_reviewed: true });
  });

  it("a private file analysis is recorded as private AI content", async () => {
    const fileId = await createTestFile(orgId, owner);
    await sequelize.query(
      `UPDATE files SET type = 'text/plain', content = :content WHERE id = :fileId`,
      { replacements: { fileId, content: Buffer.from("Human oversight procedure.") } },
    );
    const outcome = await analyzeFileForUser({
      fileId,
      organizationId: orgId,
      userId: owner,
      visibility: "private",
      canOverride: false,
    });
    expect(outcome.kind).toBe("analyzed");

    const seen = async (userId: number) =>
      (await getUnreviewedQuery(orgId, 50, 0, userId)).items.map((i) => i.entity_id);
    // Recording is not awaited by the analysis.
    for (let i = 0; i < 50 && (await seen(owner)).length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(await seen(owner)).toEqual([fileId]);
    expect(await seen(colleague)).toEqual([]);
  });

  it("the migration hides content of private results stored as public, and nothing else", async () => {
    const track = async (type: string, entityId: number, label: string, by: number) =>
      trackAIContent(orgId, type, entityId, { badgeType: "generated", promptSummary: label }, by);

    const publicScore = await calculation("public", 40, { createdBy: colleague });
    await track("readiness_score", publicScore, "public score", colleague);
    const privateScore = await calculation("private", 10);
    await track("readiness_score", privateScore, "private score", owner);
    // Calculated privately, then again as public: the score row is public now.
    const switched = await calculation("private", 20, { project: projectId });
    await track("readiness_score", switched, "was private", owner);
    await sequelize.query(
      `UPDATE framework_readiness_scores SET visibility = 'public' WHERE id = :id`,
      {
        replacements: { id: switched },
      },
    );
    await track("readiness_score", 999999, "deleted score", colleague);
    await track("evidence", await analyzedFile("private", "F", 1), "private file", owner);
    await track("evidence", await analyzedFile("public", "F", 1), "public file", owner);
    await track("evidence", 999999, "deleted file", owner);
    // Analyzed once, then again as public: only the later item is known to be.
    const reanalyzed = await createTestFile(orgId, owner);
    await track("evidence", reanalyzed, "earlier run", owner);
    await sequelize.query(
      `INSERT INTO evidence_ai_analysis
         (file_id, organization_id, overall_quality_grade, analyzed_at, analyzed_by, visibility)
       VALUES (:reanalyzed, :orgId, 'A', NOW(), :owner, 'public')`,
      { replacements: { reanalyzed, orgId, owner } },
    );
    await track("evidence", reanalyzed, "public rerun", owner);
    await track("report_run", 1, "report", owner);

    await migration.up({ sequelize });
    await migration.up({ sequelize });

    const outsider = await createTestUser(orgId, 1, `third-${Date.now()}@test.com`, "Password123!");
    const seen = async (userId: number) =>
      (await getUnreviewedQuery(orgId, 50, 0, userId)).items.map((i) => i.prompt_summary).sort();
    expect(await seen(outsider)).toEqual(["public file", "public rerun", "public score", "report"]);
    expect(await seen(owner)).toEqual([
      "deleted file",
      "earlier run",
      "private file",
      "private score",
      "public file",
      "public rerun",
      "public score",
      "report",
      "was private",
    ]);
  });
});
