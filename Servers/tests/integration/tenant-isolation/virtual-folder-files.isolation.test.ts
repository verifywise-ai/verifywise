jest.setTimeout(60000);

import { cleanupDatabase, createTestUser } from "../helpers";
import { sequelize } from "../../../database/db";
import { QueryTypes } from "sequelize";
import { seedTwoTenantContexts, TenantContext } from "./tenantIsolation.harness";
import { createTestFile, createTestModelInventory, createTestProject } from "../../factories";
import { writeToolExecutors } from "../../../advisor/confirmation/createWriteTool";
// Importing the module also registers the file write tools with the executor map.
import { availableFileManagementTools } from "../../../advisor/functions/fileManagementFunctions";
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

    const saved = await update([ownFolder]);
    expect(saved.status).toBe(200);
    // The answer is the folders just saved, not the ones before.
    expect(saved.body.data.map((folder: { id: number }) => folder.id)).toEqual([ownFolder]);
    expect(await mappings()).toEqual(kept);

    expect((await update([foreignFolder])).status).toBe(404);
    expect(await mappings()).toEqual(kept);
    expect(
      await assignFilesToFolderQuery(attacker.orgId, foreignFolder, [fileId], attacker.userId),
    ).toBe(0);

    const emptied = await update([]);
    expect(emptied.status).toBe(200);
    expect(emptied.body.data).toEqual([]);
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

  it("the advisor files and unfiles only files the user can open", async () => {
    // Role 3 is Editor: an Admin may open every file of the organization.
    const { owner, attacker } = await seedTwoTenantContexts(3);
    const otherUser = await createTestUser(owner.orgId, 3, "other-member@test.com", "Password123!");
    const project_id = await createTestProject(owner.orgId, otherUser);
    const auditor = await createTestUser(owner.orgId, 4, "auditor@test.com", "Password123!");
    const closed = await createTestFile(owner.orgId, otherUser, { project_id });
    const open = await createTestFile(owner.orgId, otherUser);
    const folder_id = await createFolder(owner, "Evidence");
    const run = (tool: string, file_id: number, userId = owner.userId) =>
      writeToolExecutors.get(tool)!({ file_id, folder_id, _userId: userId }, owner.orgId);
    const ASSIGN = "agent_assign_file_to_folder";
    const REMOVE = "agent_remove_file_from_folder";

    await run(ASSIGN, closed, otherUser);
    expect(await mappings()).toHaveLength(1);
    const message = `File #${closed} not found.`;
    for (const tool of [ASSIGN, REMOVE]) {
      // Refused when asked for, and again when an approved call runs.
      expect(
        await (availableFileManagementTools as Record<string, Function>)[tool](
          { file_id: closed, folder_id, _userId: owner.userId },
          owner.orgId,
        ),
      ).toEqual({ success: false, message });
      await expect(run(tool, closed)).rejects.toThrow(message);
      // An Auditor (role 4) and a non-member may not change files at all.
      for (const userId of [auditor, attacker.userId]) {
        await expect(run(tool, open, userId)).rejects.toThrow("does not allow changing files");
      }
    }
    expect(await mappings()).toHaveLength(1);

    await run(ASSIGN, open);
    expect(await mappings()).toHaveLength(2);
    await run(REMOVE, open);
    await run(REMOVE, closed, otherUser);
    expect(await mappings()).toEqual([]);
  });

  it("the advisor attaches files and creates folders only for a role that can change files", async () => {
    const { owner, attacker } = await seedTwoTenantContexts(3);
    const auditor = await createTestUser(owner.orgId, 4, "auditor@test.com", "Password123!");
    const file_id = await createTestFile(owner.orgId, owner.userId);
    const link = { file_id, entity_type: "organization", entity_id: owner.orgId };
    const orgOf = async () =>
      (
        (await sequelize.query(`SELECT org_id FROM files WHERE id = :file_id`, {
          replacements: { file_id },
          type: QueryTypes.SELECT,
        })) as { org_id: number | null }[]
      )[0].org_id;
    const folders = () =>
      sequelize.query(`SELECT name FROM virtual_folders WHERE organization_id = :orgId`, {
        replacements: { orgId: owner.orgId },
        type: QueryTypes.SELECT,
      });
    const run = (tool: string, params: object, userId = owner.userId) =>
      writeToolExecutors.get(tool)!({ ...params, _userId: userId }, owner.orgId);

    const noFiles = "Your role does not allow changing files";
    const noFolders = "Your role does not allow changing folders";
    const folder = { name: "From the advisor" };
    for (const userId of [auditor, attacker.userId]) {
      for (const [tool, params, message] of [
        ["agent_attach_file_to_entity", link, noFiles],
        ["agent_detach_file_from_entity", link, noFiles],
        ["agent_create_virtual_folder", folder, noFolders],
      ] as const) {
        // Refused when asked for, and again when an approved call runs.
        expect(
          await (availableFileManagementTools as Record<string, Function>)[tool](
            { ...params, _userId: userId },
            owner.orgId,
          ),
        ).toEqual({ success: false, message });
        await expect(run(tool, params, userId)).rejects.toThrow(message);
      }
    }
    expect(await orgOf()).toBe(owner.orgId);
    expect(await folders()).toEqual([]);

    await run("agent_detach_file_from_entity", link);
    expect(await orgOf()).toBeNull();
    await run("agent_attach_file_to_entity", link);
    expect(await orgOf()).toBe(owner.orgId);
    await run("agent_create_virtual_folder", folder);
    expect(await folders()).toEqual([folder]);
  });

  it("the advisor moves files only between use cases the user can change", async () => {
    // Role 3 is Editor: an Admin may open every file of the organization.
    const { owner } = await seedTwoTenantContexts(3);
    const otherUser = await createTestUser(owner.orgId, 3, "other-member@test.com", "Password123!");
    const ownProject = await createTestProject(owner.orgId, owner.userId);
    const closedProject = await createTestProject(owner.orgId, otherUser);
    const closedFile = await createTestFile(owner.orgId, otherUser);
    const ownFile = await createTestFile(owner.orgId, owner.userId);
    const setProject = (fileId: number, projectId: number) =>
      sequelize.query(`UPDATE files SET project_id = :projectId WHERE id = :fileId`, {
        replacements: { fileId, projectId },
      });
    const projectOf = async (fileId: number) =>
      (
        (await sequelize.query(`SELECT project_id FROM files WHERE id = :fileId`, {
          replacements: { fileId },
          type: QueryTypes.SELECT,
        })) as { project_id: number | null }[]
      )[0].project_id;
    await setProject(closedFile, closedProject);

    const run = (tool: string, file_id: number, entity_id: number) =>
      writeToolExecutors.get(tool)!(
        { file_id, entity_type: "project", entity_id, _userId: owner.userId },
        owner.orgId,
      );
    const attach = (fileId: number, projectId: number) =>
      run("agent_attach_file_to_entity", fileId, projectId);
    const detach = (fileId: number, projectId: number) =>
      run("agent_detach_file_from_entity", fileId, projectId);

    await expect(attach(closedFile, ownProject)).rejects.toThrow("not found");
    await expect(detach(closedFile, closedProject)).rejects.toThrow("not found");
    await expect(attach(ownFile, closedProject)).rejects.toThrow("do not have access");
    expect(await projectOf(closedFile)).toBe(closedProject);
    expect(await projectOf(ownFile)).toBeNull();

    // Their own upload, in a use case they cannot change
    await setProject(ownFile, closedProject);
    await expect(attach(ownFile, ownProject)).rejects.toThrow("not found");
    await sequelize.query(`UPDATE files SET project_id = NULL WHERE id = :ownFile`, {
      replacements: { ownFile },
    });

    // A colleague's file in a use case they own
    await setProject(closedFile, ownProject);
    await detach(closedFile, ownProject);
    expect(await projectOf(closedFile)).toBeNull();

    await attach(ownFile, ownProject);
    expect(await projectOf(ownFile)).toBe(ownProject);
    await detach(ownFile, ownProject);
    expect(await projectOf(ownFile)).toBeNull();

    // A colleague's file in a use case they reach through a group
    const [group] = (await sequelize.query(
      `INSERT INTO groups (organization_id, name) VALUES (:orgId, 'Reviewers') RETURNING id`,
      { replacements: { orgId: owner.orgId }, type: QueryTypes.SELECT },
    )) as unknown as { id: number }[];
    const membership = { groupId: group.id, orgId: owner.orgId };
    await sequelize.query(
      `INSERT INTO group_members (group_id, user_id, organization_id)
       VALUES (:groupId, :userId, :orgId)`,
      { replacements: { ...membership, userId: owner.userId } },
    );
    await sequelize.query(
      `INSERT INTO project_groups (project_id, group_id, organization_id)
       VALUES (:projectId, :groupId, :orgId)`,
      { replacements: { ...membership, projectId: closedProject } },
    );
    await setProject(closedFile, closedProject);
    await detach(closedFile, closedProject);
    expect(await projectOf(closedFile)).toBeNull();

    // A deleted model's id can still be cleared
    await sequelize.query(`UPDATE files SET model_id = 999999 WHERE id = :ownFile`, {
      replacements: { ownFile },
    });
    await writeToolExecutors.get("agent_detach_file_from_entity")!(
      { file_id: ownFile, entity_type: "model", entity_id: 999999, _userId: owner.userId },
      owner.orgId,
    );
    expect(
      await sequelize.query(`SELECT model_id FROM files WHERE id = :ownFile`, {
        replacements: { ownFile },
        type: QueryTypes.SELECT,
      }),
    ).toEqual([{ model_id: null }]);
  });
});
