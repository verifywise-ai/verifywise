jest.setTimeout(300000);

/**
 * Integration tests for the page-load read batching:
 * - A1 file link hierarchies (GET /files, file manager)
 * - A2 frameworks with their pairings (GET /frameworks)
 * - A3 readiness calculation (POST /api/readiness/calculate/:frameworkType)
 * - A4 EU AI Act control drawer subcontrols
 *
 * Each batched read is compared with a reference that runs the per-row
 * queries the code used before, on the real schema, with organization B decoy
 * rows placed where a missing organization filter would pick them up.
 */

jest.mock("../../middleware/aiContentTracker.middleware", () => ({
  trackAIContent: jest.fn(() => Promise.resolve()),
}));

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
import { attachLinkProjections } from "../../utils/files/attachLinkProjections";
import { getAllFrameworksQuery } from "../../utils/framework.utils";
import {
  getSubControlsByIdQuery,
  getVisibleEuCategoryIdsForProject,
  getVisibleEuCategoryIdsForProjects,
} from "../../utils/eu.utils";
import { calculateForFramework } from "../../controllers/readiness.ctrl";
import {
  calculateReadinessScore,
  normalizeEvidenceCount,
  normalizeRecency,
} from "../../advisor/scoring/readinessCalculator";
import { structItemInEuAiActSql } from "../../utils/euAiActStructItem.sql";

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

async function setTier(projectId: number, tier: string, roles: string[]) {
  await sequelize.query(
    `UPDATE projects SET ai_risk_classification = :tier,
       high_risk_roles = CAST(:roles AS TEXT[]) WHERE id = :projectId`,
    {
      replacements: {
        projectId,
        tier,
        roles: `{${roles.join(",")}}`,
      },
    },
  );
}

/** EU controls and subcontrols for a pairing; statuses vary with `seed`. */
async function seedEuControls(org: number, pfId: number, seed: number) {
  await sequelize.query(
    `INSERT INTO controls_eu (organization_id, control_meta_id, projects_frameworks_id, status, created_at)
     SELECT :org, cs.id, :pfId, CAST('Waiting' AS enum_controls_status), NOW()
     FROM controls_struct_eu cs WHERE COALESCE(cs.moved_to_framework_id, 1) = 1`,
    { replacements: { org, pfId } },
  );
  await sequelize.query(
    `INSERT INTO subcontrols_eu (organization_id, control_id, subcontrol_meta_id, status, created_at)
     SELECT :org, ce.id, scs.id,
            CAST(CASE WHEN (scs.id + :seed) % 3 = 0 THEN 'Done' ELSE 'Waiting' END AS enum_subcontrols_status),
            NOW()
     FROM subcontrols_struct_eu scs
     JOIN controls_eu ce ON ce.control_meta_id = scs.control_id
       AND ce.organization_id = :org AND ce.projects_frameworks_id = :pfId`,
    { replacements: { org, pfId, seed } },
  );
}

async function seedIsoAnnexCategories(org: number, pfId: number, seed: number) {
  await sequelize.query(
    `INSERT INTO annexcategories_iso (organization_id, annexcategory_meta_id, projects_frameworks_id, status, is_applicable, created_at)
     SELECT :org, id, :pfId,
            CAST(CASE (id + :seed) % 3 WHEN 0 THEN 'Implemented' WHEN 1 THEN 'Audited' ELSE 'Not started' END
                 AS enum_annexcategories_iso_status),
            CASE WHEN (id + :seed) % 5 = 0 THEN FALSE WHEN (id + :seed) % 5 = 1 THEN NULL ELSE TRUE END,
            NOW()
     FROM annexcategories_struct_iso`,
    { replacements: { org, pfId, seed } },
  );
}

// cleanupDatabase restarts organization and file ids but does not reach these
// tables (no foreign key to organizations), so rows left by earlier suites
// would attach to this suite's new ids.
async function cleanupReadiness() {
  await sequelize.query(
    `TRUNCATE TABLE control_readiness_scores, framework_readiness_scores, readiness_history,
       evidence_ai_analysis`,
  );
}

beforeEach(cleanupReadiness);

afterEach(async () => {
  await cleanupReadiness();
  await cleanupDatabase();
});

// ---------------------------------------------------------------------------
// A1 — file link hierarchies
// ---------------------------------------------------------------------------

/** The per-link lookup attachLinkProjections ran before batching. */
async function referenceHierarchy(organizationId: number, link: any) {
  const out = { parent_id: null as number | null, sub_id: null as number | null };
  const one = async (sql: string) =>
    (await q(sql, { organizationId, entityId: link.entity_id }))[0];
  switch (link.entity_type) {
    case "subcontrol": {
      const r = await one(`SELECT c.control_meta_id AS parent_id FROM subcontrols_eu s
        JOIN controls_eu c ON s.control_id = c.id AND c.organization_id = :organizationId
        WHERE s.organization_id = :organizationId AND s.id = :entityId`);
      if (r) out.parent_id = r.parent_id;
      break;
    }
    case "assessment": {
      const r = await one(`SELECT topic.id AS topic_id, subtopic.id AS subtopic_id
        FROM answers_eu ans
        JOIN questions_struct_eu question ON question.id = ans.question_id
        JOIN subtopics_struct_eu subtopic ON subtopic.id = question.subtopic_id
        JOIN topics_struct_eu topic ON topic.id = subtopic.topic_id
        WHERE ans.organization_id = :organizationId AND ans.id = :entityId`);
      if (r) {
        out.parent_id = r.topic_id;
        out.sub_id = r.subtopic_id;
      }
      break;
    }
    case "subclause": {
      const iso27001 = link.framework_type === "iso_27001";
      const r = await one(`SELECT scs.clause_id AS clause_id
        FROM ${iso27001 ? "subclauses_iso27001" : "subclauses_iso"} sc
        JOIN ${iso27001 ? "subclauses_struct_iso27001" : "subclauses_struct_iso"} scs
          ON scs.id = sc.subclause_meta_id
        WHERE sc.organization_id = :organizationId AND sc.id = :entityId`);
      if (r) out.parent_id = r.clause_id;
      break;
    }
    case "annex_control": {
      const r = await one(`SELECT acs.annex_id FROM annexcontrols_iso27001 ac
        JOIN annexcontrols_struct_iso27001 acs ON acs.id = ac.annexcontrol_meta_id
        WHERE ac.organization_id = :organizationId AND ac.id = :entityId`);
      if (r) out.parent_id = r.annex_id;
      break;
    }
    case "annex_category": {
      const r = await one(`SELECT acs.annex_id FROM annexcategories_iso ac
        JOIN annexcategories_struct_iso acs ON acs.id = ac.annexcategory_meta_id
        WHERE ac.organization_id = :organizationId AND ac.id = :entityId`);
      if (r) out.parent_id = r.annex_id;
      break;
    }
  }
  return { ...out, meta_id: link.entity_id };
}

/** Framework entities of every hierarchy type for one organization. */
async function seedHierarchyEntities(org: number, user: number) {
  const project = await createTestProject(org, user);
  const pfEu = await createTestProjectFramework(org, project, 1);
  const pf27001 = await createTestProjectFramework(org, project, 3);
  const pf42001 = await createTestProjectFramework(org, project, 2);
  await seedEuControls(org, pfEu, 0);
  const assessmentId = await createTestAssessment(org, {
    project_id: project,
    projects_frameworks_id: pfEu,
  });
  await sequelize.query(
    `INSERT INTO answers_eu (organization_id, assessment_id, question_id, answer, status, created_at)
     SELECT :org, :aid, q.id, '', CAST('Not started' AS enum_status_questions), NOW()
     FROM questions_struct_eu q WHERE COALESCE(q.moved_to_framework_id, 1) = 1`,
    { replacements: { org, aid: assessmentId } },
  );
  await sequelize.query(
    `INSERT INTO subclauses_iso27001 (organization_id, subclause_meta_id, projects_frameworks_id, created_at)
     SELECT :org, id, :pf, NOW() FROM subclauses_struct_iso27001`,
    { replacements: { org, pf: pf27001 } },
  );
  await sequelize.query(
    `INSERT INTO annexcontrols_iso27001 (organization_id, annexcontrol_meta_id, projects_frameworks_id, created_at)
     SELECT :org, id, :pf, NOW() FROM annexcontrols_struct_iso27001`,
    { replacements: { org, pf: pf27001 } },
  );
  await sequelize.query(
    `INSERT INTO subclauses_iso (organization_id, subclause_meta_id, projects_frameworks_id, created_at)
     SELECT :org, id, :pf, NOW() FROM subclauses_struct_iso`,
    { replacements: { org, pf: pf42001 } },
  );
  await seedIsoAnnexCategories(org, pf42001, 0);

  const ids = async (table: string, limit: number) =>
    (
      await q<{ id: number }>(
        `SELECT id FROM ${table} WHERE organization_id = :org ORDER BY id DESC LIMIT :limit`,
        { org, limit },
      )
    ).map((r) => r.id);
  return {
    project,
    ids,
  };
}

type LinkSpec = { framework_type: string; entity_type: string; entity_id: number };

async function linkSpecs(ids: (table: string, limit: number) => Promise<number[]>, n: number) {
  const specs: LinkSpec[] = [];
  const add = (framework_type: string, entity_type: string, list: number[]) =>
    list.forEach((entity_id) => specs.push({ framework_type, entity_type, entity_id }));
  add("eu_ai_act", "subcontrol", await ids("subcontrols_eu", n));
  add("eu_ai_act", "assessment", await ids("answers_eu", n));
  add("iso_27001", "subclause", await ids("subclauses_iso27001", n));
  add("iso_27001", "annex_control", await ids("annexcontrols_iso27001", n));
  add("iso_42001", "subclause", await ids("subclauses_iso", n));
  add("iso_42001", "annex_category", await ids("annexcategories_iso", n));
  return specs;
}

describe("A1 attachLinkProjections hierarchies", () => {
  async function setup(perGroup: number) {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const userA = await createTestUser(orgA, 1, `fa-${Date.now()}@test.com`, "Password123!");
    const userB = await createTestUser(orgB, 1, `fb-${Date.now()}@test.com`, "Password123!");
    const a = await seedHierarchyEntities(orgA, userA);
    const b = await seedHierarchyEntities(orgB, userB);

    const specsA = await linkSpecs(a.ids, perGroup);
    const specsB = await linkSpecs(b.ids, 1);
    // Rows that cross organizations below the link: an org B subcontrol under
    // an org A control, and an org A subcontrol under an org B control. Either
    // filter of the subcontrol lookup alone must keep them unresolved.
    const [[controlA], [controlB]] = await Promise.all(
      [orgA, orgB].map((org) =>
        q(
          `SELECT id, control_meta_id FROM controls_eu WHERE organization_id = :org ORDER BY id LIMIT 1`,
          {
            org,
          },
        ),
      ),
    );
    const [[{ id: subBUnderA }]] = (await sequelize.query(
      `INSERT INTO subcontrols_eu (organization_id, control_id, subcontrol_meta_id, created_at)
       SELECT :orgB, :controlA, id, NOW() FROM subcontrols_struct_eu WHERE control_id = :metaA LIMIT 1
       RETURNING id`,
      { replacements: { orgB, controlA: controlA.id, metaA: controlA.control_meta_id } },
    )) as any;
    const [[{ id: subAUnderB }]] = (await sequelize.query(
      `INSERT INTO subcontrols_eu (organization_id, control_id, subcontrol_meta_id, created_at)
       SELECT :orgA, :controlB, id, NOW() FROM subcontrols_struct_eu WHERE control_id = :metaB LIMIT 1
       RETURNING id`,
      { replacements: { orgA, controlB: controlB.id, metaB: controlB.control_meta_id } },
    )) as any;
    // Decoys: links in org A that point at org B's entity ids (and a
    // non-ISO-27001 subclause link to a 27001 row), plus ids with no row
    // and entity types that have no hierarchy.
    const specs: LinkSpec[] = [
      ...specsA,
      ...specsB,
      { framework_type: "eu_ai_act", entity_type: "subcontrol", entity_id: subBUnderA },
      { framework_type: "eu_ai_act", entity_type: "subcontrol", entity_id: subAUnderB },
      { framework_type: "eu_ai_act", entity_type: "subcontrol", entity_id: 2147480000 },
      { framework_type: "iso_42001", entity_type: "subclause", entity_id: 2147480001 },
      { framework_type: "nist_ai_rmf", entity_type: "subclause", entity_id: specsA[0].entity_id },
      { framework_type: "eu_ai_act", entity_type: "control", entity_id: specsA[0].entity_id },
    ];

    const files: Array<{ id: number; source?: string }> = [];
    for (let i = 0; i < 3; i++) {
      files.push({ id: await createTestFile(orgA, userA, { project_id: a.project }) });
    }
    for (let i = 0; i < specs.length; i++) {
      await createTestFileEntityLink(orgA, {
        file_id: files[i % files.length].id,
        project_id: a.project,
        ...specs[i],
      });
    }
    // Org B links on org B files: never read for org A.
    const fileB = await createTestFile(orgB, userB, { project_id: b.project });
    for (const spec of specsB) {
      await createTestFileEntityLink(orgB, { file_id: fileB, project_id: b.project, ...spec });
    }
    return { orgA, files, linkCount: specs.length };
  }

  it("matches the per-link lookups for every entity type, ignoring other organizations' rows", async () => {
    const { orgA, files, linkCount } = await setup(3);

    await attachLinkProjections(orgA, files);

    const projections = files.flatMap((f: any) => f.entity_links);
    expect(projections).toHaveLength(linkCount);
    let resolved = 0;
    for (const p of projections) {
      const expected = await referenceHierarchy(orgA, p);
      expect({ parent_id: p.parent_id, sub_id: p.sub_id, meta_id: p.meta_id }).toEqual(expected);
      if (expected.parent_id !== null) resolved++;
    }
    // 6 types x 3 own rows resolve; the org B, missing and untyped links do not
    expect(resolved).toBe(18);
    const assessment = projections.find(
      (p: any) => p.entity_type === "assessment" && p.parent_id !== null,
    );
    expect(assessment.sub_id).not.toBeNull();
    // the first link still back-fills the legacy single-link fields
    for (const f of files as any[]) {
      expect(f.parent_id).toBe(f.entity_links[0].parent_id ?? undefined);
      expect(f.meta_id).toBe(f.entity_links[0].meta_id);
    }
  });

  it("runs a fixed number of statements however many links there are", async () => {
    const small = await setup(1);
    let { counter, restore } = countQueries();
    await attachLinkProjections(small.orgA, small.files);
    restore();
    const smallCount = counter.count;
    await cleanupDatabase();

    const large = await setup(8);
    ({ counter, restore } = countQueries());
    await attachLinkProjections(large.orgA, large.files);
    restore();

    // links + one query per hierarchy group (6)
    expect(smallCount).toBe(7);
    expect(counter.count).toBe(smallCount);
    expect(large.linkCount).toBeGreaterThan(small.linkCount);
  });
});

// ---------------------------------------------------------------------------
// A2 — frameworks with their pairings
// ---------------------------------------------------------------------------

describe("A2 getAllFrameworksQuery", () => {
  it("attaches each framework's pairings of this organization only, in two statements", async () => {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const userA = await createTestUser(orgA, 1, `fwa-${Date.now()}@test.com`, "Password123!");
    const userB = await createTestUser(orgB, 1, `fwb-${Date.now()}@test.com`, "Password123!");
    const p1 = await createTestProject(orgA, userA);
    const p2 = await createTestProject(orgA, userA);
    const pB = await createTestProject(orgB, userB);
    const pfIds = [
      await createTestProjectFramework(orgA, p1, 1),
      await createTestProjectFramework(orgA, p2, 1),
      await createTestProjectFramework(orgA, p1, 2),
    ];
    await createTestProjectFramework(orgB, pB, 1);
    await createTestProjectFramework(orgB, pB, 3);

    const { counter, restore } = countQueries();
    const frameworks = await getAllFrameworksQuery(orgA);
    restore();
    expect(counter.count).toBe(2);

    for (const fw of frameworks as any[]) {
      const expected = (
        await q<{ id: number }>(
          `SELECT id FROM projects_frameworks
           WHERE organization_id = :orgA AND framework_id = :fid ORDER BY id`,
          { orgA, fid: fw.id },
        )
      ).map((r) => r.id);
      expect(fw.projects.map((pf: any) => pf.id)).toEqual(expected);
      for (const pf of fw.projects) expect(pf.organization_id).toBe(orgA);
    }
    const byId = new Map((frameworks as any[]).map((f) => [f.id, f.projects.length]));
    expect(byId.get(1)).toBe(2);
    expect(byId.get(2)).toBe(1);
    expect(byId.get(3)).toBe(0);
    expect(pfIds).toHaveLength(3);
    // still not part of the serialized response
    expect((frameworks[0] as any).toJSON().projects).toBeUndefined();
  });

  it("gives every framework an empty list for an organization with no pairings", async () => {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const userB = await createTestUser(orgB, 1, `fwe-${Date.now()}@test.com`, "Password123!");
    await createTestProjectFramework(orgB, await createTestProject(orgB, userB), 1);

    const frameworks = await getAllFrameworksQuery(orgA);
    expect(frameworks.length).toBeGreaterThan(0);
    for (const fw of frameworks as any[]) expect(fw.projects).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// A3 — readiness calculation
// ---------------------------------------------------------------------------

/** Requirement completion per control as the per-pairing loop computed it. */
async function referenceRequirements(org: number, frameworkType: string, pfIds: number[]) {
  const totals = new Map<number, { done: number; total: number }>();
  for (const pfId of pfIds) {
    let rows: any[];
    if (frameworkType === "iso_42001") {
      rows = await q(
        `SELECT annexcategory_meta_id AS control_id, COUNT(*) AS total,
                COUNT(*) FILTER (WHERE status IN ('Implemented', 'Audited')) AS done
         FROM annexcategories_iso
         WHERE organization_id = :org AND projects_frameworks_id = :pfId
           AND (is_applicable = TRUE OR is_applicable IS NULL)
         GROUP BY annexcategory_meta_id`,
        { org, pfId },
      );
    } else {
      const visible = await getVisibleEuCategoryIdsForProject(pfId, org);
      if (visible.length === 0) continue;
      rows = await q(
        `SELECT c.control_meta_id AS control_id, COUNT(sc.id) AS total,
                COUNT(*) FILTER (WHERE sc.status = 'Done') AS done
         FROM controls_eu c
         LEFT JOIN subcontrols_eu sc ON c.organization_id = sc.organization_id AND c.id = sc.control_id
         JOIN controls_struct_eu cs ON c.control_meta_id = cs.id
         WHERE c.organization_id = :org AND c.projects_frameworks_id = :pfId
           AND cs.control_category_id IN (:visible) AND ${structItemInEuAiActSql("cs")}
         GROUP BY c.control_meta_id`,
        { org, pfId, visible },
      );
    }
    for (const row of rows) {
      const cur = totals.get(Number(row.control_id)) || { done: 0, total: 0 };
      cur.done += Number(row.done);
      cur.total += Number(row.total);
      totals.set(Number(row.control_id), cur);
    }
  }
  return new Map(
    [...totals].map(([id, { done, total }]) => [
      id,
      total > 0 ? Math.round((done / total) * 100) : 0,
    ]),
  );
}

/** The per-control evidence aggregate and score the loop computed. */
async function referenceScore(
  org: number,
  frameworkType: string,
  controlId: number,
  requirements: number,
) {
  const [ev] = await q(
    `SELECT COUNT(DISTINCT fel.file_id) AS evidence_count,
            COALESCE(AVG(CASE eaa.overall_quality_grade
              WHEN 'A' THEN 95 WHEN 'B' THEN 80 WHEN 'C' THEN 65
              WHEN 'D' THEN 45 WHEN 'F' THEN 20 END), 0) AS avg_quality,
            EXTRACT(DAY FROM NOW() - MAX(eaa.analyzed_at))::INT AS days_since_latest
     FROM file_entity_links fel
     LEFT JOIN evidence_ai_analysis eaa ON eaa.file_id = fel.file_id AND eaa.organization_id = :org
     WHERE fel.entity_id = :controlId AND fel.framework_type = :frameworkType
       AND fel.organization_id = :org`,
    { org, controlId, frameworkType },
  );
  return calculateReadinessScore({
    requirements,
    evidence_quality: parseFloat(ev.avg_quality) || 0,
    evidence_count: normalizeEvidenceCount(parseInt(ev.evidence_count, 10) || 0),
    evidence_recency: normalizeRecency(
      ev.days_since_latest !== null ? parseInt(ev.days_since_latest, 10) : null,
    ),
  });
}

async function addEvidence(
  org: number,
  user: number,
  frameworkType: string,
  controlId: number,
  grade: string | null,
  daysAgo: number,
) {
  const fileId = await createTestFile(org, user);
  await createTestFileEntityLink(org, {
    file_id: fileId,
    framework_type: frameworkType,
    entity_type: "control",
    entity_id: controlId,
  });
  if (grade) {
    await sequelize.query(
      `INSERT INTO evidence_ai_analysis (file_id, overall_quality_grade, analyzed_at, organization_id)
       VALUES (:fileId, :grade, NOW() - make_interval(days => :daysAgo), :org)`,
      { replacements: { fileId, grade, daysAgo, org } },
    );
  }
  return fileId;
}

async function runCalculate(frameworkType: string, org: number, user: number) {
  const req: any = {
    params: { frameworkType },
    body: {},
    organizationId: org,
    userId: user,
    t: (s: string) => s,
  };
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  const { counter, restore } = countQueries();
  try {
    await calculateForFramework(req, res);
  } finally {
    restore();
  }
  return { status: res.status.mock.calls[0][0], count: counter.count };
}

describe("A3 readiness calculation", () => {
  async function seedScope(frameworkType: string, pairings: number, tiers?: string[]) {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const userA = await createTestUser(orgA, 1, `ra-${Date.now()}@test.com`, "Password123!");
    const userB = await createTestUser(orgB, 1, `rb-${Date.now()}@test.com`, "Password123!");
    const frameworkId = frameworkType === "iso_42001" ? 2 : 1;
    const pfIds: number[] = [];
    for (let i = 0; i < pairings; i++) {
      const project = await createTestProject(orgA, userA);
      if (frameworkType === "eu_ai_act") {
        const tier = tiers?.[i] ?? "High risk";
        await setTier(project, tier, tier === "High risk" ? ["Provider"] : []);
      }
      const pfId = await createTestProjectFramework(orgA, project, frameworkId);
      if (frameworkType === "iso_42001") await seedIsoAnnexCategories(orgA, pfId, i);
      else await seedEuControls(orgA, pfId, i);
      pfIds.push(pfId);
    }

    // Org B: its own pairing, rows hanging off org A's controls, and evidence
    // on the same control (meta) ids, which are shared struct ids.
    const projectB = await createTestProject(orgB, userB);
    if (frameworkType === "eu_ai_act") await setTier(projectB, "High risk", ["Provider"]);
    const pfB = await createTestProjectFramework(orgB, projectB, frameworkId);
    if (frameworkType === "iso_42001") await seedIsoAnnexCategories(orgB, pfB, 7);
    else {
      await seedEuControls(orgB, pfB, 7);
      await sequelize.query(
        `INSERT INTO subcontrols_eu (organization_id, control_id, subcontrol_meta_id, status, created_at)
         SELECT :orgB, ce.id, scs.id, CAST('Done' AS enum_subcontrols_status), NOW()
         FROM controls_eu ce JOIN subcontrols_struct_eu scs ON scs.control_id = ce.control_meta_id
         WHERE ce.organization_id = :orgA`,
        { replacements: { orgA, orgB } },
      );
    }

    // Org B rows filed under org A's pairing ids: only the organization filter
    // of the count query keeps them out.
    if (frameworkType === "iso_42001") {
      await sequelize.query(
        `INSERT INTO annexcategories_iso (organization_id, annexcategory_meta_id, projects_frameworks_id, status, is_applicable, created_at)
         SELECT :orgB, id, :pfA, CAST('Implemented' AS enum_annexcategories_iso_status), TRUE, NOW()
         FROM annexcategories_struct_iso`,
        { replacements: { orgB, pfA: pfIds[0] } },
      );
    } else {
      await seedEuControls(orgB, pfIds[0], 1);
    }

    const controlIds = (
      await q<{ control_id: number }>(
        frameworkType === "iso_42001"
          ? `SELECT DISTINCT annexcategory_meta_id AS control_id FROM annexcategories_iso
             WHERE organization_id = :orgA AND is_applicable IS NOT FALSE ORDER BY 1 LIMIT 4`
          : `SELECT DISTINCT control_meta_id AS control_id FROM controls_eu
             WHERE organization_id = :orgA ORDER BY 1 LIMIT 4`,
        { orgA },
      )
    ).map((r) => r.control_id);
    // two graded files on one control, an ungraded one on another
    const fileA = await addEvidence(orgA, userA, frameworkType, controlIds[0], "A", 10);
    await addEvidence(orgA, userA, frameworkType, controlIds[0], "C", 200);
    await addEvidence(orgA, userA, frameworkType, controlIds[1], null, 0);
    // org B: links on the same control ids, and an analysis of org A's file
    await addEvidence(orgB, userB, frameworkType, controlIds[0], "F", 1);
    await addEvidence(orgB, userB, frameworkType, controlIds[2], "B", 1);
    await sequelize.query(
      `INSERT INTO evidence_ai_analysis (file_id, overall_quality_grade, analyzed_at, organization_id)
       VALUES (:fileA, 'F', NOW(), :orgB)`,
      { replacements: { fileA, orgB } },
    );
    return { orgA, orgB, userA, userB, pfIds, controlIds };
  }

  async function expectMatchesReference(
    frameworkType: string,
    orgA: number,
    userA: number,
    pfIds: number[],
  ) {
    const requirements = await referenceRequirements(orgA, frameworkType, pfIds);
    expect(requirements.size).toBeGreaterThan(0);
    const stored = await q(
      `SELECT * FROM control_readiness_scores
       WHERE organization_id = :orgA AND framework_type = :frameworkType
         AND project_id IS NULL AND created_by = :userA`,
      { orgA, frameworkType, userA },
    );
    expect(stored.map((r) => r.control_id).sort((a, b) => a - b)).toEqual(
      [...requirements.keys()].sort((a, b) => a - b),
    );
    for (const row of stored) {
      const expected = await referenceScore(
        orgA,
        frameworkType,
        row.control_id,
        requirements.get(row.control_id)!,
      );
      expect({
        requirements_score: Number(row.requirements_score),
        evidence_quality_score: Number(row.evidence_quality_score),
        evidence_count_score: Number(row.evidence_count_score),
        evidence_recency_score: Number(row.evidence_recency_score),
        overall_score: Number(row.overall_score),
        readiness_level: row.readiness_level,
      }).toEqual({
        requirements_score: Number(expected.requirements_score),
        evidence_quality_score: Number(expected.evidence_quality_score),
        evidence_count_score: Number(expected.evidence_count_score),
        evidence_recency_score: Number(expected.evidence_recency_score),
        overall_score: Number(expected.overall_score),
        readiness_level: expected.readiness_level,
      });
      expect(row.visibility).toBe("public");
    }
    return stored;
  }

  it.each(["eu_ai_act", "iso_42001"])(
    "%s: per-control scores equal the per-control computation, other organizations ignored",
    async (frameworkType) => {
      const { orgA, orgB, userA, pfIds, controlIds } = await seedScope(frameworkType, 3);

      const { status } = await runCalculate(frameworkType, orgA, userA);
      expect(status).toBe(200);
      const stored = await expectMatchesReference(frameworkType, orgA, userA, pfIds);

      const byControl = new Map(stored.map((r) => [r.control_id, r]));
      // two files, grades A and C, newest 10 days old: org B's links and its
      // analysis of org A's file (grade F, today) are not counted
      expect(byControl.get(controlIds[0]).evidence_count_score).toBeGreaterThan(0);
      expect(Number(byControl.get(controlIds[0]).evidence_quality_score)).toBe(80);
      // org B evidence on this control id gives org A nothing
      if (byControl.has(controlIds[2])) {
        expect(Number(byControl.get(controlIds[2]).evidence_count_score)).toBe(0);
      }
      const recs = byControl.get(controlIds[3])?.recommendations;
      if (recs) expect(recs).toContain("Upload evidence documents for this control");
      // nothing was written for org B
      const [{ n }] = await q(
        `SELECT COUNT(*)::int AS n FROM control_readiness_scores WHERE organization_id = :orgB`,
        { orgB },
      );
      expect(n).toBe(0);

      // a recalculation updates the same rows in place
      await runCalculate(frameworkType, orgA, userA);
      const [{ n: again }] = await q(
        `SELECT COUNT(*)::int AS n FROM control_readiness_scores
         WHERE organization_id = :orgA AND framework_type = :frameworkType`,
        { orgA, frameworkType },
      );
      expect(again).toBe(stored.length);
    },
  );

  it("eu_ai_act: pairings with different tiers each count only their visible categories", async () => {
    const { orgA, userA, pfIds } = await seedScope("eu_ai_act", 3, [
      "High risk",
      "Limited risk",
      "Minimal risk",
    ]);
    const visible = await getVisibleEuCategoryIdsForProjects(pfIds, orgA);
    for (const pfId of pfIds) {
      expect(visible.get(pfId)).toEqual(await getVisibleEuCategoryIdsForProject(pfId, orgA));
    }
    const { status } = await runCalculate("eu_ai_act", orgA, userA);
    expect(status).toBe(200);
    await expectMatchesReference("eu_ai_act", orgA, userA, pfIds);
  });

  it("getVisibleEuCategoryIdsForProjects maps another organization's pairing to []", async () => {
    const { orgA, orgB, pfIds } = await seedScope("eu_ai_act", 1);
    const [{ id: pfB }] = await q(
      `SELECT id FROM projects_frameworks WHERE organization_id = :orgB`,
      { orgB },
    );
    const visible = await getVisibleEuCategoryIdsForProjects([pfIds[0], pfB], orgA);
    expect(visible.get(pfIds[0])!.length).toBeGreaterThan(0);
    expect(visible.get(pfB)).toEqual([]);
    expect((await getVisibleEuCategoryIdsForProjects([], orgA)).size).toBe(0);
  });

  it.each(["eu_ai_act", "iso_42001"])(
    "%s: statement count does not grow with pairings or controls",
    async (frameworkType) => {
      const one = await seedScope(frameworkType, 1);
      const small = await runCalculate(frameworkType, one.orgA, one.userA);
      await cleanupReadiness();
      await cleanupDatabase();
      const five = await seedScope(frameworkType, 5);
      const large = await runCalculate(frameworkType, five.orgA, five.userA);
      expect(small.status).toBe(200);
      expect(large.count).toBe(small.count);
      // EU: profiles, rule (2), counts, evidence, upsert, prune, framework
      // score, history and the visibility/pairing reads; ISO: no visibility
      expect(small.count).toBe(frameworkType === "iso_42001" ? 8 : 11);
    },
  );
});

// ---------------------------------------------------------------------------
// A4 — EU AI Act control drawer
// ---------------------------------------------------------------------------

describe("A4 getSubControlsByIdQuery", () => {
  it("returns the control's subcontrols with their own risks, in four statements", async () => {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const userA = await createTestUser(orgA, 1, `sa-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(orgA, userA);
    const pf = await createTestProjectFramework(orgA, project, 1);
    await seedEuControls(orgA, pf, 0);
    const [{ id: controlId }] = await q(
      `SELECT c.id FROM controls_eu c
       WHERE c.organization_id = :orgA
         AND (SELECT COUNT(*) FROM subcontrols_eu s WHERE s.control_id = c.id) >= 2
       ORDER BY c.id LIMIT 1`,
      { orgA },
    );
    const subIds = (
      await q<{ id: number }>(
        `SELECT id FROM subcontrols_eu WHERE control_id = :controlId ORDER BY id`,
        { controlId },
      )
    ).map((r) => r.id);
    const r1 = await createTestRisk(orgA, {});
    const r2 = await createTestRisk(orgA, {});
    const rB = await createTestRisk(orgB, {});
    await sequelize.query(
      `INSERT INTO subcontrols_eu__risks (organization_id, subcontrol_id, projects_risks_id) VALUES
         (:orgA, :s0, :r2), (:orgA, :s0, :r1), (:orgB, :s1, :rB)`,
      { replacements: { orgA, orgB, s0: subIds[0], s1: subIds[1], r1, r2, rB } },
    );

    const { counter, restore } = countQueries();
    const rows = (await getSubControlsByIdQuery(
      controlId,
      undefined,
      undefined,
      undefined,
      orgA,
    )) as any[];
    restore();

    // subcontrols + evidence files + feedback files + risks
    expect(counter.count).toBe(4);
    expect(rows.map((r) => r.id).sort((a, b) => a - b)).toEqual(subIds);
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(subIds[0]).risks).toEqual([r1, r2].sort((a, b) => a - b));
    expect(byId.get(subIds[1]).risks).toEqual([]);
    for (const row of rows) {
      expect(row.evidence_files).toEqual([]);
      expect(row.feedback_files).toEqual([]);
    }
    // another organization sees none of them
    expect(await getSubControlsByIdQuery(controlId, undefined, undefined, undefined, orgB)).toEqual(
      [],
    );
  });
});
