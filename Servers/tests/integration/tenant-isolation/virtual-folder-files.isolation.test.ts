jest.setTimeout(60000);

import { cleanupDatabase } from "../helpers";
import { sequelize } from "../../../database/db";
import { QueryTypes } from "sequelize";
import { seedTwoTenantContexts, TenantContext } from "./tenantIsolation.harness";
import { createTestFile, createTestModelInventory, createTestProject } from "../../factories";
import { writeToolExecutors } from "../../../advisor/confirmation/createWriteTool";
// Importing the module registers the file write tools with the executor map.
import "../../../advisor/functions/fileManagementFunctions";
import { assignFilesToFolderQuery } from "../../../utils/virtualFolder.utils";

async function createFolder(ctx: TenantContext, name: string): Promise<number> {
  const res = await ctx.request.post("/api/virtual-folders").send({ name });
  expect(res.status).toBe(201);
  return res.body.data.id;
}

const mappings = () =>
  sequelize.query(
    `SELECT organization_id, file_id, folder_id FROM file_folder_mappings ORDER BY file_id, folder_id`,
    { type: QueryTypes.SELECT },
  );

describe("Files in folders tenant isolation", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  it("refuses to put another organization's file in a folder", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const foreignId = await createTestFile(owner.orgId, owner.userId);
    const ownId = await createTestFile(attacker.orgId, attacker.userId);
    const folderId = await createFolder(attacker, "Folder");

    const assign = (file_ids: unknown[]) =>
      attacker.request.post(`/api/virtual-folders/${folderId}/files`).send({ file_ids });

    expect((await assign([ownId, foreignId])).status).toBe(404);
    expect((await assign([foreignId + 100000])).status).toBe(404);
    expect((await assign(["abc"])).status).toBe(404);
    expect(
      (await attacker.request.patch(`/api/files/${foreignId}/folders`).send({ folder_ids: [] }))
        .status,
    ).toBe(404);
    expect(
      (
        await attacker.request
          .patch(`/api/files/${foreignId}/folders`)
          .send({ folder_ids: [folderId] })
      ).status,
    ).toBe(404);
    expect(
      await assignFilesToFolderQuery(attacker.orgId, folderId, [foreignId], attacker.userId),
    ).toBe(0);
    expect(await mappings()).toEqual([]);

    const own = await assign([ownId, ownId]);
    expect(own.status).toBe(200);
    expect(own.body.data).toEqual({ assigned: 1 });
    expect(await mappings()).toEqual([
      { organization_id: attacker.orgId, file_id: ownId, folder_id: folderId },
    ]);
  });

  it("refuses another organization's folder and keeps the file's folders", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const foreignFolder = await createFolder(owner, "Foreign");
    const ownFolder = await createFolder(attacker, "Own");
    const fileId = await createTestFile(attacker.orgId, attacker.userId);
    const update = (folder_ids: number[]) =>
      attacker.request.patch(`/api/files/${fileId}/folders`).send({ folder_ids });
    const kept = [{ organization_id: attacker.orgId, file_id: fileId, folder_id: ownFolder }];

    expect((await update([ownFolder])).status).toBe(200);
    expect(await mappings()).toEqual(kept);

    expect((await update([foreignFolder])).status).toBe(404);
    expect(await mappings()).toEqual(kept);
    expect(
      await assignFilesToFolderQuery(attacker.orgId, foreignFolder, [fileId], attacker.userId),
    ).toBe(0);

    expect((await update([])).status).toBe(200);
    expect(await mappings()).toEqual([]);
  });

  it("the advisor's file tools refuse another organization's records", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const foreignFile = await createTestFile(owner.orgId, owner.userId);
    const foreignFolder = await createFolder(owner, "Foreign");
    const foreignProject = await createTestProject(owner.orgId, owner.userId);
    const foreignModel = await createTestModelInventory(owner.orgId);
    const fileId = await createTestFile(attacker.orgId, attacker.userId);
    const folderId = await createFolder(attacker, "Own");
    const projectId = await createTestProject(attacker.orgId, attacker.userId);

    const run = (tool: string, params: Record<string, unknown>) =>
      writeToolExecutors.get(tool)!({ ...params, _userId: attacker.userId }, attacker.orgId);
    const attach = (file_id: number, entity_type: string, entity_id: number) =>
      run("agent_attach_file_to_entity", { file_id, entity_type, entity_id });

    await expect(
      run("agent_create_virtual_folder", { name: "Child", parent_folder_id: foreignFolder }),
    ).rejects.toThrow("not found");
    await expect(
      run("agent_assign_file_to_folder", { file_id: foreignFile, folder_id: folderId }),
    ).rejects.toThrow("not found");
    await expect(
      run("agent_assign_file_to_folder", { file_id: fileId, folder_id: foreignFolder }),
    ).rejects.toThrow("not found");
    await expect(attach(foreignFile, "project", projectId)).rejects.toThrow("not found");
    await expect(attach(fileId, "project", foreignProject)).rejects.toThrow("not found");
    await expect(attach(fileId, "model", foreignModel)).rejects.toThrow("not found");
    await expect(attach(fileId, "organization", owner.orgId)).rejects.toThrow("not found");
    expect(await mappings()).toEqual([]);

    await run("agent_create_virtual_folder", { name: "Child", parent_folder_id: folderId });
    await run("agent_assign_file_to_folder", { file_id: fileId, folder_id: folderId });
    await attach(fileId, "project", projectId);
    expect(await mappings()).toHaveLength(1);
    const files = await sequelize.query(
      `SELECT project_id, org_id, model_id FROM files WHERE id = :fileId`,
      { replacements: { fileId }, type: QueryTypes.SELECT },
    );
    expect(files).toEqual([{ project_id: projectId, org_id: attacker.orgId, model_id: null }]);
  });
});
