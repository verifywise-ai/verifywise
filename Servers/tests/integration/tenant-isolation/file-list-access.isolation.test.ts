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
import {
  createTestFile,
  createTestFileEntityLink,
  createTestIsoSubclauseTarget,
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
