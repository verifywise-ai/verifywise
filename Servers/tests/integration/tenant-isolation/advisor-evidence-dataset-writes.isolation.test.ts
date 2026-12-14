jest.setTimeout(120000);

import { QueryTypes } from "sequelize";
import { sequelize } from "../../../database/db";
import { cleanupDatabase, createTestUser, seedFrameworks } from "../helpers";
import { seedTwoTenantContexts, type TenantContext } from "./tenantIsolation.harness";
import { availableDatasetTools } from "../../../advisor/functions/datasetFunctions";
import { availableEvidenceTools } from "../../../advisor/functions/evidenceFunctions";
import { availableFileManagementTools } from "../../../advisor/functions/fileManagementFunctions";
import { availableModelInventoryTools } from "../../../advisor/functions/modelInventoryFunctions";
import { writeToolExecutors } from "../../../advisor/confirmation/createWriteTool";
import { approveAction } from "../../../advisor/approval/approvalGateway";
import { inOrganizationQueryScope } from "../../../utils/rlsScope.utils";
import { invalidateRoleMapCache } from "../../../utils/roleMap";
import { invalidateRolePermissionsCache } from "../../../utils/rolePermissions.utils";
import {
  createTestEvidenceHub,
  createTestFile,
  createTestModelInventory,
  createTestProject,
  createTestProjectFramework,
} from "../../factories";

const EDITOR = 3;
const AUDITOR = 4;
const tools: Record<string, Function> = {
  ...availableDatasetTools,
  ...availableEvidenceTools,
  ...availableModelInventoryTools,
  ...availableFileManagementTools,
};

/** The advisor's evidence and dataset writes follow the rules of the matching screens. */
describe("advisor evidence and dataset writes", () => {
  let owner: TenantContext;
  let other: TenantContext;

  const select = <T extends object>(sql: string, replacements: Record<string, unknown> = {}) =>
    sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });
  const count = async (table: string) =>
    (await select<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${table}`))[0].n;
  const run = (tool: string, params: Record<string, unknown>, userId = owner.userId) =>
    writeToolExecutors.get(tool)!({ ...params, _userId: userId }, owner.orgId);

  /** Refused when asked for, without an approval, and again when an approved call runs. */
  const expectRefused = async (
    tool: string,
    params: Record<string, unknown>,
    message: string,
    userId = owner.userId,
  ) => {
    const approvals = await count("ai_action_approvals");
    const refusal = { success: false, message };
    expect(await tools[tool]({ ...params, _userId: userId }, owner.orgId)).toEqual(refusal);
    expect(await count("ai_action_approvals")).toBe(approvals);
    expect(await run(tool, params, userId)).toEqual(refusal);
  };

  const createDataset = async (orgId: number) => {
    const [row] = await select<{ id: number }>(
      `INSERT INTO datasets (organization_id, name, status, created_at, updated_at)
       VALUES (:orgId, 'Dataset', 'Active', NOW(), NOW()) RETURNING id`,
      { orgId },
    );
    return row.id;
  };

  beforeEach(async () => {
    ({ owner, attacker: other } = await seedTwoTenantContexts());
  });
  afterEach(async () => {
    await cleanupDatabase();
  });

  const evidence = async (id: number) =>
    (
      await select<Record<string, unknown>>(
        `SELECT evidence_name, evidence_type, description, mapped_model_ids, mapped_training_ids,
                mapped_risk_ids
           FROM evidence_hub WHERE id = :id`,
        { id },
      )
    )[0];

  it("refuses evidence writes from a role that cannot write evidence", async () => {
    const auditorId = await createTestUser(
      owner.orgId,
      AUDITOR,
      `advisor-auditor-${Date.now()}@test.com`,
      "Pw1!x",
    );
    const id = await createTestEvidenceHub(owner.orgId, { evidence_name: "Kept" });
    const message = "Your role does not allow changing this evidence";

    for (const userId of [auditorId, other.userId]) {
      await expectRefused("agent_create_evidence", { name: "New", type: "Audit" }, message, userId);
      await expectRefused("agent_update_evidence", { evidence_id: id, name: "X" }, message, userId);
      await expectRefused("agent_delete_evidence", { evidence_id: id }, message, userId);
    }
    expect((await evidence(id)).evidence_name).toBe("Kept");
    expect(await count("evidence_hub")).toBe(1);
  });

  it("refuses to change evidence the organization does not have", async () => {
    const foreign = await createTestEvidenceHub(other.orgId);
    for (const evidence_id of [foreign, foreign + 100000, "abc"]) {
      await expectRefused(
        "agent_update_evidence",
        { evidence_id, name: "X" },
        "Evidence not found",
      );
      await expectRefused("agent_delete_evidence", { evidence_id }, "Evidence not found");
    }
    expect(await count("evidence_hub")).toBe(1);
  });

  // A row links to one kind of record only (evidence_hub_single_mapping_check).
  it.each(["mapped_model_ids", "mapped_training_ids", "mapped_risk_ids"])(
    "changes only the given fields of evidence and keeps %s",
    async (linkField) => {
      const id = await createTestEvidenceHub(owner.orgId, {
        evidence_name: "Report",
        evidence_type: "Audit",
        description: "Kept",
      });
      await sequelize.query(`UPDATE evidence_hub SET ${linkField} = '{7}' WHERE id = :id`, {
        replacements: { id },
      });

      await run("agent_update_evidence", { evidence_id: id, name: "Renamed" });
      expect(await evidence(id)).toMatchObject({
        evidence_name: "Renamed",
        evidence_type: "Audit",
        description: "Kept",
        [linkField]: [7],
      });

      const all = { name: "Final", type: "Test results", description: "New" };
      await run("agent_update_evidence", { evidence_id: id, ...all });
      expect(await evidence(id)).toMatchObject({
        evidence_name: "Final",
        evidence_type: "Test results",
        description: "New",
        [linkField]: [7],
      });
    },
  );

  it("refuses an update with nothing to change, such as an expiry date", async () => {
    const id = await createTestEvidenceHub(owner.orgId);
    await expectRefused(
      "agent_update_evidence",
      { evidence_id: id, expiry_date: "2027-01-31" },
      "No evidence fields to update",
    );
  });

  it("records evidence writes in the evidence's and the model's history", async () => {
    const modelId = await createTestModelInventory(owner.orgId);
    const { id } = (await run("agent_create_evidence", {
      name: "Report",
      type: "Audit",
      model_id: modelId,
    })) as { id: number };
    const modelHistory = async () =>
      (
        await select<{ changed_by_user_id: number }>(
          `SELECT changed_by_user_id FROM model_inventory_change_history
            WHERE model_inventory_id = :modelId ORDER BY id`,
          { modelId },
        )
      ).map((row) => row.changed_by_user_id);

    expect(await modelHistory()).toEqual([owner.userId]);
    await run("agent_update_evidence", { evidence_id: id, name: "Renamed" });
    expect(await modelHistory()).toEqual([owner.userId, owner.userId]);
    expect(
      await select(
        `SELECT old_value, new_value, changed_by_user_id FROM evidence_hub_change_history
          WHERE evidence_hub_id = :id`,
        { id },
      ),
    ).toEqual([{ old_value: "Report", new_value: "Renamed", changed_by_user_id: owner.userId }]);
    await run("agent_delete_evidence", { evidence_id: id });
    expect(await modelHistory()).toHaveLength(3);
  });

  it("cleans evidence descriptions as the evidence form does", async () => {
    const dirty = `<p>Fine</p><script>alert(1)</script><img src=x onerror="alert(1)">`;
    const created = (await run("agent_create_evidence", {
      name: "Report",
      type: "Audit",
      description: dirty,
    })) as { id: number };
    const id = await createTestEvidenceHub(owner.orgId);
    await run("agent_update_evidence", { evidence_id: id, description: dirty });

    for (const evidenceId of [created.id, id]) {
      const { description } = await evidence(evidenceId);
      expect(description).toContain("Fine");
      expect(description).not.toMatch(/script|onerror/);
    }
  });

  it("refuses dataset and model file changes from a role that cannot edit models", async () => {
    const auditorId = await createTestUser(
      owner.orgId,
      AUDITOR,
      `advisor-auditor-${Date.now()}@test.com`,
      "Pw1!x",
    );
    const model_id = await createTestModelInventory(owner.orgId);
    const dataset_id = await createDataset(owner.orgId);
    const file_id = await createTestFile(owner.orgId, owner.userId);
    await run("agent_link_dataset_to_model", { dataset_id, model_id });
    await run("agent_attach_file_to_model", { file_id, model_id });

    const noDatasets = "Your role does not allow changing datasets";
    const noModels = "Your role does not allow changing models";
    for (const userId of [auditorId, other.userId]) {
      const refused = (tool: string, params: Record<string, unknown>, message: string) =>
        expectRefused(tool, params, message, userId);
      await refused("agent_register_dataset", { name: "New" }, noDatasets);
      await refused("agent_update_dataset", { dataset_id, name: "X" }, noDatasets);
      await refused("agent_link_dataset_to_model", { dataset_id, model_id }, noDatasets);
      await refused("agent_link_model_to_dataset", { dataset_id, model_id }, noDatasets);
      await refused("agent_unlink_model_from_dataset", { dataset_id, model_id }, noDatasets);
      await refused("agent_delete_dataset", { dataset_id }, noDatasets);
      await refused("agent_attach_file_to_model", { file_id, model_id }, noModels);
      await refused("agent_detach_file_from_model", { file_id, model_id }, noModels);
    }
    expect(await select(`SELECT name FROM datasets`)).toEqual([{ name: "Dataset" }]);
    expect(await count("dataset_model_inventories")).toBe(1);
    expect(await count("file_entity_links")).toBe(1);
  });

  it("asks for model rights when the general file tools target a model", async () => {
    const auditorId = await createTestUser(
      owner.orgId,
      AUDITOR,
      `advisor-auditor-${Date.now()}@test.com`,
      "Pw1!x",
    );
    const entity_id = await createTestModelInventory(owner.orgId);
    const file_id = await createTestFile(owner.orgId, owner.userId);
    const params = { file_id, entity_type: "model", entity_id };
    const modelId = async () =>
      (
        await select<{ model_id: number | null }>(
          `SELECT model_id FROM files WHERE id = :file_id`,
          { file_id },
        )
      )[0].model_id;
    const message = "Your role does not allow changing models";

    const refused = async (tool: string) => {
      expect(await tools[tool]({ ...params, _userId: auditorId }, owner.orgId)).toEqual({
        success: false,
        message,
      });
      await expect(run(tool, params, auditorId)).rejects.toThrow(message);
    };
    await refused("agent_attach_file_to_entity");
    expect(await modelId()).toBeNull();
    await run("agent_attach_file_to_entity", params);
    expect(await modelId()).toBe(entity_id);
    await refused("agent_detach_file_from_entity");
    expect(await modelId()).toBe(entity_id);
    expect(await count("ai_action_approvals")).toBe(0);
  });

  it("attaches to and detaches from a model only files the acting user can open", async () => {
    const editorId = await createTestUser(
      owner.orgId,
      EDITOR,
      `advisor-editor-${Date.now()}@test.com`,
      "Pw1!x",
    );
    const model_id = await createTestModelInventory(owner.orgId);
    const project_id = await createTestProject(owner.orgId, owner.userId);
    const closed = await createTestFile(owner.orgId, owner.userId, { project_id });
    const foreign = await createTestFile(other.orgId, other.userId);

    for (const file_id of [closed, foreign]) {
      const message = `File #${file_id} not found.`;
      await expectRefused("agent_attach_file_to_model", { file_id, model_id }, message, editorId);
    }
    expect(await count("file_entity_links")).toBe(0);
    await run("agent_attach_file_to_model", { file_id: closed, model_id });
    expect(await count("file_entity_links")).toBe(1);

    const detach = { file_id: closed, model_id };
    const message = `File #${closed} not found.`;
    await expectRefused("agent_detach_file_from_model", detach, message, editorId);
    expect(await count("file_entity_links")).toBe(1);
    await run("agent_detach_file_from_model", detach);
    expect(await count("file_entity_links")).toBe(0);
  });

  it("detaches a file uploaded to the model as well as one linked to it", async () => {
    const model_id = await createTestModelInventory(owner.orgId);
    const otherModel = await createTestModelInventory(owner.orgId);
    const file_id = await createTestFile(owner.orgId, owner.userId);
    const list = () =>
      availableModelInventoryTools.list_files_for_model(
        { model_id, _userId: owner.userId },
        owner.orgId,
      );
    await sequelize.query(`UPDATE files SET model_id = :model_id WHERE id = :file_id`, {
      replacements: { model_id, file_id },
    });
    await run("agent_attach_file_to_model", { file_id, model_id });
    expect(await list()).toHaveLength(2);

    expect(
      await run("agent_detach_file_from_model", { file_id, model_id: otherModel }),
    ).toMatchObject({ removed: 0 });
    expect(await list()).toHaveLength(2);
    expect(await run("agent_detach_file_from_model", { file_id, model_id })).toMatchObject({
      removed: 2,
    });
    expect(await list()).toEqual([]);
    expect(await count("files")).toBe(1);
  });

  it("needs file.edit to detach a file uploaded to the model, not one linked to it", async () => {
    const [{ id: roleId }] = await select<{ id: number }>(
      `INSERT INTO roles (name, description, organization_id, created_at)
       VALUES ('Model editor', 'Test role', :orgId, NOW()) RETURNING id`,
      { orgId: owner.orgId },
    );
    await sequelize.query(
      `INSERT INTO role_permissions (organization_id, role_id, permission_key, allowed)
       VALUES (:orgId, :roleId, 'model.edit', true)`,
      { replacements: { orgId: owner.orgId, roleId } },
    );
    invalidateRoleMapCache();
    invalidateRolePermissionsCache();
    const modelEditor = await createTestUser(
      owner.orgId,
      roleId,
      `advisor-model-editor-${Date.now()}@test.com`,
      "Pw1!x",
    );
    const model_id = await createTestModelInventory(owner.orgId);
    const uploaded = await createTestFile(owner.orgId, owner.userId);
    const linked = await createTestFile(owner.orgId, owner.userId);
    await sequelize.query(`UPDATE files SET model_id = :model_id WHERE id = :uploaded`, {
      replacements: { model_id, uploaded },
    });
    await run("agent_attach_file_to_model", { file_id: linked, model_id });

    await expectRefused(
      "agent_detach_file_from_model",
      { file_id: uploaded, model_id },
      "Your role does not allow changing files",
      modelEditor,
    );
    expect(await select(`SELECT model_id FROM files WHERE id = :uploaded`, { uploaded })).toEqual([
      { model_id },
    ]);
    expect(
      await run("agent_detach_file_from_model", { file_id: linked, model_id }, modelEditor),
    ).toMatchObject({ removed: 1 });
  });

  it("refuses an approved action when the requester has lost the use case", async () => {
    const editorId = await createTestUser(
      owner.orgId,
      EDITOR,
      `advisor-editor-${Date.now()}@test.com`,
      "Pw1!x",
    );
    const model_id = await createTestModelInventory(owner.orgId);
    const project_id = await createTestProject(owner.orgId, editorId);
    // The organization scope a request runs in.
    const scoped = <T>(work: () => Promise<T>) => inOrganizationQueryScope(owner.orgId, work);
    await scoped(() => run("agent_link_model_to_project", { model_id, project_id }));
    const links = () => count("model_inventories_projects_frameworks");
    const request = async () => {
      const before = await select<{ id: string }>(`SELECT id FROM ai_action_approvals`);
      await scoped(() =>
        tools.agent_unlink_model_from_use_case(
          { model_id, project_id, _userId: editorId },
          owner.orgId,
        ),
      );

      const known = new Set(before.map((row) => row.id));
      const rows = await select<{ id: string }>(`SELECT id FROM ai_action_approvals`);
      return rows.find((row) => !known.has(row.id))!.id;
    };
    const setOwner = (userId: number) =>
      scoped(() =>
        sequelize.query(`UPDATE projects SET owner = :userId WHERE id = :project_id`, {
          replacements: { userId, project_id },
        }),
      );

    const approval = await request();
    await setOwner(owner.userId);
    const approve = (id: string) => scoped(() => approveAction(owner.orgId, id, owner.userId));
    expect(await approve(approval)).toEqual({
      success: false,
      error: `You do not have access to use case ${project_id}`,
    });
    expect(await links()).toBe(1);

    await setOwner(editorId);
    expect(await approve(await request())).toMatchObject({
      success: true,
    });
    expect(await links()).toBe(0);
  });

  it("changes a model's frameworks and use cases only for a role that can edit models", async () => {
    await seedFrameworks();
    const email = (role: string) => `advisor-${role}-${Date.now()}@test.com`;
    const auditorId = await createTestUser(owner.orgId, AUDITOR, email("auditor"), "Pw1!x");
    const editorId = await createTestUser(owner.orgId, EDITOR, email("editor"), "Pw1!x");
    const model_id = await createTestModelInventory(owner.orgId);
    // An editor changes a use case's links only as its owner or member.
    const project_id = await createTestProject(owner.orgId, editorId);
    await createTestProjectFramework(owner.orgId, project_id, 1);
    const framework = { model_id, framework_id: 1 };
    const useCase = { model_id, project_id };
    const links = () => count("model_inventories_projects_frameworks");
    const message = "Your role does not allow changing models";

    await run("agent_link_model_to_project", useCase);
    for (const userId of [auditorId, other.userId]) {
      await expectRefused("agent_link_model_to_framework", framework, message, userId);
    }
    expect(await links()).toBe(1);
    await run("agent_link_model_to_framework", framework, editorId);
    expect(await links()).toBe(2);
    for (const userId of [auditorId, other.userId]) {
      await expectRefused("agent_unlink_model_from_framework", framework, message, userId);
      await expectRefused("agent_unlink_model_from_use_case", useCase, message, userId);
    }
    expect(await links()).toBe(2);
    await run("agent_unlink_model_from_framework", framework, editorId);
    await run("agent_unlink_model_from_use_case", useCase, editorId);
    expect(await links()).toBe(0);
  });

  it("links datasets and files only to the organization's own models", async () => {
    const foreignModel = await createTestModelInventory(other.orgId);
    const ownModel = await createTestModelInventory(owner.orgId);
    const ownDataset = await createDataset(owner.orgId);
    const foreignDataset = await createDataset(other.orgId);
    const fileId = await createTestFile(owner.orgId, owner.userId);
    const noModel = "The model was not found in this organization.";

    for (const model_id of [foreignModel, foreignModel + 100000, "abc"]) {
      await expectRefused("agent_register_dataset", { name: "New", model_id }, noModel);
      const link = { dataset_id: ownDataset, model_id };
      await expectRefused("agent_link_dataset_to_model", link, noModel);
      await expectRefused("agent_attach_file_to_model", { file_id: fileId, model_id }, noModel);
    }
    for (const dataset_id of [foreignDataset, foreignDataset + 100000, "abc"]) {
      await expectRefused(
        "agent_link_dataset_to_model",
        { dataset_id, model_id: ownModel },
        "The dataset was not found in this organization.",
      );
    }
    expect(await count("datasets")).toBe(2);
    expect(await count("dataset_model_inventories")).toBe(0);
    expect(await count("file_entity_links")).toBe(0);

    await run("agent_register_dataset", { name: "New", model_id: ownModel });
    await run("agent_link_dataset_to_model", { dataset_id: ownDataset, model_id: ownModel });
    await run("agent_attach_file_to_model", { file_id: fileId, model_id: ownModel });
    expect(await count("dataset_model_inventories")).toBe(2);
    expect(await count("file_entity_links")).toBe(1);
  });
});
