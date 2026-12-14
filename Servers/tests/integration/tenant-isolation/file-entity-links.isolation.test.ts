jest.setTimeout(60000);

import { cleanupDatabase, createTestUser, seedFrameworks } from "../helpers";
import { sequelize } from "../../../database/db";
import { QueryTypes } from "sequelize";
import { seedTwoTenantContexts, TenantContext } from "./tenantIsolation.harness";
import {
  createTestFile,
  createTestFileEntityLink,
  createTestIsoSubclauseTarget,
  createTestModelInventory,
  createTestProject,
} from "../../factories";
import { createFileEntityLink } from "../../../utils/files/file.utils";
import { createFileEntityLink as createEvidenceFileLink } from "../../../utils/files/evidenceFiles.utils";
import { availableModelInventoryTools } from "../../../advisor/functions/modelInventoryFunctions";

const FRAMEWORK = "eu-ai-act";
const ENTITY_TYPE = "control";

const linksOf = (fileId: number) =>
  sequelize.query(
    `SELECT organization_id, entity_id FROM file_entity_links WHERE file_id = :fileId`,
    {
      replacements: { fileId },
      type: QueryTypes.SELECT,
    },
  ) as Promise<{ organization_id: number; entity_id: number }[]>;

describe("File entity links tenant isolation", () => {
  beforeEach(async () => {
    await seedFrameworks();
  });

  afterEach(async () => {
    await cleanupDatabase();
  });

  it("lists only file-entity links in the caller's organization", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const fileId = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    const entityId = 999001;
    await createTestFileEntityLink(owner.orgId, {
      file_id: fileId,
      framework_type: FRAMEWORK,
      entity_type: ENTITY_TYPE,
      entity_id: entityId,
      project_id: projectId,
    });

    const ownerList = await owner.request.get(
      `/api/files/entity/${FRAMEWORK}/${ENTITY_TYPE}/${entityId}`,
    );
    expect([200, 204]).toContain(ownerList.status);
    const ownerItems = ownerList.body?.data?.files ?? ownerList.body?.files ?? [];
    expect(ownerItems.length).toBeGreaterThan(0);

    const attackerList = await attacker.request.get(
      `/api/files/entity/${FRAMEWORK}/${ENTITY_TYPE}/${entityId}`,
    );
    expect([200, 204]).toContain(attackerList.status);
    const attackerItems = attackerList.body?.data?.files ?? attackerList.body?.files ?? [];
    expect(attackerItems.length).toBe(0);
  });

  it("denies cross-tenant detach", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const fileId = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    const entityId = 999002;
    await createTestFileEntityLink(owner.orgId, {
      file_id: fileId,
      framework_type: FRAMEWORK,
      entity_type: ENTITY_TYPE,
      entity_id: entityId,
      project_id: projectId,
    });

    const detachRes = await attacker.request.delete("/api/files/detach").send({
      file_id: fileId,
      framework_type: FRAMEWORK,
      entity_type: ENTITY_TYPE,
      entity_id: entityId,
    });
    expect([404, 403]).toContain(detachRes.status);
  });

  it("stamps the caller's organization_id on attach", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const fileId = await createTestFile(owner.orgId, owner.userId, { project_id: projectId });
    const target = await createTestIsoSubclauseTarget(owner.orgId, projectId);

    const res = await owner.request.post("/api/files/attach").send({
      file_id: fileId,
      ...target,
      organization_id: attacker.orgId,
    });
    expect([200, 201]).toContain(res.status);

    const [row] = (await sequelize.query(
      `SELECT organization_id FROM file_entity_links WHERE file_id = :fileId AND entity_id = :entityId`,
      { replacements: { fileId, entityId: target.entity_id }, type: QueryTypes.SELECT },
    )) as [{ organization_id: number }];

    expect(row.organization_id).toBe(owner.orgId);
  });

  it("refuses to attach another organization's file, and answers as for a missing one", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const fileId = await createTestFile(owner.orgId, owner.userId);
    const targetOf = async (ctx: TenantContext) =>
      createTestIsoSubclauseTarget(ctx.orgId, await createTestProject(ctx.orgId, ctx.userId));
    const target = await targetOf(attacker);

    const foreign = await attacker.request
      .post("/api/files/attach")
      .send({ file_id: fileId, ...target });
    const missing = await attacker.request
      .post("/api/files/attach")
      .send({ file_id: fileId + 100000, ...target });

    expect(foreign.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(foreign.body).toEqual(missing.body);
    expect(await linksOf(fileId)).toEqual([]);

    // The link is still free for the file's own organization.
    const own = await owner.request.post("/api/files/attach").send({
      file_id: fileId,
      ...(await targetOf(owner)),
    });
    expect(own.status).toBe(201);
  });

  it("bulk attach links only the caller's organization's files", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const foreignId = await createTestFile(owner.orgId, owner.userId);
    const ownId = await createTestFile(attacker.orgId, attacker.userId);
    const missingId = foreignId + 100000;
    const target = await createTestIsoSubclauseTarget(
      attacker.orgId,
      await createTestProject(attacker.orgId, attacker.userId),
    );

    const res = await attacker.request.post("/api/files/attach-bulk").send({
      file_ids: [foreignId, ownId, missingId, "abc"],
      ...target,
    });

    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([
      { file_id: foreignId, success: false, message: "File not found" },
      { file_id: ownId, success: true, message: "Attached" },
      { file_id: missingId, success: false, message: "File not found" },
      { file_id: "abc", success: false, message: "File not found" },
    ]);
    expect(await linksOf(foreignId)).toEqual([]);
    expect(await linksOf(ownId)).toEqual([
      { organization_id: attacker.orgId, entity_id: target.entity_id },
    ]);
  });

  it("attaches only files the caller can open", async () => {
    // Role 3 is Editor: an Admin may open every file of the organization.
    const { owner } = await seedTwoTenantContexts(3);
    const ownProject = await createTestProject(owner.orgId, owner.userId);
    const colleague = await createTestUser(owner.orgId, 3, "colleague@test.com", "Password123!");
    const otherProject = await createTestProject(owner.orgId, colleague);
    const fileId = await createTestFile(owner.orgId, colleague, { project_id: otherProject });

    const ownFile = await createTestFile(owner.orgId, colleague, { project_id: ownProject });
    const sharedFile = await createTestFile(owner.orgId, colleague);
    const target = await createTestIsoSubclauseTarget(owner.orgId, ownProject);

    const attach = (file_id: string) =>
      owner.request.post("/api/files/attach").send({ file_id, ...target });
    expect((await attach(String(fileId))).status).toBe(404);
    const bulk = await owner.request
      .post("/api/files/attach-bulk")
      .send({ file_ids: [fileId, ownFile], ...target });
    expect(bulk.body.results).toEqual([
      { file_id: fileId, success: false, message: "File not found" },
      { file_id: ownFile, success: true, message: "Attached" },
    ]);
    expect(await linksOf(fileId)).toEqual([]);
    expect((await attach(String(sharedFile))).status).toBe(201);
  });

  it("the shared link helpers never store a link across organizations", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const fileId = await createTestFile(owner.orgId, owner.userId);

    const link = (organizationId: number) =>
      createFileEntityLink(
        { file_id: fileId, framework_type: FRAMEWORK, entity_type: ENTITY_TYPE, entity_id: 999007 },
        organizationId,
      );
    const evidenceLink = (organizationId: number) =>
      createEvidenceFileLink(organizationId, fileId, FRAMEWORK, ENTITY_TYPE, 999008);

    await expect(link(attacker.orgId)).rejects.toThrow("File not found");
    await expect(evidenceLink(attacker.orgId)).rejects.toThrow("File not found");
    expect(await linksOf(fileId)).toEqual([]);

    // Linking the organization's own file twice is not an error.
    expect(await link(owner.orgId)).not.toBeNull();
    expect(await link(owner.orgId)).toBeNull();
    await evidenceLink(owner.orgId);
    await evidenceLink(owner.orgId);
    expect(await linksOf(fileId)).toHaveLength(2);
  });

  it("the advisor's model file list leaves out another organization's file", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const fileId = await createTestFile(owner.orgId, owner.userId);
    const modelId = await createTestModelInventory(attacker.orgId);
    // A link stored before the checks existed.
    await createTestFileEntityLink(attacker.orgId, {
      file_id: fileId,
      framework_type: "model_inventory",
      entity_type: "model_inventory",
      entity_id: modelId,
    });

    const files = await availableModelInventoryTools.list_files_for_model(
      { model_id: modelId, _userId: attacker.userId },
      attacker.orgId,
    );
    expect(files).toEqual([]);
  });
});
