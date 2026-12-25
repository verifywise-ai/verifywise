jest.setTimeout(60000);

/** Sharing, search and file metadata on the real database. Only Redis is faked. */
jest.mock("../../database/redis", () => ({
  __esModule: true,
  default: {
    publish: jest.fn().mockResolvedValue(1),
    setex: jest.fn().mockResolvedValue("OK"),
    get: jest.fn().mockResolvedValue(null),
  },
}));

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { createTestApp, testRequest } from "./setup";
import {
  createTestFile,
  createTestProject,
  createTestRisk,
  createTestVendor,
  linkRiskToProject,
  linkVendorToProject,
} from "../factories/test-entities.factory";
import { getIsVisibleQuery, uploadCompanyLogoQuery } from "../../utils/aiTrustCentre.utils";
import { availableShareLinkTools } from "../../advisor/functions/shareLinkFunctions";
import { writeToolExecutors } from "../../advisor/confirmation/createWriteTool";
import { wiseSearch } from "../../utils/search.utils";
import {
  getFileWithMetadata,
  getOrganizationFilesWithMetadata,
} from "../../utils/files/file.utils";

const ROLE = { Admin: 1, Reviewer: 2, Editor: 3, Auditor: 4 } as const;
type RoleName = keyof typeof ROLE;

let users = 0;
const userIn = (orgId: number, role: RoleName) =>
  createTestUser(orgId, ROLE[role], `sharing-${Date.now()}-${(users += 1)}@test.com`, "Pw1!x");
const as = async (orgId: number, userId: number, role: RoleName) =>
  testRequest(
    await createTestApp({ bypassAuth: true, mockUser: { userId, organizationId: orgId, role } }),
  );

describe("sharing and search", () => {
  let orgId: number;
  let admin: number;
  let editor: number;
  let otherEditor: number;
  let reviewer: number;
  let auditor: number;
  let project: number;

  beforeAll(async () => {
    await cleanupDatabase();
    orgId = await createTestOrganization("Sharing");
    admin = await userIn(orgId, "Admin");
    editor = await userIn(orgId, "Editor");
    otherEditor = await userIn(orgId, "Editor");
    reviewer = await userIn(orgId, "Reviewer");
    auditor = await userIn(orgId, "Auditor");
    project = await createTestProject(orgId, editor, {});
  });

  afterAll(async () => {
    await sequelize.query(`DELETE FROM ai_trust_center`);
    await cleanupDatabase();
  });

  it("a first logo upload does not publish the trust center", async () => {
    const logo = await createTestFile(orgId, admin, {});
    await sequelize.transaction((t) => uploadCompanyLogoQuery(logo, orgId, t));
    expect(await getIsVisibleQuery(orgId)).toBe(false);

    await sequelize.query(
      `UPDATE ai_trust_center SET visible = true WHERE organization_id = :orgId`,
      {
        replacements: { orgId },
      },
    );
    const next = await createTestFile(orgId, admin, {});
    await sequelize.transaction((t) => uploadCompanyLogoQuery(next, orgId, t));
    expect(await getIsVisibleQuery(orgId)).toBe(true);
  });

  it("opens a share link to one risk and to the risk list", async () => {
    const risk = await createTestRisk(orgId, { risk_name: "Shared risk", risk_description: "d" });
    const deleted = await createTestRisk(orgId, { risk_name: "Gone risk" });
    await sequelize.query(`UPDATE risks SET is_deleted = true WHERE id = :deleted`, {
      replacements: { deleted },
    });
    await linkRiskToProject(orgId, risk, project);
    const api = await as(orgId, admin, "Admin");
    const view = async (resource_id: number) => {
      const created = await api.post("/api/shares").send({ resource_type: "risk", resource_id });
      expect(created.status).toBe(201);
      return api.get(`/api/shares/view/${created.body.data.share_token}`);
    };

    const single = await view(risk);
    expect(single.status).toBe(200);
    expect(single.body.data.data).toMatchObject({
      id: risk,
      name: "Shared risk",
      description: "d",
    });

    const list = await view(0);
    expect(list.status).toBe(200);
    expect(list.body.data.data.map((r: any) => r.id)).toEqual([risk]);
  });

  it("stored risk links stay off until their creator turns them on again", async () => {
    const insert = async (token: string, type: string) =>
      (
        (await sequelize.query(
          `INSERT INTO share_links (organization_id, share_token, resource_type, resource_id, created_by)
           VALUES (:orgId, :token, :type, 0, :admin) RETURNING id`,
          { replacements: { orgId, token, type, admin }, type: QueryTypes.SELECT },
        )) as { id: number }[]
      )[0].id;
    const riskToken = "a".repeat(64);
    const modelToken = "b".repeat(64);
    const riskLink = await insert(riskToken, "risk");
    await insert(modelToken, "model");
    const api = await as(orgId, admin, "Admin");
    const status = async (token: string) => (await api.get(`/api/shares/view/${token}`)).status;

    expect(await status(riskToken)).toBe(200);

    await require("../../database/migrations/20261225093000-disable-stored-risk-share-links").up(
      sequelize.getQueryInterface(),
    );

    expect(await status(riskToken)).toBe(403);
    expect(await status(modelToken)).toBe(200);
    expect((await api.patch(`/api/shares/${riskLink}`).send({ is_enabled: true })).status).toBe(
      200,
    );
    expect(await status(riskToken)).toBe(200);
  });

  it("the advisor's share link tools follow the rules of the share link API", async () => {
    const create = (requester: number, params: Record<string, unknown>) =>
      writeToolExecutors.get("agent_create_share_link")!(
        { ...params, _userId: admin, _requesterId: requester },
        orgId,
      ) as Promise<any>;

    expect(await create(auditor, { entity_type: "project", entity_id: project })).toMatchObject({
      success: false,
    });
    expect(await create(otherEditor, { entity_type: "project", entity_id: project })).toMatchObject(
      { success: false },
    );
    const made = await create(editor, { entity_type: "project", entity_id: project });
    expect(made).toMatchObject({ id: expect.any(Number) });
    // The result is stored where any member can read it, so it never holds the link.
    expect(JSON.stringify(made)).not.toMatch(/[a-f0-9]{64}/);

    const listFor = async (userId: number) =>
      (
        await availableShareLinkTools.fetch_share_links(
          { entity_type: "project", entity_id: project, _userId: userId },
          orgId,
        )
      ).share_links[0];
    const url = expect.stringMatching(/\/shared\/projects\/[a-f0-9]{64}$/);
    expect(await listFor(editor)).toMatchObject({ is_enabled: true, shareable_url: url });
    expect(await listFor(admin)).toMatchObject({ shareable_url: url });
    expect(JSON.stringify(await listFor(otherEditor))).not.toMatch(/[a-f0-9]{64}/);

    const revoke = (requester: number) =>
      writeToolExecutors.get("agent_revoke_share_link")!(
        { link_id: made.id, _userId: admin, _requesterId: requester },
        orgId,
      ) as Promise<any>;
    expect(await revoke(otherEditor)).toMatchObject({ success: false });
    expect((await listFor(editor)).is_enabled).toBe(true);
    expect(await revoke(editor)).toMatchObject({ revoked: true });
    expect((await listFor(editor)).is_enabled).toBe(false);
  });

  it("the global search finds vendor risks, without the deleted ones", async () => {
    const vendor = await createTestVendor(orgId, {});
    await linkVendorToProject(orgId, vendor, project);
    await sequelize.query(
      `INSERT INTO vendorrisks (organization_id, vendor_id, risk_description, is_deleted)
       VALUES (:orgId, :vendor, 'zebrafish outage', false), (:orgId, :vendor, 'zebrafish removed', true)`,
      { replacements: { orgId, vendor } },
    );

    const found = await wiseSearch({
      query: "zebrafish",
      organizationId: orgId,
      userId: editor,
      riskViewer: { userId: editor, role: "Editor" },
    });

    expect(found.vendor_risks?.results.map((r) => r.title)).toEqual(["zebrafish outage"]);
  });

  it("file metadata carries the retention rule", async () => {
    const file = await createTestFile(orgId, admin, {});
    await sequelize.query(`UPDATE files SET retention_policy = '1_year' WHERE id = :file`, {
      replacements: { file },
    });

    expect(await getFileWithMetadata(file, orgId)).toMatchObject({ retention_policy: "1_year" });
    const { files } = await getOrganizationFilesWithMetadata(orgId);
    expect(files.find((f) => Number(f.id) === file)).toMatchObject({ retention_policy: "1_year" });
  });

  it("changing the watch list or recalculating readiness takes an edit permission", async () => {
    for (const [userId, role] of [
      [auditor, "Auditor"],
      [reviewer, "Reviewer"],
    ] as const) {
      const api = await as(orgId, userId, role);
      expect((await api.post("/api/ai-trust-index/tracked").send({ slug: "x" })).status).toBe(403);
      expect(
        (await api.post("/api/ai-trust-index/tracked/bulk").send({ slugs: ["x"] })).status,
      ).toBe(403);
      expect((await api.delete("/api/ai-trust-index/tracked/x")).status).toBe(403);
      expect((await api.post("/api/readiness/calculate").send({})).status).toBe(403);
      expect((await api.post("/api/readiness/calculate/iso42001").send({})).status).toBe(403);
      expect((await api.get("/api/ai-trust-index/tracked")).status).toBe(200);
      expect((await api.get("/api/readiness/scores")).status).toBe(200);
    }
    const api = await as(orgId, otherEditor, "Editor");
    expect((await api.delete("/api/ai-trust-index/tracked/x")).status).toBe(200);
    expect((await api.post("/api/readiness/calculate").send({})).status).not.toBe(403);
  });
});
