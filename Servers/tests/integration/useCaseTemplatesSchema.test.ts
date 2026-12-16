jest.setTimeout(60000);

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization } from "./helpers";

/**
 * Organization use case templates (schema): three RLS-protected tables, link
 * columns on projects and risks that clear when the template side is deleted,
 * case-insensitive unique names per organization, and the notification enum value.
 */

const TABLES = ["use_case_templates", "use_case_template_frameworks", "use_case_template_risks"];

async function rows(sqlText: string, replacements: Record<string, unknown> = {}) {
  const [result] = await sequelize.query(sqlText, { replacements });
  return result as any[];
}

async function insertTemplate(orgId: number, name: string): Promise<number> {
  const result = await rows(
    `INSERT INTO use_case_templates (organization_id, name) VALUES (:orgId, :name) RETURNING id`,
    { orgId, name },
  );
  return result[0].id;
}

async function insertProject(orgId: number, templateId: number): Promise<number> {
  const result = await rows(
    `INSERT INTO projects (project_title, organization_id, use_case_template_id)
     VALUES ('Schema test', :orgId, :templateId) RETURNING id`,
    { orgId, templateId },
  );
  return result[0].id;
}

describe("use case template schema", () => {
  afterAll(async () => {
    await cleanupDatabase();
  });

  it("creates the template tables with RLS and the link columns", async () => {
    const tables = await rows(
      `SELECT c.relname, c.relrowsecurity
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'verifywise' AND c.relname IN (:tables)`,
      { tables: TABLES },
    );
    expect(tables.map((t) => t.relname).sort()).toEqual([...TABLES].sort());
    expect(tables.every((t) => t.relrowsecurity === true)).toBe(true);

    const columns = await rows(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'verifywise'
          AND ((table_name = 'projects' AND column_name = 'use_case_template_id')
            OR (table_name = 'risks' AND column_name = 'use_case_template_risk_id'))`,
    );
    expect(columns).toHaveLength(2);

    const enumValues = await rows(
      `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'enum_notification_type'`,
    );
    expect(enumValues.map((e) => e.enumlabel)).toContain("use_case_template_items_added");
  });

  it("clears the project link when its template is deleted", async () => {
    const orgId = await createTestOrganization();
    const templateId = await insertTemplate(orgId, "Link test");
    const projectId = await insertProject(orgId, templateId);

    await sequelize.query(`DELETE FROM use_case_templates WHERE id = :templateId`, {
      replacements: { templateId },
    });

    const project = await rows(`SELECT use_case_template_id FROM projects WHERE id = :projectId`, {
      projectId,
    });
    expect(project[0].use_case_template_id).toBeNull();
  });

  it("clears the risk link when its template risk is deleted", async () => {
    const orgId = await createTestOrganization();
    const templateId = await insertTemplate(orgId, "Risk link test");
    const templateRisk = await rows(
      `INSERT INTO use_case_template_risks (template_id, organization_id, risk_name)
       VALUES (:templateId, :orgId, 'Hallucinated refund') RETURNING id`,
      { templateId, orgId },
    );
    const templateRiskId = templateRisk[0].id;
    const risk = await rows(
      `INSERT INTO risks (risk_name, organization_id, use_case_template_risk_id)
       VALUES ('Hallucinated refund', :orgId, :templateRiskId) RETURNING id`,
      { orgId, templateRiskId },
    );

    await sequelize.query(`DELETE FROM use_case_template_risks WHERE id = :templateRiskId`, {
      replacements: { templateRiskId },
    });

    const after = await rows(`SELECT use_case_template_risk_id FROM risks WHERE id = :id`, {
      id: risk[0].id,
    });
    expect(after[0].use_case_template_risk_id).toBeNull();
  });

  it("keeps template names unique per organization, ignoring case", async () => {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    await insertTemplate(orgA, "Refund agent");

    await expect(insertTemplate(orgA, "refund AGENT")).rejects.toMatchObject({
      original: { code: "23505" },
    });
    await expect(insertTemplate(orgB, "refund AGENT")).resolves.toEqual(expect.any(Number));
  });
});
