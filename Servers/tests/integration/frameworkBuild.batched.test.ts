jest.setTimeout(300000);

/**
 * Framework build and teardown with multi-row writes: adding EU AI Act,
 * ISO 42001, ISO 27001 or NIST AI RMF to a use case writes one row per struct
 * item in a fixed number of statements, in the organization, inside the
 * caller's transaction; removing EU AI Act deletes the use case's rows and no
 * one else's.
 *
 * Row-for-row equality with the former one-INSERT-per-row build (ids, demo
 * text, statuses, owners, due dates) was checked by building every framework
 * in both versions on an empty database and diffing every stored row.
 */

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { createTestProject, createTestProjectFramework, createTestRisk } from "../factories";
import { createEUFrameworkQuery, deleteProjectFrameworkEUQuery } from "../../utils/eu.utils";
import { createISOFrameworkQuery } from "../../utils/iso42001.utils";
import { createISO27001FrameworkQuery } from "../../utils/iso27001.utils";
import { createNISTAI_RMFFrameworkQuery } from "../../utils/nistAiRmfCorrect.utils";
import { STATUSES_COMPLIANCE } from "../../types/status.type";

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

const count = async (sql: string, replacements: Record<string, unknown>) =>
  (await q<{ n: number }>(sql, replacements))[0].n;

async function setupProject(frameworkIds: number[], demo = false) {
  const org = await createTestOrganization();
  const user = await createTestUser(org, 1, `fb-${org}-${Date.now()}@test.com`, "Password123!");
  const project = await createTestProject(org, user);
  if (demo) {
    await sequelize.query(`UPDATE projects SET is_demo = TRUE WHERE id = :project`, {
      replacements: { project },
    });
  }
  const pf: Record<number, number> = {};
  for (const fw of frameworkIds) pf[fw] = await createTestProjectFramework(org, project, fw);
  return { org, user, project, pf };
}

afterEach(async () => {
  await cleanupDatabase();
});

describe("framework build", () => {
  it("writes one row per struct item for every framework, in the organization", async () => {
    const { org, project, pf } = await setupProject([1, 2, 3, 4]);

    await sequelize.transaction(async (t) => {
      await createEUFrameworkQuery(project, false, org, t, false);
      await createISOFrameworkQuery(project, false, org, t, false);
      await createISO27001FrameworkQuery(project, false, org, t, false);
      await createNISTAI_RMFFrameworkQuery(project, false, org, t, false);
    });

    const expectations: Array<[string, string, string]> = [
      [
        "controls_eu",
        `projects_frameworks_id = ${pf[1]}`,
        "SELECT COUNT(*)::int AS n FROM controls_struct_eu WHERE COALESCE(moved_to_framework_id, 1) = 1",
      ],
      [
        "subcontrols_eu",
        `control_id IN (SELECT id FROM controls_eu WHERE projects_frameworks_id = ${pf[1]})`,
        `SELECT COUNT(*)::int AS n FROM subcontrols_struct_eu s
           JOIN controls_struct_eu c ON c.id = s.control_id
          WHERE COALESCE(c.moved_to_framework_id, 1) = 1`,
      ],
      [
        "answers_eu",
        `assessment_id IN (SELECT id FROM assessments WHERE projects_frameworks_id = ${pf[1]})`,
        "SELECT COUNT(*)::int AS n FROM questions_struct_eu WHERE COALESCE(moved_to_framework_id, 1) = 1",
      ],
      [
        "subclauses_iso",
        `projects_frameworks_id = ${pf[2]}`,
        "SELECT COUNT(*)::int AS n FROM subclauses_struct_iso",
      ],
      [
        "annexcategories_iso",
        `projects_frameworks_id = ${pf[2]}`,
        "SELECT COUNT(*)::int AS n FROM annexcategories_struct_iso",
      ],
      [
        "subclauses_iso27001",
        `projects_frameworks_id = ${pf[3]}`,
        "SELECT COUNT(*)::int AS n FROM subclauses_struct_iso27001",
      ],
      [
        "annexcontrols_iso27001",
        `projects_frameworks_id = ${pf[3]}`,
        "SELECT COUNT(*)::int AS n FROM annexcontrols_struct_iso27001",
      ],
      [
        "nist_ai_rmf_subcategories",
        `projects_frameworks_id = ${pf[4]}`,
        "SELECT COUNT(*)::int AS n FROM nist_ai_rmf_subcategories_struct",
      ],
    ];
    for (const [table, where, structSql] of expectations) {
      const rows = await count(`SELECT COUNT(*)::int AS n FROM ${table} WHERE ${where}`, {});
      const struct = await count(structSql, {});
      expect({ table, rows }).toEqual({ table, rows: struct });
      expect(struct).toBeGreaterThan(0);
      const foreign = await count(
        `SELECT COUNT(*)::int AS n FROM ${table} WHERE ${where} AND organization_id <> :org`,
        { org },
      );
      expect({ table, foreign }).toEqual({ table, foreign: 0 });
    }
    // a real project starts every row unstarted and unowned
    const started = await count(
      `SELECT COUNT(*)::int AS n FROM subcontrols_eu WHERE organization_id = :org
         AND (status <> 'Waiting' OR owner IS NOT NULL OR is_demo)`,
      { org },
    );
    expect(started).toBe(0);
  });

  it("walks demo statuses across the whole framework in control order", async () => {
    const { org, user, project, pf } = await setupProject([1], true);

    await sequelize.transaction((t) => createEUFrameworkQuery(project, true, org, t, true));

    const rows = await q<{ status: string; owner: number; is_demo: boolean }>(
      `SELECT s.status, s.owner, s.is_demo FROM subcontrols_eu s
         JOIN controls_eu c ON c.id = s.control_id
        WHERE c.projects_frameworks_id = :pf
        ORDER BY c.control_meta_id, s.subcontrol_meta_id`,
      { pf: pf[1] },
    );
    expect(rows.length).toBeGreaterThan(STATUSES_COMPLIANCE.length);
    rows.forEach((row, i) => {
      expect(row.status).toBe(STATUSES_COMPLIANCE[i % STATUSES_COMPLIANCE.length]);
      expect(row.owner).toBe(user);
      expect(row.is_demo).toBe(true);
    });
    // subcontrol ids follow struct order, as when each was inserted in turn
    const ids = await q<{ id: number }>(
      `SELECT s.id FROM subcontrols_eu s JOIN controls_eu c ON c.id = s.control_id
        WHERE c.projects_frameworks_id = :pf ORDER BY c.control_meta_id, s.subcontrol_meta_id`,
      { pf: pf[1] },
    );
    const sorted = [...ids.map((r) => r.id)].sort((a, b) => a - b);
    expect(ids.map((r) => r.id)).toEqual(sorted);
  });

  it("writes nothing when the transaction rolls back", async () => {
    const { org, project } = await setupProject([1, 2]);

    await expect(
      sequelize.transaction(async (t) => {
        await createEUFrameworkQuery(project, false, org, t, false);
        await createISOFrameworkQuery(project, false, org, t, false);
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");

    for (const table of ["controls_eu", "subcontrols_eu", "answers_eu", "subclauses_iso"]) {
      expect(
        await count(`SELECT COUNT(*)::int AS n FROM ${table} WHERE organization_id = :org`, {
          org,
        }),
      ).toBe(0);
    }
  });

  it("runs a fixed number of statements per framework", async () => {
    const { org, project } = await setupProject([1, 2, 3, 4]);
    const counts: Record<string, number> = {};
    const builds: Array<[string, (t: any) => Promise<unknown>]> = [
      ["eu", (t) => createEUFrameworkQuery(project, false, org, t, false)],
      ["iso42001", (t) => createISOFrameworkQuery(project, false, org, t, false)],
      ["iso27001", (t) => createISO27001FrameworkQuery(project, false, org, t, false)],
      ["nist", (t) => createNISTAI_RMFFrameworkQuery(project, false, org, t, false)],
    ];
    for (const [name, build] of builds) {
      const { counter, restore } = countQueries();
      try {
        await sequelize.transaction((t) => build(t));
      } finally {
        restore();
      }
      counts[name] = counter.count;
    }
    // One per row before: EU 396, ISO 42001 87, ISO 27001 133, NIST 78.
    expect(counts).toEqual({ eu: 23, iso42001: 16, iso27001: 16, nist: 5 });
  });
});

describe("EU AI Act teardown", () => {
  it("removes the use case's controls, subcontrols and risk links, and no other organization's", async () => {
    const a = await setupProject([1]);
    const b = await setupProject([1]);
    await sequelize.transaction(async (t) => {
      await createEUFrameworkQuery(a.project, false, a.org, t, false);
      await createEUFrameworkQuery(b.project, false, b.org, t, false);
    });
    const riskA = await createTestRisk(a.org, {});
    const riskB = await createTestRisk(b.org, {});
    await sequelize.query(
      `INSERT INTO controls_eu__risks (organization_id, control_id, projects_risks_id)
       SELECT organization_id, id, CASE WHEN organization_id = :orgA THEN :riskA ELSE :riskB END
         FROM controls_eu WHERE id % 3 = 0`,
      { replacements: { orgA: a.org, riskA, riskB } },
    );
    // An org B risk link filed under one of org A's control ids: only the
    // organization filter keeps the teardown from deleting it. (A subcontrol
    // decoy would not test anything: subcontrols_eu cascades from controls_eu.)
    const [[{ id: controlA }]] = (await sequelize.query(
      `SELECT id FROM controls_eu WHERE organization_id = :org AND id % 3 = 0 ORDER BY id LIMIT 1`,
      { replacements: { org: a.org } },
    )) as any;
    await sequelize.query(
      `INSERT INTO controls_eu__risks (organization_id, control_id, projects_risks_id)
         VALUES (:orgB, :controlA, :riskB) ON CONFLICT DO NOTHING`,
      { replacements: { orgB: b.org, controlA, riskB } },
    );
    const before = {
      risksB: await count(
        `SELECT COUNT(*)::int AS n FROM controls_eu__risks WHERE organization_id = :org`,
        { org: b.org },
      ),
    };

    const { counter, restore } = countQueries();
    try {
      await sequelize.transaction((t) => deleteProjectFrameworkEUQuery(a.project, a.org, t));
    } finally {
      restore();
    }

    for (const table of ["controls_eu", "subcontrols_eu", "controls_eu__risks", "answers_eu"]) {
      expect({
        table,
        left: await count(`SELECT COUNT(*)::int AS n FROM ${table} WHERE organization_id = :org`, {
          org: a.org,
        }),
      }).toEqual({ table, left: 0 });
    }
    expect(
      await count(
        `SELECT COUNT(*)::int AS n FROM controls_eu__risks WHERE organization_id = :org`,
        {
          org: b.org,
        },
      ),
    ).toBe(before.risksB);
    // Two deletes for all controls instead of two per control (184 before).
    expect(counter.count).toBe(16);
  });
});
