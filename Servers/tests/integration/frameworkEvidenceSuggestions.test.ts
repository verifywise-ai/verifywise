jest.setTimeout(60000);

/*
 * Framework evidence suggestions against a real database: the job's matching
 * and insert (the LLM matcher is mocked, everything else is real), and accept
 * writing the file_entity_links row that attaching the file by hand writes.
 */

const mockMatch = jest.fn();
jest.mock("../../advisor/evidenceAnalyzer/controlMatcher", () => ({
  matchControlsSemantic: (...args: unknown[]) => mockMatch(...args),
}));
// The org's LLM key: a fake one builds a model object without any network.
const mockKeys = jest.fn();
jest.mock("../../utils/llmKey.utils", () => ({
  ...jest.requireActual("../../utils/llmKey.utils"),
  getLLMKeysWithKeyQuery: (...args: unknown[]) => mockKeys(...args),
}));
// No Redis in this suite: the queue is never reached.
const mockEnqueue = jest.fn(async (_data: unknown) => undefined);
jest.mock("../../services/automations/automationProducer", () => ({
  enqueueFrameworkEvidenceSuggestions: (data: unknown) => mockEnqueue(data),
}));
// The batch analysis is checked for how it calls the analyzer, not re-run.
const mockAnalyzeFile = jest.fn();
jest.mock("../../services/evidenceAnalysis.service", () => ({
  ...jest.requireActual("../../services/evidenceAnalysis.service"),
  analyzeFileForUser: (...args: unknown[]) => mockAnalyzeFile(...args),
}));

import { QueryTypes } from "sequelize";
import { cleanupDatabase, createTestUser, seedFrameworks } from "./helpers";
import { sequelize } from "../../database/db";
import { seedTwoTenantContexts } from "./tenant-isolation/tenantIsolation.harness";
import { createTestFile, createTestProject } from "../factories";
import { addFrameworkToProjectQuery } from "../../utils/framework.utils";
import {
  REQUIREMENTS_PER_MATCH_CALL,
  runFrameworkEvidenceSuggestions,
} from "../../services/frameworkEvidenceSuggestions/runner";
import { requestFrameworkEvidenceSuggestions } from "../../services/frameworkEvidenceSuggestions";
import {
  finishRunQuery,
  getExistingLinkKeysQuery,
  getRequirementRowsQuery,
  getRequirementSource,
  getRunQuery,
  recordAnalysisAttemptQuery,
  recordMatchedFileQuery,
  startRunQuery,
  upsertSuggestionQuery,
} from "../../utils/frameworkEvidenceSuggestions.utils";
import { withOrganizationScope } from "../../utils/slackWebhook.utils";

const EU = 1;
const KEY = { id: 1, name: "OpenAI", key: "sk-test", url: null, model: "gpt-4o-mini" };

// evidence_ai_analysis has no foreign key to files, so cleanupDatabase leaves
// its rows behind while file ids restart at 1: another test's analysis would
// then belong to this test's files.
const clearAnalyses = () => sequelize.query("DELETE FROM evidence_ai_analysis");

afterEach(async () => {
  await cleanupDatabase();
  await clearAnalyses();
});

beforeEach(async () => {
  await clearAnalyses();
  mockMatch.mockReset();
  mockEnqueue.mockClear();
  mockAnalyzeFile.mockReset();
  mockKeys.mockReset();
  mockKeys.mockResolvedValue([KEY]);
});

const addFramework = async (orgId: number, projectId: number, userId: number) => {
  const transaction = await sequelize.transaction();
  await addFrameworkToProjectQuery(EU, projectId, orgId, transaction, userId);
  await transaction.commit();
};

const analyze = async (
  orgId: number,
  fileId: number,
  analyzedBy: number,
  visibility: "public" | "private" = "public",
) => {
  await sequelize.query(
    `INSERT INTO evidence_ai_analysis
       (file_id, organization_id, summary, key_findings, compliance_areas, analyzed_by, visibility)
     VALUES (:fileId, :orgId, 'Risk management policy', '["Risks are reviewed"]'::jsonb,
             '["Risk management"]'::jsonb, :analyzedBy, :visibility)`,
    { replacements: { fileId, orgId, analyzedBy, visibility } },
  );
};

/** Two of the use case's EU AI Act subcontrols: [template id, the use case's row id]. */
const subcontrolsOf = async (orgId: number, projectId: number) =>
  (await sequelize.query(
    `SELECT sc.subcontrol_meta_id AS struct_id, sc.id AS impl_id, sc.status
       FROM subcontrols_eu sc
       JOIN controls_eu c ON c.id = sc.control_id
       JOIN projects_frameworks pf ON pf.id = c.projects_frameworks_id
      WHERE pf.project_id = :projectId AND pf.framework_id = 1 AND sc.organization_id = :orgId
      ORDER BY sc.id
      LIMIT 2`,
    { replacements: { orgId, projectId }, type: QueryTypes.SELECT },
  )) as Array<{ struct_id: number; impl_id: number; status: string | null }>;

const suggestionRows = async (orgId: number) =>
  (await sequelize.query(
    `SELECT * FROM framework_evidence_suggestions WHERE organization_id = :orgId ORDER BY id`,
    { replacements: { orgId }, type: QueryTypes.SELECT },
  )) as any[];

const runRow = async (orgId: number, projectId: number) =>
  (
    (await sequelize.query(
      `SELECT * FROM framework_evidence_suggestion_runs
      WHERE organization_id = :orgId AND project_id = :projectId AND framework_id = 1`,
      { replacements: { orgId, projectId }, type: QueryTypes.SELECT },
    )) as any[]
  )[0];

const match = (structId: number, score = 82) => ({
  control_id: structId,
  control_title: "t",
  framework_type: "eu_ai_act_subcontrol",
  match_score: score,
  matched_areas: ["Risk management"],
  rationale: "The policy describes the risk review this subcontrol asks for.",
});

const setup = async () => {
  await seedFrameworks();
  const { owner, attacker } = await seedTwoTenantContexts();
  const projectId = await createTestProject(owner.orgId, owner.userId);
  await addFramework(owner.orgId, projectId, owner.userId);
  const [first, second] = await subcontrolsOf(owner.orgId, projectId);
  return { owner, attacker, projectId, first, second };
};

/** A re-analysis: the analysis changes, so the next run matches the file again. */
const reanalyze = (fileId: number) =>
  sequelize.query(
    `UPDATE evidence_ai_analysis SET analyzed_at = analyzed_at + INTERVAL '1 minute'
      WHERE file_id = :fileId`,
    { replacements: { fileId } },
  );

const attemptOf = async (fileId: number) =>
  (
    (await sequelize.query(
      `SELECT outcome, attempted_at FROM framework_evidence_analysis_attempts WHERE file_id = :fileId`,
      { replacements: { fileId }, type: QueryTypes.SELECT },
    )) as Array<{ outcome: string; attempted_at: Date }>
  )[0];

/** The matcher answers only with the given matches that are in the call's chunk. */
const matchOnly = (matches: ReturnType<typeof match>[]) =>
  mockMatch.mockImplementation(async (params: { candidates: any[] }) =>
    matches.filter((m) =>
      params.candidates.some(
        (c) => c.control_id === m.control_id && c.framework_type === m.framework_type,
      ),
    ),
  );

const scopeOf = (orgId: number, projectId: number) => ({
  organizationId: orgId,
  projectId,
  frameworkId: EU,
});

/** Start a run as the API does (taking its token), then run its job. */
const runMatch = async (
  orgId: number,
  projectId: number,
  userId: number,
  mode: "match" | "analyze_and_match" = "match",
) => {
  const runToken = await startRunQuery({
    ...scopeOf(orgId, projectId),
    mode,
    requestedByUserId: userId,
  });
  if (!runToken) throw new Error("a run is already active");
  await runFrameworkEvidenceSuggestions({
    ...scopeOf(orgId, projectId),
    userId,
    role: "Admin",
    mode,
    runToken,
  });
  return runToken;
};

const subcontrolCount = async (orgId: number, projectId: number) =>
  Number(
    (
      (await sequelize.query(
        `SELECT COUNT(*) AS n
           FROM subcontrols_eu sc
           JOIN controls_eu c ON c.id = sc.control_id
           JOIN projects_frameworks pf ON pf.id = c.projects_frameworks_id
          WHERE pf.project_id = :projectId AND sc.organization_id = :orgId`,
        { replacements: { orgId, projectId }, type: QueryTypes.SELECT },
      )) as Array<{ n: string }>
    )[0].n,
  );

describe("framework evidence suggestions job", () => {
  it("stores the matches of the use case's analyzed files, skipping pairs already linked", async () => {
    const { owner, projectId, first, second } = await setup();
    const analyzed = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    const unanalyzed = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    const otherUseCase = await createTestFile(owner.orgId, owner.userId);
    await analyze(owner.orgId, analyzed, owner.userId);
    await analyze(owner.orgId, otherUseCase, owner.userId);
    // Already evidence for the second subcontrol: not suggested again.
    await sequelize.query(
      `INSERT INTO file_entity_links
         (organization_id, file_id, framework_type, entity_type, entity_id, link_type)
       VALUES (:orgId, :fileId, 'eu_ai_act', 'subcontrol', :implId, 'evidence')`,
      { replacements: { orgId: owner.orgId, fileId: analyzed, implId: second.impl_id } },
    );
    matchOnly([match(first.struct_id), match(second.struct_id, 90)]);

    await runMatch(owner.orgId, projectId, owner.userId);

    // Only the use case's analyzed file reached the matcher, with every one
    // of the use case's subcontrols as a candidate, in chunks it sees whole.
    const total = await subcontrolCount(owner.orgId, projectId);
    const calls = mockMatch.mock.calls.map((c) => c[0]);
    expect(calls.every((p) => p.summary === "Risk management policy")).toBe(true);
    expect(calls[0].complianceAreas).toEqual(["Risk management"]);
    expect(calls.every((p) => p.preFilterMaxPerFramework >= p.candidates.length)).toBe(true);
    const seen = calls.flatMap((p) => p.candidates);
    expect(seen).toHaveLength(total);
    expect(new Set(seen.map((c: any) => c.control_id)).size).toBe(total);
    expect(seen.every((c: any) => c.framework_type === "eu_ai_act_subcontrol")).toBe(true);
    expect(calls.length).toBe(
      Math.ceil(total / Math.max(REQUIREMENTS_PER_MATCH_CALL, Math.ceil(total / 6))),
    );

    const rows = await suggestionRows(owner.orgId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      project_id: projectId,
      framework_id: EU,
      framework_type: "eu_ai_act",
      entity_type: "subcontrol",
      impl_id: first.impl_id,
      struct_id: first.struct_id,
      file_id: analyzed,
      match_score: 82,
      status: "suggested",
      private_to_user_id: null,
    });
    expect(rows.map((r) => r.file_id)).not.toContain(unanalyzed);

    expect(await runRow(owner.orgId, projectId)).toMatchObject({
      status: "done",
      files_checked: 1,
      suggestions_created: 1,
    });
  });

  it("does not read another member's private analysis, and keeps the owner's private", async () => {
    const { owner, projectId, first } = await setup();
    const colleague = await createTestUser(
      owner.orgId,
      3,
      `colleague-${Date.now()}@test.com`,
      "Password123!",
    );
    const theirs = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    const mine = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    await analyze(owner.orgId, theirs, colleague, "private");
    await analyze(owner.orgId, mine, owner.userId, "private");
    matchOnly([match(first.struct_id)]);

    await runMatch(owner.orgId, projectId, owner.userId);

    // One file reached the matcher: the colleague's private analysis did not.
    expect(new Set(mockMatch.mock.calls.map((c) => c[0].summary)).size).toBe(1);
    expect(mockMatch.mock.calls.length).toBeLessThanOrEqual(6);
    const rows = await suggestionRows(owner.orgId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ file_id: mine, private_to_user_id: owner.userId });
  });

  it("stores nothing without an LLM key and records no_llm_key", async () => {
    const { owner, projectId, first } = await setup();
    const file = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    await analyze(owner.orgId, file, owner.userId);
    mockKeys.mockResolvedValue([]);
    matchOnly([match(first.struct_id)]);

    await runMatch(owner.orgId, projectId, owner.userId);

    expect(mockMatch).not.toHaveBeenCalled();
    expect(await suggestionRows(owner.orgId)).toHaveLength(0);
    expect((await runRow(owner.orgId, projectId)).status).toBe("no_llm_key");

    const status = await owner.request.get(
      `/api/v1/framework-evidence-suggestions/projects/${projectId}/frameworks/${EU}/status`,
    );
    expect(status.status).toBe(200);
    expect(status.body.data).toMatchObject({
      supported: true,
      state: "no_llm_key",
      no_llm_key: true,
      unanalyzed_files: 0,
    });
  });

  it("does not bring back a dismissed suggestion on a re-run", async () => {
    const { owner, projectId, first } = await setup();
    const file = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    await analyze(owner.orgId, file, owner.userId);
    matchOnly([match(first.struct_id)]);
    await runMatch(owner.orgId, projectId, owner.userId);
    const [row] = await suggestionRows(owner.orgId);

    const dismissed = await owner.request.post(
      `/api/v1/framework-evidence-suggestions/${row.id}/dismiss`,
    );
    expect(dismissed.status).toBe(200);

    matchOnly([match(first.struct_id, 95)]);
    await reanalyze(file);
    await runMatch(owner.orgId, projectId, owner.userId);

    const rows = await suggestionRows(owner.orgId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "dismissed", match_score: 82 });
  });

  it("counts only suggestions it inserted, not ones a re-run refreshed", async () => {
    const { owner, projectId, first } = await setup();
    const file = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    await analyze(owner.orgId, file, owner.userId);
    matchOnly([match(first.struct_id)]);
    await runMatch(owner.orgId, projectId, owner.userId);
    expect((await runRow(owner.orgId, projectId)).suggestions_created).toBe(1);

    matchOnly([match(first.struct_id, 91)]);
    await reanalyze(file);
    await runMatch(owner.orgId, projectId, owner.userId);

    expect((await runRow(owner.orgId, projectId)).suggestions_created).toBe(0);
    expect((await suggestionRows(owner.orgId))[0].match_score).toBe(91);
  });

  it("fails the run when every file's match fails, and not when one succeeds", async () => {
    const { owner, projectId, first } = await setup();
    const a = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    await analyze(owner.orgId, a, owner.userId);
    mockMatch.mockRejectedValue(new Error("401 invalid key"));
    await runMatch(owner.orgId, projectId, owner.userId);
    expect(await runRow(owner.orgId, projectId)).toMatchObject({
      status: "failed",
      files_checked: 1,
      suggestions_created: 0,
    });

    const b = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    await analyze(owner.orgId, b, owner.userId);
    // The first file's failure is past its retry window, so both are matched.
    await sequelize.query(
      `UPDATE framework_evidence_matched_files SET failed_at = NOW() - INTERVAL '25 hours'
        WHERE file_id = :a`,
      { replacements: { a } },
    );
    mockMatch.mockReset();
    // The first file's calls fail; the second file's succeed.
    mockMatch.mockImplementation(async (params: { candidates: any[]; summary: string }) => {
      const fileCalls = mockMatch.mock.calls.length;
      if (fileCalls === 1) throw new Error("timeout");
      return [match(first.struct_id)].filter((m) =>
        params.candidates.some((c) => c.control_id === m.control_id),
      );
    });
    await runMatch(owner.orgId, projectId, owner.userId);
    expect(await runRow(owner.orgId, projectId)).toMatchObject({
      status: "done",
      files_checked: 2,
    });
  });

  it("analyzes unanalyzed files without linking them or keeping a fallback", async () => {
    const { owner, projectId } = await setup();
    const file = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    mockAnalyzeFile.mockResolvedValue({ kind: "no_text" });
    matchOnly([]);

    await runMatch(owner.orgId, projectId, owner.userId, "analyze_and_match");

    expect(mockAnalyzeFile).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: file,
        visibility: "public",
        canOverride: false,
        applyControlLinks: false,
        storeFallback: false,
      }),
    );
    expect((await runRow(owner.orgId, projectId)).status).toBe("done");
  });

  it("skips a file with no text for good and leaves it out of the unanalyzed count", async () => {
    const { owner, projectId } = await setup();
    const file = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    mockAnalyzeFile.mockResolvedValue({ kind: "no_text" });
    matchOnly([]);
    const status = () =>
      owner.request.get(
        `/api/v1/framework-evidence-suggestions/projects/${projectId}/frameworks/${EU}/status`,
      );
    expect((await status()).body.data.unanalyzed_files).toBe(1);

    await runMatch(owner.orgId, projectId, owner.userId, "analyze_and_match");
    expect((await attemptOf(file)).outcome).toBe("no_text");
    expect((await status()).body.data.unanalyzed_files).toBe(0);

    mockAnalyzeFile.mockClear();
    await sequelize.query(
      `UPDATE framework_evidence_analysis_attempts SET attempted_at = NOW() - INTERVAL '30 days'`,
    );
    await runMatch(owner.orgId, projectId, owner.userId, "analyze_and_match");
    expect(mockAnalyzeFile).not.toHaveBeenCalled();
  });

  it("retries a failed file after 24 hours and meanwhile reaches the next file", async () => {
    const { owner, projectId } = await setup();
    const failing = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    mockAnalyzeFile.mockResolvedValue({ kind: "analysis_failed", reason: "rate limited" });
    matchOnly([]);
    await runMatch(owner.orgId, projectId, owner.userId, "analyze_and_match");
    expect((await attemptOf(failing)).outcome).toBe("failed");
    expect((await runRow(owner.orgId, projectId)).files_analyzed).toBe(0);

    // A new file: the next batch goes to it, not to the one that failed.
    const fresh = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    mockAnalyzeFile.mockReset();
    mockAnalyzeFile.mockRejectedValue(new Error("parser crashed"));
    await runMatch(owner.orgId, projectId, owner.userId, "analyze_and_match");
    expect(mockAnalyzeFile.mock.calls.map((c) => c[0].fileId)).toEqual([fresh]);
    expect((await attemptOf(fresh)).outcome).toBe("failed");

    // Within the retry window the batch would skip both, so neither is counted.
    const status = await owner.request.get(
      `/api/v1/framework-evidence-suggestions/projects/${projectId}/frameworks/${EU}/status`,
    );
    expect(status.body.data.unanalyzed_files).toBe(0);

    await sequelize.query(
      `UPDATE framework_evidence_analysis_attempts SET attempted_at = NOW() - INTERVAL '25 hours'
        WHERE file_id = :failing`,
      { replacements: { failing } },
    );
    mockAnalyzeFile.mockReset();
    mockAnalyzeFile.mockResolvedValue({ kind: "no_text" });
    await runMatch(owner.orgId, projectId, owner.userId, "analyze_and_match");
    expect(mockAnalyzeFile.mock.calls.map((c) => c[0].fileId)).toEqual([failing]);
  });

  it("does not offer or retry a failed match for 24 hours, unless the analysis changes", async () => {
    const { owner, projectId, first } = await setup();
    const ok = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    const failing = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    await analyze(owner.orgId, ok, owner.userId);
    await analyze(owner.orgId, failing, owner.userId);
    await sequelize.query(
      `UPDATE evidence_ai_analysis SET summary = 'Unreadable' WHERE file_id = :failing`,
      { replacements: { failing } },
    );
    const failingCalls = () =>
      mockMatch.mock.calls.filter((c) => c[0].summary === "Unreadable").length;
    mockMatch.mockImplementation(async (params: { summary: string; candidates: any[] }) => {
      if (params.summary === "Unreadable") throw new Error("model refused");
      return params.candidates.some((c) => c.control_id === first.struct_id)
        ? [match(first.struct_id)]
        : [];
    });
    const unmatched = async () =>
      (
        await owner.request.get(
          `/api/v1/framework-evidence-suggestions/projects/${projectId}/frameworks/${EU}/status`,
        )
      ).body.data.unmatched_files;

    await runMatch(owner.orgId, projectId, owner.userId);
    const rows = (await sequelize.query(
      `SELECT file_id, failed_at FROM framework_evidence_matched_files
        WHERE project_id = :projectId ORDER BY file_id`,
      { replacements: { projectId }, type: QueryTypes.SELECT },
    )) as Array<{ file_id: number; failed_at: Date | null }>;
    expect(rows.map((r) => [r.file_id, r.failed_at !== null])).toEqual([
      [ok, false],
      [failing, true],
    ]);
    // Not offered again, and the next run leaves it alone.
    expect(await unmatched()).toBe(0);
    mockMatch.mockClear();
    await runMatch(owner.orgId, projectId, owner.userId);
    expect(failingCalls()).toBe(0);

    // A changed analysis is tried at once.
    await reanalyze(failing);
    expect(await unmatched()).toBe(1);
    mockMatch.mockClear();
    await runMatch(owner.orgId, projectId, owner.userId);
    expect(failingCalls()).toBeGreaterThan(0);
    expect(await unmatched()).toBe(0);

    // After the window it is offered and tried again.
    await sequelize.query(
      `UPDATE framework_evidence_matched_files SET failed_at = NOW() - INTERVAL '25 hours'
        WHERE file_id = :failing`,
      { replacements: { failing } },
    );
    expect(await unmatched()).toBe(1);
    mockMatch.mockClear();
    await runMatch(owner.orgId, projectId, owner.userId);
    expect(failingCalls()).toBeGreaterThan(0);
  });

  it("does not match a file again until its analysis changes", async () => {
    const { owner, projectId, first } = await setup();
    const file = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    await analyze(owner.orgId, file, owner.userId);
    matchOnly([match(first.struct_id)]);
    await runMatch(owner.orgId, projectId, owner.userId);
    expect(mockMatch).toHaveBeenCalled();

    mockMatch.mockClear();
    await runMatch(owner.orgId, projectId, owner.userId);
    expect(mockMatch).not.toHaveBeenCalled();
    expect((await runRow(owner.orgId, projectId)).files_checked).toBe(0);

    await reanalyze(file);
    await runMatch(owner.orgId, projectId, owner.userId);
    expect(mockMatch).toHaveBeenCalled();
    expect((await runRow(owner.orgId, projectId)).files_checked).toBe(1);
  });

  it("matches at most 50 files per run, newest analyses first, the rest next run", async () => {
    const { owner, projectId } = await setup();
    const fileIds = (
      (await sequelize.query(
        `INSERT INTO files (organization_id, filename, uploaded_by, org_id, project_id)
         SELECT :orgId, 'bulk-' || n || '.txt', :userId, :orgId, :projectId
           FROM generate_series(1, 51) n
         RETURNING id`,
        {
          replacements: { orgId: owner.orgId, userId: owner.userId, projectId },
          type: QueryTypes.SELECT,
        },
      )) as Array<{ id: number }>
    ).map((r) => r.id);
    // The first file's analysis is the oldest.
    await sequelize.query(
      `INSERT INTO evidence_ai_analysis
         (file_id, organization_id, summary, key_findings, compliance_areas, analyzed_by,
          visibility, analyzed_at)
       SELECT f.id, :orgId, 'Policy ' || f.id, '[]'::jsonb, '[]'::jsonb, :userId, 'public',
              NOW() - make_interval(mins => 100 - (f.id - :minId)::int)
         FROM files f WHERE f.id = ANY(ARRAY[:ids]::int[])`,
      {
        replacements: {
          orgId: owner.orgId,
          userId: owner.userId,
          ids: fileIds,
          minId: Math.min(...fileIds),
        },
      },
    );
    matchOnly([]);

    await runMatch(owner.orgId, projectId, owner.userId);
    expect((await runRow(owner.orgId, projectId)).files_checked).toBe(50);
    const unmatched = async () =>
      (
        await owner.request.get(
          `/api/v1/framework-evidence-suggestions/projects/${projectId}/frameworks/${EU}/status`,
        )
      ).body.data.unmatched_files;
    // The one left over by the cap is offered to the next run.
    expect(await unmatched()).toBe(1);
    const summaries = new Set(mockMatch.mock.calls.map((c) => c[0].summary));
    expect(summaries.size).toBe(50);
    expect(summaries.has(`Policy ${Math.min(...fileIds)}`)).toBe(false);

    mockMatch.mockClear();
    await runMatch(owner.orgId, projectId, owner.userId);
    expect((await runRow(owner.orgId, projectId)).files_checked).toBe(1);
    expect(new Set(mockMatch.mock.calls.map((c) => c[0].summary))).toEqual(
      new Set([`Policy ${Math.min(...fileIds)}`]),
    );
    expect(await unmatched()).toBe(0);
  });
});

describe("framework evidence suggestion runs", () => {
  it("starts one run at a time: a second request changes nothing and queues nothing", async () => {
    const { owner, projectId } = await setup();
    const colleague = await createTestUser(owner.orgId, 3, `col-${Date.now()}@test.com`, "P1!");
    const request = (userId: number, mode: "match" | "analyze_and_match") =>
      requestFrameworkEvidenceSuggestions({
        ...scopeOf(owner.orgId, projectId),
        userId,
        role: "Admin",
        mode,
      });

    await request(owner.userId, "match");
    const before = await runRow(owner.orgId, projectId);
    await request(colleague, "analyze_and_match");
    const after = await runRow(owner.orgId, projectId);

    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).toHaveBeenCalledWith(
      expect.objectContaining({ runToken: before.run_token, mode: "match" }),
    );
    expect(after).toMatchObject({
      status: "running",
      run_token: before.run_token,
      requested_by_user_id: owner.userId,
      mode: "match",
      // The colleague's "Analyze and match" waits for the match run.
      pending_mode: "analyze_and_match",
      pending_user_id: colleague,
    });
  });

  it("starts the recorded Analyze and match when the match run finishes", async () => {
    const { owner, projectId } = await setup();
    const colleague = await createTestUser(owner.orgId, 3, `col-${Date.now()}@test.com`, "P1!");
    const request = (userId: number, mode: "match" | "analyze_and_match") =>
      requestFrameworkEvidenceSuggestions({
        ...scopeOf(owner.orgId, projectId),
        userId,
        role: "Editor",
        mode,
      });
    await request(owner.userId, "match");
    const matchRun = await runRow(owner.orgId, projectId);
    await request(colleague, "analyze_and_match");
    mockKeys.mockResolvedValue([KEY]);
    matchOnly([]);

    await runFrameworkEvidenceSuggestions({
      ...scopeOf(owner.orgId, projectId),
      userId: owner.userId,
      role: "Admin",
      mode: "match",
      runToken: matchRun.run_token,
    });

    const followUp = await runRow(owner.orgId, projectId);
    expect(followUp).toMatchObject({
      status: "running",
      mode: "analyze_and_match",
      requested_by_user_id: colleague,
      pending_mode: null,
      pending_user_id: null,
    });
    expect(followUp.run_token).not.toBe(matchRun.run_token);
    expect(mockEnqueue).toHaveBeenCalledTimes(2);
    expect(mockEnqueue).toHaveBeenLastCalledWith(
      expect.objectContaining({
        mode: "analyze_and_match",
        userId: colleague,
        role: "Editor",
        runToken: followUp.run_token,
      }),
    );
  });

  it("starts no run when a framework is added, while the organization setting is off", async () => {
    const { owner } = await setup();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    mockEnqueue.mockClear();
    const added = await owner.request.post(
      `/api/frameworks/toProject?frameworkId=${EU}&projectId=${projectId}`,
    );
    expect(added.status).toBe(200);
    expect(await runRow(owner.orgId, projectId)).toBeUndefined();
    expect(mockEnqueue).not.toHaveBeenCalled();
    const status = await owner.request.get(
      `/api/v1/framework-evidence-suggestions/projects/${projectId}/frameworks/${EU}/status`,
    );
    expect(status.body.data.state).toBe("not_run");
  });

  it("reads as running right after the framework is added, with the setting on", async () => {
    const { owner } = await setup();
    const turnedOn = await owner.request
      .put("/api/v1/use-case-org-settings")
      .send({ suggest_evidence_on_add: true });
    expect(turnedOn.status).toBe(200);
    expect(turnedOn.body.data.suggest_evidence_on_add).toBe(true);
    const projectId = await createTestProject(owner.orgId, owner.userId);
    mockEnqueue.mockClear();
    const added = await owner.request.post(
      `/api/frameworks/toProject?frameworkId=${EU}&projectId=${projectId}`,
    );
    expect(added.status).toBe(200);
    const status = await owner.request.get(
      `/api/v1/framework-evidence-suggestions/projects/${projectId}/frameworks/${EU}/status`,
    );
    expect(status.body.data.state).toBe("running");
    await new Promise((resolve) => setImmediate(resolve));
    expect(mockEnqueue).toHaveBeenCalledWith(
      expect.objectContaining({ projectId, frameworkId: EU, mode: "match" }),
    );
  });

  it("is off for an organization whose settings row predates the setting", async () => {
    const { owner } = await setup();
    // A row written as before the column existed: only the earlier fields.
    await sequelize.query(
      `INSERT INTO use_case_org_settings (organization_id, default_geography, default_framework_ids)
       VALUES (:orgId, 2, '{1}')
       ON CONFLICT (organization_id) DO NOTHING`,
      { replacements: { orgId: owner.orgId } },
    );
    const settings = await owner.request.get("/api/v1/use-case-org-settings");
    expect(settings.body.data).toMatchObject({
      default_geography: 2,
      suggest_evidence_on_add: false,
      evidence_match_max_model_calls: 300,
    });
  });

  it("lets only the job holding the current token finish the run", async () => {
    const { owner, projectId } = await setup();
    const scope = scopeOf(owner.orgId, projectId);
    const oldToken = (await startRunQuery({ ...scope, mode: "match", requestedByUserId: null }))!;
    // The old job went quiet: its heartbeat is stale, so a new run may start.
    await sequelize.query(
      `UPDATE framework_evidence_suggestion_runs SET updated_at = NOW() - INTERVAL '2 hours'
        WHERE project_id = :projectId`,
      { replacements: { projectId } },
    );
    const newToken = await startRunQuery({ ...scope, mode: "match", requestedByUserId: null });
    expect(newToken).toBeTruthy();
    expect(newToken).not.toBe(oldToken);

    expect(await finishRunQuery({ ...scope, runToken: oldToken, status: "failed" })).toBe(false);
    expect((await runRow(owner.orgId, projectId)).status).toBe("running");
    expect(await finishRunQuery({ ...scope, runToken: newToken!, status: "done" })).toBe(true);
    expect((await runRow(owner.orgId, projectId)).status).toBe("done");
  });

  it("measures staleness from the heartbeat, not from the start", async () => {
    const { owner, projectId } = await setup();
    const scope = scopeOf(owner.orgId, projectId);
    await startRunQuery({ ...scope, mode: "match", requestedByUserId: null });
    // A long, healthy run: started hours ago, heartbeat just now.
    await sequelize.query(
      `UPDATE framework_evidence_suggestion_runs
          SET started_at = NOW() - INTERVAL '3 hours', updated_at = NOW()
        WHERE project_id = :projectId`,
      { replacements: { projectId } },
    );
    expect((await getRunQuery(owner.orgId, projectId, EU))!.status).toBe("running");
    expect(await startRunQuery({ ...scope, mode: "match", requestedByUserId: null })).toBeNull();

    await sequelize.query(
      `UPDATE framework_evidence_suggestion_runs SET updated_at = NOW() - INTERVAL '2 hours'
        WHERE project_id = :projectId`,
      { replacements: { projectId } },
    );
    expect((await getRunQuery(owner.orgId, projectId, EU))!.status).toBe("failed");
  });

  it("refreshes the heartbeat for each file it works on", async () => {
    const { owner, projectId, first } = await setup();
    const file = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    await analyze(owner.orgId, file, owner.userId);
    let heartbeatSeen: string | null = null;
    mockMatch.mockImplementation(async (params: { candidates: any[] }) => {
      if (heartbeatSeen === null) {
        const row = await runRow(owner.orgId, projectId);
        heartbeatSeen = new Date(row.updated_at).toISOString();
        expect(new Date(row.updated_at).getTime()).toBeGreaterThanOrEqual(
          new Date(row.started_at).getTime(),
        );
      }
      return [match(first.struct_id)].filter((m) =>
        params.candidates.some((c) => c.control_id === m.control_id),
      );
    });
    // Backdate the start so a heartbeat is distinguishable from it.
    const scope = scopeOf(owner.orgId, projectId);
    const runToken = (await startRunQuery({ ...scope, mode: "match", requestedByUserId: null }))!;
    await sequelize.query(
      `UPDATE framework_evidence_suggestion_runs
          SET started_at = NOW() - INTERVAL '10 minutes', updated_at = NOW() - INTERVAL '10 minutes'
        WHERE project_id = :projectId`,
      { replacements: { projectId } },
    );
    await runFrameworkEvidenceSuggestions({
      ...scope,
      userId: owner.userId,
      role: "Admin",
      mode: "match",
      runToken,
    });
    const row = await runRow(owner.orgId, projectId);
    expect(heartbeatSeen).not.toBeNull();
    expect(new Date(heartbeatSeen!).getTime()).toBeGreaterThan(
      new Date(row.started_at).getTime() + 5 * 60 * 1000,
    );
    expect(row.status).toBe("done");
  });

  // RLS-on suites evaluate the policy as the non-owner runtime role; the
  // runner and the decisions write through withOrganizationScope, which sets
  // app.current_org for the transaction.
  it("writes and reads the run and suggestion rows only within the organization's scope", async () => {
    const { owner, attacker, projectId, first } = await setup();
    const file = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    const scope = scopeOf(owner.orgId, projectId);
    const asAppRole = <T>(orgId: number, work: (t: any) => Promise<T>) =>
      withOrganizationScope(orgId, async (t) => {
        await sequelize.query("SET LOCAL ROLE verifywise_app", { transaction: t });
        return work(t);
      });

    const token = await asAppRole(owner.orgId, (t) =>
      startRunQuery({ ...scope, mode: "match", requestedByUserId: owner.userId }, t),
    );
    expect(token).toBeTruthy();
    const suggestion = {
      ...scope,
      frameworkType: "eu_ai_act",
      entityType: "subcontrol",
      implId: first.impl_id,
      structId: first.struct_id,
      fileId: file,
      matchScore: 80,
      rationale: "r",
      matchedAreas: [],
      privateToUserId: null,
      createdByUserId: owner.userId,
    };
    expect(await asAppRole(owner.orgId, (t) => upsertSuggestionQuery(suggestion, t))).toBe(
      "inserted",
    );
    expect(
      await asAppRole(owner.orgId, (t) => getRunQuery(owner.orgId, projectId, EU, t)),
    ).not.toBeNull();

    // Another organization's scope sees none of it and cannot write into it.
    expect(
      await asAppRole(attacker.orgId, (t) => getRunQuery(owner.orgId, projectId, EU, t)),
    ).toBeNull();
    await expect(
      asAppRole(attacker.orgId, (t) =>
        upsertSuggestionQuery({ ...suggestion, implId: first.impl_id + 1 }, t),
      ),
    ).rejects.toThrow(/row-level security/);

    // The attempts and matched-file tables follow the same rule.
    await asAppRole(owner.orgId, (t) =>
      recordAnalysisAttemptQuery(owner.orgId, file, "no_text", t),
    );
    await expect(
      asAppRole(attacker.orgId, (t) => recordAnalysisAttemptQuery(owner.orgId, file, "failed", t)),
    ).rejects.toThrow(/row-level security/);
    const matched = {
      ...scope,
      fileId: file,
      analysisId: 1,
      analysisAt: null,
      requirementsHash: "h",
    };
    await asAppRole(owner.orgId, (t) => recordMatchedFileQuery(matched, t));
    await expect(
      asAppRole(attacker.orgId, (t) => recordMatchedFileQuery(matched, t)),
    ).rejects.toThrow(/row-level security/);
  });

  // The job reads the requirements and the existing links inside the
  // organization's scope, so a non-owner role subject to RLS gets rows.
  it("reads the requirements and links as the app role within the organization's scope", async () => {
    const { owner, projectId, first } = await setup();
    const file = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    await sequelize.query(
      `INSERT INTO file_entity_links
         (organization_id, file_id, framework_type, entity_type, entity_id, link_type)
       VALUES (:orgId, :fileId, 'eu_ai_act', 'subcontrol', :implId, 'evidence')`,
      { replacements: { orgId: owner.orgId, fileId: file, implId: first.impl_id } },
    );
    const source = getRequirementSource(EU)!;
    const asAppRole = <T>(work: (t: any) => Promise<T>) =>
      withOrganizationScope(owner.orgId, async (t) => {
        await sequelize.query("SET LOCAL ROLE verifywise_app", { transaction: t });
        return work(t);
      });

    const requirements = await asAppRole((t) =>
      getRequirementRowsQuery(source, owner.orgId, projectId, undefined, t),
    );
    expect(requirements.length).toBe(await subcontrolCount(owner.orgId, projectId));
    const links = await asAppRole((t) =>
      getExistingLinkKeysQuery(owner.orgId, source.frameworkType, [file], t),
    );
    expect([...links]).toEqual([`${file}|subcontrol|${first.impl_id}`]);
  });
});

describe("accepting a suggestion", () => {
  it("links the file as the requirement's evidence and leaves its status alone", async () => {
    const { owner, projectId, first } = await setup();
    const file = await createTestFile(owner.orgId, owner.userId, {
      project_id: projectId,
      filename: "risk-policy.pdf",
    });
    await analyze(owner.orgId, file, owner.userId);
    matchOnly([match(first.struct_id)]);
    await runMatch(owner.orgId, projectId, owner.userId);

    const base = `/api/v1/framework-evidence-suggestions/projects/${projectId}/frameworks/${EU}`;
    const listed = await owner.request.get(
      `${base}/suggestions?entity_type=subcontrol&impl_id=${first.impl_id}`,
    );
    expect(listed.status).toBe(200);
    expect(listed.body.data).toHaveLength(1);
    expect(listed.body.data[0]).toMatchObject({ file_name: "risk-policy.pdf", match_score: 82 });
    const suggestionId = listed.body.data[0].id;

    const accepted = await owner.request.post(
      `/api/v1/framework-evidence-suggestions/${suggestionId}/accept`,
    );
    expect(accepted.status).toBe(200);
    expect(accepted.body.data).toMatchObject({
      link_created: true,
      file: { id: file, filename: "risk-policy.pdf", uploaded_by: owner.userId },
    });

    expect(accepted.body.data.file.uploader_name).toEqual(expect.any(String));

    const links = (await sequelize.query(
      `SELECT * FROM file_entity_links WHERE organization_id = :orgId AND file_id = :file`,
      { replacements: { orgId: owner.orgId, file }, type: QueryTypes.SELECT },
    )) as any[];
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      framework_type: "eu_ai_act",
      entity_type: "subcontrol",
      entity_id: first.impl_id,
      project_id: projectId,
      link_type: "evidence",
      created_by: owner.userId,
    });

    const [after] = await subcontrolsOf(owner.orgId, projectId);
    expect(after.status).toBe(first.status);

    const [row] = await suggestionRows(owner.orgId);
    expect(row).toMatchObject({ status: "accepted", decided_by_user_id: owner.userId });
    expect(row.decided_at).not.toBeNull();

    // Decided once: a second accept is refused, and it no longer awaits a decision.
    const again = await owner.request.post(
      `/api/v1/framework-evidence-suggestions/${suggestionId}/accept`,
    );
    expect(again.status).toBe(409);
    const remaining = await owner.request.get(`${base}/suggestions`);
    expect(remaining.body.data).toHaveLength(0);
  });
});
