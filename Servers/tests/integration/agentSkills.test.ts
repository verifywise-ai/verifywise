jest.setTimeout(60000);

/**
 * Agent skill tables: what the database itself guarantees, and what happens to
 * a skill's owner when the user leaves an organization or is deleted.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { deleteUserAccountQuery, removeUserFromOrganizationQuery } from "../../utils/user.utils";
import { deleteOrganization } from "../../services/superAdmin.service";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";

async function insertSkill(orgId: number, name: string, ownerId: number | null): Promise<number> {
  const [row] = await sequelize.query<{ id: number }>(
    `INSERT INTO agent_skills (organization_id, name, owner_id, created_by)
     VALUES (:orgId, :name, :ownerId, :ownerId) RETURNING id`,
    { replacements: { orgId, name, ownerId }, type: QueryTypes.SELECT },
  );
  return row.id;
}

async function insertVersion(
  orgId: number,
  skillId: number,
  version: number,
  status: string,
): Promise<number> {
  const [row] = await sequelize.query<{ id: number }>(
    `INSERT INTO agent_skill_versions
       (organization_id, skill_id, version, status, description, content)
     VALUES (:orgId, :skillId, :version, :status, 'Reads invoices.', '# Invoices')
     RETURNING id`,
    { replacements: { orgId, skillId, version, status }, type: QueryTypes.SELECT },
  );
  return row.id;
}

async function insertAgent(orgId: number): Promise<number> {
  const [row] = await sequelize.query<{ id: number }>(
    `INSERT INTO agent_primitives (organization_id, primitive_type, external_id, display_name)
     VALUES (:orgId, 'agent', 'invoice-agent', 'Invoice agent') RETURNING id`,
    { replacements: { orgId }, type: QueryTypes.SELECT },
  );
  return row.id;
}

const linkAgent = (orgId: number, skillId: number, agentId: number) =>
  sequelize.query(
    `INSERT INTO agent_skill_links (organization_id, skill_id, agent_primitive_id)
     VALUES (:orgId, :skillId, :agentId)`,
    { replacements: { orgId, skillId, agentId } },
  );

const insertHistory = (orgId: number, skillId: number, userId: number | null) =>
  sequelize.query(
    `INSERT INTO agent_skill_change_history
       (organization_id, agent_skill_id, action, changed_by_user_id)
     VALUES (:orgId, :skillId, 'created', :userId)`,
    { replacements: { orgId, skillId, userId } },
  );

async function publish(skillId: number, versionId: number): Promise<void> {
  await sequelize.query(
    `UPDATE agent_skills SET current_version_id = :versionId WHERE id = :skillId`,
    { replacements: { skillId, versionId } },
  );
}

async function ownerOf(skillId: number): Promise<number | null> {
  const [row] = await sequelize.query<{ owner_id: number | null }>(
    `SELECT owner_id FROM agent_skills WHERE id = :skillId`,
    { replacements: { skillId }, type: QueryTypes.SELECT },
  );
  return row.owner_id;
}

async function count(table: string): Promise<number> {
  const [row] = await sequelize.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM ${table}`,
    { type: QueryTypes.SELECT },
  );
  return row.count;
}

const inTransaction = <T>(work: (transaction: Transaction) => Promise<T>): Promise<T> =>
  sequelize.transaction(work);

/** The name of the constraint or index that refuses the write, or null if it is accepted. */
async function refusedBy(write: Promise<unknown>): Promise<string | null> {
  try {
    await write;
    return null;
  } catch (error) {
    return (error as { original?: { constraint?: string } }).original?.constraint ?? String(error);
  }
}

describe("agent skill tables", () => {
  let orgA: number;
  let orgB: number;
  let member: number;

  beforeEach(async () => {
    const suffix = Date.now();
    orgA = await createTestOrganization(`Skills A ${suffix}`);
    orgB = await createTestOrganization(`Skills B ${suffix}`);
    await createTestUser(orgA, 1, `skills-admin-a-${suffix}@test.com`, "Password123!");
    await createTestUser(orgB, 1, `skills-admin-b-${suffix}@test.com`, "Password123!");
    member = await createTestUser(orgA, 3, `skills-member-${suffix}@test.com`, "Password123!");
    await sequelize.query(
      `INSERT INTO organization_members (organization_id, user_id, role_id) VALUES (:orgB, :member, 3)`,
      { replacements: { orgB, member } },
    );
  });

  afterEach(async () => {
    await cleanupDatabase();
    // No foreign key to organizations, so the clean-up above leaves these.
    await sequelize.query(`DELETE FROM agent_primitives`);
  });

  afterAll(async () => {
    await sequelize.close();
  });

  describe("owners who leave", () => {
    it("clears the owner in the organization the user leaves, and only there", async () => {
      const skillA = await insertSkill(orgA, "Invoices", member);
      const skillB = await insertSkill(orgB, "Invoices", member);

      const result = await inTransaction((t) => removeUserFromOrganizationQuery(member, orgA, t));

      expect(result).toEqual({ removed: true, accountDeleted: false });
      expect(await ownerOf(skillA)).toBeNull();
      expect(await ownerOf(skillB)).toBe(member);
    });

    it("keeps every skill, version and history row when the account is deleted, without the name", async () => {
      const skillA = await insertSkill(orgA, "Invoices", member);
      const skillB = await insertSkill(orgB, "Invoices", member);
      const version = await insertVersion(orgA, skillA, 1, "approved");
      await publish(skillA, version);
      await sequelize.query(
        `UPDATE agent_skill_versions
            SET created_by = :member, submitted_by = :member, decided_by = :member,
                updated_by = :member
          WHERE id = :version`,
        { replacements: { member, version } },
      );
      await sequelize.query(
        `UPDATE agent_skills SET retired_at = now(), retired_by = :member WHERE id = :skillA`,
        { replacements: { member, skillA } },
      );
      await insertHistory(orgA, skillA, member);

      expect(await inTransaction((t) => deleteUserAccountQuery(member, t))).toBe(true);

      const select = (sql: string) => sequelize.query(sql, { type: QueryTypes.SELECT });
      expect(
        await select(
          `SELECT id, owner_id, created_by, retired_by, current_version_id
             FROM agent_skills ORDER BY id`,
        ),
      ).toEqual([
        {
          id: skillA,
          owner_id: null,
          created_by: null,
          retired_by: null,
          current_version_id: version,
        },
        {
          id: skillB,
          owner_id: null,
          created_by: null,
          retired_by: null,
          current_version_id: null,
        },
      ]);
      expect(
        await select(
          `SELECT id, status, created_by, submitted_by, decided_by, updated_by
             FROM agent_skill_versions`,
        ),
      ).toEqual([
        {
          id: version,
          status: "approved",
          created_by: null,
          submitted_by: null,
          decided_by: null,
          updated_by: null,
        },
      ]);
      expect(
        await select(`SELECT agent_skill_id, changed_by_user_id FROM agent_skill_change_history`),
      ).toEqual([{ agent_skill_id: skillA, changed_by_user_id: null }]);
    });
  });

  describe("references stay inside the organization", () => {
    it.each<[string, (skillId: number) => Promise<unknown>, string]>([
      [
        "version",
        (skillId) => insertVersion(orgA, skillId, 1, "draft"),
        "agent_skill_versions_skill_org_fkey",
      ],
      [
        "link",
        async (skillId) => linkAgent(orgA, skillId, await insertAgent(orgA)),
        "agent_skill_links_skill_org_fkey",
      ],
      [
        "history row",
        (skillId) => insertHistory(orgA, skillId, member),
        "agent_skill_change_history_skill_org_fkey",
      ],
    ])("refuses a %s on another organization's skill", async (_row, write, constraint) => {
      const foreign = await insertSkill(orgB, "Invoices", member);
      expect(await refusedBy(write(foreign))).toBe(constraint);
    });

    it("refuses a link to another organization's agent", async () => {
      const skill = await insertSkill(orgA, "Invoices", member);
      const foreignAgent = await insertAgent(orgB);
      expect(await refusedBy(linkAgent(orgA, skill, foreignAgent))).toBe(
        "agent_skill_links_agent_org_fkey",
      );
    });

    it("refuses another skill's version as the current one, in or outside the organization", async () => {
      const skill = await insertSkill(orgA, "Invoices", member);
      const sibling = await insertSkill(orgA, "Receipts", member);
      const foreign = await insertSkill(orgB, "Invoices", member);
      for (const [orgId, other] of [
        [orgA, sibling],
        [orgB, foreign],
      ]) {
        const version = await insertVersion(orgId, other, 1, "approved");
        expect(await refusedBy(publish(skill, version))).toBe(
          "agent_skills_current_version_id_fkey",
        );
      }
    });
  });

  describe("cascades", () => {
    it("deletes a draft skill with its version, links and history, and keeps the agent", async () => {
      const skill = await insertSkill(orgA, "Invoices", member);
      await insertVersion(orgA, skill, 1, "draft");
      await linkAgent(orgA, skill, await insertAgent(orgA));
      await insertHistory(orgA, skill, member);

      await sequelize.query(`DELETE FROM agent_skills WHERE id = :skill`, {
        replacements: { skill },
      });

      expect(await count("agent_skill_versions")).toBe(0);
      expect(await count("agent_skill_links")).toBe(0);
      expect(await count("agent_skill_change_history")).toBe(0);
      expect(await count("agent_primitives")).toBe(1);
    });

    it("deletes an agent with its links, and keeps the skill", async () => {
      const skill = await insertSkill(orgA, "Invoices", member);
      const agent = await insertAgent(orgA);
      await linkAgent(orgA, skill, agent);

      await sequelize.query(`DELETE FROM agent_primitives WHERE id = :agent`, {
        replacements: { agent },
      });

      expect(await count("agent_skill_links")).toBe(0);
      expect(await count("agent_skills")).toBe(1);
    });
  });

  describe("constraints", () => {
    it("allows one version per skill that is not approved, next to approved ones", async () => {
      const skill = await insertSkill(orgA, "Invoices", member);
      await insertVersion(orgA, skill, 1, "approved");
      await insertVersion(orgA, skill, 2, "approved");
      await insertVersion(orgA, skill, 3, "draft");
      expect(await refusedBy(insertVersion(orgA, skill, 4, "in_review"))).toBe(
        "uq_agent_skill_open_version",
      );
    });

    it("refuses a repeated version number and an unknown status", async () => {
      const skill = await insertSkill(orgA, "Invoices", member);
      await insertVersion(orgA, skill, 1, "approved");
      expect(await refusedBy(insertVersion(orgA, skill, 1, "draft"))).toBe(
        "agent_skill_versions_skill_id_version_key",
      );
      expect(await refusedBy(insertVersion(orgA, skill, 2, "rejected"))).toBe(
        "agent_skill_versions_status_check",
      );
    });

    it("keeps approved names unique per organization, ignoring case", async () => {
      const first = await insertSkill(orgA, "Invoices", member);
      const second = await insertSkill(orgA, "INVOICES", member);
      const elsewhere = await insertSkill(orgB, "invoices", member);
      await publish(first, await insertVersion(orgA, first, 1, "approved"));
      await publish(elsewhere, await insertVersion(orgB, elsewhere, 1, "approved"));

      const version = await insertVersion(orgA, second, 1, "approved");
      expect(await refusedBy(publish(second, version))).toBe("uq_agent_skill_approved_name");
    });

    it.each(["javascript:alert(1)", "ftp://example.com/skill"])(
      "refuses the source link %s",
      async (url) => {
        const skill = await insertSkill(orgA, "Invoices", member);
        const version = await insertVersion(orgA, skill, 1, "draft");
        const setUrl = (value: string) =>
          sequelize.query(
            `UPDATE agent_skill_versions SET source_url = :value WHERE id = :version`,
            {
              replacements: { value, version },
            },
          );
        expect(await refusedBy(setUrl("https://example.com/skill"))).toBeNull();
        expect(await refusedBy(setUrl(url))).toBe("agent_skill_versions_source_url_check");
      },
    );
  });

  it("refuses to delete the version a skill points at", async () => {
    const skill = await insertSkill(orgA, "Invoices", member);
    const version = await insertVersion(orgA, skill, 1, "approved");
    await publish(skill, version);
    const remove = sequelize.query(`DELETE FROM agent_skill_versions WHERE id = :version`, {
      replacements: { version },
    });
    expect(await refusedBy(remove)).toBe("agent_skills_current_version_id_fkey");
  });

  // The two tables point at each other, which must not block the cascade.
  it("goes with its organization when that is deleted", async () => {
    const skill = await insertSkill(orgA, "Invoices", member);
    await publish(skill, await insertVersion(orgA, skill, 1, "approved"));
    await linkAgent(orgA, skill, await insertAgent(orgA));
    await insertHistory(orgA, skill, member);
    const kept = await insertSkill(orgB, "Invoices", member);
    await publish(kept, await insertVersion(orgB, kept, 1, "approved"));

    await deleteOrganization(orgA);

    expect(await count("agent_skills")).toBe(1);
    expect(await count("agent_skill_versions")).toBe(1);
    expect(await count("agent_skill_links")).toBe(0);
    expect(await count("agent_skill_change_history")).toBe(0);
    expect(await ownerOf(kept)).toBe(member);
  });
});
