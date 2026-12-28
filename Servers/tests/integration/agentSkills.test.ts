jest.setTimeout(60000);

/**
 * Agent skill tables: what the database itself guarantees, and what happens to
 * a skill's owner when the user leaves an organization or is deleted. Then the
 * API on top of them (/api/v1/agent-skills): the lifecycle, who may do what and
 * who sees what, through the real middleware chain.
 */

// Before the services load: ./setup mocks this too, but only for modules loaded after it.
jest.mock("../../services/inAppNotification.service", () => ({
  notifyReviewApproved: jest.fn().mockResolvedValue(undefined),
  notifyReviewRejected: jest.fn().mockResolvedValue(undefined),
}));

import { Agent, Response } from "supertest";
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { deleteUserAccountQuery, removeUserFromOrganizationQuery } from "../../utils/user.utils";
import { deleteOrganization } from "../../services/superAdmin.service";
import { countSkillsInReview } from "../../services/agentSkills/agentSkill.service";
import {
  notifyReviewApproved,
  notifyReviewRejected,
} from "../../services/inAppNotification.service";
import {
  NotificationEntityType,
  NotificationType,
} from "../../domain.layer/interfaces/i.notification";
import { updateFeatureSettingsQuery } from "../../utils/featureSettings.utils";
import { createNotificationQuery } from "../../utils/notification.utils";
import { createTestApp, testRequest } from "./setup";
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

afterAll(async () => {
  await sequelize.close();
});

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

  describe("owners who leave", () => {
    it("clears the owner in the organization the user leaves, and only there", async () => {
      const skillA = await insertSkill(orgA, "Invoices", member);
      const skillB = await insertSkill(orgB, "Invoices", member);

      const result = await inTransaction((t) => removeUserFromOrganizationQuery(member, orgA, t));

      expect(result).toEqual({ removed: true, accountDeleted: false });
      expect(await ownerOf(skillA)).toBeNull();
      expect(await ownerOf(skillB)).toBe(member);
    });

    it("keeps every skill, version and history row when the account is deleted, without the user's id", async () => {
      const skillA = await insertSkill(orgA, "Invoices", member);
      const skillB = await insertSkill(orgB, "Invoices", member);
      const version = await insertVersion(orgA, skillA, 1, "approved");
      await publish(skillA, version);
      await sequelize.query(
        `UPDATE agent_skill_versions
            SET created_by = :member, submitted_by = :member, decided_by = :member,
                updated_by = :member, renamed_by = :member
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
          `SELECT id, status, created_by, submitted_by, decided_by, updated_by, renamed_by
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
          renamed_by: null,
        },
      ]);
      expect(
        await select(
          `SELECT agent_skill_id, action, changed_by_user_id, changed_by_system
             FROM agent_skill_change_history ORDER BY agent_skill_id, id`,
        ),
      ).toEqual([
        {
          agent_skill_id: skillA,
          action: "created",
          changed_by_user_id: null,
          changed_by_system: false,
        },
        // Clearing the owner is recorded in both organizations.
        ...[skillA, skillB].map((id) => ({
          agent_skill_id: id,
          action: "updated",
          changed_by_user_id: null,
          changed_by_system: true,
        })),
      ]);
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

  it("stores a notification about a skill", async () => {
    const skill = await insertSkill(orgA, "Invoices", member);
    const stored = await createNotificationQuery(
      {
        user_id: member,
        type: NotificationType.REVIEW_APPROVED,
        title: "Review approved",
        message: "Approved",
        entity_type: NotificationEntityType.AGENT_SKILL,
        entity_id: skill,
      },
      orgA,
    );
    expect(stored).toMatchObject({ entity_type: "agent_skill", entity_id: skill });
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

const BASE = "/api/v1/agent-skills";
const SETTINGS = "/api/feature-settings";
const NOT_FOUND = { message: "Not Found", data: "Skill not found" };
const TEXT = {
  description: "Reads invoices.",
  content: "# Invoices",
  source_url: "https://example.com/invoices",
  tools: ["search", "read_file"],
};

type Person =
  | "admin"
  | "otherAdmin"
  | "owner"
  | "editor"
  | "reviewer"
  | "auditor"
  | "ownerWithoutWrite"
  | "adminWithoutWrite";

describe("agent skills API", () => {
  const people = {} as Record<Person, Agent>;
  const ids = {} as Record<Person, number>;
  let orgId: number;
  let otherOrgId: number;
  let outsider: number;
  let counter = 0;

  const uniqueName = (label = "Skill") => `${label} ${++counter}`;

  async function agentFor(userId: number, role: string, organizationId = orgId): Promise<Agent> {
    return testRequest(
      await createTestApp({ bypassAuth: true, mockUser: { userId, organizationId, role } }),
    );
  }

  beforeAll(async () => {
    const suffix = Date.now();
    orgId = await createTestOrganization(`Skills API ${suffix}`);
    otherOrgId = await createTestOrganization(`Skills API other ${suffix}`);
    outsider = await createTestUser(otherOrgId, 1, `sk-out-${suffix}@test.com`, "Password123!");
    const roles: Array<[Person, string, number]> = [
      ["admin", "Admin", 1],
      ["otherAdmin", "Admin", 1],
      ["owner", "Editor", 3],
      ["editor", "Editor", 3],
      ["reviewer", "Reviewer", 2],
      ["auditor", "Auditor", 4],
    ];
    for (const [person, role, roleId] of roles) {
      ids[person] = await createTestUser(
        orgId,
        roleId,
        `sk-${person}-${suffix}@test.com`,
        "Password123!",
      );
      await sequelize.query(`UPDATE users SET name = :person, surname = 'Test' WHERE id = :id`, {
        replacements: { person, id: ids[person] },
      });
      people[person] = await agentFor(ids[person], role);
    }
    // The same people after their role changed.
    ids.ownerWithoutWrite = ids.owner;
    people.ownerWithoutWrite = await agentFor(ids.owner, "Reviewer");
    // A custom role that holds the admin key and not agentSkill.write.
    const [role] = await sequelize.query<{ id: number }>(
      `INSERT INTO roles (name, description, organization_id)
       VALUES ('Skill approver', 'Approves skills', :orgId) RETURNING id`,
      { replacements: { orgId }, type: QueryTypes.SELECT },
    );
    await sequelize.query(
      `INSERT INTO role_permissions (organization_id, role_id, permission_key, allowed)
       VALUES (:orgId, :roleId, 'agentDiscovery.admin', true)`,
      { replacements: { orgId, roleId: role.id } },
    );
    ids.adminWithoutWrite = ids.reviewer;
    people.adminWithoutWrite = await agentFor(ids.reviewer, "Skill approver");
  });

  afterAll(async () => {
    await cleanupDatabase();
    await sequelize.query(`DELETE FROM agent_primitives`);
  });

  afterEach(() => setSecondApprover(false));

  /** As an Admin does it, so a switch that does not save fails the tests. */
  async function setSecondApprover(required: boolean): Promise<void> {
    const res = await people.admin
      .patch(SETTINGS)
      .send({ skill_second_approver_required: required });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ skill_second_approver_required: required });
  }

  interface Version {
    id: number;
    version: number;
    status: string;
    revision: number;
    [field: string]: unknown;
  }
  interface Skill {
    id: number;
    name: string;
    current_version_id: number | null;
    versions: Version[];
    allowed: string[];
    [field: string]: unknown;
  }

  function ok(res: Response, status = 200): Skill {
    if (res.status !== status) {
      throw new Error(`Expected ${status}, got ${res.status}: ${JSON.stringify(res.body)}`);
    }
    return res.body.data;
  }

  /** The newest version: the open one when there is one. */
  const latest = (skill: Skill): Version => skill.versions[0];
  const versionUrl = (skill: Skill, version = latest(skill)) =>
    `${BASE}/${skill.id}/versions/${version.id}`;
  const discardDraft = (person: Person, skill: Skill) =>
    people[person].delete(`${versionUrl(skill)}?revision=${latest(skill).revision}`);

  type Step = "submit" | "withdraw" | "approve" | "send-back";
  const step = (person: Person, name: Step, skill: Skill, body: Record<string, unknown> = {}) =>
    people[person]
      .post(`${versionUrl(skill)}/${name}`)
      .send({ revision: latest(skill).revision, note: "Name the source.", ...body });

  const read = async (person: Person, skill: { id: number }) =>
    ok(await people[person].get(`${BASE}/${skill.id}`));

  const draft = async (person: Person = "owner", name = uniqueName()) =>
    ok(await people[person].post(BASE).send({ name, ...TEXT }), 201);
  const inReview = async (person: Person = "owner", name?: string) =>
    ok(await step(person, "submit", await draft(person, name)));
  const approved = async (person: Person = "owner", name?: string) =>
    ok(await step("admin", "approve", await inReview(person, name)));
  const secondDraft = async () => {
    const skill = await approved();
    return ok(await people.owner.post(`${BASE}/${skill.id}/versions`), 201);
  };

  async function addAgent(name = uniqueName("Agent"), org = orgId): Promise<number> {
    const [row] = await sequelize.query<{ id: number }>(
      `INSERT INTO agent_primitives (organization_id, primitive_type, external_id, display_name)
       VALUES (:org, 'agent', :name, :name) RETURNING id`,
      { replacements: { org, name }, type: QueryTypes.SELECT },
    );
    return row.id;
  }

  const setAgents = (person: Person, skill: { id: number }, agentIds: unknown) =>
    people[person].put(`${BASE}/${skill.id}/agents`).send({ agent_ids: agentIds });

  interface HistoryEntry {
    action: string;
    field_name: string;
    old_value: string | null;
    new_value: string | null;
    user_name: string;
  }
  async function history(skill: { id: number }): Promise<HistoryEntry[]> {
    const res = await people.admin.get(`${BASE}/${skill.id}/history`);
    expect(res.status).toBe(200);
    return res.body.data.data;
  }
  const entry = async (skill: { id: number }, field: string) =>
    (await history(skill)).filter((row) => row.field_name === field);

  /** Everything stored about a skill, for "nothing changed" checks. */
  async function stored(skill: { id: number }) {
    const select = (sql: string) =>
      sequelize.query(sql, { replacements: { id: skill.id }, type: QueryTypes.SELECT });
    return {
      skill: await select(`SELECT * FROM agent_skills WHERE id = :id`),
      versions: await select(`SELECT * FROM agent_skill_versions WHERE skill_id = :id ORDER BY id`),
      links: await select(
        `SELECT agent_primitive_id FROM agent_skill_links WHERE skill_id = :id ORDER BY 1`,
      ),
      history: await select(
        `SELECT id FROM agent_skill_change_history WHERE agent_skill_id = :id ORDER BY id`,
      ),
    };
  }

  /** Sends each request, expects the status, and that the skill is untouched. */
  async function expectRefused(
    skill: { id: number },
    status: number,
    requests: Array<[string, () => PromiseLike<Response>]>,
  ): Promise<void> {
    const before = await stored(skill);
    const answers: Array<[string, number]> = [];
    for (const [label, send] of requests) answers.push([label, (await send()).status]);
    expect(answers).toEqual(requests.map(([label]) => [label, status]));
    expect(await stored(skill)).toEqual(before);
  }

  /** Every write there is, as one person, on the skill's newest version. */
  const everyWrite = (
    person: Person,
    skill: Skill,
  ): Array<[string, () => PromiseLike<Response>]> => {
    const { revision } = latest(skill);
    const url = `${BASE}/${skill.id}`;
    return [
      ["edit", () => people[person].patch(versionUrl(skill)).send({ revision, content: "x" })],
      ["discard", () => discardDraft(person, skill)],
      ["submit", () => step(person, "submit", skill)],
      ["withdraw", () => step(person, "withdraw", skill)],
      ["approve", () => step(person, "approve", skill)],
      ["send back", () => step(person, "send-back", skill)],
      ["new version", () => people[person].post(`${url}/versions`)],
      ["rename", () => people[person].patch(url).send({ name: uniqueName("Renamed") })],
      ["change owner", () => people[person].patch(url).send({ owner_id: ids.editor })],
      ["set agents", () => setAgents(person, skill, [])],
      ["retire", () => people[person].post(`${url}/retire`)],
      ["restore", () => people[person].post(`${url}/restore`)],
    ];
  };
  const only = (writes: ReturnType<typeof everyWrite>, ...labels: string[]) =>
    writes.filter(([label]) => labels.includes(label));
  const except = (writes: ReturnType<typeof everyWrite>, ...labels: string[]) =>
    writes.filter(([label]) => !labels.includes(label));

  describe("lifecycle", () => {
    it("creates, submits and approves version 1, then keeps it current until version 2 is approved", async () => {
      const created = await draft();
      expect(created).toMatchObject({
        current_version_id: null,
        retired_at: null,
        owner: { id: ids.owner, name: "owner Test" },
        agents: [],
        allowed: ["edit", "submit", "discard", "rename", "view_history"],
      });
      expect(created.versions).toHaveLength(1);
      expect(latest(created)).toMatchObject({ version: 1, status: "draft", revision: 1, ...TEXT });

      const submitted = ok(await step("owner", "submit", created));
      expect(latest(submitted)).toMatchObject({
        status: "in_review",
        submitted_by: { id: ids.owner, name: "owner Test" },
      });
      expect(submitted.allowed).toEqual(["withdraw", "rename", "view_history"]);

      const first = ok(await step("admin", "approve", submitted));
      expect(first.current_version_id).toBe(latest(first).id);
      expect(latest(first)).toMatchObject({
        version: 1,
        status: "approved",
        decided_by: { id: ids.admin, name: "admin Test" },
        decided_at: expect.any(String),
      });

      const second = ok(await people.owner.post(`${BASE}/${first.id}/versions`), 201);
      expect(second.versions.map((v) => [v.version, v.status])).toEqual([
        [2, "draft"],
        [1, "approved"],
      ]);
      expect(latest(second)).toMatchObject(TEXT);
      expect(second.current_version_id).toBe(latest(first).id);

      const secondSubmitted = ok(await step("owner", "submit", second));
      expect(secondSubmitted.current_version_id).toBe(latest(first).id);
      const done = ok(await step("admin", "approve", secondSubmitted));
      expect(done.current_version_id).toBe(latest(second).id);
      expect(done.versions.map((v) => v.status)).toEqual(["approved", "approved"]);
    });

    it("stores the text exactly as sent", async () => {
      const content = "\n:organizationId $1 ? \\n \\\\ 'quote' \"double\" %_ 😀 <script>\n";
      const tools = ["a, b", "it's", ":revision", "{x}"];
      const skill = ok(
        await people.owner
          .post(BASE)
          .send({ name: uniqueName("It's :id"), description: "d", content, tools }),
        201,
      );
      expect(latest(skill)).toMatchObject({ content, tools, source_url: null });
      const edited = ok(
        await people.owner.patch(versionUrl(skill)).send({ revision: 1, tools: ["a", "b"] }),
      );
      expect(latest(edited)).toMatchObject({ content, tools: ["a", "b"], revision: 2 });
      expect(await entry(skill, "Tools (version 1)")).toHaveLength(1);
    });

    it("sends back with a note and lets the owner withdraw", async () => {
      const skill = await inReview();
      const sentBack = ok(await step("admin", "send-back", skill));
      expect(latest(sentBack)).toMatchObject({
        status: "draft",
        decision_note: "Name the source.",
        decided_by: { id: ids.admin },
      });
      expect((await read("owner", skill)).allowed).toContain("edit");

      const again = ok(await step("owner", "submit", sentBack));
      expect(latest(again)).toMatchObject({ decision_note: null, decided_by: null });
      expect(latest(ok(await step("owner", "withdraw", again)))).toMatchObject({
        status: "draft",
        submitted_by: null,
        submitted_at: null,
      });
    });

    it("answers 409 to each action from each wrong state and changes nothing", async () => {
      const inDraft = await draft("admin");
      await expectRefused(
        inDraft,
        409,
        only(
          everyWrite("admin", inDraft),
          "withdraw",
          "approve",
          "send back",
          "new version",
          "set agents",
          "retire",
          "restore",
        ),
      );
      const submitted = await inReview("admin");
      await expectRefused(
        submitted,
        409,
        only(
          everyWrite("admin", submitted),
          "edit",
          "discard",
          "submit",
          "new version",
          "set agents",
          "retire",
          "restore",
        ),
      );
      // Also the check that no refused call touches the approved row.
      const done = await approved("admin");
      await expectRefused(
        done,
        409,
        only(
          everyWrite("admin", done),
          "edit",
          "discard",
          "submit",
          "withdraw",
          "approve",
          "send back",
          "restore",
        ),
      );
      const withDraft = await secondDraft();
      await expectRefused(withDraft, 409, only(everyWrite("admin", withDraft), "new version"));
    });

    it("answers 409 to a stale revision on save, submit, discard, withdraw, approve and send back", async () => {
      const inDraft = await draft();
      const edited = ok(
        await people.owner.patch(versionUrl(inDraft)).send({ revision: 1, content: "New" }),
      );
      expect(latest(edited).revision).toBe(2);
      await expectRefused(
        inDraft,
        409,
        only(everyWrite("admin", inDraft), "edit", "submit", "discard"),
      );

      const submitted = ok(await step("owner", "submit", edited));
      const stale = { ...submitted, versions: [{ ...latest(submitted), revision: 2 }] };
      await expectRefused(
        stale,
        409,
        only(everyWrite("admin", stale), "withdraw", "approve", "send back"),
      );
    });

    it("answers 400 to a missing revision, a missing note and an invalid body", async () => {
      const inDraft = await draft();
      await expectRefused(inDraft, 400, [
        ["save", () => people.owner.patch(versionUrl(inDraft)).send({ content: "x" })],
        ["submit", () => step("owner", "submit", inDraft, { revision: undefined })],
        ["discard", () => people.owner.delete(versionUrl(inDraft))],
        ...["", "0", "-1", "1.5", "abc", "2147483648", "1&revision=1"].map(
          (revision): [string, () => PromiseLike<Response>] => [
            `discard ${revision}`,
            () => people.owner.delete(`${versionUrl(inDraft)}?revision=${revision}`),
          ],
        ),
        ["nothing", () => people.owner.patch(versionUrl(inDraft)).send({ revision: 1 })],
        [
          "link",
          () =>
            people.owner
              .patch(versionUrl(inDraft))
              .send({ revision: 1, source_url: "javascript:alert(1)" }),
        ],
        ["name", () => people.owner.patch(`${BASE}/${inDraft.id}`).send({ name: " " })],
        ["id", () => people.owner.get(`${BASE}/abc`)],
        ["version id", () => people.owner.delete(`${BASE}/${inDraft.id}/versions/99999999999`)],
        ["filter", () => people.owner.get(`${BASE}?status=hidden`)],
      ]);
      const submitted = await inReview();
      await expectRefused(submitted, 400, [
        ["no note", () => step("admin", "send-back", submitted, { note: undefined })],
        ["blank note", () => step("admin", "send-back", submitted, { note: "  " })],
      ]);
      const refused = await people.owner.post(BASE).send({ ...TEXT, name: "" });
      expect(refused.status).toBe(400);
      expect(refused.body.data.errors).toEqual([{ field: "name", message: "Name is required" }]);
    });

    it("lets one of two parallel approvals through", async () => {
      const skill = await inReview();
      const answers = await Promise.all([
        step("admin", "approve", skill),
        step("otherAdmin", "approve", skill),
      ]);
      expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
      expect(await entry(skill, "Approved (version 1)")).toHaveLength(1);
    });

    it("lets one of two parallel new versions through", async () => {
      const skill = await approved();
      const answers = await Promise.all([
        people.owner.post(`${BASE}/${skill.id}/versions`),
        people.admin.post(`${BASE}/${skill.id}/versions`),
      ]);
      expect(answers.map((res) => res.status).sort()).toEqual([201, 409]);
      expect((await read("admin", skill)).versions).toHaveLength(2);
    });

    it("refuses a version id of another skill", async () => {
      const skill = await draft();
      const other = await draft();
      const mixed = { ...skill, versions: other.versions };
      await expectRefused(
        other,
        404,
        only(
          everyWrite("admin", mixed),
          "edit",
          "discard",
          "submit",
          "withdraw",
          "approve",
          "send back",
        ),
      );
    });
  });

  describe("discard, retire and restore", () => {
    it("removes the skill with its only draft", async () => {
      const skill = await draft();
      const res = await discardDraft("owner", skill);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ skill_deleted: true });
      expect((await people.owner.get(`${BASE}/${skill.id}`)).body).toEqual(NOT_FOUND);
      expect((await stored(skill)).skill).toEqual([]);
    });

    it("keeps a draft that changed since it was read, and discards it at its current revision", async () => {
      for (const shown of [await draft(), await secondDraft()]) {
        const edited = ok(
          await people.admin.patch(versionUrl(shown)).send({ revision: 1, content: "By admin" }),
        );
        const before = await stored(shown);
        const refused = await discardDraft("owner", shown);
        expect([refused.status, refused.body.data]).toEqual([
          409,
          "This version changed since you opened it. Reload it and try again.",
        ]);
        expect(await stored(shown)).toEqual(before);
        expect((await discardDraft("owner", edited)).status).toBe(200);
      }
    });

    it("keeps version 1 when version 2 is discarded, and uses the number again", async () => {
      const skill = await secondDraft();
      const res = await discardDraft("owner", skill);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ skill_deleted: false });
      expect((await read("owner", skill)).versions.map((v) => v.version)).toEqual([1]);
      expect(await entry(skill, "Draft discarded (version 2)")).toHaveLength(1);
      const again = ok(await people.owner.post(`${BASE}/${skill.id}/versions`), 201);
      expect(latest(again).version).toBe(2);
    });

    it("turns a version in review into a draft, keeps the links, and blocks all but restore", async () => {
      const agentId = await addAgent();
      const skill = await secondDraft();
      ok(await setAgents("owner", skill, [agentId]));
      ok(await step("owner", "submit", skill));

      const gone = ok(await people.admin.post(`${BASE}/${skill.id}/retire`));
      expect(gone).toMatchObject({
        retired_at: expect.any(String),
        retired_by: { id: ids.admin },
        agents: [{ id: agentId }],
        allowed: ["restore", "view_history"],
      });
      expect(latest(gone)).toMatchObject({ version: 2, status: "draft", submitted_by: null });
      await expectRefused(gone, 409, except(everyWrite("admin", gone), "restore"));

      const back = ok(await people.admin.post(`${BASE}/${skill.id}/restore`));
      expect(back).toMatchObject({ retired_at: null, retired_by: null, agents: [{ id: agentId }] });
      expect(back.allowed).toContain("edit");
    });
  });

  describe("who sees a skill", () => {
    const listed = async (person: Person, query = "") => {
      const res = await people[person].get(`${BASE}${query}`);
      expect(res.status).toBe(200);
      return res.body.data as Array<Record<string, unknown> & { id: number }>;
    };
    const listedIds = async (person: Person, query = "") =>
      (await listed(person, query)).map((item) => item.id);

    it("answers 401 without a valid sign-in", async () => {
      const anonymous = testRequest(await createTestApp());
      const answers = [
        anonymous.get(BASE),
        anonymous.post(BASE).send({ name: "No", ...TEXT }),
        anonymous.post(`${BASE}/1/retire`),
      ].map((request) => request.set("Authorization", "Bearer not-a-token"));
      expect((await Promise.all(answers)).map((res) => res.status)).toEqual([401, 401, 401]);
    });

    it("shows a draft to its owner, its creator, Admins and Auditors only", async () => {
      const skill = await draft("editor");
      ok(await people.admin.patch(`${BASE}/${skill.id}`).send({ owner_id: ids.owner }));

      for (const person of ["owner", "editor", "admin", "auditor"] as Person[]) {
        expect(latest(await read(person, skill)).status).toBe("draft");
        expect((await people[person].get(`${BASE}/${skill.id}/history`)).status).toBe(200);
        expect(await listedIds(person)).toContain(skill.id);
      }

      const hidden = await draft("owner");
      const missing = await people.editor.get(`${BASE}/999999`);
      expect(missing.status).toBe(404);
      for (const person of ["editor", "reviewer"] as Person[]) {
        for (const path of ["", "/history"]) {
          const res = await people[person].get(`${BASE}/${hidden.id}${path}`);
          expect(res.status).toBe(404);
          expect(res.body).toEqual(missing.body);
        }
        expect(await listedIds(person)).not.toContain(hidden.id);
        expect(await listedIds(person, `?search=${hidden.name}`)).toEqual([]);
        // The routes open to every role answer the same on a write.
        const writes = only(
          everyWrite(person, hidden),
          "edit",
          "discard",
          "submit",
          "withdraw",
          "new version",
          "rename",
          "change owner",
          "set agents",
        );
        for (const [, send] of writes) {
          const res = await send();
          expect([res.status, res.body]).toEqual([404, NOT_FOUND]);
        }
      }
    });

    it("shows everyone else the approved versions only, with who approved them and when", async () => {
      const skill = await secondDraft();
      ok(
        await people.owner
          .patch(versionUrl(skill))
          .send({ revision: 1, description: "Secret plan" }),
      );
      const seen = await read("reviewer", skill);
      expect(seen.versions).toEqual([
        {
          id: skill.current_version_id,
          version: 1,
          status: "approved",
          ...TEXT,
          decided_by: { id: ids.admin, name: "admin Test" },
          decided_at: expect.any(String),
        },
      ]);
      expect(seen.allowed).toEqual([]);
      const history = await people.reviewer.get(`${BASE}/${skill.id}/history`);
      expect([history.status, history.body]).toEqual([404, NOT_FOUND]);

      // The open version shows nowhere in the list either.
      const inList = async (person: Person, query: string) =>
        (await listed(person, query)).find((item) => item.id === skill.id);
      expect(await inList("reviewer", "")).toMatchObject({
        status: "approved",
        open_version: null,
      });
      expect(await inList("reviewer", "?status=draft")).toBeUndefined();
      expect(await inList("reviewer", "?search=Secret")).toBeUndefined();
      expect(await inList("owner", "")).toMatchObject({
        status: "approved",
        open_version: { version: 2, status: "draft" },
      });
      expect(await inList("owner", "?status=draft")).toBeDefined();
      expect(await inList("auditor", "?search=Secret")).toBeDefined();
      const dates = [await inList("reviewer", ""), await inList("owner", "")];
      expect(dates[0]!.updated_at).not.toBe(dates[1]!.updated_at);
    });

    it("lets an Auditor read the history and answers 403 on every write", async () => {
      const skill = await secondDraft();
      expect((await people.auditor.get(`${BASE}/${skill.id}/history`)).status).toBe(200);
      expect((await read("auditor", skill)).allowed).toEqual(["view_history"]);
      await expectRefused(skill, 403, everyWrite("auditor", skill));
      expect((await people.auditor.post(BASE).send({ name: "No", ...TEXT })).status).toBe(403);
      expect((await people.reviewer.post(BASE).send({ name: "No", ...TEXT })).status).toBe(403);
    });

    it("answers 403 on every write to an Editor who sees the approved skill but does not own it", async () => {
      const skill = await secondDraft();
      await expectRefused(skill, 403, everyWrite("editor", skill));
      // The same for a version that does not exist, so nothing is given away.
      const guess = { ...skill, versions: [{ ...latest(skill), id: 999999 }] };
      await expectRefused(skill, 403, only(everyWrite("editor", guess), "edit", "discard"));
    });

    it("lets an owner without the write permission read the draft and answers 403 on edit", async () => {
      const skill = await draft("owner");
      expect((await read("ownerWithoutWrite", skill)).allowed).toEqual(["view_history"]);
      await expectRefused(skill, 403, everyWrite("ownerWithoutWrite", skill));
    });

    it("lets the owner do owner actions and answers 403 on Admin ones", async () => {
      const skill = await inReview("owner");
      await expectRefused(
        skill,
        403,
        only(
          everyWrite("owner", skill),
          "approve",
          "send back",
          "change owner",
          "retire",
          "restore",
        ),
      );
    });

    it("lets a role with the admin permission alone create, edit and approve", async () => {
      const skill = await draft("adminWithoutWrite");
      const edited = ok(
        await people.adminWithoutWrite
          .patch(versionUrl(skill))
          .send({ revision: 1, content: "Changed" }),
      );
      const submitted = ok(await step("adminWithoutWrite", "submit", edited));
      expect(latest(ok(await step("adminWithoutWrite", "approve", submitted))).status).toBe(
        "approved",
      );
    });

    it("filters by status, owner, agent and text, and hides retired skills by default", async () => {
      const agentId = await addAgent();
      const label = uniqueName("Filter");
      const live = await approved("owner", `${label} 100% live`);
      const waiting = await inReview("editor", `${label} waiting`);
      const gone = await approved("owner", `${label} gone`);
      ok(await setAgents("owner", live, [agentId]));
      ok(await setAgents("owner", gone, [agentId]));
      ok(await people.admin.post(`${BASE}/${gone.id}/retire`));
      const find = (query: string) =>
        listedIds("admin", `?search=${encodeURIComponent(label)}${query}`);

      expect(await find("")).toEqual([live.id, waiting.id]);
      expect(await find("&status=approved")).toEqual([live.id]);
      expect(await find("&status=in_review")).toEqual([waiting.id]);
      expect(await find("&status=draft")).toEqual([]);
      expect(await find("&status=retired")).toEqual([gone.id]);
      expect(await find(`&owner=${ids.editor}`)).toEqual([waiting.id]);
      // An agent keeps its links to retired skills, so they are listed for it.
      expect(await find(`&agent=${agentId}`)).toEqual([live.id, gone.id]);
      expect(await find(`&agent=${agentId}&status=approved`)).toEqual([live.id]);
      expect(await listedIds("admin", `?search=${encodeURIComponent("100% LIVE")}`)).toEqual([
        live.id,
      ]);
      expect(await listedIds("admin", `?search=${encodeURIComponent("1%live")}`)).toEqual([]);

      const [item] = await listed("reviewer", `?search=${encodeURIComponent(`${label} 100`)}`);
      expect(item).toEqual({
        id: live.id,
        name: live.name,
        owner: { id: ids.owner, name: "owner Test" },
        status: "approved",
        description: TEXT.description,
        current_version: { id: live.current_version_id, version: 1 },
        open_version: null,
        agent_count: 1,
        retired_at: null,
        updated_at: expect.any(String),
      });
    });

    it("counts the versions in review in the organization", async () => {
      const before = await countSkillsInReview(orgId);
      const skill = await inReview();
      expect(await countSkillsInReview(orgId)).toBe(before + 1);
      expect(await countSkillsInReview(otherOrgId)).toBe(0);
      ok(await step("owner", "withdraw", skill));
      expect(await countSkillsInReview(orgId)).toBe(before);
    });
  });

  describe("count on Home", () => {
    const countsFor = async (person: Person): Promise<Record<string, number | null>> => {
      const res = await people[person].get("/api/v1/home/queue");
      expect(res.status).toBe(200);
      return res.body.data.counts;
    };

    it("counts the versions in review, without retired skills or other organizations", async () => {
      const before = (await countsFor("admin")).skillsToReview as number;
      expect(before).toEqual(expect.any(Number));
      const foreign = await insertSkill(otherOrgId, uniqueName("Foreign"), outsider);
      await insertVersion(otherOrgId, foreign, 1, "in_review");
      await inReview();
      const second = ok(await step("owner", "submit", await secondDraft()));
      expect((await countsFor("admin")).skillsToReview).toBe(before + 2);

      ok(await people.admin.post(`${BASE}/${second.id}/retire`));
      expect((await countsFor("admin")).skillsToReview).toBe(before + 1);
    });

    it("goes by the permission, not the role name", async () => {
      expect(await countsFor("adminWithoutWrite")).toHaveProperty("skillsToReview");
      for (const person of ["owner", "reviewer", "auditor"] as const) {
        expect(await countsFor(person)).not.toHaveProperty("skillsToReview");
      }
    });
  });

  describe("decision notice", () => {
    const approvedNotice = jest.mocked(notifyReviewApproved);
    const sentBackNotice = jest.mocked(notifyReviewRejected);
    beforeEach(() => {
      approvedNotice.mockClear();
      sentBackNotice.mockClear();
    });

    /** The status another connection sees: a decision that is not committed does not show. */
    const committedStatus = async (skill: Skill): Promise<string> => {
      const [row] = await sequelize.query<{ status: string }>(
        `SELECT status FROM agent_skill_versions WHERE id = :id`,
        { replacements: { id: latest(skill).id }, type: QueryTypes.SELECT },
      );
      return row.status;
    };

    it.each([
      ["approve", approvedNotice, sentBackNotice, "approved", "No comment."],
      ["send-back", sentBackNotice, approvedNotice, "draft", "Name the source."],
    ] as const)(
      "tells the submitter once after %s is committed",
      async (decision, notice, otherNotice, status, comment) => {
        // Submitted by an Admin on the owner's skill: the submitter hears, not the owner.
        const skill = ok(await step("otherAdmin", "submit", await draft("owner")));
        expect(notice).not.toHaveBeenCalled();
        let seen: string | undefined;
        notice.mockImplementationOnce(async () => {
          seen = await committedStatus(skill);
        });

        ok(await step("admin", decision, skill));

        expect(seen).toBe(status);
        expect(notice).toHaveBeenCalledTimes(1);
        expect(notice).toHaveBeenCalledWith(
          orgId,
          ids.otherAdmin,
          { type: "agent_skill", id: skill.id, name: skill.name, projectName: "" },
          "admin Test",
          comment,
          expect.stringMatching(/^https?:/),
        );
        expect(otherNotice).not.toHaveBeenCalled();
      },
    );

    it("goes to whoever submitted the version last", async () => {
      const first = ok(await step("otherAdmin", "submit", await draft("owner")));
      const returned = ok(await step("admin", "send-back", first));
      ok(await step("admin", "approve", ok(await step("owner", "submit", returned))));
      expect(sentBackNotice.mock.calls.map((call) => call[1])).toEqual([ids.otherAdmin]);
      expect(approvedNotice.mock.calls.map((call) => call[1])).toEqual([ids.owner]);
    });

    it.each(["approve", "send-back"] as const)(
      "keeps the decision when the notice for %s fails",
      async (decision) => {
        const notice = decision === "approve" ? approvedNotice : sentBackNotice;
        const skill = await inReview();
        notice.mockRejectedValueOnce(new Error("mail server down"));
        ok(await step("admin", decision, skill));
        expect(notice).toHaveBeenCalledTimes(1);
        expect(await committedStatus(skill)).toBe(decision === "approve" ? "approved" : "draft");
      },
    );

    it("sends nothing when the submitter decides, or the decision is refused", async () => {
      ok(await step("admin", "approve", await inReview("admin")));
      ok(await step("admin", "send-back", await inReview("admin")));
      const skill = await inReview();
      expect((await step("admin", "approve", skill, { revision: 99 })).status).toBe(409);
      expect((await step("owner", "approve", skill)).status).toBe(403);
      expect(approvedNotice).not.toHaveBeenCalled();
      expect(sentBackNotice).not.toHaveBeenCalled();
    });

    it("sends nothing when the submitter left the organization or was deleted", async () => {
      const suffix = Date.now();
      const addLeaver = (label: string) =>
        createTestUser(orgId, 3, `sk-${label}-${suffix}@test.com`, "Password123!");
      const leaver = await addLeaver("leaver");
      const deleted = await addLeaver("deleted");
      // Still has an account, in the other organization.
      await sequelize.query(
        `INSERT INTO organization_members (organization_id, user_id, role_id)
         VALUES (:otherOrgId, :leaver, 3)`,
        { replacements: { otherOrgId, leaver } },
      );
      const submittedBy = async (userId: number): Promise<Skill> => {
        const person = await agentFor(userId, "Editor");
        const created = ok(await person.post(BASE).send({ name: uniqueName(), ...TEXT }), 201);
        return ok(await person.post(`${versionUrl(created)}/submit`).send({ revision: 1 }));
      };
      const fromLeaver = await submittedBy(leaver);
      const fromDeleted = await submittedBy(deleted);
      await inTransaction((t) => removeUserFromOrganizationQuery(leaver, orgId, t));
      await inTransaction((t) => deleteUserAccountQuery(deleted, t));

      ok(await step("admin", "approve", fromLeaver));
      ok(await step("admin", "send-back", fromDeleted));
      expect(approvedNotice).not.toHaveBeenCalled();
      expect(sentBackNotice).not.toHaveBeenCalled();
    });
  });

  describe("second approver", () => {
    const blocked = { approve_blocked_reason: "second_person" };

    it("lets an Admin approve their own skill while the switch is off", async () => {
      const skill = await inReview("admin");
      expect(skill.allowed).toEqual(expect.arrayContaining(["approve", "send_back"]));
      expect(skill).not.toHaveProperty("approve_blocked_reason");
      ok(await step("admin", "approve", skill));
    });

    it.each(["created", "last edited", "submitted"])(
      "refuses whoever %s it while the switch is on, and lets another Admin approve",
      async (part) => {
        const own = (when: string): Person => (part === when ? "admin" : "owner");
        let skill = await draft("owner");
        if (part === "created") {
          // Version 2, started by the Admin on the owner's skill.
          skill = ok(await step("otherAdmin", "approve", ok(await step("owner", "submit", skill))));
          skill = ok(await people.admin.post(`${BASE}/${skill.id}/versions`), 201);
        }
        skill = ok(
          await people[own("last edited")]
            .patch(versionUrl(skill))
            .send({ revision: latest(skill).revision, content: "Edited" }),
        );
        skill = ok(await step(own("submitted"), "submit", skill));
        // Read when the decision is made, so it covers versions already in review.
        await setSecondApprover(true);

        const seen = await read("admin", skill);
        expect(seen).toMatchObject(blocked);
        expect(seen.allowed).not.toContain("approve");
        expect(seen.allowed).toContain("send_back");
        await expectRefused(skill, 403, only(everyWrite("admin", skill), "approve"));
        const refused = await step("admin", "approve", skill);
        expect(refused.body.data).toMatch(/second person/i);

        const other = await read("otherAdmin", skill);
        expect(other).not.toHaveProperty("approve_blocked_reason");
        expect(other.allowed).toContain("approve");
        ok(await step("otherAdmin", "approve", skill));
      },
    );

    describe("after a rename", () => {
      const rename = async (person: Person, skill: Skill, name = uniqueName("Renamed")) =>
        ok(await people[person].patch(`${BASE}/${skill.id}`).send({ name }));
      const save = async (person: Person, skill: Skill, content: string) =>
        ok(
          await people[person]
            .patch(versionUrl(skill))
            .send({ revision: latest(skill).revision, content }),
        );
      const expectBlocked = async (person: Person, skill: Skill) => {
        const seen = await read(person, skill);
        expect(seen).toMatchObject(blocked);
        expect(seen.allowed).not.toContain("approve");
        await expectRefused(skill, 403, only(everyWrite(person, skill), "approve"));
        expect((await step(person, "approve", skill)).body.data).toBe(
          "Your organization requires a second person to approve skills. You created, last edited, last renamed or submitted this version.",
        );
      };

      it("refuses whoever renamed it in review, and lets another Admin approve", async () => {
        const skill = await inReview("owner");
        await setSecondApprover(true);
        expect((await read("admin", skill)).allowed).toContain("approve");

        const renamed = await rename("admin", skill);
        expect(latest(renamed)).toMatchObject({ revision: 3, updated_by: { id: ids.owner } });
        await expectBlocked("admin", renamed);
        ok(await step("otherAdmin", "approve", renamed));
      });

      it("still refuses whoever edited the text last when somebody else renames it", async () => {
        await setSecondApprover(true);
        const edited = await save("admin", await draft("owner"), "By admin");
        const submitted = ok(await step("owner", "submit", edited));
        const renamed = await rename("otherAdmin", submitted);
        expect(latest(renamed).updated_by).toMatchObject({ id: ids.admin });
        await expectBlocked("admin", renamed);
        await expectBlocked("otherAdmin", renamed);
        ok(await step("adminWithoutWrite", "approve", renamed));
      });

      it("refuses whoever renamed a draft that somebody else saves and submits", async () => {
        await setSecondApprover(true);
        const renamed = await rename("admin", await draft("owner"));
        const saved = await save("owner", renamed, "By owner");
        const submitted = ok(await step("owner", "submit", saved));
        await expectBlocked("admin", submitted);
        ok(await step("otherAdmin", "approve", submitted));
      });

      it.each<Step>(["withdraw", "send-back"])(
        "still refuses whoever renamed it after %s and another round",
        async (back) => {
          await setSecondApprover(true);
          const renamed = await rename("admin", await inReview("owner"));
          const returned = ok(await step("otherAdmin", back, renamed));
          const again = ok(await step("owner", "submit", returned));
          await expectBlocked("admin", again);
          ok(await step("otherAdmin", "approve", again));
        },
      );

      it("does not count a rename for the next version", async () => {
        await setSecondApprover(true);
        const renamed = await rename("admin", await inReview("owner"));
        const first = ok(await step("otherAdmin", "approve", renamed));
        const second = ok(await people.owner.post(`${BASE}/${first.id}/versions`), 201);
        ok(await step("admin", "approve", ok(await step("owner", "submit", second))));
      });

      it("leaves the revision of a draft, so a form can save the name first and then the text", async () => {
        const shown = await draft("owner");
        const renamed = await rename("owner", shown);
        expect(latest(renamed)).toEqual(latest(shown));
        expect(latest(await save("owner", shown, "After the name")).revision).toBe(2);
      });

      it("lets whoever renamed it approve while the switch is off", async () => {
        ok(await step("admin", "approve", await rename("admin", await inReview("owner"))));
      });

      it("changes nothing when the name stays the same", async () => {
        await setSecondApprover(true);
        for (const skill of [await draft("owner"), await inReview("owner")]) {
          const before = await stored(skill);
          await rename("admin", skill, skill.name);
          expect(await stored(skill)).toEqual(before);
        }
      });
    });

    it("always lets the person send it back", async () => {
      await setSecondApprover(true);
      const skill = await inReview("admin");
      expect(latest(ok(await step("admin", "send-back", skill))).status).toBe("draft");
    });
  });

  describe("second approver after another round", () => {
    beforeEach(() => setSecondApprover(true));

    it.each<Step>(["withdraw", "send-back"])(
      "goes by who submitted last after %s",
      async (back) => {
        const again = async (skill: Skill, submitter: Person) => {
          const returned = ok(await step("otherAdmin", back, skill));
          return ok(await step(submitter, "submit", returned));
        };
        const byAdmin = ok(await step("admin", "submit", await draft("owner")));
        expect((await step("admin", "approve", byAdmin)).status).toBe(403);
        // The Admin has no part in the new round, so they may approve it.
        ok(await step("admin", "approve", await again(byAdmin, "owner")));

        const nowByAdmin = await again(await inReview("owner"), "admin");
        await expectRefused(nowByAdmin, 403, only(everyWrite("admin", nowByAdmin), "approve"));
        // Returning a version is not working on it.
        ok(await step("otherAdmin", "approve", nowByAdmin));
      },
    );

    it("keeps the last editor when someone saves the draft without a change", async () => {
      const created = await draft("owner");
      const edited = ok(
        await people.admin.patch(versionUrl(created)).send({ revision: 1, content: "By admin" }),
      );
      const { content, description, source_url, tools } = latest(edited);
      const before = await stored(edited);
      const saved = ok(
        await people.owner
          .patch(versionUrl(edited))
          .send({ revision: 2, content, description, source_url, tools }),
      );
      expect(latest(saved)).toMatchObject({ revision: 2, updated_by: { id: ids.admin } });
      expect(await stored(edited)).toEqual(before);
      await expectRefused(edited, 409, [
        ["stale", () => people.owner.patch(versionUrl(edited)).send({ revision: 1, content })],
      ]);

      const submitted = ok(await step("owner", "submit", saved));
      expect((await step("admin", "approve", submitted)).status).toBe(403);
      ok(await step("otherAdmin", "approve", submitted));
    });
  });

  describe("saving the organization's settings", () => {
    let settingsOrg: number;
    let settingsAdmin: Agent;

    beforeEach(async () => {
      const name = uniqueName("Settings org");
      settingsOrg = await createTestOrganization(name);
      const email = `${name.replace(/ /g, "-")}-${Date.now()}@test.com`;
      const userId = await createTestUser(settingsOrg, 1, email, "Password123!");
      settingsAdmin = await agentFor(userId, "Admin", settingsOrg);
    });

    const rowsOf = (organizationId: number) =>
      sequelize.query<Record<string, unknown>>(
        `SELECT * FROM feature_settings WHERE organization_id = :organizationId ORDER BY id`,
        { replacements: { organizationId }, type: QueryTypes.SELECT },
      );
    const save = (body: Record<string, boolean>) => settingsAdmin.patch(SETTINGS).send(body);
    const readSettings = async () => (await settingsAdmin.get(SETTINGS)).body.data;

    it("creates the row on the first save, with the defaults for the rest", async () => {
      expect(await rowsOf(settingsOrg)).toEqual([]);
      const res = await save({ skill_second_approver_required: true });
      const expected = {
        organization_id: settingsOrg,
        skill_second_approver_required: true,
        lifecycle_enabled: true,
        audit_ledger_enabled: true,
      };
      expect([res.status, res.body.data]).toEqual([200, expect.objectContaining(expected)]);
      expect(await readSettings()).toMatchObject(expected);
    });

    it("updates the same row on the second save and keeps the other switches", async () => {
      await save({ skill_second_approver_required: true });
      const [first] = await rowsOf(settingsOrg);
      await save({ audit_ledger_enabled: false, lifecycle_enabled: false });
      const rows = await rowsOf(settingsOrg);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: first.id,
        skill_second_approver_required: true,
        audit_ledger_enabled: false,
        lifecycle_enabled: false,
      });
      expect(await readSettings()).toMatchObject({ audit_ledger_enabled: false });
    });

    it("leaves one row holding both changes after two parallel first saves", async () => {
      const answers = await Promise.all([
        save({ skill_second_approver_required: true }),
        save({ lifecycle_enabled: false }),
      ]);
      expect(answers.map((res) => res.status)).toEqual([200, 200]);
      const rows = await rowsOf(settingsOrg);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        skill_second_approver_required: true,
        lifecycle_enabled: false,
      });
    });

    it("updates every row of an organization that already has several", async () => {
      await sequelize.query(
        `INSERT INTO feature_settings (organization_id) VALUES (:settingsOrg), (:settingsOrg)`,
        { replacements: { settingsOrg } },
      );
      await save({ skill_second_approver_required: true });
      expect((await rowsOf(settingsOrg)).map((r) => r.skill_second_approver_required)).toEqual([
        true,
        true,
      ]);
    });

    it("joins the caller's transaction", async () => {
      const undone = new Error("undo");
      const work = inTransaction(async (transaction) => {
        await updateFeatureSettingsQuery(settingsOrg, { lifecycle_enabled: false }, transaction);
        throw undone;
      });
      await expect(work).rejects.toBe(undone);
      expect(await rowsOf(settingsOrg)).toEqual([]);
    });

    it("does not touch another organization's settings", async () => {
      await setSecondApprover(false);
      const before = await rowsOf(orgId);
      expect(before).toHaveLength(1);
      await save({ skill_second_approver_required: true });
      await save({ skill_second_approver_required: true, lifecycle_enabled: false });
      expect(await rowsOf(orgId)).toEqual(before);
      expect(await rowsOf(otherOrgId)).toEqual([]);
    });

    it("then blocks an Admin from approving their own skill", async () => {
      const created = await settingsAdmin.post(BASE).send({ name: "Own", ...TEXT });
      const url = versionUrl(ok(created, 201));
      ok(await settingsAdmin.post(`${url}/submit`).send({ revision: 1 }));
      await save({ skill_second_approver_required: true });
      expect((await settingsAdmin.post(`${url}/approve`).send({ revision: 2 })).status).toBe(403);
      await save({ skill_second_approver_required: false });
      ok(await settingsAdmin.post(`${url}/approve`).send({ revision: 2 }));
    });
  });

  describe("names", () => {
    it("lets hidden drafts share a name and refuses one an approved or retired skill uses", async () => {
      const name = uniqueName("fraud check");
      const taken = `  ${name.toUpperCase()} `;
      const first = await draft("owner", name);
      const second = await inReview("editor", taken);
      expect(second.name).toBe(name.toUpperCase());
      ok(await step("admin", "approve", ok(await step("owner", "submit", first))));

      const create = () => people.editor.post(BASE).send({ name: taken, ...TEXT });
      expect((await create()).status).toBe(409);
      const other = await draft("editor");
      const live = await approved("owner");
      const rename = (skill: Skill) =>
        people.admin.patch(`${BASE}/${skill.id}`).send({ name: taken });
      await expectRefused(other, 409, [["rename a draft", () => rename(other)]]);
      await expectRefused(live, 409, [["rename an approved skill", () => rename(live)]]);
      await expectRefused(second, 409, only(everyWrite("admin", second), "approve"));
      expect((await step("admin", "approve", second)).body.data).toBe(
        "Another approved or retired skill already uses this name. Send it back or rename it.",
      );

      ok(await people.admin.post(`${BASE}/${first.id}/retire`));
      expect((await create()).status).toBe(409);
      // Its own name in other letters is not a conflict.
      ok(await people.admin.post(`${BASE}/${first.id}/restore`));
      expect(ok(await rename(first)).name).toBe(name.toUpperCase());
    });

    it("lets the owner rename until the first approval, then only an Admin", async () => {
      const skill = await draft("owner");
      const rename = (person: Person) =>
        people[person].patch(`${BASE}/${skill.id}`).send({ name: uniqueName("Renamed") });
      ok(await rename("owner"));
      ok(await step("admin", "approve", ok(await step("owner", "submit", skill))));
      expect((await read("owner", skill)).allowed).not.toContain("rename");
      expect((await rename("owner")).status).toBe(403);
      ok(await rename("admin"));
    });

    it("makes a review that started before a rename stale", async () => {
      const skill = await inReview("owner");
      const renamed = ok(
        await people.owner.patch(`${BASE}/${skill.id}`).send({ name: uniqueName("Renamed") }),
      );
      expect((await step("admin", "approve", skill)).status).toBe(409);
      ok(await step("admin", "approve", renamed));
    });
  });

  describe("owner and agents", () => {
    it("lets an Admin give the skill to a member, and to nobody else", async () => {
      const skill = await draft("owner");
      const give = (person: Person, ownerId: unknown) =>
        people[person].patch(`${BASE}/${skill.id}`).send({ owner_id: ownerId });
      await expectRefused(skill, 400, [
        ["another organization's user", () => give("admin", outsider)],
        ["unknown user", () => give("admin", 999999)],
        ["nobody", () => give("admin", null)],
      ]);
      await expectRefused(skill, 403, [
        ["by the owner", () => give("owner", ids.editor)],
        // Nothing of a mixed request is kept.
        [
          "with a name",
          () =>
            people.owner.patch(`${BASE}/${skill.id}`).send({ name: "Mixed", owner_id: ids.editor }),
        ],
      ]);
      expect(ok(await give("admin", ids.editor)).owner).toEqual({
        id: ids.editor,
        name: "editor Test",
      });
      expect((await entry(skill, "Owner"))[0]).toMatchObject({
        old_value: "owner Test",
        new_value: "editor Test",
      });
    });

    it("replaces the list of agents on an approved skill", async () => {
      const [first, second] = [await addAgent("Agent A"), await addAgent("Agent B")];
      const foreign = await addAgent("Foreign", otherOrgId);
      const skill = await approved();
      expect(ok(await setAgents("owner", skill, [second, first, second])).agents).toEqual([
        { id: first, display_name: "Agent A" },
        { id: second, display_name: "Agent B" },
      ]);
      await expectRefused(skill, 400, [
        ["unknown", () => setAgents("owner", skill, [first, 999999])],
        ["foreign", () => setAgents("owner", skill, [first, foreign])],
        ["not a list", () => setAgents("owner", skill, first)],
      ]);
      expect(ok(await setAgents("owner", skill, [second])).agents).toEqual([
        { id: second, display_name: "Agent B" },
      ]);
      expect(ok(await setAgents("owner", skill, [])).agents).toEqual([]);
      expect((await entry(skill, "Agents")).map((e) => [e.old_value, e.new_value])).toEqual([
        ["Agent B", "-"],
        ["Agent A, Agent B", "Agent B"],
        ["-", "Agent A, Agent B"],
      ]);
      const unapproved = await draft();
      await expectRefused(unapproved, 409, [
        ["draft", () => setAgents("owner", unapproved, [first])],
      ]);
    });
  });

  describe("history", () => {
    it("records every step, names both people on approval and never copies the text", async () => {
      const skill = await draft("owner");
      ok(
        await people.owner
          .patch(versionUrl(skill))
          .send({ revision: 1, content: "# Replacement text", description: "New words." }),
      );
      ok(await step("owner", "submit", await read("owner", skill)));
      ok(await step("admin", "send-back", await read("admin", skill)));
      ok(await step("owner", "submit", await read("owner", skill)));
      ok(await step("owner", "withdraw", await read("owner", skill)));
      ok(await step("owner", "submit", await read("owner", skill)));
      ok(await step("admin", "approve", await read("admin", skill)));
      ok(await people.owner.post(`${BASE}/${skill.id}/versions`), 201);
      ok(await people.admin.post(`${BASE}/${skill.id}/retire`));
      ok(await people.admin.post(`${BASE}/${skill.id}/restore`));

      const rows = (await history(skill)).reverse();
      expect(rows.map((row) => [row.action, row.field_name, row.user_name])).toEqual([
        ["created", "Name", "owner"],
        ["created", "Owner", "owner"],
        ["created", "Description", "owner"],
        ["created", "Source link", "owner"],
        ["created", "Tools", "owner"],
        ["updated", "Description (version 1)", "owner"],
        ["updated", "Text changed (version 1)", "owner"],
        ["updated", "Submitted for review (version 1)", "owner"],
        ["updated", "Sent back (version 1)", "admin"],
        ["updated", "Submitted for review (version 1)", "owner"],
        ["updated", "Withdrawn from review (version 1)", "owner"],
        ["updated", "Submitted for review (version 1)", "owner"],
        ["updated", "Approved (version 1)", "admin"],
        ["updated", "New version started (version 2)", "owner"],
        ["updated", "Retired", "admin"],
        ["updated", "Restored", "admin"],
      ]);
      expect(rows.find((row) => row.field_name.startsWith("Sent back"))?.new_value).toBe(
        "Name the source.",
      );
      expect(rows.find((row) => row.field_name.startsWith("Approved"))).toMatchObject({
        old_value: "Submitted by owner Test",
        new_value: "Approved by admin Test",
      });
      expect(JSON.stringify(rows)).not.toContain("Replacement text");

      const page = await people.owner.get(`${BASE}/${skill.id}/history?limit=2&offset=1`);
      expect(page.body.data).toMatchObject({ total: rows.length, hasMore: true });
      expect(page.body.data.data).toHaveLength(2);
    });
  });
});
