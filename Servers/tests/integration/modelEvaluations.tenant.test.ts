jest.setTimeout(60000);

import { sequelize } from "../../database/db";
import {
  getAllLinkedEvaluations,
  getEvaluationsByModelInventoryId,
} from "../../utils/modelEvaluations.utils";
import { cleanupDatabase, createTestOrganization } from "./helpers";
import { createTestModelInventory } from "../factories/test-entities.factory";

afterAll(async () => {
  await cleanupDatabase();
  await sequelize.close();
});

describe("linked evaluations", () => {
  it("shows the model's details only for the organization's own model", async () => {
    const orgId = await createTestOrganization(`evals-own-${Date.now()}`);
    const otherOrgId = await createTestOrganization(`evals-other-${Date.now()}`);
    const own = await createTestModelInventory(orgId, { provider: "Own", model: "mine" });
    const other = await createTestModelInventory(otherOrgId, {
      provider: "Other",
      model: "theirs",
    });

    const projectId = `p-${orgId}-${Date.now()}`;
    await sequelize.query(
      `INSERT INTO llm_evals_projects (id, organization_id, name, created_by)
       VALUES (:projectId, :orgId, 'p', '1')`,
      { replacements: { projectId, orgId } },
    );
    for (const [name, modelId] of [
      ["own", own],
      ["foreign", other],
    ]) {
      const replacements = { id: `${name}-${projectId}`, orgId, projectId, name, modelId };
      await sequelize.query(
        `INSERT INTO llm_evals_experiments
           (id, organization_id, project_id, name, config, status, model_inventory_id)
         VALUES (:id, :orgId, :projectId, :name, '{}', 'completed', :modelId)`,
        { replacements },
      );
      await sequelize.query(
        `INSERT INTO llm_evals_bias_audits
           (id, organization_id, preset_id, preset_name, mode, status, config, model_inventory_id)
         VALUES (:id, :orgId, 'custom', :name, 'quantitative_audit', 'completed', '{}', :modelId)`,
        { replacements },
      );
    }

    const { experiments, biasAudits } = await getAllLinkedEvaluations(orgId);

    for (const rows of [experiments, biasAudits] as Array<Array<Record<string, unknown>>>) {
      const byName = Object.fromEntries(
        rows.map((r) => [r.name, [r.model_provider, r.model_name]]),
      );
      expect(byName).toEqual({ own: ["Own", "mine"], foreign: [null, null] });
    }
    // The other organization sees none of them through its model
    const theirs = await getEvaluationsByModelInventoryId(other, otherOrgId);
    expect([...theirs.experiments, ...theirs.biasAudits]).toEqual([]);
  });
});
