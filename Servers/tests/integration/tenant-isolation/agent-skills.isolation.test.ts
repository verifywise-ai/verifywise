/**
 * Agent skills across organizations: row-level security on the tables, then
 * every /api/v1/agent-skills route called by another organization.
 *
 * PostgreSQL does not apply RLS to the table owner, which the isolation pack
 * runs as, so the row-level tests SET LOCAL ROLE to the non-owner runtime role, like
 * mcp-call-logs-rls-policies.test.ts.
 */

const mockEmail = jest.fn().mockResolvedValue(undefined);
jest.mock("../../../services/notificationService", () => ({
  notificationService: { sendEmailWithTemplate: (...args: unknown[]) => mockEmail(...args) },
}));

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../../database/db";
import { cleanupDatabase, createTestUser, seedTwoOrgsAndUsers, type TwoOrgsSeed } from "../helpers";
import { createTestApp, testRequest } from "../setup";
import { makeRequest, seedTwoTenantContexts, type TenantContext } from "./tenantIsolation.harness";
import {
  notifyReviewApproved,
  notifyReviewRejected,
} from "../../../services/inAppNotification.service";

jest.setTimeout(60_000);

const APP_ROLE = "verifywise_app";
const TABLES = [
  "agent_skills",
  "agent_skill_versions",
  "agent_skill_links",
  "agent_skill_change_history",
];

/** Run `fn` as the runtime role scoped to `orgId`, then roll back. */
async function asAppRole<T>(orgId: number, fn: (t: Transaction) => Promise<T>): Promise<T> {
  const t = await sequelize.transaction();
  try {
    await sequelize.query(`SET LOCAL ROLE ${APP_ROLE}`, { transaction: t });
    await sequelize.query(`SET LOCAL app.current_org = '${orgId}'`, { transaction: t });
    return await fn(t);
  } finally {
    await t.rollback();
  }
}

async function insertReturningId(
  sql: string,
  replacements: Record<string, unknown>,
): Promise<number> {
  const [row] = await sequelize.query<{ id: number }>(`${sql} RETURNING id`, {
    replacements,
    type: QueryTypes.SELECT,
  });
  return row.id;
}

interface SeededSkill {
  skillId: number;
  agentId: number;
}

/** A skill with one version, one linked agent and one history entry. */
async function seedSkill(orgId: number): Promise<SeededSkill> {
  const skillId = await insertReturningId(
    `INSERT INTO agent_skills (organization_id, name) VALUES (:orgId, 'Invoices')`,
    { orgId },
  );
  await sequelize.query(
    `INSERT INTO agent_skill_versions
       (organization_id, skill_id, version, status, description, content)
     VALUES (:orgId, :skillId, 1, 'draft', 'Reads invoices.', '# Invoices')`,
    { replacements: { orgId, skillId } },
  );
  const agentId = await insertReturningId(
    `INSERT INTO agent_primitives (organization_id, primitive_type, external_id, display_name)
     VALUES (:orgId, 'agent', :externalId, 'Invoice agent')`,
    { orgId, externalId: `agent-${orgId}` },
  );
  await sequelize.query(
    `INSERT INTO agent_skill_links (organization_id, skill_id, agent_primitive_id)
     VALUES (:orgId, :skillId, :agentId)`,
    { replacements: { orgId, skillId, agentId } },
  );
  await sequelize.query(
    `INSERT INTO agent_skill_change_history (organization_id, agent_skill_id, action)
     VALUES (:orgId, :skillId, 'created')`,
    { replacements: { orgId, skillId } },
  );
  return { skillId, agentId };
}

describe("Agent skills tenant isolation", () => {
  let seed: TwoOrgsSeed;
  let skillB: SeededSkill;

  beforeAll(async () => {
    await cleanupDatabase();
    seed = await seedTwoOrgsAndUsers();
    await seedSkill(seed.orgA);
    skillB = await seedSkill(seed.orgB);
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  it.each(TABLES)("shows only the current organization's rows of %s", async (table) => {
    const rows = await asAppRole(seed.orgA, (transaction) =>
      sequelize.query<{ organization_id: number }>(`SELECT organization_id FROM ${table}`, {
        type: QueryTypes.SELECT,
        transaction,
      }),
    );
    expect(rows).toEqual([{ organization_id: seed.orgA }]);
  });

  it.each([
    ["agent_skills", `INSERT INTO agent_skills (organization_id, name) VALUES (:orgB, 'Planted')`],
    [
      "agent_skill_versions",
      `INSERT INTO agent_skill_versions
         (organization_id, skill_id, version, status, description, content)
       VALUES (:orgB, :skillId, 2, 'approved', 'Planted.', 'Planted')`,
    ],
    [
      "agent_skill_links",
      `INSERT INTO agent_skill_links (organization_id, skill_id, agent_primitive_id)
       VALUES (:orgB, :skillId, :agentId)`,
    ],
    [
      "agent_skill_change_history",
      `INSERT INTO agent_skill_change_history (organization_id, agent_skill_id, action)
       VALUES (:orgB, :skillId, 'updated')`,
    ],
  ])("refuses a write into another organization's %s", async (_table, sql) => {
    await expect(
      asAppRole(seed.orgA, (transaction) =>
        sequelize.query(sql, { replacements: { orgB: seed.orgB, ...skillB }, transaction }),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("cannot update or delete another organization's skill", async () => {
    const touched = await asAppRole(seed.orgA, async (transaction) => {
      const options = {
        replacements: { id: skillB.skillId },
        type: QueryTypes.SELECT,
        transaction,
      } as const;
      return [
        ...(await sequelize.query(
          `UPDATE agent_skills SET name = 'Taken' WHERE id = :id RETURNING id`,
          options,
        )),
        ...(await sequelize.query(`DELETE FROM agent_skills WHERE id = :id RETURNING id`, options)),
      ];
    });
    expect(touched).toEqual([]);
  });
});

describe("Agent skills routes across organizations", () => {
  const BASE = "/api/v1/agent-skills";
  const body = { description: "Reads invoices.", content: "# Invoices" };
  let owner: TenantContext;
  let attacker: TenantContext;

  beforeAll(async () => {
    await cleanupDatabase();
    ({ owner, attacker } = await seedTwoTenantContexts());
  });

  afterAll(async () => {
    await cleanupDatabase();
    await sequelize.query(`DELETE FROM agent_primitives`);
  });

  /** An approved skill with a second version in the state each route needs. */
  async function seedApproved(ctx: TenantContext, name: string) {
    const created = await ctx.request.post(BASE).send({ name, ...body });
    expect(created.status).toBe(201);
    const id = created.body.data.id as number;
    const first = `${BASE}/${id}/versions/${created.body.data.versions[0].id}`;
    expect((await ctx.request.post(`${first}/submit`).send({ revision: 1 })).status).toBe(200);
    expect((await ctx.request.post(`${first}/approve`).send({ revision: 2 })).status).toBe(200);
    const second = await ctx.request.post(`${BASE}/${id}/versions`);
    expect(second.status).toBe(201);
    return { id, version: `${BASE}/${id}/versions/${second.body.data.versions[0].id}` };
  }

  const addAgent = (orgId: number, name: string) =>
    insertReturningId(
      `INSERT INTO agent_primitives (organization_id, primitive_type, external_id, display_name)
       VALUES (:orgId, 'agent', :name, :name)`,
      { orgId, name },
    );

  async function snapshot() {
    const rows: unknown[] = [];
    for (const table of TABLES) {
      rows.push(
        await sequelize.query(
          `SELECT * FROM ${table} WHERE organization_id = :orgId ORDER BY 1, 2, 3`,
          { replacements: { orgId: owner.orgId }, type: QueryTypes.SELECT },
        ),
      );
    }
    return rows;
  }

  it("answers 404 on every route and changes nothing, while the same requests work for the owner", async () => {
    const { id, version } = await seedApproved(owner, "Invoices");
    const agentId = await addAgent(owner.orgId, "Owner agent");
    // In the order in which each request also succeeds for the owner.
    const requests: Array<
      ["GET" | "POST" | "PUT" | "PATCH" | "DELETE", string, Record<string, unknown>?]
    > = [
      ["GET", `${BASE}/${id}`],
      ["GET", `${BASE}/${id}/history`],
      ["PATCH", `${BASE}/${id}`, { name: "Renamed" }],
      ["PATCH", version, { revision: 1, content: "Changed" }],
      ["POST", `${version}/submit`, { revision: 2 }],
      ["POST", `${version}/withdraw`, { revision: 3 }],
      ["POST", `${version}/submit`, { revision: 4 }],
      ["POST", `${version}/send-back`, { revision: 5, note: "Again." }],
      ["POST", `${version}/submit`, { revision: 6 }],
      ["POST", `${version}/approve`, { revision: 7 }],
      ["PUT", `${BASE}/${id}/agents`, { agent_ids: [] }],
      ["POST", `${BASE}/${id}/retire`],
      ["POST", `${BASE}/${id}/restore`],
      ["POST", `${BASE}/${id}/versions`],
    ];

    const before = await snapshot();
    // With the revision the draft has, so that only the organization can be the reason for the 404.
    const discard = ["DELETE", `${version}?revision=1`] as const;
    for (const [method, url, payload] of [...requests, discard]) {
      const res = await makeRequest(attacker.request, method, url, payload);
      expect([method, url, res.status, res.body.data]).toEqual([
        method,
        url,
        404,
        "Skill not found",
      ]);
    }
    const linked = await attacker.request
      .put(`${BASE}/${id}/agents`)
      .send({ agent_ids: [agentId] });
    expect(linked.status).toBe(404);
    expect(await snapshot()).toEqual(before);

    for (const [method, url, payload] of requests) {
      const res = await makeRequest(owner.request, method, url, payload);
      expect([method, url, res.status < 300]).toEqual([method, url, true]);
    }
    const open = (await owner.request.get(`${BASE}/${id}`)).body.data.versions[0];
    const discarded = await owner.request.delete(
      `${BASE}/${id}/versions/${open.id}?revision=${open.revision}`,
    );
    expect(discarded.status).toBe(200);
  });

  it("lists only the caller's skills, whatever the filters name", async () => {
    const { id } = await seedApproved(owner, "Listed");
    const agentId = await addAgent(owner.orgId, "Listed agent");
    expect(
      (await owner.request.put(`${BASE}/${id}/agents`).send({ agent_ids: [agentId] })).status,
    ).toBe(200);
    for (const query of ["", "?search=Listed", `?owner=${owner.userId}`, `?agent=${agentId}`]) {
      const own = await owner.request.get(`${BASE}${query}`);
      expect(own.body.data.map((skill: { id: number }) => skill.id)).toContain(id);
      const foreign = await attacker.request.get(`${BASE}${query}`);
      expect([foreign.status, foreign.body.data]).toEqual([200, []]);
    }
  });

  it("stamps the caller's organization and refuses foreign owner and agent ids", async () => {
    const created = await owner.request
      .post(BASE)
      .send({ name: "Stamped", ...body, organization_id: attacker.orgId });
    expect(created.status).toBe(201);
    const [row] = await sequelize.query(
      `SELECT s.organization_id AS skill, v.organization_id AS version
         FROM agent_skills s JOIN agent_skill_versions v ON v.skill_id = s.id WHERE s.id = :id`,
      { replacements: { id: created.body.data.id }, type: QueryTypes.SELECT },
    );
    expect(row).toEqual({ skill: owner.orgId, version: owner.orgId });

    const { id } = await seedApproved(owner, "Foreign ids");
    const foreignAgent = await addAgent(attacker.orgId, "Foreign agent");
    const before = await snapshot();
    const ownerRes = await owner.request.patch(`${BASE}/${id}`).send({ owner_id: attacker.userId });
    const agentRes = await owner.request
      .put(`${BASE}/${id}/agents`)
      .send({ agent_ids: [foreignAgent] });
    expect([ownerRes.status, agentRes.status]).toEqual([400, 400]);
    expect(await snapshot()).toEqual(before);
  });

  it("lets two organizations approve the same name", async () => {
    await seedApproved(owner, "Shared name");
    await seedApproved(attacker, "Shared name");
  });

  describe("decision notice, stored by the real notifier", () => {
    const notifiers = [jest.mocked(notifyReviewApproved), jest.mocked(notifyReviewRejected)];

    beforeAll(() => {
      // ../setup stubs this service; put the real functions back for these tests.
      const actual = jest.requireActual("../../../services/inAppNotification.service");
      notifiers[0].mockImplementation(actual.notifyReviewApproved);
      notifiers[1].mockImplementation(actual.notifyReviewRejected);
    });
    afterAll(() => notifiers.forEach((notifier) => notifier.mockResolvedValue(undefined)));

    it.each([
      ["approve", { revision: 2 }, "review_approved"],
      ["send-back", { revision: 2, note: "Name the source." }, "review_rejected"],
    ])("stores one row after %s, for the submitter only", async (decision, payload, type) => {
      await sequelize.query(`DELETE FROM notifications`);
      mockEmail.mockClear();
      const email = `skill-submitter-${decision}-${Date.now()}@test.com`;
      const submitterId = await createTestUser(owner.orgId, 3, email, "Password123!");
      // Also a member of the other organization, where the notice must not appear.
      await sequelize.query(
        `INSERT INTO organization_members (organization_id, user_id, role_id)
         VALUES (:orgId, :submitterId, 3)`,
        { replacements: { orgId: attacker.orgId, submitterId } },
      );
      const submitter = testRequest(
        await createTestApp({
          bypassAuth: true,
          mockUser: { userId: submitterId, organizationId: owner.orgId, role: "Editor" },
        }),
      );
      const created = await submitter.post(BASE).send({ name: `Notice ${decision}`, ...body });
      expect(created.status).toBe(201);
      const { id, versions } = created.body.data;
      const version = `${BASE}/${id}/versions/${versions[0].id}`;
      expect((await submitter.post(`${version}/submit`).send({ revision: 1 })).status).toBe(200);

      const decided = await owner.request.post(`${version}/${decision}`).send(payload);
      expect(decided.status).toBe(200);

      // Every row there is: none for the decider or anyone in the other organization.
      const stored = await sequelize.query(
        `SELECT organization_id, user_id, type, entity_type, entity_id, action_url
           FROM notifications`,
        { type: QueryTypes.SELECT },
      );
      expect(stored).toEqual([
        {
          organization_id: owner.orgId,
          user_id: submitterId,
          type,
          entity_type: "agent_skill",
          entity_id: id,
          action_url: `/agent-discovery/skills/${id}`,
        },
      ]);
      expect(mockEmail.mock.calls.map(([to]) => to)).toEqual([email]);
    });
  });
});
