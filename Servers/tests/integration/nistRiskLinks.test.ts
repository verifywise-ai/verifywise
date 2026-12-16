jest.setTimeout(120000);

/**
 * A NIST AI RMF subcategory links only to its organization's risks: a risk id
 * of another organization is not linked and gets no frameworks_risks row
 * (whose key has no organization, so such a row would block that
 * organization's own link). The frameworks_risks rows are written in one
 * statement.
 */

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { createTestProject, createTestProjectFramework, createTestRisk } from "../factories";
import { createNISTAI_RMFFrameworkQuery } from "../../utils/nistAiRmfCorrect.utils";
import { updateNISTAIRMFSubcategoryByIdQuery } from "../../utils/nist_ai_rmf.subcategory.utils";

function countQueries() {
  const origQuery = sequelize.query.bind(sequelize);
  const counter = { count: 0 };
  (sequelize as any).query = (...args: any[]) => {
    counter.count++;
    return origQuery(...(args as [any]));
  };
  return {
    counter,
    restore: () => {
      (sequelize as any).query = origQuery;
    },
  };
}

async function q<T = any>(sql: string, replacements: Record<string, unknown> = {}): Promise<T[]> {
  const [rows] = await sequelize.query(sql, { replacements });
  return rows as T[];
}

let seq = 0;
const email = (tag: string) => `${tag}-${Date.now()}-${++seq}@nist.test`;

afterEach(async () => {
  await cleanupDatabase();
});

async function setupOrg() {
  const org = await createTestOrganization();
  const user = await createTestUser(org, 1, email("u"), "Password123!");
  const project = await createTestProject(org, user);
  const pf = await createTestProjectFramework(org, project, 4);
  await sequelize.transaction((t) => createNISTAI_RMFFrameworkQuery(project, false, org, t, false));
  const [{ id: subcategory }] = await q<{ id: number }>(
    `SELECT id FROM nist_ai_rmf_subcategories WHERE projects_frameworks_id = :pf ORDER BY id LIMIT 1`,
    { pf },
  );
  return { org, user, subcategory };
}

const save = (subcategory: number, org: number, risksMitigated: number[], risksDelete = []) =>
  sequelize.transaction((t) =>
    updateNISTAIRMFSubcategoryByIdQuery(
      subcategory,
      {
        risksMitigated: JSON.stringify(risksMitigated),
        risksDelete: JSON.stringify(risksDelete),
      },
      [],
      [],
      org,
      t,
    ),
  );

const linksOf = (subcategory: number) =>
  q<{ organization_id: number; projects_risks_id: number }>(
    `SELECT organization_id, projects_risks_id FROM nist_ai_rmf_subcategories__risks
      WHERE nist_ai_rmf_subcategory_id = :subcategory ORDER BY projects_risks_id`,
    { subcategory },
  );

describe("NIST AI RMF subcategory risk links", () => {
  it("links only the organization's risks and marks only them as NIST risks", async () => {
    const a = await setupOrg();
    const b = await setupOrg();
    const riskA1 = await createTestRisk(a.org, {});
    const riskA2 = await createTestRisk(a.org, {});
    const riskB = await createTestRisk(b.org, {});

    const result: any = await save(a.subcategory, a.org, [riskA1, riskB, riskA2, riskA1]);

    expect(result.risks.sort()).toEqual([riskA1, riskA2].sort());
    expect(await linksOf(a.subcategory)).toEqual(
      [riskA1, riskA2]
        .sort((x, y) => x - y)
        .map((id) => ({ organization_id: a.org, projects_risks_id: id })),
    );
    const frameworkRows = await q<{ organization_id: number; risk_id: number }>(
      `SELECT organization_id, risk_id FROM frameworks_risks WHERE framework_id = 4 ORDER BY risk_id`,
    );
    expect(frameworkRows).toEqual(
      [riskA1, riskA2].sort((x, y) => x - y).map((id) => ({ organization_id: a.org, risk_id: id })),
    );

    // org B can still link its own risk to NIST
    await save(b.subcategory, b.org, [riskB]);
    expect(await linksOf(b.subcategory)).toEqual([
      { organization_id: b.org, projects_risks_id: riskB },
    ]);
  });

  it("drops a foreign link stored before the check on the next save", async () => {
    const a = await setupOrg();
    const b = await setupOrg();
    const riskA = await createTestRisk(a.org, {});
    const riskB = await createTestRisk(b.org, {});
    await q(
      `INSERT INTO nist_ai_rmf_subcategories__risks (organization_id, nist_ai_rmf_subcategory_id, projects_risks_id)
       VALUES (:org, :sub, :riskB)`,
      { org: a.org, sub: a.subcategory, riskB },
    );

    await save(a.subcategory, a.org, [riskA]);

    expect((await linksOf(a.subcategory)).map((l) => l.projects_risks_id)).toEqual([riskA]);
  });

  it("runs the same number of statements for 1 risk as for 10", async () => {
    const a = await setupOrg();
    const risks: number[] = [];
    for (let i = 0; i < 11; i++) risks.push(await createTestRisk(a.org, {}));
    const measure = async (subcategoryRisks: number[], deleted: number[]) => {
      const { counter, restore } = countQueries();
      try {
        await save(a.subcategory, a.org, subcategoryRisks, deleted as any);
      } finally {
        restore();
      }
      return counter.count;
    };

    const one = await measure([risks[0]], []);
    const ten = await measure(risks.slice(1), [risks[0]] as any);

    expect((await linksOf(a.subcategory)).length).toBe(10);
    expect(ten).toBe(one);
  });
});
