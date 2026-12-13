jest.setTimeout(120000);

import type { Request } from "express";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../../database/db";
import {
  cleanupDatabase,
  createTestOrganization,
  createTestUser,
  seedFrameworks,
} from "../helpers";
import { createTestApp, testRequest } from "../setup";
import {
  createTestControlEU,
  createTestFile,
  createTestFileEntityLink,
  createTestIsoSubclauseTarget,
  createTestProject,
  createTestProjectFramework,
} from "../../factories";
import { FRAMEWORK_STRUCTURES } from "../../../structures";
import { FILE_LINK_TARGETS } from "../../../utils/fileLinkTarget.utils";

type Api = ReturnType<typeof testRequest>;
type Target = { framework_type: string; entity_type: string; entity_id: number };

const ROLE_IDS = { Admin: 1, Reviewer: 2, Editor: 3, Auditor: 4 } as const;
type RoleName = keyof typeof ROLE_IDS;

/**
 * Attaching or detaching a file changes a framework requirement's evidence,
 * so it takes what saving that requirement takes: framework.edit (or
 * framework.audit for auditor feedback) and access to its use case.
 */
describe("file link permissions", () => {
  let orgId: number;
  let ownerId: number;
  let counter = 0;

  const user = (organizationId: number, role: RoleName) => {
    counter += 1;
    return createTestUser(
      organizationId,
      ROLE_IDS[role],
      `file-links-${Date.now()}-${counter}@test.com`,
      "Pw1!x",
    );
  };

  const apiFor = async (userId: number, role: RoleName, organizationId = orgId): Promise<Api> =>
    testRequest(
      await createTestApp({ bypassAuth: true, mockUser: { userId, organizationId, role } }),
    );

  const addMember = (projectId: number, userId: number) =>
    sequelize.query(
      `INSERT INTO projects_members (organization_id, project_id, user_id)
       VALUES (:orgId, :projectId, :userId)`,
      { replacements: { orgId, projectId, userId } },
    );

  const subclauseOf = (projectId: number, organizationId = orgId): Promise<Target> =>
    createTestIsoSubclauseTarget(organizationId, projectId);

  const linksOf = (target: Target) =>
    sequelize.query(
      `SELECT file_id, project_id, link_type FROM file_entity_links
        WHERE framework_type = :framework_type AND entity_type = :entity_type
          AND entity_id = :entity_id
        ORDER BY file_id`,
      { replacements: { ...target }, type: QueryTypes.SELECT },
    );

  beforeEach(async () => {
    await cleanupDatabase();
    await seedFrameworks();
    orgId = await createTestOrganization();
    ownerId = await user(orgId, "Editor");
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  it("lets a member with framework.edit attach and detach", async () => {
    const projectId = await createTestProject(orgId, ownerId);
    const target = await subclauseOf(projectId);
    const [first, second] = [
      await createTestFile(orgId, ownerId),
      await createTestFile(orgId, ownerId),
    ];
    const api = await apiFor(ownerId, "Editor");

    expect((await api.post("/api/files/attach").send({ file_id: first, ...target })).status).toBe(
      201,
    );
    const bulk = await api
      .post("/api/files/attach-bulk")
      // The use case stored is the requirement's, not the one in the body.
      .send({ file_ids: [second], project_id: projectId + 1000, ...target });
    expect(bulk.status).toBe(200);
    expect(await linksOf(target)).toEqual([
      { file_id: first, project_id: projectId, link_type: "evidence" },
      { file_id: second, project_id: projectId, link_type: "evidence" },
    ]);

    expect((await api.delete("/api/files/detach").send({ file_id: first, ...target })).status).toBe(
      200,
    );
    expect(await linksOf(target)).toHaveLength(1);
  });

  it.each(["Auditor", "Reviewer"] as const)("refuses evidence changes to %s", async (role) => {
    const projectId = await createTestProject(orgId, ownerId);
    const target = await subclauseOf(projectId);
    const [linked, other] = [
      await createTestFile(orgId, ownerId),
      await createTestFile(orgId, ownerId),
    ];
    await createTestFileEntityLink(orgId, { file_id: linked, ...target });
    const memberId = await user(orgId, role);
    await addMember(projectId, memberId);
    const api = await apiFor(memberId, role);

    expect((await api.post("/api/files/attach").send({ file_id: other, ...target })).status).toBe(
      403,
    );
    expect(
      (await api.post("/api/files/attach-bulk").send({ file_ids: [other], ...target })).status,
    ).toBe(403);
    // The link's stored type decides, not one in the body.
    expect(
      (
        await api
          .delete("/api/files/detach")
          .send({ file_id: linked, link_type: "feedback", ...target })
      ).status,
    ).toBe(403);
    expect(await linksOf(target)).toHaveLength(1);
  });

  it("lets an Auditor attach and detach feedback files, on EU AI Act subcontrols only", async () => {
    const projectId = await createTestProject(orgId, ownerId);
    const control = await createTestControlEU(orgId, {
      projects_frameworks_id: await createTestProjectFramework(orgId, projectId, 1),
    });
    const [subcontrol] = (await sequelize.query(
      `INSERT INTO subcontrols_eu (organization_id, control_id) VALUES (:orgId, :control)
       RETURNING id`,
      { replacements: { orgId, control }, type: QueryTypes.SELECT },
    )) as unknown as { id: number }[];
    const target = {
      framework_type: "eu_ai_act",
      entity_type: "subcontrol",
      entity_id: subcontrol.id,
    };
    const fileId = await createTestFile(orgId, ownerId);
    const auditorId = await user(orgId, "Auditor");
    await addMember(projectId, auditorId);
    const api = await apiFor(auditorId, "Auditor");
    const attach = (to: Target) =>
      api.post("/api/files/attach").send({ file_id: fileId, link_type: "feedback", ...to });

    expect((await attach(target)).status).toBe(201);
    expect(
      (await api.delete("/api/files/detach").send({ file_id: fileId, ...target })).status,
    ).toBe(200);
    expect((await attach(await subclauseOf(projectId))).status).toBe(403);
  });

  it("lets only a role that sees every use case detach a link without a requirement", async () => {
    const fileId = await createTestFile(orgId, ownerId);
    const stale = { framework_type: "eu_ai_act", entity_type: "control", entity_id: 77 };
    await createTestFileEntityLink(orgId, { file_id: fileId, ...stale });
    const detach = (api: Api) =>
      api.delete("/api/files/detach").send({ file_id: fileId, ...stale });

    expect((await detach(await apiFor(ownerId, "Editor"))).status).toBe(403);
    expect(await linksOf(stale)).toHaveLength(1);
    expect((await detach(await apiFor(await user(orgId, "Admin"), "Admin"))).status).toBe(200);
    expect(await linksOf(stale)).toEqual([]);
  });

  it("refuses an Editor who is not in the use case", async () => {
    const target = await subclauseOf(await createTestProject(orgId, ownerId));
    const linked = await createTestFile(orgId, ownerId);
    await createTestFileEntityLink(orgId, { file_id: linked, ...target });
    const outsiderId = await user(orgId, "Editor");
    const fileId = await createTestFile(orgId, outsiderId);
    const api = await apiFor(outsiderId, "Editor");

    expect((await api.post("/api/files/attach").send({ file_id: fileId, ...target })).status).toBe(
      403,
    );
    expect(
      (await api.post("/api/files/attach-bulk").send({ file_ids: [fileId], ...target })).status,
    ).toBe(403);
    expect(
      (await api.delete("/api/files/detach").send({ file_id: linked, ...target })).status,
    ).toBe(403);
    expect(await linksOf(target)).toHaveLength(1);
  });

  it("answers 404 for a target the organization does not have", async () => {
    const otherOrg = await createTestOrganization("Other org");
    const otherOwner = await user(otherOrg, "Admin");
    const foreign = await subclauseOf(await createTestProject(otherOrg, otherOwner), otherOrg);
    const fileId = await createTestFile(orgId, ownerId);
    const adminId = await user(orgId, "Admin");
    const api = await apiFor(adminId, "Admin");
    const fria = { framework_type: "fria", entity_type: "section_1", entity_id: 5 };
    const friaFile = await createTestFile(orgId, ownerId);
    await createTestFileEntityLink(orgId, { file_id: friaFile, ...fria });

    for (const target of [
      foreign,
      { ...foreign, entity_id: foreign.entity_id + 100000 },
      { ...foreign, entity_type: "unknown" },
      { ...foreign, framework_type: "unknown" },
      // FRIA, the evidence hub and models have their own routes
      fria,
    ]) {
      expect(
        (await api.post("/api/files/attach").send({ file_id: fileId, ...target })).status,
      ).toBe(404);
      expect(
        (await api.post("/api/files/attach-bulk").send({ file_ids: [fileId], ...target })).status,
      ).toBe(404);
      expect(
        (await api.delete("/api/files/detach").send({ file_id: friaFile, ...target })).status,
      ).toBe(404);
    }
    expect(await linksOf(foreign)).toEqual([]);
    expect(await linksOf(fria)).toHaveLength(1);
  });

  it("looks up every requirement type the framework screens link files to", async () => {
    expect([...FILE_LINK_TARGETS.keys()]).toEqual(
      expect.arrayContaining([
        "eu_ai_act/subcontrol",
        "eu_ai_act/assessment",
        "iso_42001/subclause",
        "iso_42001/annex_category",
        "iso_27001/subclause",
        "iso_27001/annex_control",
        "nist_ai_rmf/subcategory",
        "imported/imported_topic",
        "imported/imported_subtopic",
        "gdpr/article",
      ]),
    );
    for (const { framework_type, entity_types } of FRAMEWORK_STRUCTURES) {
      for (const entityType of Object.values(entity_types)) {
        expect([...FILE_LINK_TARGETS.keys()]).toContain(`${framework_type}/${entityType}`);
      }
    }
    // Each query runs against the real tables.
    for (const resolve of FILE_LINK_TARGETS.values()) {
      expect(await resolve(2147483647, orgId, {} as Request)).toBeNull();
    }
  });
});
