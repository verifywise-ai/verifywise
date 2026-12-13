jest.setTimeout(60000);

import { cleanupDatabase } from "../helpers";
import { sequelize } from "../../../database/db";
import { QueryTypes } from "sequelize";
import { seedTwoTenantContexts } from "./tenantIsolation.harness";
import { availableEvidenceTools } from "../../../advisor/functions/evidenceFunctions";
import { writeToolExecutors } from "../../../advisor/confirmation/createWriteTool";
import { createTestEvidenceHub, createTestFile, createTestModelInventory } from "../../factories";

const ROUTES = {
  list: "/api/evidenceHub",
  get: (id: number) => `/api/evidenceHub/${id}`,
  update: (id: number) => `/api/evidenceHub/${id}`,
  delete: (id: number) => `/api/evidenceHub/${id}`,
};

describe("Evidence hub tenant isolation", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  it("lists only evidence in the caller's organization", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    await createTestEvidenceHub(owner.orgId);

    const ownerList = await owner.request.get(ROUTES.list);
    expect(ownerList.status).toBe(200);
    const ownerItems = Array.isArray(ownerList.body)
      ? ownerList.body
      : (ownerList.body?.data ?? []);
    expect(ownerItems.length).toBeGreaterThan(0);

    const attackerList = await attacker.request.get(ROUTES.list);
    expect(attackerList.status).toBe(200);
    const attackerItems = Array.isArray(attackerList.body)
      ? attackerList.body
      : (attackerList.body?.data ?? []);
    expect(attackerItems.length).toBe(0);
  });

  it("denies cross-tenant read, update, and delete", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const evidenceId = await createTestEvidenceHub(owner.orgId);

    const getRes = await attacker.request.get(ROUTES.get(evidenceId));
    expect([204, 404]).toContain(getRes.status);

    const updateRes = await attacker.request
      .patch(ROUTES.update(evidenceId))
      .send({ evidence_name: "Cross-tenant evidence" });
    expect([404, 403]).toContain(updateRes.status);

    const deleteRes = await attacker.request.delete(ROUTES.delete(evidenceId));
    expect([404, 403]).toContain(deleteRes.status);
  });

  it("stamps the caller's organization_id on create", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();

    const res = await owner.request.post(ROUTES.list).send({
      evidence_name: "Owner evidence",
      evidence_type: "document",
      organization_id: attacker.orgId,
    });
    expect(res.status).toBe(201);

    const evidenceId = res.body?.data?.id ?? res.body?.id;
    expect(evidenceId).toBeDefined();

    const [row] = (await sequelize.query(
      `SELECT organization_id FROM evidence_hub WHERE id = :id`,
      { replacements: { id: evidenceId }, type: QueryTypes.SELECT },
    )) as [{ organization_id: number }];

    expect(row.organization_id).toBe(owner.orgId);
  });

  it("refuses another organization's file on create and update", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const foreignId = await createTestFile(owner.orgId, owner.userId);
    const ownId = await createTestFile(attacker.orgId, attacker.userId);
    const evidenceId = await createTestEvidenceHub(attacker.orgId);
    const linkedFileIds = async () =>
      (
        (await sequelize.query(
          `SELECT file_id FROM file_entity_links WHERE framework_type = 'evidence_hub' ORDER BY file_id`,
          { type: QueryTypes.SELECT },
        )) as { file_id: number }[]
      ).map((row) => row.file_id);

    const body = { evidence_name: "With files", evidence_type: "document" };
    for (const evidence_files of [
      [{ id: ownId }, { id: foreignId }],
      [{ id: String(foreignId) }],
      [{ id: "abc" }],
      [null],
      "abc",
    ]) {
      const create = await attacker.request.post(ROUTES.list).send({ ...body, evidence_files });
      expect(create.status).toBe(400);
      const update = await attacker.request
        .patch(ROUTES.update(evidenceId))
        .send({ evidence_files });
      expect(update.status).toBe(400);
    }
    expect(await linkedFileIds()).toEqual([]);

    const own = await attacker.request
      .post(ROUTES.list)
      .send({ ...body, evidence_files: [{ id: String(ownId) }, { id: ownId }] });
    expect(own.status).toBe(201);
    expect(await linkedFileIds()).toEqual([ownId]);
  });

  describe("advisor agent_create_evidence", () => {
    const evidenceOf = (orgId: number) =>
      sequelize.query(
        `SELECT evidence_name, mapped_model_ids FROM evidence_hub WHERE organization_id = :orgId`,
        { replacements: { orgId }, type: QueryTypes.SELECT },
      );
    const approvals = async () => {
      const [row] = await sequelize.query<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM ai_action_approvals`,
        { type: QueryTypes.SELECT },
      );
      return row.n;
    };

    it("refuses another organization's model, before and after the approval", async () => {
      const { owner, attacker } = await seedTwoTenantContexts();
      const foreignModel = await createTestModelInventory(owner.orgId);
      const before = await approvals();

      for (const model_id of [foreignModel, foreignModel + 100000, "abc"]) {
        const params = { name: "Report", type: "Audit", model_id };
        const refusal = {
          success: false,
          message: "The model was not found in this organization.",
        };
        expect(
          await availableEvidenceTools.agent_create_evidence(
            { ...params, _userId: attacker.userId },
            attacker.orgId,
          ),
        ).toEqual(refusal);
        // The model may be deleted while the approval waits: the write checks too.
        expect(
          await writeToolExecutors.get("agent_create_evidence")!(
            { ...params, _userId: attacker.userId },
            attacker.orgId,
          ),
        ).toEqual(refusal);
      }
      expect(await approvals()).toBe(before);
      expect(await evidenceOf(attacker.orgId)).toEqual([]);
    });

    it("maps evidence to the organization's own model, or to none", async () => {
      const { owner } = await seedTwoTenantContexts();
      const modelId = await createTestModelInventory(owner.orgId);
      const create = (params: Record<string, unknown>) =>
        writeToolExecutors.get("agent_create_evidence")!(
          { type: "Audit", _userId: owner.userId, ...params },
          owner.orgId,
        );

      await create({ name: "Mapped", model_id: modelId });
      await create({ name: "Unmapped" });
      expect(await evidenceOf(owner.orgId)).toEqual(
        expect.arrayContaining([
          { evidence_name: "Mapped", mapped_model_ids: [modelId] },
          { evidence_name: "Unmapped", mapped_model_ids: [] },
        ]),
      );
    });
  });
});
