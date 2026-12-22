jest.setTimeout(300000);

/**
 * Integration tests for the Step 4 framework-tree N+1 batching:
 * EU AI Act assessment/compliance trees, ISO 27001/42001 clause/annex trees,
 * reporting tree queries, and the all-projects progress endpoints.
 */

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import {
  createTestProject,
  createTestAssessment,
  createTestProjectFramework,
  createTestRisk,
  createTestFile,
  createTestFileEntityLink,
} from "../factories";
import {
  getAssessmentsEUByProjectIdQuery,
  getComplianceEUByProjectIdQuery,
  countAnswersEUByProjectFrameworkIds,
  countAnswersEUByProjectId,
  countSubControlsEUByProjectFrameworkIds,
  countSubControlsEUByProjectId,
} from "../../utils/eu.utils";
import {
  getClausesByProjectIdQuery as getClauses27001,
  getAnnexesByProjectIdQuery as getAnnexes27001,
  getAllClausesWithSubClauseQuery as getClausesWithSubs27001,
  countSubClausesISOByProjectFrameworkIds,
} from "../../utils/iso27001.utils";
import { getClausesByProjectIdQuery as getClauses42001 } from "../../utils/iso42001.utils";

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

async function seedEuData(org: number, projectId: number, pfId: number, userId: number) {
  const assessmentId = await createTestAssessment(org, {
    project_id: projectId,
    projects_frameworks_id: pfId,
  });
  await sequelize.query(
    `INSERT INTO answers_eu (organization_id, assessment_id, question_id, answer, status, created_at)
     SELECT :org, :aid, q.id,
            CASE WHEN q.id % 2 = 0 THEN 'some answer' ELSE '' END,
            CAST(CASE WHEN q.id % 2 = 0 THEN 'Done' ELSE 'Not started' END AS enum_status_questions),
            NOW()
     FROM questions_struct_eu q WHERE COALESCE(q.moved_to_framework_id, 1) = 1`,
    { replacements: { org, aid: assessmentId } },
  );
  await sequelize.query(
    `INSERT INTO controls_eu (organization_id, control_meta_id, projects_frameworks_id, status, created_at)
     SELECT :org, cs.id, :pfId, CAST('Waiting' AS enum_controls_status), NOW()
     FROM controls_struct_eu cs WHERE COALESCE(cs.moved_to_framework_id, 1) = 1`,
    { replacements: { org, pfId } },
  );
  await sequelize.query(
    `INSERT INTO subcontrols_eu (organization_id, control_id, subcontrol_meta_id, status, created_at)
     SELECT :org, ce.id, scs.id,
            CAST(CASE WHEN scs.id % 2 = 0 THEN 'Done' ELSE 'Waiting' END AS enum_subcontrols_status),
            NOW()
     FROM subcontrols_struct_eu scs
     JOIN controls_eu ce ON ce.control_meta_id = scs.control_id
       AND ce.organization_id = :org AND ce.projects_frameworks_id = :pfId`,
    { replacements: { org, pfId } },
  );
  const riskId = await createTestRisk(org, {});
  await sequelize.query(
    `INSERT INTO answers_eu__risks (organization_id, answer_id, projects_risks_id)
     SELECT :org, id, :riskId FROM answers_eu
     WHERE organization_id = :org AND assessment_id = :aid AND id % 7 = 0`,
    { replacements: { org, riskId, aid: assessmentId } },
  );
  await sequelize.query(
    `INSERT INTO subcontrols_eu__risks (organization_id, subcontrol_id, projects_risks_id)
     SELECT :org, id, :riskId FROM subcontrols_eu
     WHERE organization_id = :org AND id % 11 = 0`,
    { replacements: { org, riskId } },
  );
  // one evidence file on the first answer
  const [answerRows] = await sequelize.query(
    `SELECT id FROM answers_eu WHERE organization_id = :org AND assessment_id = :aid ORDER BY id LIMIT 1`,
    { replacements: { org, aid: assessmentId } },
  );
  const fileId = await createTestFile(org, userId, {
    filename: "eu-evidence.txt",
    project_id: projectId,
  });
  await createTestFileEntityLink(org, {
    file_id: fileId,
    framework_type: "eu_ai_act",
    entity_type: "assessment",
    entity_id: (answerRows as any[])[0].id,
    project_id: projectId,
  });
  return assessmentId;
}

async function seedIso27001Data(org: number, pfId: number) {
  await sequelize.query(
    `INSERT INTO subclauses_iso27001 (organization_id, subclause_meta_id, projects_frameworks_id, status, created_at)
     SELECT :org, id, :pfId, CAST(CASE WHEN id % 2 = 0 THEN 'Implemented' ELSE 'In progress' END AS enum_subclauses_iso_status), NOW()
     FROM subclauses_struct_iso27001`,
    { replacements: { org, pfId } },
  );
  await sequelize.query(
    `INSERT INTO annexcontrols_iso27001 (organization_id, annexcontrol_meta_id, projects_frameworks_id, status, created_at)
     SELECT :org, id, :pfId, CAST(CASE WHEN id % 3 = 0 THEN 'Implemented' ELSE 'Audited' END AS enum_annexcategories_iso_status), NOW()
     FROM annexcontrols_struct_iso27001`,
    { replacements: { org, pfId } },
  );
  const riskId = await createTestRisk(org, {});
  await sequelize.query(
    `INSERT INTO subclauses_iso27001__risks (organization_id, subclause_id, projects_risks_id)
     SELECT :org, id, :riskId FROM subclauses_iso27001
     WHERE organization_id = :org AND id % 5 = 0`,
    { replacements: { org, riskId } },
  );
  return riskId;
}

async function seedIso42001Data(org: number, pfId: number) {
  await sequelize.query(
    `INSERT INTO subclauses_iso (organization_id, subclause_meta_id, projects_frameworks_id, status, created_at)
     SELECT :org, id, :pfId, CAST(CASE WHEN id % 2 = 0 THEN 'Implemented' ELSE 'In progress' END AS enum_subclauses_iso_status), NOW()
     FROM subclauses_struct_iso`,
    { replacements: { org, pfId } },
  );
}

afterEach(async () => {
  await cleanupDatabase();
});

describe("EU AI Act trees", () => {
  it("assessment tree: topics/subtopics/questions with risks and evidence, empty branches dropped", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `eut-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);
    const pfEU = await createTestProjectFramework(org, project, 1);
    await seedEuData(org, project, pfEU, user);

    const { counter, restore } = countQueries();
    const tree = await getAssessmentsEUByProjectIdQuery(pfEU, org);
    restore();

    // topics + subtopics + questions + evidence + risks + assessment lookup
    expect(counter.count).toBe(6);

    expect(tree.length).toBeGreaterThan(0);
    let totalQuestions = 0;
    for (const topic of tree as any[]) {
      const subTopics = topic.dataValues.subTopics;
      expect(subTopics.length).toBeGreaterThan(0);
      for (const subTopic of subTopics) {
        const questions = subTopic.dataValues.questions;
        expect(questions.length).toBeGreaterThan(0);
        totalQuestions += questions.length;
        for (const q of questions) {
          expect(Array.isArray(q.risks)).toBe(true);
          expect(Array.isArray(q.evidence_files)).toBe(true);
          expect(q.subtopic_id).toBe(subTopic.id);
        }
      }
    }
    // every framework-1 struct question with an answer row is present
    const [answerRows] = await sequelize.query(
      `SELECT COUNT(*)::int AS n FROM answers_eu a
       JOIN questions_struct_eu q ON q.id = a.question_id
       WHERE a.organization_id = :org AND COALESCE(q.moved_to_framework_id, 1) = 1`,
      { replacements: { org } },
    );
    expect(totalQuestions).toBe((answerRows as any[])[0].n);

    // risk links landed on the right questions
    const allQuestions = (tree as any[]).flatMap((t) =>
      t.dataValues.subTopics.flatMap((st: any) => st.dataValues.questions),
    );
    const withRisks = allQuestions.filter((q) => q.risks.length > 0);
    expect(withRisks.length).toBeGreaterThan(0);

    // the evidence file is attached to exactly one question
    const withEvidence = allQuestions.filter((q) => q.evidence_files.length > 0);
    expect(withEvidence).toHaveLength(1);
    expect(withEvidence[0].evidence_files[0].fileName).toBe("eu-evidence.txt");
  });

  it("compliance tree: categories with controls and subcontrols, risks batched", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `euc-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);
    const pfEU = await createTestProjectFramework(org, project, 1);
    // High-risk provider: the role-filtered High risk categories become visible
    await sequelize.query(
      `UPDATE projects SET ai_risk_classification = 'High risk', high_risk_roles = '{Provider}' WHERE id = :pid`,
      { replacements: { pid: project } },
    );
    await seedEuData(org, project, pfEU, user);

    const { counter, restore } = countQueries();
    const tree = await getComplianceEUByProjectIdQuery(pfEU, org);
    restore();

    // controlIds + categories + controls + subcontrols + 2 file fetches +
    // risks + visibility (2) — independent of the ~100 controls
    expect(counter.count).toBeLessThanOrEqual(10);

    const withControls = (tree as any[]).filter((cc) => (cc.dataValues.controls ?? []).length > 0);
    expect(withControls.length).toBeGreaterThan(0);
    for (const cc of withControls) {
      for (const control of cc.dataValues.controls) {
        expect(Array.isArray(control.subControls)).toBe(true);
        expect(control.subControls.length).toBeGreaterThan(0);
        for (const sc of control.subControls) {
          expect(Array.isArray(sc.risks)).toBe(true);
          expect(Array.isArray(sc.evidence_files)).toBe(true);
          expect(Array.isArray(sc.feedback_files)).toBe(true);
          expect(sc.control_id).toBe(control.id);
        }
      }
    }
  });

  it("progress counts match per-pairing truth and stay org-scoped", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `eup-${Date.now()}@test.com`, "Password123!");
    // A project with no framework first, so project ids and pairing ids
    // differ and a map keyed by the wrong one cannot pass by coincidence.
    await createTestProject(org, user);
    const p1 = await createTestProject(org, user);
    const p2 = await createTestProject(org, user);
    const pf1 = await createTestProjectFramework(org, p1, 1);
    const pf2 = await createTestProjectFramework(org, p2, 1);
    await seedEuData(org, p1, pf1, user);
    await seedEuData(org, p2, pf2, user);
    expect(pf1).not.toBe(p1);
    // A tier and role, so the visibility narrowing has categories to keep
    // (with neither, almost every category is hidden).
    await sequelize.query(
      `UPDATE projects SET ai_risk_classification = 'High risk', high_risk_roles = ARRAY['Provider']
       WHERE organization_id = :org AND id IN (:ids)`,
      { replacements: { org, ids: [p1, p2] } },
    );

    // decoy org whose data must not leak into org's counts
    const orgB = await createTestOrganization("EU decoy");
    const userB = await createTestUser(orgB, 1, `eud-${Date.now()}@test.com`, "Password123!");
    const pB = await createTestProject(orgB, userB);
    const pfB = await createTestProjectFramework(orgB, pB, 1);
    await seedEuData(orgB, pB, pfB, userB);

    const { counter, restore } = countQueries();
    const answers = await countAnswersEUByProjectFrameworkIds([pf1, pf2], org);
    const subcontrols = await countSubControlsEUByProjectFrameworkIds([pf1, pf2], org);
    restore();
    expect(counter.count).toBeLessThanOrEqual(5);

    // seeded: every framework-1 question has an answer row; even ids Done
    const [truth] = await sequelize.query(
      `SELECT COUNT(*)::int AS total, COUNT(CASE WHEN a.status = 'Done' THEN 1 END)::int AS done
       FROM answers_eu a WHERE a.organization_id = :org AND a.assessment_id IN (
         SELECT id FROM assessments WHERE organization_id = :org AND projects_frameworks_id = :pf)`,
      { replacements: { org, pf: pf1 } },
    );
    expect(answers.get(pf1)).toBeDefined();
    expect(answers.get(pf1)).toEqual({
      totalAssessments: (truth as any[])[0].total,
      answeredAssessments: (truth as any[])[0].done,
    });
    expect(answers.get(pf2)).toEqual(answers.get(pf1));

    // parity with the original per-pairing implementations (kept for
    // single-pairing callers), including the visibility narrowing
    const single = await countSubControlsEUByProjectId(pf1, org);
    expect(parseInt(single.totalSubcontrols, 10)).toBeGreaterThan(0);
    expect(subcontrols.get(pf1)).toEqual({
      totalSubcontrols: parseInt(single.totalSubcontrols, 10),
      doneSubcontrols: parseInt(single.doneSubcontrols, 10),
    });
    const singleAnswers = await countAnswersEUByProjectId(pf1, org);
    expect(answers.get(pf1)).toEqual({
      totalAssessments: parseInt(singleAnswers.totalAssessments, 10),
      answeredAssessments: parseInt(singleAnswers.answeredAssessments, 10),
    });

    // a pairing from another org yields nothing
    expect((await countAnswersEUByProjectFrameworkIds([pfB], org)).size).toBe(0);
    expect((await countSubControlsEUByProjectFrameworkIds([pfB], org)).size).toBe(0);
  });
});

describe("ISO 27001 / ISO 42001 trees", () => {
  it("clauses tree: subclauses with risks and evidence_links (incl. link_id), input order preserved", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `i27-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);
    const pf = await createTestProjectFramework(org, project, 3);
    const riskId = await seedIso27001Data(org, pf);

    // evidence link on one subclause instance
    const [scRows] = await sequelize.query(
      `SELECT id FROM subclauses_iso27001 WHERE organization_id = :org AND projects_frameworks_id = :pf ORDER BY id LIMIT 1`,
      { replacements: { org, pf } },
    );
    const scId = (scRows as any[])[0].id;
    const fileId = await createTestFile(org, user, {
      filename: "iso-evidence.txt",
      project_id: project,
    });
    await createTestFileEntityLink(org, {
      file_id: fileId,
      framework_type: "iso_27001",
      entity_type: "subclause",
      entity_id: scId,
      project_id: project,
    });

    const { counter, restore } = countQueries();
    const clauses = await getClauses27001(pf, org);
    restore();

    // ids + clauses struct + batched subclauses (3) = 5
    expect(counter.count).toBe(5);

    const allSubs = (clauses as any[]).flatMap((c) => c.subClauses ?? []);
    const [subCount] = await sequelize.query(
      `SELECT COUNT(*)::int AS n FROM subclauses_iso27001 WHERE organization_id = :org AND projects_frameworks_id = :pf`,
      { replacements: { org, pf } },
    );
    expect(allSubs.length).toBe((subCount as any[])[0].n);

    for (const sc of allSubs) {
      expect(Array.isArray(sc.risks)).toBe(true);
      expect(Array.isArray(sc.evidence_links)).toBe(true);
    }
    const withEvidence = allSubs.filter((sc) => sc.evidence_links.length > 0);
    expect(withEvidence).toHaveLength(1);
    // link_id preserved (single-entity shape)
    expect(withEvidence[0].evidence_links[0].link_id).toBeDefined();
    expect(withEvidence[0].evidence_links[0].fileName).toBe("iso-evidence.txt");

    const withRisks = allSubs.filter((sc) => sc.risks.length > 0);
    expect(withRisks.length).toBeGreaterThan(0);
    expect(withRisks[0].risks).toContain(riskId);
  });

  it("annexes tree: annex controls grouped per annex with risks", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `i27a-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);
    const pf = await createTestProjectFramework(org, project, 3);
    await seedIso27001Data(org, pf);

    const { counter, restore } = countQueries();
    const annexes = await getAnnexes27001(pf, org);
    restore();
    expect(counter.count).toBe(5);

    const allControls = (annexes as any[]).flatMap((a) => a.dataValues.subClauses ?? []);
    const [acCount] = await sequelize.query(
      `SELECT COUNT(*)::int AS n FROM annexcontrols_iso27001 WHERE organization_id = :org AND projects_frameworks_id = :pf`,
      { replacements: { org, pf } },
    );
    expect(allControls.length).toBe((acCount as any[])[0].n);
    for (const ac of allControls) {
      expect(Array.isArray(ac.risks)).toBe(true);
      expect(Array.isArray(ac.evidence_links)).toBe(true);
    }
  });

  it("clauses-with-subclauses reader is a single grouped query", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `i27c-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);
    const pf = await createTestProjectFramework(org, project, 3);
    await seedIso27001Data(org, pf);

    const { counter, restore } = countQueries();
    const clauses = await getClausesWithSubs27001(pf, org);
    restore();
    expect(counter.count).toBe(2);

    const total = (clauses as any[]).reduce((n, c) => n + (c.subClauses?.length ?? 0), 0);
    expect(total).toBeGreaterThan(0);
    // per-clause order by struct order_no (tie order is unspecified, as before)
    for (const clause of clauses as any[]) {
      const orderNos = (clause.subClauses ?? []).map((sc: any) => sc.order_no);
      const sorted = [...orderNos].sort((a, b) => a - b);
      expect(orderNos).toEqual(sorted);
    }
  });

  it("ISO 42001 clauses tree matches its subclause rows", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `i42-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);
    const pf = await createTestProjectFramework(org, project, 2);
    await seedIso42001Data(org, pf);

    const { counter, restore } = countQueries();
    const clauses = await getClauses42001(pf, org);
    restore();
    expect(counter.count).toBe(5);

    const allSubs = (clauses as any[]).flatMap((c) => c.dataValues.subClauses ?? []);
    const [subCount] = await sequelize.query(
      `SELECT COUNT(*)::int AS n FROM subclauses_iso WHERE organization_id = :org AND projects_frameworks_id = :pf`,
      { replacements: { org, pf } },
    );
    expect(allSubs.length).toBe((subCount as any[])[0].n);
  });

  it("ISO progress counts are batched per project framework", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `ipp-${Date.now()}@test.com`, "Password123!");
    await createTestProject(org, user); // keeps project ids and pairing ids apart
    const p1 = await createTestProject(org, user);
    const p2 = await createTestProject(org, user);
    const pf1 = await createTestProjectFramework(org, p1, 3);
    const pf2 = await createTestProjectFramework(org, p2, 3);
    await seedIso27001Data(org, pf1);
    await seedIso27001Data(org, pf2);
    expect(pf1).not.toBe(p1);

    const { counter, restore } = countQueries();
    const counts = await countSubClausesISOByProjectFrameworkIds([pf1, pf2], org);
    restore();
    expect(counter.count).toBe(1);

    const [truth] = await sequelize.query(
      `SELECT COUNT(*)::int AS total, SUM(CASE WHEN status IN ('Implemented','Audited') THEN 1 ELSE 0 END)::int AS done
       FROM subclauses_iso27001 WHERE organization_id = :org AND projects_frameworks_id = :pf`,
      { replacements: { org, pf: pf1 } },
    );
    expect(counts.get(pf1)).toBeDefined();
    expect(counts.get(pf1)).toEqual({
      totalSubclauses: (truth as any[])[0].total,
      doneSubclauses: (truth as any[])[0].done,
    });
    expect(counts.get(pf2)).toEqual(counts.get(pf1));
  });
});
