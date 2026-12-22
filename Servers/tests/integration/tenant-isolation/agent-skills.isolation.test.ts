/**
 * Row-level security on the agent skill tables.
 *
 * PostgreSQL does not apply RLS to the table owner, which the isolation pack
 * runs as, so these tests SET LOCAL ROLE to the non-owner runtime role, like
 * mcp-call-logs-rls-policies.test.ts.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../../database/db";
import { cleanupDatabase, seedTwoOrgsAndUsers, type TwoOrgsSeed } from "../helpers";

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
