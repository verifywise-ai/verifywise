jest.setTimeout(60000);

import { sequelize } from "../../database/db";
import {
  getAllLinkedEvaluations,
  getEvaluationsByModelInventoryId,
} from "../../utils/modelEvaluations.utils";
import { cleanupDatabase, createTestOrganization } from "./helpers";
import { createTestModelInventory } from "../factories/test-entities.factory";

// EvalServer's Alembic migrations own these tables, and CI runs only the backend's.
const EVAL_TABLES: Record<string, string> = {
  llm_evals_projects: "name text, created_by text",
  llm_evals_experiments: `project_id text, name text, status text, config jsonb, results jsonb,
    error_message text, started_at timestamptz, model_inventory_id int, created_by text,
    completed_at timestamptz, created_at timestamptz DEFAULT now()`,
  llm_evals_bias_audits: `preset_id text, preset_name text, mode text, status text, config jsonb,
    results jsonb, error text, model_inventory_id int, created_by text,
    completed_at timestamptz, created_at timestamptz DEFAULT now()`,
};
const createdTables: string[] = [];

beforeAll(async () => {
  for (const [table, columns] of Object.entries(EVAL_TABLES)) {
    const [rows] = await sequelize.query(`SELECT to_regclass('verifywise.${table}') AS reg`);
    if ((rows as Array<{ reg: string | null }>)[0].reg) continue;
    await sequelize.query(
      `CREATE TABLE verifywise.${table} (id text PRIMARY KEY, organization_id int, ${columns})`,
    );
    createdTables.push(table);
  }
});

afterAll(async () => {
  for (const table of createdTables) await sequelize.query(`DROP TABLE verifywise.${table}`);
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
