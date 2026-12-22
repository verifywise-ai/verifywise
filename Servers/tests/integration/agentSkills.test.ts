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

    it("keeps every skill, without an owner, when the account is deleted", async () => {
      const skillA = await insertSkill(orgA, "Invoices", member);
      const skillB = await insertSkill(orgB, "Invoices", member);

      expect(await inTransaction((t) => deleteUserAccountQuery(member, t))).toBe(true);

      expect(await ownerOf(skillA)).toBeNull();
      expect(await ownerOf(skillB)).toBeNull();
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
    const kept = await insertSkill(orgB, "Invoices", member);
    await publish(kept, await insertVersion(orgB, kept, 1, "approved"));

    await deleteOrganization(orgA);

    expect(await count("agent_skills")).toBe(1);
    expect(await count("agent_skill_versions")).toBe(1);
    expect(await ownerOf(kept)).toBe(member);
  });
});
