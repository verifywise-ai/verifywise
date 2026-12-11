jest.setTimeout(60000);

// No Redis in this suite: the queue is never reached.
jest.mock("../../../services/automations/automationProducer", () => ({
  enqueueFrameworkEvidenceSuggestions: jest.fn(async () => undefined),
}));

import { QueryTypes } from "sequelize";
import { cleanupDatabase, seedFrameworks } from "../helpers";
import { sequelize } from "../../../database/db";
import { seedTwoTenantContexts } from "./tenantIsolation.harness";
import { createTestFile, createTestProject } from "../../factories";
import { addFrameworkToProjectQuery } from "../../../utils/framework.utils";
import {
  startRunQuery,
  upsertSuggestionQuery,
} from "../../../utils/frameworkEvidenceSuggestions.utils";

/**
 * framework_evidence_suggestions and framework_evidence_suggestion_runs:
 *   (a) another organization reads no status and no suggestions of a use case;
 *   (b) it cannot accept or dismiss a suggestion, and the file is not linked;
 *   (c) rows carry the use case's organization.
 */
describe("framework_evidence_suggestions tenant isolation", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  const seedSuggestion = async () => {
    await seedFrameworks();
    const { owner, attacker } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const transaction = await sequelize.transaction();
    await addFrameworkToProjectQuery(1, projectId, owner.orgId, transaction, owner.userId);
    await transaction.commit();
    const [sub] = (await sequelize.query(
      `SELECT sc.id, sc.subcontrol_meta_id
         FROM subcontrols_eu sc
         JOIN controls_eu c ON c.id = sc.control_id
         JOIN projects_frameworks pf ON pf.id = c.projects_frameworks_id
        WHERE pf.project_id = :projectId
        ORDER BY sc.id LIMIT 1`,
      { replacements: { projectId }, type: QueryTypes.SELECT },
    )) as Array<{ id: number; subcontrol_meta_id: number }>;
    const fileId = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    await upsertSuggestionQuery({
      organizationId: owner.orgId,
      projectId,
      frameworkId: 1,
      frameworkType: "eu_ai_act",
      entityType: "subcontrol",
      implId: sub.id,
      structId: sub.subcontrol_meta_id,
      fileId,
      matchScore: 80,
      rationale: "Matches the subcontrol's risk review.",
      matchedAreas: ["Risk management"],
      privateToUserId: null,
      createdByUserId: owner.userId,
    });
    await startRunQuery({
      organizationId: owner.orgId,
      projectId,
      frameworkId: 1,
      mode: "match",
      requestedByUserId: owner.userId,
    });
    const [row] = (await sequelize.query(
      `SELECT id, organization_id FROM framework_evidence_suggestions WHERE file_id = :fileId`,
      { replacements: { fileId }, type: QueryTypes.SELECT },
    )) as Array<{ id: number; organization_id: number }>;
    return {
      owner,
      attacker,
      projectId,
      fileId,
      suggestionId: row.id,
      rowOrg: row.organization_id,
    };
  };

  it("stamps the use case's organization on both tables", async () => {
    const { owner, projectId, rowOrg } = await seedSuggestion();
    expect(rowOrg).toBe(owner.orgId);
    const [run] = (await sequelize.query(
      `SELECT organization_id FROM framework_evidence_suggestion_runs WHERE project_id = :projectId`,
      { replacements: { projectId }, type: QueryTypes.SELECT },
    )) as Array<{ organization_id: number }>;
    expect(run.organization_id).toBe(owner.orgId);
  });

  it("denies another organization the status and the suggestions", async () => {
    const { owner, attacker, projectId } = await seedSuggestion();
    const base = `/api/v1/framework-evidence-suggestions/projects/${projectId}/frameworks/1`;

    const ownerList = await owner.request.get(`${base}/suggestions`);
    expect(ownerList.status).toBe(200);
    expect(ownerList.body.data).toHaveLength(1);

    const status = await attacker.request.get(`${base}/status`);
    const list = await attacker.request.get(`${base}/suggestions`);
    const run = await attacker.request.post(`${base}/analyze-and-match`);
    expect([403, 404]).toContain(status.status);
    expect([403, 404]).toContain(list.status);
    expect([403, 404]).toContain(run.status);
    expect(JSON.stringify(list.body)).not.toContain("Matches the subcontrol");
  });

  it("denies another organization accepting or dismissing, and links nothing", async () => {
    const { attacker, fileId, suggestionId } = await seedSuggestion();

    const accept = await attacker.request.post(
      `/api/v1/framework-evidence-suggestions/${suggestionId}/accept`,
    );
    const dismiss = await attacker.request.post(
      `/api/v1/framework-evidence-suggestions/${suggestionId}/dismiss`,
    );
    expect([403, 404]).toContain(accept.status);
    expect([403, 404]).toContain(dismiss.status);

    const [row] = (await sequelize.query(
      `SELECT status FROM framework_evidence_suggestions WHERE id = :suggestionId`,
      { replacements: { suggestionId }, type: QueryTypes.SELECT },
    )) as Array<{ status: string }>;
    expect(row.status).toBe("suggested");
    const links = await sequelize.query(`SELECT 1 FROM file_entity_links WHERE file_id = :fileId`, {
      replacements: { fileId },
      type: QueryTypes.SELECT,
    });
    expect(links).toHaveLength(0);
  });
});
