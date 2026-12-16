jest.setTimeout(120000);

import { QueryTypes } from "sequelize";
import { sequelize } from "../../../database/db";
import {
  cleanupDatabase,
  createTestOrganization,
  createTestUser,
  seedFrameworks,
} from "../helpers";
import { createTestApp, testRequest } from "../setup";
import { availableFileManagementTools } from "../../../advisor/functions/fileManagementFunctions";
import { availableModelInventoryTools } from "../../../advisor/functions/modelInventoryFunctions";
import { availableReportingTools } from "../../../advisor/functions/reportingFunctions";
import { availableVirtualFolderTools } from "../../../advisor/functions/virtualFolderFunctions";
import {
  createTestFile,
  createTestFileChangeHistory,
  createTestFileEntityLink,
  createTestIsoSubclauseTarget,
  createTestModelInventory,
  createTestProject,
} from "../../factories";

const ROLE_IDS = { Admin: 1, Reviewer: 2, Editor: 3, Auditor: 4 } as const;
type RoleName = keyof typeof ROLE_IDS;
type Target = { framework_type: string; entity_type: string; entity_id: number };

/** Listing a requirement's or a use case's files takes read access to the use case. */
describe("file list access", () => {
  let orgId: number;
  let ownerId: number;
  let projectId: number;
  let fileId: number;
  let counter = 0;

  const user = async (role: RoleName, memberOf?: number) => {
    counter += 1;
    const userId = await createTestUser(
      orgId,
      ROLE_IDS[role],
      `file-lists-${Date.now()}-${counter}@test.com`,
      "Pw1!x",
    );
    if (memberOf !== undefined) {
      await sequelize.query(
        `INSERT INTO projects_members (organization_id, project_id, user_id)
         VALUES (:orgId, :memberOf, :userId)`,
        { replacements: { orgId, memberOf, userId } },
      );
    }
    return userId;
  };

  /** Gives the user the use case through a group attached to it. */
  const joinThroughGroup = async (userId: number) => {
    const [group] = (await sequelize.query(
      `INSERT INTO groups (organization_id, name) VALUES (:orgId, 'Reviewers') RETURNING id`,
      { replacements: { orgId }, type: QueryTypes.SELECT },
    )) as unknown as { id: number }[];
    const replacements = { orgId, projectId, userId, groupId: group.id };
    await sequelize.query(
      `INSERT INTO group_members (group_id, user_id, organization_id)
       VALUES (:groupId, :userId, :orgId)`,
      { replacements },
    );
    await sequelize.query(
      `INSERT INTO project_groups (project_id, group_id, organization_id)
       VALUES (:projectId, :groupId, :orgId)`,
      { replacements },
    );
  };

  const apiFor = async (userId: number, role: RoleName) =>
    testRequest(
      await createTestApp({
        bypassAuth: true,
        mockUser: { userId, organizationId: orgId, role },
      }),
    );

  const entityUrl = (t: Target) =>
    `/api/files/entity/${t.framework_type}/${t.entity_type}/${t.entity_id}`;

  beforeEach(async () => {
    await cleanupDatabase();
    await seedFrameworks();
    orgId = await createTestOrganization();
    ownerId = await user("Editor");
    projectId = await createTestProject(orgId, ownerId);
    fileId = await createTestFile(orgId, ownerId, { project_id: projectId });
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  it("deletes, tags and links to evidence or a policy only files the caller can open", async () => {
    const outsiderId = await user("Editor");
    const outsider = await apiFor(outsiderId, "Editor");
    const owner = await apiFor(ownerId, "Editor");
    const ownProject = await createTestProject(orgId, outsiderId);
    const missingId = fileId + 1000;
    const fileRow = async () =>
      (
        (await sequelize.query(`SELECT id, tags FROM files WHERE id = :fileId`, {
          replacements: { fileId },
          type: QueryTypes.SELECT,
        })) as { id: number; tags: string[] | null }[]
      )[0];
    const tagsBefore = (await fileRow()).tags;

    // Deleting with an upload to the caller's own use case.
    const removeWithUpload = (id: number) =>
      outsider
        .post("/api/files")
        .field("project_id", String(ownProject))
        .field("question_id", "1")
        .field("delete", JSON.stringify([id]));
    const deleteRefused = await removeWithUpload(fileId);
    expect(deleteRefused.status).toBe(403);
    expect(deleteRefused.body).toEqual((await removeWithUpload(missingId)).body);
    expect(await fileRow()).toBeDefined();
    // An organization-level file, which every member can open, is not this use case's.
    const orgFile = await createTestFile(orgId, ownerId);
    expect((await removeWithUpload(orgFile)).status).toBe(403);
    expect(
      await sequelize.query(`SELECT id FROM files WHERE id = :orgFile`, {
        replacements: { orgFile },
        type: QueryTypes.SELECT,
      }),
    ).toHaveLength(1);

    const retag = (api: typeof owner, id: number) =>
      api.patch("/api/files/bulk-tags").send({ ids: [id], tags: ["changed"], mode: "set" });
    const tagRefused = await retag(outsider, fileId);
    expect(tagRefused.status).toBe(403);
    expect(tagRefused.body).toEqual((await retag(outsider, missingId)).body);
    expect((await fileRow()).tags).toEqual(tagsBefore);
    expect((await retag(owner, fileId)).status).toBe(200);
    expect((await fileRow()).tags).toEqual(["changed"]);

    const evidence = (api: typeof owner, id: number) =>
      api.post("/api/evidenceHub").send({
        evidence_name: `Evidence ${++counter}`,
        evidence_type: "Other",
        evidence_files: [{ id }],
      });
    const evidenceRefused = await evidence(outsider, fileId);
    expect(evidenceRefused.status).toBe(400);
    expect(evidenceRefused.body).toEqual((await evidence(outsider, missingId)).body);
    const created = await evidence(owner, fileId);
    expect(created.status).toBe(201);
    // A file the evidence already links to is not checked again.
    const renamed = await outsider
      .patch(`/api/evidenceHub/${created.body.data.id}`)
      .send({ evidence_name: "Renamed", evidence_files: [{ id: fileId }] });
    expect(renamed.status).toBe(200);

    const [policy] = (await sequelize.query(
      `INSERT INTO policy_manager (organization_id, title) VALUES (:orgId, 'Policy') RETURNING id`,
      { replacements: { orgId }, type: QueryTypes.SELECT },
    )) as { id: number }[];
    const linkToPolicy = (api: typeof owner, id: number) =>
      api
        .post(`/api/policy-linked/${policy.id}/linked-objects`)
        .send({ object_type: "evidence", object_ids: [id] });
    const linkRefused = await linkToPolicy(outsider, fileId);
    expect(linkRefused.status).toBe(403);
    expect(linkRefused.body).toEqual((await linkToPolicy(outsider, missingId)).body);
    expect((await linkToPolicy(owner, fileId)).status).toBe(201);
  });

  it("lists a requirement's files only to people who can read its use case", async () => {
    const target = await createTestIsoSubclauseTarget(orgId, projectId);
    await createTestFileEntityLink(orgId, { file_id: fileId, ...target });

    const outsider = await apiFor(await user("Editor"), "Editor");
    const refused = await outsider.get(entityUrl(target));
    expect(refused.status).toBe(403);
    expect(refused.body.files).toBeUndefined();

    for (const [userId, role] of [
      [ownerId, "Editor"],
      [await user("Auditor", projectId), "Auditor"],
      [await user("Admin"), "Admin"],
    ] as [number, RoleName][]) {
      const res = await (await apiFor(userId, role)).get(entityUrl(target));
      expect(res.status).toBe(200);
      expect(res.body.files.map((f: { id: number }) => f.id)).toEqual([fileId]);
      expect(res.body.pagination.total).toBe(1);
    }
  });

  it("lists only files the caller can open when the link names no use case requirement", async () => {
    const shared = await createTestFile(orgId, ownerId);
    const target = { framework_type: "eu_ai_act", entity_type: "control", entity_id: 1 };
    for (const id of [fileId, shared]) {
      await createTestFileEntityLink(orgId, { file_id: id, ...target });
    }
    const list = async (userId: number, role: RoleName) => {
      const res = await (await apiFor(userId, role)).get(entityUrl(target));
      expect(res.status).toBe(200);
      const ids = res.body.files.map((f: { id: number }) => f.id).sort();
      expect(res.body.pagination.total).toBe(ids.length);
      return ids;
    };

    const groupMember = await user("Editor");
    await joinThroughGroup(groupMember);

    expect(await list(await user("Editor"), "Editor")).toEqual([shared]);
    expect(await list(groupMember, "Editor")).toEqual([fileId, shared]);
    expect(await list(ownerId, "Editor")).toEqual([fileId, shared]);
    expect(await list(await user("Admin"), "Admin")).toEqual([fileId, shared]);
  });

  it("opens a use case's file to everyone who can see the use case", async () => {
    await sequelize.query(
      `UPDATE files SET content = :content, type = 'text/plain' WHERE id = :id`,
      {
        replacements: { content: Buffer.from("evidence"), id: fileId },
      },
    );
    const groupMember = await user("Editor");
    await joinThroughGroup(groupMember);
    const statuses = async (userId: number, role: RoleName) => {
      const api = await apiFor(userId, role);
      const urls = [`/api/file-manager/${fileId}/metadata`, `/api/file-manager/${fileId}`];
      const results: number[] = [];
      for (const url of urls) results.push((await api.get(url)).status);
      return results;
    };

    expect(await statuses(await user("Editor"), "Editor")).toEqual([403, 403]);
    expect(await statuses(groupMember, "Editor")).toEqual([200, 200]);
    expect(await statuses(await user("Admin"), "Admin")).toEqual([200, 200]);
  });

  it("limits the File Manager lists, folders and counts to files the caller can open", async () => {
    const shared = await createTestFile(orgId, ownerId);
    const filed = await createTestFile(orgId, ownerId, { project_id: projectId });
    const [folder] = (await sequelize.query(
      `INSERT INTO virtual_folders (organization_id, name, created_by)
       VALUES (:orgId, 'Evidence', :ownerId) RETURNING id`,
      { replacements: { orgId, ownerId }, type: QueryTypes.SELECT },
    )) as unknown as { id: number }[];
    await sequelize.query(
      `INSERT INTO file_folder_mappings (organization_id, file_id, folder_id, assigned_by)
       VALUES (:orgId, :filed, :folderId, :ownerId)`,
      { replacements: { orgId, filed, folderId: folder.id, ownerId } },
    );

    const ids = (files: { id: number }[]) => files.map((f) => f.id).sort((a, b) => a - b);
    const seen = async (userId: number, role: RoleName) => {
      const api = await apiFor(userId, role);
      const get = async (url: string) => {
        const res = await api.get(url);
        expect(res.status).toBe(200);
        return res.body.data;
      };
      const lists: number[][] = [];
      for (const url of ["/api/file-manager", "/api/file-manager/with-metadata"]) {
        const { files, pagination } = await get(url);
        expect(pagination.total).toBe(files.length);
        lists.push(ids(files));
      }
      expect(lists[1]).toEqual(lists[0]);
      const inFolder = ids(await get(`/api/virtual-folders/${folder.id}/files`));
      const [flat] = await get("/api/virtual-folders");
      const [node] = await get("/api/virtual-folders/tree");
      const one = await get(`/api/virtual-folders/${folder.id}`);
      for (const f of [flat, node, one]) expect(f.file_count).toBe(inFolder.length);
      const loose = ids(await get("/api/virtual-folders/uncategorized"));
      return { all: lists[0], inFolder, loose };
    };

    const everything = {
      all: [fileId, shared, filed],
      inFolder: [filed],
      loose: [fileId, shared],
    };
    const groupMember = await user("Editor");
    await joinThroughGroup(groupMember);
    expect(await seen(await user("Editor"), "Editor")).toEqual({
      all: [shared],
      inFolder: [],
      loose: [shared],
    });
    expect(await seen(groupMember, "Editor")).toEqual(everything);
    expect(await seen(await user("Auditor", projectId), "Auditor")).toEqual(everything);
    const admin = await user("Admin");
    expect(await seen(admin, "Admin")).toEqual(everything);

    // The folder looks empty to the outsider, whose delete would unfile it.
    const url = `/api/virtual-folders/${folder.id}`;
    const refused = await (await apiFor(await user("Editor"), "Editor")).delete(url);
    expect(refused.status).toBe(403);
    expect(refused.body.data).toBe(
      "This folder holds files you cannot open. Ask an Admin to delete it.",
    );
    expect((await (await apiFor(groupMember, "Editor")).delete(url)).status).toBe(200);
  });

  it("shows the advisor's user only the files they can open", async () => {
    const sharerId = await user("Editor");
    const shared = await createTestFile(orgId, sharerId);
    const filed = await createTestFile(orgId, ownerId, { project_id: projectId });
    const modelId = await createTestModelInventory(orgId);
    await sequelize.query(
      `UPDATE files SET size = CASE WHEN id = :shared THEN 10 ELSE 100 END,
                        model_id = :modelId, source = 'File Manager'
        WHERE id IN (:ids)`,
      { replacements: { shared, modelId, ids: [fileId, shared, filed] } },
    );
    await createTestFileEntityLink(orgId, {
      file_id: filed,
      framework_type: "model_inventory",
      entity_type: "model_inventory",
      entity_id: modelId,
    });
    const [folder] = (await sequelize.query(
      `INSERT INTO virtual_folders (organization_id, name, created_by)
       VALUES (:orgId, 'Evidence', :ownerId) RETURNING id`,
      { replacements: { orgId, ownerId }, type: QueryTypes.SELECT },
    )) as unknown as { id: number }[];
    await sequelize.query(
      `INSERT INTO file_folder_mappings (organization_id, file_id, folder_id, assigned_by)
       VALUES (:orgId, :filed, :folderId, :ownerId)`,
      { replacements: { orgId, filed, folderId: folder.id, ownerId } },
    );

    const tools: Record<string, Function> = {
      ...availableFileManagementTools,
      ...availableModelInventoryTools,
      ...availableVirtualFolderTools,
    };
    const ids = (files: { id: number }[]) =>
      [...new Set(files.map((f) => f.id))].sort((a, b) => a - b);
    const seen = async (userId?: number) => {
      const run = (tool: string, params: Record<string, unknown> = {}) =>
        tools[tool]({ ...params, ...(userId && { _userId: userId }) }, orgId);
      const list = async (tool: string, params?: Record<string, unknown>) => {
        const { files, total } = await run(tool, params);
        expect(total).toBe(files.length);
        return ids(files);
      };
      const all = await list("fetch_files");
      const source = "File Manager";
      expect(await list("fetch_files", { entity_type: source })).toEqual(all);
      expect(
        await list("get_files_by_entity", { entity_type: source, entity_id: modelId }),
      ).toEqual(all);
      expect(ids(await run("list_files_for_model", { model_id: modelId }))).toEqual(all);
      expect((await run("fetch_files", { limit: 1 })).files).toHaveLength(Math.min(1, all.length));

      const inFolder = await list("get_folder_files", { folder_id: folder.id });
      const loose = await list("get_uncategorized_files");
      const { folders } = await run("fetch_virtual_folders");
      const { tree } = await run("get_folder_tree");
      expect(folders.map((f: { file_count: number }) => f.file_count)).toEqual(
        userId ? [inFolder.length] : [],
      );
      expect(tree.map((f: { file_count: number }) => f.file_count)).toEqual(
        userId ? [inFolder.length] : [],
      );

      const analytics = await run("get_file_analytics");
      const summary = await run("get_file_executive_summary");
      const sum = (rows: Record<string, number>[], key: string) =>
        rows.reduce((n, row) => n + row[key], 0);
      for (const n of [
        analytics.totals.total_files,
        sum(analytics.by_type, "count"),
        sum(analytics.by_source, "count"),
        summary.total_files,
        summary.recent_uploads_7d,
        sum(summary.top_uploaders, "upload_count"),
      ]) {
        expect(n).toBe(all.length);
      }
      expect(analytics.uncategorized_files).toBe(loose.length);
      expect(summary.uncategorized_files).toBe(loose.length);
      expect(Number(summary.total_storage_bytes)).toBe(Number(analytics.totals.total_size_bytes));

      const opened: number[] = [];
      for (const id of [fileId, shared, filed]) {
        const detail = await run("get_file_detail", { file_id: id });
        const history = await run("get_file_change_history", { file_id: id });
        if (detail.filename) opened.push(id);
        else expect(detail).toEqual({ message: "File not found.", file_id: id });
        if (!detail.filename) expect(history).toEqual(detail);
        else expect(history.filename).toBe(detail.filename);
      }
      expect(opened).toEqual(all);
      return {
        all,
        inFolder,
        loose,
        inUseCase: await list("fetch_files", { project_id: projectId }),
        useCases: sum(analytics.by_project, "file_count"),
        bytes: Number(summary.total_storage_bytes),
        uploaders: summary.top_uploaders.length,
      };
    };

    const everything = {
      all: [fileId, shared, filed],
      inFolder: [filed],
      loose: [fileId, shared],
      inUseCase: [fileId, filed],
      useCases: 2,
      bytes: 210,
      uploaders: 2,
    };
    const onlyShared = {
      all: [shared],
      inFolder: [],
      loose: [shared],
      inUseCase: [],
      useCases: 0,
      bytes: 10,
      uploaders: 1,
    };
    const nothing = { ...onlyShared, all: [], loose: [], bytes: 0, uploaders: 0 };
    const groupMember = await user("Editor");
    await joinThroughGroup(groupMember);
    expect(await seen(await user("Editor"))).toEqual(onlyShared);
    expect(await seen(groupMember)).toEqual(everything);
    expect(await seen(await user("Auditor", projectId))).toEqual(everything);
    expect(await seen(await user("Admin"))).toEqual(everything);
    expect(await seen()).toEqual(nothing);
  });

  it("shows the advisor's user only the reports of use cases they can see", async () => {
    const report = await createTestFile(orgId, ownerId, {
      project_id: projectId,
      filename: "risks.pdf",
    });
    await sequelize.query(`UPDATE files SET source = 'Project risks report' WHERE id = :report`, {
      replacements: { report },
    });
    const read = async (params: Record<string, unknown>) => ({
      ids: (await availableReportingTools.fetch_reports(params, orgId)).map(
        (row: { id: number }) => row.id,
      ),
      analytics: await availableReportingTools.get_reporting_analytics(params, orgId),
    });

    for (const userId of [ownerId, await user("Admin"), await user("Auditor", projectId)]) {
      const { ids, analytics } = await read({ _userId: userId });
      expect(ids).toEqual([report]);
      expect(analytics).toMatchObject({ totalReports: 1 });
    }
    for (const params of [{ _userId: await user("Editor") }, {}]) {
      const { ids, analytics } = await read(params);
      expect(ids).toEqual([]);
      expect(analytics).toEqual({
        totalReports: 0,
        sourceDistribution: {},
        projectDistribution: {},
        recentReports: [],
      });
    }
  });

  it("files, unfiles and shows the folders and history of only files the caller can open", async () => {
    const folderIds: number[] = [];
    for (const name of ["One", "Two"]) {
      const [folder] = (await sequelize.query(
        `INSERT INTO virtual_folders (organization_id, name, created_by)
         VALUES (:orgId, :name, :ownerId) RETURNING id`,
        { replacements: { orgId, name, ownerId }, type: QueryTypes.SELECT },
      )) as unknown as { id: number }[];
      folderIds.push(folder.id);
    }
    const [one, two] = folderIds;
    const shared = await createTestFile(orgId, ownerId);
    await createTestFileChangeHistory(orgId, { file_id: fileId, changed_by_user_id: ownerId });
    const foldersOf = async (id: number) =>
      (
        (await sequelize.query(
          `SELECT folder_id FROM file_folder_mappings WHERE file_id = :id ORDER BY folder_id`,
          { replacements: { id }, type: QueryTypes.SELECT },
        )) as { folder_id: number }[]
      ).map((row) => row.folder_id);

    const owner = await apiFor(ownerId, "Editor");
    const outsider = await apiFor(await user("Editor"), "Editor");
    const assign = (api: typeof owner, ids: number[]) =>
      api.post(`/api/virtual-folders/${one}/files`).send({ file_ids: ids });

    // One closed file refuses the whole request.
    expect((await assign(outsider, [shared, fileId])).status).toBe(404);
    expect(await foldersOf(shared)).toEqual([]);
    expect((await assign(owner, [fileId])).status).toBe(200);

    for (const res of [
      await outsider.delete(`/api/virtual-folders/${one}/files/${fileId}`),
      await outsider.patch(`/api/files/${fileId}/folders`).send({ folder_ids: [two] }),
      await outsider.get(`/api/files/${fileId}/folders`),
      await outsider.get(`/api/file-change-history/${fileId}`),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body.data).toBe("File not found");
    }
    expect(await foldersOf(fileId)).toEqual([one]);
    expect((await assign(outsider, [shared])).status).toBe(200);

    const groupMember = await user("Editor");
    await joinThroughGroup(groupMember);
    for (const [userId, role] of [
      [groupMember, "Editor"],
      [await user("Admin"), "Admin"],
    ] as [number, RoleName][]) {
      const api = await apiFor(userId, role);
      const history = await api.get(`/api/file-change-history/${fileId}`);
      expect(history.status).toBe(200);
      expect(history.body.data.data).toHaveLength(1);
      const moved = await api.patch(`/api/files/${fileId}/folders`).send({ folder_ids: [two] });
      expect(moved.status).toBe(200);
      expect((await api.get(`/api/files/${fileId}/folders`)).body.data).toHaveLength(1);
      expect(await foldersOf(fileId)).toEqual([two]);
      const removed = await api.delete(`/api/virtual-folders/${two}/files/${fileId}`);
      expect(removed.status).toBe(200);
      expect(await foldersOf(fileId)).toEqual([]);
    }

    // The history outlives the file; only an Admin can still read it.
    await sequelize.query(`DELETE FROM files WHERE id = :fileId`, { replacements: { fileId } });
    const historyUrl = `/api/file-change-history/${fileId}`;
    expect((await owner.get(historyUrl)).status).toBe(404);
    const kept = await (await apiFor(await user("Admin"), "Admin")).get(historyUrl);
    expect(kept.body.data.data).toHaveLength(1);
  });

  it("shows only the versions the caller can open", async () => {
    const shared = await createTestFile(orgId, ownerId);
    await sequelize.query(
      `UPDATE files SET file_group_id = '6f1c2f0a-3a55-4d0e-9a53-0c8f5b7a1d11' WHERE id IN (:ids)`,
      { replacements: { ids: [fileId, shared] } },
    );
    const versions = async (userId: number, role: RoleName, id: number) => {
      const res = await (await apiFor(userId, role)).get(`/api/file-manager/${id}/versions`);
      if (res.status !== 200) return res.status;
      expect(res.body.data.pagination.total).toBe(res.body.data.versions.length);
      return res.body.data.versions.map((v: { id: number }) => v.id).sort();
    };
    const outsider = await user("Editor");
    expect(await versions(outsider, "Editor", fileId)).toBe(403);
    expect(await versions(outsider, "Editor", shared)).toEqual([shared]);
    expect(await versions(ownerId, "Editor", fileId)).toEqual([fileId, shared]);
  });

  it("lists a FRIA's files only to people who can read its use case", async () => {
    const [fria] = (await sequelize.query(
      `INSERT INTO fria_assessments (organization_id, project_id, version, status, created_by)
       VALUES (:orgId, :projectId, 1, 'Draft', :ownerId) RETURNING id`,
      { replacements: { orgId, projectId, ownerId }, type: QueryTypes.SELECT },
    )) as unknown as { id: number }[];
    const target = { framework_type: "fria", entity_type: "section_1", entity_id: fria.id };
    const shared = await createTestFile(orgId, ownerId);
    await createTestFileEntityLink(orgId, { file_id: shared, ...target });

    const outsider = await apiFor(await user("Editor"), "Editor");
    expect((await outsider.get(entityUrl(target))).status).toBe(403);
    const owner = await (await apiFor(ownerId, "Editor")).get(entityUrl(target));
    expect(owner.status).toBe(200);
    expect(owner.body.files.map((f: { id: number }) => f.id)).toEqual([shared]);
  });

  it("lists a use case's files only to people who can read it", async () => {
    const url = `/api/files/by-projid/${projectId}`;
    expect((await (await apiFor(await user("Editor"), "Editor")).get(url)).status).toBe(403);
    const member = await (await apiFor(await user("Reviewer", projectId), "Reviewer")).get(url);
    expect(member.status).toBe(200);
    expect(member.body).toHaveLength(1);
    const admin = await apiFor(await user("Admin"), "Admin");
    expect((await admin.get(url)).status).toBe(200);
    expect((await admin.get(`/api/files/by-projid/${projectId + 100000}`)).status).toBe(404);
  });
});
