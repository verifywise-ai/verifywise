jest.setTimeout(60000);

import { cleanupDatabase } from "../helpers";
import { sequelize } from "../../../database/db";
import { QueryTypes } from "sequelize";
import { seedTwoTenantContexts, TenantContext } from "./tenantIsolation.harness";
import { createTestFile } from "../../factories";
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
});
