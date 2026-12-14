/**
 * Purposes against a real database: who counts as an owner, what is left when an owner or a
 * policy goes, and what two saves at the same time end in. Run with
 * RLS_ENFORCEMENT_ENABLED=true and DB_APP_USER set to check the row-level security policies
 * too.
 */

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { CopilotUsageError } from "../../extensions/copilot-usage/copilotUsage.errors";
import {
  MAX_PURPOSES,
  addStarterPurposes,
  createPurpose,
  deletePurpose,
  getPurposesOverview,
  listEligibleOwners,
  listPurposes,
  updatePurpose,
  type Purpose,
} from "../../extensions/copilot-usage/purposes.service";
import { saveReviewers, saveSettings } from "../../extensions/copilot-usage/settings.service";
import { STARTER_PURPOSES } from "../../extensions/copilot-usage/starterPurposes";
import { getTranslator } from "../../utils/i18n.utils";
import { invalidateRoleMapCache } from "../../utils/roleMap";
import { invalidateRolePermissionsCache } from "../../utils/rolePermissions.utils";
import { removeUserFromOrganizationQuery } from "../../utils/user.utils";
import { createTestProject } from "../factories";
import { cleanupDatabase, createTestUser, seedTwoOrgsAndUsers, type TwoOrgsSeed } from "./helpers";

jest.setTimeout(60_000);

const ADMIN = 1;
const REVIEWER = 2;
const MISSING = 2147483647;

type Row = Record<string, any>;

const rows = (sql: string, replacements: Row = {}) =>
  sequelize.query(sql, { replacements, type: QueryTypes.SELECT }) as Promise<Row[]>;
const exec = (sql: string, replacements: Row = {}) => sequelize.query(sql, { replacements });
const insert = async (sql: string, replacements: Row): Promise<number> =>
  (await rows(`${sql} RETURNING id`, replacements))[0].id;

const stored = (orgId: number) =>
  rows(`SELECT * FROM copilot_usage_purposes WHERE organization_id = :orgId ORDER BY id`, {
    orgId,
  });
const addPolicy = (orgId: number, title = "Hiring policy") =>
  insert(`INSERT INTO policy_manager (organization_id, title) VALUES (:orgId, :title)`, {
    orgId,
    title,
  });
const setRole = (orgId: number, userId: number, roleId: number) =>
  exec(
    `UPDATE organization_members SET role_id = :roleId
      WHERE organization_id = :orgId AND user_id = :userId`,
    { orgId, userId, roleId },
  );
const join = (orgId: number, userId: number, roleId: number) =>
  exec(
    `INSERT INTO organization_members (organization_id, user_id, role_id)
     VALUES (:orgId, :userId, :roleId)`,
    { orgId, userId, roleId },
  );

async function failure(promise: Promise<unknown>): Promise<CopilotUsageError> {
  const error = await promise.then(
    () => undefined,
    (e) => e,
  );
  expect(error).toBeInstanceOf(CopilotUsageError);
  return error;
}

/** The starter list as the controller sends it. */
const startersIn = (lang: "en" | "de") => {
  const t = getTranslator(lang);
  return STARTER_PURPOSES.map(({ key, name, description, examples }) => ({
    key,
    name: t(name),
    description: t(description),
    examples: examples.map((example) => t(example)),
  }));
};

/** "saved" or the refusal code of each, sorted. */
const outcomes = (results: PromiseSettledResult<unknown>[]) =>
  results
    .map((result) => (result.status === "fulfilled" ? "saved" : (result.reason.code ?? "other")))
    .sort();

describe("copilot usage purposes", () => {
  let seed: TwoOrgsSeed;
  let users = 0;
  const addUser = (orgId: number, roleId: number) =>
    createTestUser(orgId, roleId, `purposes-${Date.now()}-${(users += 1)}@test.com`, "Password1!");
  const only = async (): Promise<Purpose> => {
    const purposes = await listPurposes(seed.orgA);
    expect(purposes).toHaveLength(1);
    return purposes[0];
  };
  const enabledPurpose = (ownerId: number, extra: Row = {}) =>
    createPurpose(seed.orgA, {
      name: "Ranking applicants",
      description: "Comparing applicants",
      owner_id: ownerId,
      enabled: true,
      ...extra,
    });

  beforeEach(async () => {
    await cleanupDatabase();
    invalidateRoleMapCache();
    invalidateRolePermissionsCache();
    seed = await seedTwoOrgsAndUsers();
  });

  afterAll(cleanupDatabase);

  it("stores texts as they were typed and lists them by name", async () => {
    const examples = [`"a", {b}`, "back\\slash 'quoted'", "NULL", ":orgId ? $1"];
    const created = await createPurpose(seed.orgA, {
      name: "b :name",
      description: "It's\ntwo lines",
      examples,
      rule: "prohibited",
    });
    expect(created).toEqual({
      id: expect.any(Number),
      name: "b :name",
      description: "It's\ntwo lines",
      examples,
      rule: "prohibited",
      enabled: false,
      owner: null,
      owner_needed: true,
      policy: null,
    });
    const first = await createPurpose(seed.orgA, { name: "A" });
    expect(await listPurposes(seed.orgA)).toEqual([first, created]);
    expect((await updatePurpose(seed.orgA, created.id, { examples: [] })).after.examples).toEqual(
      [],
    );
  });

  it("answers everything the tab needs at once", async () => {
    const app = await insert(
      `INSERT INTO ai_apps (organization_id, name) VALUES (:orgId, 'Copilot')`,
      { orgId: seed.orgA },
    );
    await saveSettings(seed.orgA, { ai_app_id: app });
    const purpose = await createPurpose(seed.orgA, { name: "A" });
    expect(await getPurposesOverview(seed.orgA, { userId: seed.userA, role: "Admin" })).toEqual({
      purposes: [purpose],
      approvals: [],
      teams: [],
      ai_app: { id: app, name: "Copilot" },
      owners: [expect.objectContaining({ id: seed.userA })],
    });
  });

  describe("owners", () => {
    it("are Admins, custom roles with the permission and reviewers, and nobody else", async () => {
      const role = async (allowed: boolean) => {
        const roleId = await insert(
          `INSERT INTO roles (name, description, organization_id, created_at)
           VALUES (:name, 'Custom', :orgId, NOW())`,
          { name: `Custom ${allowed}`, orgId: seed.orgA },
        );
        await exec(
          `INSERT INTO role_permissions (organization_id, role_id, permission_key, allowed)
           VALUES (:orgId, :roleId, 'organization.admin', :allowed)`,
          { orgId: seed.orgA, roleId, allowed },
        );
        return roleId;
      };
      const custom = await addUser(seed.orgA, await role(true));
      const denied = await addUser(seed.orgA, await role(false));
      const reviewer = await addUser(seed.orgA, REVIEWER);
      const plain = await addUser(seed.orgA, REVIEWER);
      invalidateRoleMapCache();
      await saveReviewers(seed.orgA, [{ user_id: reviewer }]);

      const owners = await listEligibleOwners(seed.orgA);
      expect(owners.map((owner) => owner.id).sort()).toEqual([seed.userA, custom, reviewer].sort());
      const purpose = await createPurpose(seed.orgA, { name: "A" });
      for (const id of [seed.userA, custom, reviewer]) {
        const { after } = await updatePurpose(seed.orgA, purpose.id, { owner_id: id });
        expect([after.owner?.id, after.owner_needed]).toEqual([id, false]);
      }
      for (const id of [denied, plain]) {
        expect((await failure(updatePurpose(seed.orgA, purpose.id, { owner_id: id }))).code).toBe(
          "invalid_owner",
        );
      }
    });

    it("who were removed from the organization are gone from the purpose, also if they return", async () => {
      const owner = await addUser(seed.orgA, ADMIN);
      await join(seed.orgB, owner, ADMIN);
      await enabledPurpose(owner);
      const other = await createPurpose(seed.orgB, { name: "Theirs", owner_id: owner });

      await sequelize.transaction((t) => removeUserFromOrganizationQuery(owner, seed.orgA, t));
      expect(await only()).toMatchObject({ owner: null, owner_needed: true, enabled: true });
      await join(seed.orgA, owner, ADMIN);
      expect(await only()).toMatchObject({ owner: null, owner_needed: true });
      expect(await listPurposes(seed.orgB)).toEqual([other]);
    });

    it("who lost only their membership are not named", async () => {
      const owner = await addUser(seed.orgA, ADMIN);
      await join(seed.orgB, owner, ADMIN);
      await enabledPurpose(owner);
      await exec(
        `DELETE FROM organization_members WHERE organization_id = :orgId AND user_id = :owner`,
        { orgId: seed.orgA, owner },
      );
      expect(await only()).toMatchObject({ owner: null, owner_needed: true });
    });

    it("who were demoted are named but needed again, until they are a reviewer", async () => {
      await enabledPurpose(seed.userA);
      // Nobody in the organization holds organization.admin now.
      await setRole(seed.orgA, seed.userA, REVIEWER);
      expect(await only()).toMatchObject({ owner: { id: seed.userA }, owner_needed: true });
      expect(await listEligibleOwners(seed.orgA)).toEqual([]);
      await saveReviewers(seed.orgA, [{ user_id: seed.userA }]);
      expect(await only()).toMatchObject({ owner: { id: seed.userA }, owner_needed: false });
    });

    it("are needed to turn a purpose on, but not to edit one that is on", async () => {
      const { id } = await enabledPurpose(seed.userA);
      await setRole(seed.orgA, seed.userA, REVIEWER);
      const edited = await updatePurpose(seed.orgA, id, { description: "Edited" });
      expect(edited.after).toMatchObject({ description: "Edited", enabled: true });
      await updatePurpose(seed.orgA, id, { enabled: false });
      const refused = updatePurpose(seed.orgA, id, { enabled: true, description: "Not kept" });
      expect((await failure(refused)).code).toBe("owner_required");
      expect(await only()).toMatchObject({ description: "Edited", enabled: false });
    });

    it("chosen while they are being removed do not stay on the purpose", async () => {
      const purpose = await createPurpose(seed.orgA, { name: "A" });
      for (let round = 0; round < 5; round += 1) {
        const leaver = await addUser(seed.orgA, ADMIN);
        const results = await Promise.allSettled([
          updatePurpose(seed.orgA, purpose.id, { owner_id: leaver }),
          sequelize.transaction((t) => removeUserFromOrganizationQuery(leaver, seed.orgA, t)),
        ]);
        expect(results[1].status).toBe("fulfilled");
        expect(["saved", "invalid_owner"]).toContain(outcomes([results[0]])[0]);
        expect((await stored(seed.orgA))[0].owner_id).toBeNull();
      }
    });
  });

  it("loses its policy when the policy is deleted", async () => {
    const policyId = await addPolicy(seed.orgA);
    await enabledPurpose(seed.userA, { policy_id: policyId });
    expect((await only()).policy).toEqual({ id: policyId, title: "Hiring policy" });
    await exec(`DELETE FROM policy_manager WHERE id = :policyId`, { policyId });
    expect(await only()).toMatchObject({ policy: null, enabled: true });
  });

  describe("names", () => {
    it("are unique ignoring case, also for two at the same time", async () => {
      const results = await Promise.allSettled([
        createPurpose(seed.orgA, { name: "Grading students" }),
        createPurpose(seed.orgA, { name: "GRADING Students" }),
      ]);
      expect(outcomes(results)).toEqual(["duplicate_purpose", "saved"]);
      expect(await stored(seed.orgA)).toHaveLength(1);
      await createPurpose(seed.orgB, { name: "Grading students" });
    });

    it("cannot be changed to one that is taken, but their case can be changed", async () => {
      await createPurpose(seed.orgA, { name: "A" });
      const b = await createPurpose(seed.orgA, { name: "B" });
      expect(await failure(updatePurpose(seed.orgA, b.id, { name: "a" }))).toMatchObject({
        status: 409,
        code: "duplicate_purpose",
      });
      expect((await updatePurpose(seed.orgA, b.id, { name: "b" })).after.name).toBe("b");
    });
  });

  describe("the limit", () => {
    const fill = (count: number) =>
      exec(
        `INSERT INTO copilot_usage_purposes (organization_id, name)
         SELECT :orgId, 'Purpose ' || n FROM generate_series(1, :count) n`,
        { orgId: seed.orgA, count },
      );

    it("holds for two purposes added at the same time", async () => {
      await fill(MAX_PURPOSES - 1);
      const results = await Promise.allSettled([
        createPurpose(seed.orgA, { name: "One" }),
        createPurpose(seed.orgA, { name: "Two" }),
      ]);
      expect(outcomes(results)).toEqual(["saved", "too_many_purposes"]);
      expect(await stored(seed.orgA)).toHaveLength(MAX_PURPOSES);
    });

    it("adds none of the starter list when it does not fit", async () => {
      await fill(MAX_PURPOSES - 5);
      expect((await failure(addStarterPurposes(seed.orgA, startersIn("en")))).code).toBe(
        "too_many_purposes",
      );
      expect(await stored(seed.orgA)).toHaveLength(MAX_PURPOSES - 5);
    });
  });

  it("adds the starter list once, switched off, and skips a name that exists", async () => {
    const starters = startersIn("en");
    const own = await createPurpose(seed.orgA, { name: starters[0].name.toUpperCase() });
    const both = await Promise.all([
      addStarterPurposes(seed.orgA, starters),
      addStarterPurposes(seed.orgA, starters),
    ]);
    const added = both.flat();
    expect(added.map((purpose) => purpose.name).sort()).toEqual(
      starters
        .slice(1)
        .map((starter) => starter.name)
        .sort(),
    );
    for (const purpose of added) {
      const { key, ...texts } = starters.find((starter) => starter.name === purpose.name)!;
      expect(key).toBeTruthy();
      expect(purpose).not.toHaveProperty("starter_key");
      expect(purpose).toMatchObject({
        ...texts,
        rule: "needs_approval",
        enabled: false,
        owner: null,
        owner_needed: true,
      });
    }
    const all = await listPurposes(seed.orgA);
    expect(all).toHaveLength(6);
    expect(all).toContainEqual(own);
    expect(await addStarterPurposes(seed.orgA, starters)).toEqual([]);
  });

  it("adds each starter once, whatever the language or a new name", async () => {
    const first = await addStarterPurposes(seed.orgA, startersIn("en"));
    expect(first).toHaveLength(6);
    await updatePurpose(seed.orgA, first[0].id, { name: "Our own name" });
    expect(await addStarterPurposes(seed.orgA, startersIn("de"))).toEqual([]);
    expect(await addStarterPurposes(seed.orgA, startersIn("en"))).toEqual([]);
    expect(await listPurposes(seed.orgA)).toHaveLength(6);

    // One that was deleted comes back, and another organization has its own list.
    await deletePurpose(seed.orgA, first[0].id);
    expect(await addStarterPurposes(seed.orgA, startersIn("de"))).toHaveLength(1);
    expect(await addStarterPurposes(seed.orgB, startersIn("de"))).toHaveLength(6);
  });

  it("gives one refusal for another organization's id and one that does not exist", async () => {
    const mine = await createPurpose(seed.orgA, { name: "Mine" });
    const theirs = await createPurpose(seed.orgB, { name: "Theirs" });
    for (const [field, foreign, code] of [
      ["owner_id", seed.userB, "invalid_owner"],
      ["policy_id", await addPolicy(seed.orgB), "invalid_policy"],
    ] as const) {
      for (const id of [foreign, MISSING]) {
        const refusals = [
          await failure(createPurpose(seed.orgA, { name: "New", [field]: id })),
          await failure(updatePurpose(seed.orgA, mine.id, { [field]: id })),
        ];
        for (const refusal of refusals) expect(refusal).toMatchObject({ status: 400, code });
      }
    }
    for (const id of [theirs.id, MISSING]) {
      for (const refusal of [
        await failure(updatePurpose(seed.orgA, id, { name: "Taken over" })),
        await failure(deletePurpose(seed.orgA, id)),
      ]) {
        expect(refusal).toMatchObject({ status: 404, code: "purpose_not_found" });
      }
    }
    expect(await listPurposes(seed.orgA)).toEqual([mine]);
    expect(await listPurposes(seed.orgB)).toEqual([theirs]);
  });

  describe("approvals", () => {
    const approve = async (purposeId: number, values: Row = {}) =>
      exec(
        `INSERT INTO copilot_usage_approvals
           (organization_id, purpose_id, project_id, group_ids, starts_on, ends_on)
         VALUES (:orgId, :purposeId, :projectId, CAST(:groups AS uuid[]), :starts, :ends)`,
        {
          orgId: seed.orgA,
          purposeId,
          projectId: await createTestProject(seed.orgA, seed.userA),
          groups: null,
          starts: "2027-01-01",
          ends: null,
          ...values,
        },
      );

    it("refuse an empty list of groups and an end before the start", async () => {
      const { id } = await createPurpose(seed.orgA, { name: "A" });
      await expect(approve(id, { groups: "{}" })).rejects.toThrow(/groups_chk/);
      await expect(approve(id, { ends: "2026-12-31" })).rejects.toThrow(/dates_chk/);
      await approve(id, { ends: "2027-01-01" });
      await approve(id, { groups: "{cccccccc-0000-4000-8000-000000000001}" });
    });

    it("lose who recorded them when that person is removed, in that organization only", async () => {
      const author = await addUser(seed.orgA, ADMIN);
      await join(seed.orgB, author, ADMIN);
      const mine = await createPurpose(seed.orgA, { name: "A" });
      const theirs = await createPurpose(seed.orgB, { name: "B" });
      await approve(mine.id);
      await approve(theirs.id, {
        orgId: seed.orgB,
        projectId: await createTestProject(seed.orgB, seed.userB),
      });
      await exec(`UPDATE copilot_usage_approvals SET created_by = :author`, { author });

      await sequelize.transaction((t) => removeUserFromOrganizationQuery(author, seed.orgA, t));
      const left = await rows(`SELECT purpose_id, created_by FROM copilot_usage_approvals`);
      expect(left).toHaveLength(2);
      expect(left).toContainEqual({ purpose_id: mine.id, created_by: null });
      expect(left).toContainEqual({ purpose_id: theirs.id, created_by: author });
    });

    it("go with their purpose", async () => {
      const purpose = await createPurpose(seed.orgA, { name: "A" });
      await approve(purpose.id);
      expect(await deletePurpose(seed.orgA, purpose.id)).toEqual(purpose);
      expect(await rows(`SELECT id FROM copilot_usage_approvals`)).toEqual([]);
      expect(await listPurposes(seed.orgA)).toEqual([]);
    });
  });
});
