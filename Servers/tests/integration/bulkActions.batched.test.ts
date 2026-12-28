jest.setTimeout(180000);

/**
 * Bulk actions with batched writes (step 5): archiving many risks and saving a
 * task with many entity links run a fixed number of statements, write the same
 * rows the one-at-a-time paths wrote, and never read or touch another
 * organization's rows. Setting the owner or the categories of many risks, and
 * tracking many AI Trust Index apps, do the same.
 */

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import {
  createTestIncident,
  createTestProject,
  createTestProjectFramework,
  createTestRisk,
  createTestTask,
  createTestVendor,
} from "../factories";
import { seedPolicy } from "../factories/home-queue.factory";
import { archiveRisksInBulkQuery, setRisksFieldInBulkQuery } from "../../utils/risk.utils";
import { createTestApp, testRequest } from "./setup";
import {
  ArchivedIncidentLinkError,
  persistTaskEntityLinks,
} from "../../utils/taskEntityLink.utils";
import { createISOFrameworkQuery } from "../../utils/iso42001.utils";
import { trackAppsBulkQuery } from "../../utils/aiTrustIndex.utils";

/**
 * Counts the statements of one transaction, START TRANSACTION to COMMIT. Work
 * that runs after the commit (audit ledger, feature settings) is not counted.
 */
function countQueries() {
  const origQuery = sequelize.query.bind(sequelize);
  const counter = { count: 0 };
  let committed = false;
  (sequelize as any).query = (...args: any[]) => {
    if (!committed) counter.count++;
    if (/^\s*(COMMIT|ROLLBACK)/i.test(String(args[0]))) committed = true;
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
const email = (tag: string) => `${tag}-${Date.now()}-${++seq}@bulk.test`;

afterEach(async () => {
  await cleanupDatabase();
});

describe("bulk risk archive", () => {
  async function setup(riskCount: number) {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const userA = await createTestUser(orgA, 1, email("a"), "Password123!");
    const risksA: number[] = [];
    for (let i = 0; i < riskCount; i++) risksA.push(await createTestRisk(orgA, {}));
    const riskB = await createTestRisk(orgB, {});
    const policyA = await seedPolicy(orgA, { title: "Policy A", nextReviewDate: null });
    const policyB = await seedPolicy(orgB, { title: "Policy B", nextReviewDate: null });
    // Every org A risk linked to org A's policy; org B links filed under org A
    // risk ids, which only the organization filter keeps.
    for (const risk of risksA) {
      await sequelize.query(
        `INSERT INTO policy_linked_objects (organization_id, policy_id, object_type, object_id)
         VALUES (:orgA, :policyA, 'risk', :risk), (:orgB, :policyB, 'risk', :risk)`,
        { replacements: { orgA, orgB, policyA, policyB, risk } },
      );
    }
    return { orgA, orgB, userA, risksA, riskB };
  }

  async function archive(ids: number[], org: number, user: number | undefined) {
    const { counter, restore } = countQueries();
    try {
      const rows = await sequelize.transaction((t) => archiveRisksInBulkQuery(ids, org, user, t));
      return { rows, statements: counter.count };
    } finally {
      restore();
    }
  }

  it("archives, records history and unlinks policies for the organization's risks only", async () => {
    const { orgA, orgB, userA, risksA, riskB } = await setup(4);
    const asked = [risksA[2], riskB, risksA[0], risksA[2], risksA[1], 999999];

    const { rows } = await archive(asked, orgA, userA);

    // input order, repeats and other organizations' or missing ids skipped
    expect(rows.map((row) => Number(row.id))).toEqual([risksA[2], risksA[0], risksA[1]]);
    const archived = await q<{ id: number; is_deleted: boolean; deleted_at: Date | null }>(
      `SELECT id, is_deleted, deleted_at FROM risks WHERE id IN (:ids) ORDER BY id`,
      { ids: [...risksA, riskB] },
    );
    const state = Object.fromEntries(archived.map((r) => [r.id, r.is_deleted]));
    expect(state).toEqual({
      [risksA[0]]: true,
      [risksA[1]]: true,
      [risksA[2]]: true,
      [risksA[3]]: false,
      [riskB]: false,
    });
    expect(archived.every((r) => r.is_deleted === (r.deleted_at !== null))).toBe(true);

    const history = await q<{ project_risk_id: number; organization_id: number }>(
      `SELECT project_risk_id, organization_id, action, field_name, old_value, new_value, changed_by_user_id
         FROM project_risk_change_history WHERE action = 'deleted' ORDER BY project_risk_id`,
    );
    expect(history).toEqual(
      [risksA[0], risksA[1], risksA[2]].map((id) => ({
        project_risk_id: id,
        organization_id: orgA,
        action: "deleted",
        field_name: expect.any(String),
        old_value: "Active",
        new_value: "Deleted",
        changed_by_user_id: userA,
      })),
    );

    const links = await q<{ organization_id: number; object_id: number }>(
      `SELECT organization_id, object_id FROM policy_linked_objects WHERE object_type = 'risk'
        ORDER BY organization_id, object_id`,
    );
    expect(links).toEqual([
      { organization_id: orgA, object_id: risksA[3] },
      ...risksA.map((id) => ({ organization_id: orgB, object_id: id })),
    ]);
  });

  it("records the system without a user and nothing for an already archived risk", async () => {
    const { orgA, risksA } = await setup(2);
    await archive([risksA[0]], orgA, undefined);

    const { rows } = await archive([risksA[0], risksA[1]], orgA, undefined);

    expect(rows.map((row) => Number(row.id))).toEqual([risksA[1]]);
    const history = await q(
      `SELECT project_risk_id, action, changed_by_user_id, changed_by_system
         FROM project_risk_change_history ORDER BY project_risk_id`,
    );
    expect(history).toEqual(
      risksA.map((id) => ({
        project_risk_id: id,
        action: "deleted",
        changed_by_user_id: null,
        changed_by_system: true,
      })),
    );
  });

  it("runs the same number of statements for 3 risks as for 30", async () => {
    const small = await setup(3);
    const few = await archive(small.risksA, small.orgA, small.userA);
    await cleanupDatabase();
    const large = await setup(30);
    const many = await archive(large.risksA, large.orgA, large.userA);

    expect(few.rows).toHaveLength(3);
    expect(many.rows).toHaveLength(30);
    expect(many.statements).toBe(few.statements);
    // begin, update, history, unlink, 12 for the history snapshots (once per
    // batch, as before), automation lookup, commit. Before: 4 more per risk.
    // Then 3 for one webhook capture: savepoint, endpoint lookup, release.
    expect(many.statements).toBe(21);
  });
});

describe("task entity links on task save", () => {
  async function setup() {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const admin = await createTestUser(orgA, 1, email("admin"), "Password123!");
    const editor = await createTestUser(orgA, 3, email("editor"), "Password123!");
    const userB = await createTestUser(orgB, 1, email("b"), "Password123!");
    const projectA = await createTestProject(orgA, admin);
    const projectB = await createTestProject(orgB, userB);
    const pfA = await createTestProjectFramework(orgA, projectA, 2);
    const pfB = await createTestProjectFramework(orgB, projectB, 2);
    await sequelize.transaction(async (t) => {
      await createISOFrameworkQuery(projectA, false, orgA, t, false);
      await createISOFrameworkQuery(projectB, false, orgB, t, false);
    });
    const subclauses = async (pf: number) =>
      (
        await q<{ id: number }>(
          `SELECT id FROM subclauses_iso WHERE projects_frameworks_id = :pf ORDER BY id LIMIT 3`,
          { pf },
        )
      ).map((r) => r.id);
    const task = await createTestTask(orgA, { creator_id: admin });
    return {
      orgA,
      orgB,
      admin,
      editor,
      userB,
      task,
      vendorsA: [await createTestVendor(orgA), await createTestVendor(orgA)],
      vendorB: await createTestVendor(orgB),
      incidentA: await createTestIncident(orgA, admin),
      incidentB: await createTestIncident(orgB, userB),
      subclausesA: await subclauses(pfA),
      subclausesB: await subclauses(pfB),
    };
  }

  const linksOf = (task: number) =>
    q<{ organization_id: number; entity_type: string; entity_id: number; entity_name: string }>(
      `SELECT organization_id, entity_type, entity_id, entity_name FROM task_entity_links
        WHERE task_id = :task ORDER BY entity_type, entity_id`,
      { task },
    );

  it("links the organization's entities the user may link, and nothing of another organization", async () => {
    const s = await setup();
    await sequelize.query(
      `INSERT INTO task_entity_links (organization_id, task_id, entity_type, entity_id, entity_name)
       VALUES (:org, :task, 'vendor', :vendor, 'Kept')`,
      { replacements: { org: s.orgA, task: s.task, vendor: s.vendorsA[1] } },
    );

    const persisted = await sequelize.transaction((t) =>
      persistTaskEntityLinks(
        s.task,
        [
          { entity_id: s.vendorsA[0], entity_type: "vendor", entity_name: "Vendor one" },
          { entity_id: s.vendorsA[0], entity_type: "vendor", entity_name: "Duplicate" },
          { entity_id: s.vendorsA[1], entity_type: "vendor", entity_name: "Renamed" },
          { entity_id: s.vendorB, entity_type: "vendor" },
          { entity_id: s.incidentA, entity_type: "incident" },
          { entity_id: s.incidentB, entity_type: "incident" },
          ...s.subclausesA.map((id) => ({ entity_id: id, entity_type: "iso42001_subclause" })),
          ...s.subclausesB.map((id) => ({ entity_id: id, entity_type: "iso42001_subclause" })),
          { entity_id: 1, entity_type: "not_a_type" },
        ],
        { userId: s.admin, role: "Admin" },
        s.orgA,
        t,
      ),
    );

    expect(persisted).toBe(2 + s.subclausesA.length);
    expect(await linksOf(s.task)).toEqual([
      {
        organization_id: s.orgA,
        entity_type: "incident",
        entity_id: s.incidentA,
        entity_name: null,
      },
      ...s.subclausesA.map((id) => ({
        organization_id: s.orgA,
        entity_type: "iso42001_subclause",
        entity_id: id,
        entity_name: null,
      })),
      ...[
        { id: s.vendorsA[0], name: "Vendor one" },
        { id: s.vendorsA[1], name: "Kept" },
      ]
        .sort((a, b) => a.id - b.id)
        .map(({ id, name }) => ({
          organization_id: s.orgA,
          entity_type: "vendor",
          entity_id: id,
          entity_name: name,
        })),
    ]);
  });

  it("skips requirements of a use case the user cannot see", async () => {
    const s = await setup();

    const persisted = await sequelize.transaction((t) =>
      persistTaskEntityLinks(
        s.task,
        [
          { entity_id: s.vendorsA[0], entity_type: "vendor" },
          ...s.subclausesA.map((id) => ({ entity_id: id, entity_type: "iso42001_subclause" })),
        ],
        { userId: s.editor, role: "Editor" },
        s.orgA,
        t,
      ),
    );

    expect(persisted).toBe(1);
    expect((await linksOf(s.task)).map((l) => l.entity_type)).toEqual(["vendor"]);
  });

  it("fails the save for a new link to an archived incident, and keeps an existing one", async () => {
    const s = await setup();
    await sequelize.query(`UPDATE ai_incident_managements SET archived = TRUE WHERE id = :id`, {
      replacements: { id: s.incidentA },
    });
    const save = () =>
      sequelize.transaction((t) =>
        persistTaskEntityLinks(
          s.task,
          [
            { entity_id: s.vendorsA[0], entity_type: "vendor" },
            { entity_id: s.incidentA, entity_type: "incident" },
          ],
          { userId: s.admin, role: "Admin" },
          s.orgA,
          t,
        ),
      );

    await expect(save()).rejects.toBeInstanceOf(ArchivedIncidentLinkError);
    expect(await linksOf(s.task)).toEqual([]);

    await sequelize.query(
      `INSERT INTO task_entity_links (organization_id, task_id, entity_type, entity_id)
       VALUES (:org, :task, 'incident', :incident)`,
      { replacements: { org: s.orgA, task: s.task, incident: s.incidentA } },
    );
    await expect(save()).resolves.toBe(1);
  });

  it("runs one statement per entity type, not four per link", async () => {
    const s = await setup();
    const links = [
      ...s.vendorsA.map((id) => ({ entity_id: id, entity_type: "vendor" })),
      { entity_id: s.incidentA, entity_type: "incident" },
      ...s.subclausesA.map((id) => ({ entity_id: id, entity_type: "iso42001_subclause" })),
    ];

    const { counter, restore } = countQueries();
    try {
      await sequelize.transaction((t) =>
        persistTaskEntityLinks(s.task, links, { userId: s.admin, role: "Admin" }, s.orgA, t),
      );
    } finally {
      restore();
    }

    // begin, already linked, vendor, incident, subclause, insert, commit.
    // Before: 4 per link (24 for these 6) plus begin and commit.
    expect(counter.count).toBe(7);
  });
});

describe("AI Trust Index bulk tracking", () => {
  const PREFIX = "zz-bulk-track-";
  const slug = (name: string) => `${PREFIX}${name}`;

  async function clearApps() {
    await sequelize.query(`DELETE FROM ai_trust_index_tracked_apps WHERE app_slug LIKE :p`, {
      replacements: { p: `${PREFIX}%` },
    });
    await sequelize.query(`DELETE FROM ai_trust_index_apps WHERE slug LIKE :p`, {
      replacements: { p: `${PREFIX}%` },
    });
  }

  beforeEach(async () => {
    await clearApps();
    for (const [name, active] of [
      ["a", true],
      ["b", true],
      ["c", true],
      ["gone", false],
    ] as const) {
      await sequelize.query(
        `INSERT INTO ai_trust_index_apps (slug, name, data, material_hash, full_hash, is_active)
         VALUES (:slug, :name, '{}'::jsonb, repeat('0', 64), repeat('0', 64), :active)`,
        { replacements: { slug: slug(name), name, active } },
      );
    }
  });
  afterAll(clearApps);

  it("tracks the active apps not yet tracked, in request order, for this organization only", async () => {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const userA = await createTestUser(orgA, 1, email("ati-a"), "Password123!");
    const userB = await createTestUser(orgB, 1, email("ati-b"), "Password123!");
    // already tracked by org A (b) and by org B (c): org B's row must not stop org A
    await trackAppsBulkQuery(orgA, [slug("b")], userA);
    await trackAppsBulkQuery(orgB, [slug("c")], userB);

    const { counter, restore } = countQueries();
    let result: { tracked: string[]; skipped: string[] };
    try {
      result = await trackAppsBulkQuery(
        orgA,
        [slug("c"), ` ${slug("A")} `, slug("b"), slug("gone"), slug("missing"), slug("a")],
        userA,
      );
    } finally {
      restore();
    }

    expect(result!).toEqual({
      tracked: [slug("c"), slug("a")],
      skipped: [slug("b"), slug("gone"), slug("missing")],
    });
    const rows = await q<{ organization_id: number; app_slug: string; tracked_by: number }>(
      `SELECT organization_id, app_slug, tracked_by FROM ai_trust_index_tracked_apps
        WHERE app_slug LIKE :p ORDER BY organization_id, app_slug`,
      { p: `${PREFIX}%` },
    );
    expect(rows).toEqual([
      { organization_id: orgA, app_slug: slug("a"), tracked_by: userA },
      { organization_id: orgA, app_slug: slug("b"), tracked_by: userA },
      { organization_id: orgA, app_slug: slug("c"), tracked_by: userA },
      { organization_id: orgB, app_slug: slug("c"), tracked_by: userB },
    ]);
    // begin, active slugs, insert, commit (before: two per slug)
    expect(counter.count).toBe(4);
  });

  it("writes nothing when no slug is active", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, email("ati"), "Password123!");

    await expect(trackAppsBulkQuery(org, [slug("gone"), slug("nope")], user)).resolves.toEqual({
      tracked: [],
      skipped: [slug("gone"), slug("nope")],
    });
    const rows = await q(`SELECT 1 FROM ai_trust_index_tracked_apps WHERE organization_id = :org`, {
      org,
    });
    expect(rows).toHaveLength(0);
  });
});

describe("bulk risk owner and category edit", () => {
  async function setup(riskCount: number) {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const admin = await createTestUser(orgA, 1, email("ra"), "Password123!");
    const ownerOld = await createTestUser(orgA, 3, email("old"), "Password123!");
    const ownerNew = await createTestUser(orgA, 3, email("new"), "Password123!");
    const owners = [ownerOld, null, ownerNew, admin];
    const risks: number[] = [];
    for (let i = 0; i < riskCount; i++) {
      const id = await createTestRisk(orgA, {
        risk_category: i % 2 === 0 ? ["Strategic risk"] : ["Financial risk", "Strategic risk"],
      });
      await sequelize.query(`UPDATE risks SET risk_owner = :owner WHERE id = :id`, {
        replacements: { owner: owners[i % owners.length], id },
      });
      risks.push(id);
    }
    const archived = await createTestRisk(orgA, {});
    await sequelize.query(`UPDATE risks SET is_deleted = TRUE WHERE id = :id`, {
      replacements: { id: archived },
    });
    const riskB = await createTestRisk(orgB, {});
    const app = await createTestApp({
      bypassAuth: true,
      mockUser: { userId: admin, organizationId: orgA, role: "Admin" },
    });
    return { orgA, orgB, admin, ownerOld, ownerNew, risks, archived, riskB, api: testRequest(app) };
  }

  async function send(api: ReturnType<typeof testRequest>, body: Record<string, unknown>) {
    const { counter, restore } = countQueries();
    try {
      const res = await api.patch("/api/projectRisks/bulk").send(body);
      return { res, statements: counter.count };
    } finally {
      restore();
    }
  }

  const history = (org: number) =>
    q<{ project_risk_id: number; field_name: string; old_value: string; new_value: string }>(
      `SELECT project_risk_id, field_name, old_value, new_value, changed_by_user_id
         FROM project_risk_change_history WHERE organization_id = :org AND action = 'updated'
        ORDER BY project_risk_id, id`,
      { org },
    );

  it("sets the owner of the risks that change, with one history row each", async () => {
    const s = await setup(4);

    const { res } = await send(s.api, {
      ids: [...s.risks, s.archived],
      action: "set_owner",
      ownerId: s.ownerNew,
    });

    expect(res.status).toBe(200);
    // risk 2 already belongs to the new owner; the archived risk is left alone
    expect(res.body.data).toEqual({ updated: 5, changed: 3, action: "set_owner" });
    const owners = await q<{ id: number; risk_owner: number | null }>(
      `SELECT id, risk_owner FROM risks WHERE id IN (:ids) ORDER BY id`,
      { ids: [...s.risks, s.archived, s.riskB] },
    );
    expect(owners).toEqual([
      ...s.risks.map((id) => ({ id, risk_owner: s.ownerNew })),
      { id: s.archived, risk_owner: null },
      { id: s.riskB, risk_owner: null },
    ]);
    const rows = await history(s.orgA);
    expect(rows.map((r) => r.project_risk_id)).toEqual([s.risks[0], s.risks[1], s.risks[3]]);
    expect(new Set(rows.map((r) => r.field_name))).toEqual(new Set(["Risk owner"]));
    expect(new Set(rows.map((r) => r.new_value)).size).toBe(1);
    expect(rows[1].old_value).toBe("-");
    expect(rows[0].old_value).not.toBe(rows[2].old_value);
    expect(rows.every((r: any) => r.changed_by_user_id === s.admin)).toBe(true);
    expect(await history(s.orgB)).toEqual([]);
  });

  it("sets the categories of the risks that change", async () => {
    const s = await setup(4);

    const { res } = await send(s.api, {
      ids: s.risks,
      action: "set_category",
      categories: ["Strategic risk", "Financial risk"],
    });

    expect(res.status).toBe(200);
    // the odd risks already have both categories (in another order)
    expect(res.body.data).toEqual({ updated: 4, changed: 2, action: "set_category" });
    const rows = await history(s.orgA);
    expect(rows).toEqual(
      [s.risks[0], s.risks[2]].map((id) => ({
        project_risk_id: id,
        field_name: "Risk category",
        old_value: "Strategic risk",
        new_value: "Strategic risk, Financial risk",
        changed_by_user_id: s.admin,
      })),
    );
  });

  it("refuses another organization's risk and changes nothing", async () => {
    const s = await setup(2);

    const { res } = await send(s.api, {
      ids: [s.risks[0], s.riskB],
      action: "set_owner",
      ownerId: s.ownerNew,
    });

    expect(res.status).toBe(403);
    expect(await history(s.orgA)).toEqual([]);
  });

  it("never writes another organization's risk or an archived one, even when asked by id", async () => {
    const s = await setup(1);

    const rows = await sequelize.transaction((t) =>
      setRisksFieldInBulkQuery(
        [s.risks[0], s.riskB, s.archived],
        { risk_owner: s.ownerNew },
        s.orgA,
        t,
      ),
    );

    expect(rows.map((r) => Number(r.id))).toEqual([s.risks[0]]);
    const untouched = await q(`SELECT risk_owner FROM risks WHERE id IN (:ids)`, {
      ids: [s.riskB, s.archived],
    });
    expect(untouched).toEqual([{ risk_owner: null }, { risk_owner: null }]);
  });

  it("runs the same number of statements for 4 risks as for 40", async () => {
    const small = await setup(4);
    const few = await send(small.api, {
      ids: small.risks,
      action: "set_owner",
      ownerId: small.ownerNew,
    });
    await cleanupDatabase();
    const large = await setup(40);
    const many = await send(large.api, {
      ids: large.risks,
      action: "set_owner",
      ownerId: large.ownerNew,
    });

    expect(few.res.body.data.changed).toBe(3);
    expect(many.res.body.data.changed).toBe(30);
    expect(many.statements).toBe(few.statements);
  });
});
