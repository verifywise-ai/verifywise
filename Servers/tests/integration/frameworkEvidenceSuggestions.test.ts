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
jest.mock("../../services/automations/automationProducer", () => ({
  enqueueFrameworkEvidenceSuggestions: jest.fn(async () => undefined),
}));

import { QueryTypes } from "sequelize";
import { cleanupDatabase, createTestUser, seedFrameworks } from "./helpers";
import { sequelize } from "../../database/db";
import { seedTwoTenantContexts } from "./tenant-isolation/tenantIsolation.harness";
import { createTestFile, createTestProject } from "../factories";
import { addFrameworkToProjectQuery } from "../../utils/framework.utils";
import { runFrameworkEvidenceSuggestions } from "../../services/frameworkEvidenceSuggestions/runner";
import { startRunQuery } from "../../utils/frameworkEvidenceSuggestions.utils";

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

const runMatch = (orgId: number, projectId: number, userId: number) =>
  runFrameworkEvidenceSuggestions({
    organizationId: orgId,
    projectId,
    frameworkId: EU,
    userId,
    role: "Admin",
    mode: "match",
  });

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
    mockMatch.mockResolvedValue([match(first.struct_id), match(second.struct_id, 90)]);
    await startRunQuery({
      organizationId: owner.orgId,
      projectId,
      frameworkId: EU,
      mode: "match",
      requestedByUserId: owner.userId,
    });

    await runMatch(owner.orgId, projectId, owner.userId);

    // Only the use case's analyzed file reached the matcher, with the
    // use case's subcontrols as candidates.
    expect(mockMatch).toHaveBeenCalledTimes(1);
    const params = mockMatch.mock.calls[0][0];
    expect(params.summary).toBe("Risk management policy");
    expect(params.complianceAreas).toEqual(["Risk management"]);
    expect(params.candidates.length).toBeGreaterThan(0);
    expect(params.candidates.every((c: any) => c.framework_type === "eu_ai_act_subcontrol")).toBe(
      true,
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
    mockMatch.mockResolvedValue([match(first.struct_id)]);

    await runMatch(owner.orgId, projectId, owner.userId);

    expect(mockMatch).toHaveBeenCalledTimes(1);
    const rows = await suggestionRows(owner.orgId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ file_id: mine, private_to_user_id: owner.userId });
  });

  it("stores nothing without an LLM key and records no_llm_key", async () => {
    const { owner, projectId, first } = await setup();
    const file = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    await analyze(owner.orgId, file, owner.userId);
    mockKeys.mockResolvedValue([]);
    mockMatch.mockResolvedValue([match(first.struct_id)]);
    await startRunQuery({
      organizationId: owner.orgId,
      projectId,
      frameworkId: EU,
      mode: "match",
      requestedByUserId: owner.userId,
    });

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
    mockMatch.mockResolvedValue([match(first.struct_id)]);
    await runMatch(owner.orgId, projectId, owner.userId);
    const [row] = await suggestionRows(owner.orgId);

    const dismissed = await owner.request.post(
      `/api/v1/framework-evidence-suggestions/${row.id}/dismiss`,
    );
    expect(dismissed.status).toBe(200);

    mockMatch.mockResolvedValue([match(first.struct_id, 95)]);
    await runMatch(owner.orgId, projectId, owner.userId);

    const rows = await suggestionRows(owner.orgId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "dismissed", match_score: 82 });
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
    mockMatch.mockResolvedValue([match(first.struct_id)]);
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
