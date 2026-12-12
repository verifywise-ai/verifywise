jest.setTimeout(300000);

/**
 * Every framework requirement save links only its organization's risks: an
 * id of another organization's risk sent in risksMitigated is not linked, by
 * ISO 42001 (subclauses, annex categories), ISO 27001 (subclauses, annex
 * controls), EU AI Act (subcontrols, assessment answers) and the bundled
 * frameworks' generic save (HIPAA standards here). NIST AI RMF is covered by
 * nistRiskLinks.test.ts.
 */

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser, seedFrameworks } from "./helpers";
import { createTestApp, testRequest } from "./setup";
import { createTestProject, createTestProjectFramework, createTestRisk } from "../factories";
import {
  createISOFrameworkQuery,
  updateAnnexCategoryQuery,
  updateSubClauseQuery as updateIso42001SubClauseQuery,
} from "../../utils/iso42001.utils";
import {
  createISO27001FrameworkQuery,
  updateAnnexControlQuery,
  updateSubClauseQuery as updateIso27001SubClauseQuery,
} from "../../utils/iso27001.utils";
import {
  createEUFrameworkQuery,
  updateQuestionEUByIdQuery,
  updateSubcontrolEUByIdQuery,
} from "../../utils/eu.utils";
import { updateImplQuery } from "../../utils/frameworkImpl.utils";

const HIPAA = 24;
let seq = 0;
const email = (tag: string) => `${tag}-${Date.now()}-${++seq}@fwrisk.test`;

async function q<T = any>(sql: string, replacements: Record<string, unknown> = {}): Promise<T[]> {
  const [rows] = await sequelize.query(sql, { replacements });
  return rows as T[];
}

const firstId = async (sql: string, replacements: Record<string, unknown>) =>
  (await q<{ id: number }>(`${sql} ORDER BY id LIMIT 1`, replacements))[0].id;

const linked = async (table: string, column: string, id: number) =>
  (
    await q<{ projects_risks_id: number }>(
      `SELECT projects_risks_id FROM ${table} WHERE ${column} = :id ORDER BY projects_risks_id`,
      { id },
    )
  ).map((r) => r.projects_risks_id);

beforeAll(async () => {
  await seedFrameworks();
});
afterEach(async () => {
  await cleanupDatabase();
  await seedFrameworks();
});

describe("framework requirement risk links stay in the organization", () => {
  it("drops another organization's risk on every built-in framework save", async () => {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const user = await createTestUser(orgA, 1, email("a"), "Password123!");
    const project = await createTestProject(orgA, user);
    const pf: Record<number, number> = {};
    for (const fw of [1, 2, 3]) pf[fw] = await createTestProjectFramework(orgA, project, fw);
    await sequelize.transaction(async (t) => {
      await createEUFrameworkQuery(project, false, orgA, t, false);
      await createISOFrameworkQuery(project, false, orgA, t, false);
      await createISO27001FrameworkQuery(project, false, orgA, t, false);
    });
    const riskA = await createTestRisk(orgA, {});
    const riskB = await createTestRisk(orgB, {});
    const sent = JSON.stringify([riskA, riskB, riskA]);

    const ids = {
      isoSub: await firstId(`SELECT id FROM subclauses_iso WHERE projects_frameworks_id = :pf`, {
        pf: pf[2],
      }),
      isoAnnex: await firstId(
        `SELECT id FROM annexcategories_iso WHERE projects_frameworks_id = :pf`,
        { pf: pf[2] },
      ),
      iso27Sub: await firstId(
        `SELECT id FROM subclauses_iso27001 WHERE projects_frameworks_id = :pf`,
        { pf: pf[3] },
      ),
      iso27Annex: await firstId(
        `SELECT id FROM annexcontrols_iso27001 WHERE projects_frameworks_id = :pf`,
        { pf: pf[3] },
      ),
      euSub: await firstId(
        `SELECT s.id FROM subcontrols_eu s JOIN controls_eu c ON c.id = s.control_id
          WHERE c.projects_frameworks_id = :pf`,
        { pf: pf[1] },
      ),
      euAnswer: await firstId(
        `SELECT a.id FROM answers_eu a JOIN assessments s ON s.id = a.assessment_id
          WHERE s.projects_frameworks_id = :pf`,
        { pf: pf[1] },
      ),
    };

    await sequelize.transaction(async (t) => {
      await updateIso42001SubClauseQuery(ids.isoSub, { risksMitigated: sent }, [], [], orgA, t);
      await updateAnnexCategoryQuery(ids.isoAnnex, { risksMitigated: sent }, [], [], orgA, t);
      await updateIso27001SubClauseQuery(ids.iso27Sub, { risksMitigated: sent }, [], [], orgA, t);
      await updateAnnexControlQuery(ids.iso27Annex, { risksMitigated: sent }, [], [], orgA, t);
      await updateSubcontrolEUByIdQuery(ids.euSub, { risksMitigated: sent }, [], [], [], orgA, t);
      await updateQuestionEUByIdQuery(
        ids.euAnswer,
        { risksMitigated: [riskA, riskB], risksDelete: [] },
        orgA,
        t,
      );
    });

    const results = {
      subclauses_iso: await linked("subclauses_iso__risks", "subclause_id", ids.isoSub),
      annexcategories_iso: await linked(
        "annexcategories_iso__risks",
        "annexcategory_id",
        ids.isoAnnex,
      ),
      subclauses_iso27001: await linked("subclauses_iso27001__risks", "subclause_id", ids.iso27Sub),
      annexcontrols_iso27001: await linked(
        "annexcontrols_iso27001__risks",
        "annexcontrol_id",
        ids.iso27Annex,
      ),
      subcontrols_eu: await linked("subcontrols_eu__risks", "subcontrol_id", ids.euSub),
      answers_eu: await linked("answers_eu__risks", "answer_id", ids.euAnswer),
    };
    expect(results).toEqual({
      subclauses_iso: [riskA],
      annexcategories_iso: [riskA],
      subclauses_iso27001: [riskA],
      annexcontrols_iso27001: [riskA],
      subcontrols_eu: [riskA],
      answers_eu: [riskA],
    });
  });

  it("drops another organization's risk on a bundled framework save", async () => {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const user = await createTestUser(orgA, 1, email("h"), "Password123!");
    const api = testRequest(
      await createTestApp({
        bypassAuth: true,
        mockUser: { userId: user, organizationId: orgA, role: "Admin" },
      }),
    );
    const created = await api.post("/api/projects").send({
      project_title: "Claims triage",
      owner: user,
      start_date: "2026-06-01",
      geography: 1,
      members: [],
      framework: [HIPAA],
    });
    expect(created.status).toBe(201);
    const project = Number(created.body.data.project?.id ?? created.body.data.id);
    const standard = await firstId(
      `SELECT s.id FROM hipaa_standards s JOIN projects_frameworks pf ON pf.id = s.projects_frameworks_id
        WHERE pf.project_id = :project`,
      { project },
    );
    const riskA = await createTestRisk(orgA, {});
    const riskB = await createTestRisk(orgB, {});

    await sequelize.transaction((t) =>
      updateImplQuery(
        HIPAA,
        "l2",
        standard,
        orgA,
        { risksMitigated: JSON.stringify([riskB, riskA]) },
        [],
        [],
        t,
      ),
    );

    expect(await linked("hipaa_standards__risks", "standard_id", standard)).toEqual([riskA]);
  });
});
