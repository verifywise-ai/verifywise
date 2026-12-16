/**
 * Approvals against a real database: linking the use case in the same transaction, what makes
 * an approval unusable, what the viewer may see, and saves next to a deletion. Run with
 * RLS_ENFORCEMENT_ENABLED=true and DB_APP_USER set to check the row-level security policies
 * too.
 */

import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import {
  MAX_APPROVALS,
  createApproval,
  deleteApproval,
  listApprovals,
  loadApprovalsForCheck,
  updateApproval,
} from "../../extensions/copilot-usage/approvals.service";
import { disconnect } from "../../extensions/copilot-usage/connection.service";
import { CopilotUsageError } from "../../extensions/copilot-usage/copilotUsage.errors";
import {
  createPurpose,
  getPurposesOverview,
  updatePurpose,
} from "../../extensions/copilot-usage/purposes.service";
import { saveSettings } from "../../extensions/copilot-usage/settings.service";
import { saveTeams } from "../../extensions/copilot-usage/teams.service";
import { registerAllSyncProviders } from "../../extensions/sync-engine/providers";
import { deleteAiAppByIdQuery } from "../../utils/aiApp.utils";
import { unlinkUseCaseFromAiAppQuery } from "../../utils/aiAppProject.utils";
import { deleteProjectByIdQuery } from "../../utils/project.utils";
import { deleteUserAccountQuery, removeUserFromOrganizationQuery } from "../../utils/user.utils";
import { createTestProject } from "../factories";
import { cleanupDatabase, createTestUser, seedTwoOrgsAndUsers, type TwoOrgsSeed } from "./helpers";

jest.setTimeout(60_000);

const ADMIN = 1;
const REVIEWER = 2;
const MISSING = 2147483647;
const G1 = "cccccccc-0000-4000-8000-000000000001";
const G2 = "cccccccc-0000-4000-8000-000000000002";
const DATES = { starts_on: "2020-01-01", ends_on: null };

type Row = Record<string, any>;

const rows = (sql: string, replacements: Row = {}) =>
  sequelize.query(sql, { replacements, type: QueryTypes.SELECT }) as Promise<Row[]>;
const exec = (sql: string, replacements: Row = {}) => sequelize.query(sql, { replacements });
const addApp = async (orgId: number, name: string): Promise<number> =>
  (
    await rows(`INSERT INTO ai_apps (organization_id, name) VALUES (:orgId, :name) RETURNING id`, {
      orgId,
      name,
    })
  )[0].id;
const stored = () => rows(`SELECT * FROM copilot_usage_approvals ORDER BY id`);
const links = () => rows(`SELECT ai_app_id, project_id FROM ai_apps_projects ORDER BY 1, 2`);
const history = () =>
  rows(`SELECT ai_app_id, field_name, new_value, changed_by_user_id FROM ai_app_change_history`);
const decide = (orgId: number, projectId: number, status: string) =>
  exec(
    `INSERT INTO approval_requests (organization_id, request_name, entity_id, entity_type, status)
     VALUES (:orgId, 'Use case approval', :projectId, 'use_case', :status)`,
    { orgId, projectId, status },
  );

async function failure(promise: Promise<unknown>): Promise<CopilotUsageError> {
  const error = await promise.then(
    () => undefined,
    (e) => e,
  );
  expect(error).toBeInstanceOf(CopilotUsageError);
  return error;
}

describe("copilot usage approvals", () => {
  let seed: TwoOrgsSeed;
  let admin: { userId: number; role: string };
  let app: number;
  let project: number;
  let purpose: number;
  let users = 0;

  const addUser = (orgId: number, roleId: number) =>
    createTestUser(orgId, roleId, `approvals-${Date.now()}-${(users += 1)}@test.com`, "Password1!");
  const input = (values: Row = {}) => ({
    purpose_id: purpose,
    project_id: project,
    group_ids: null,
    ...DATES,
    ...values,
  });
  const approve = (values: Row = {}) => createApproval(seed.orgA, admin, input(values));
  const connectWithTeams = async () => {
    await exec(
      `UPDATE copilot_usage_connections
          SET status = 'active', tenant_id = 'aaaaaaaa-1111-4111-8111-111111111111'
        WHERE organization_id = :orgId`,
      { orgId: seed.orgA },
    );
    await saveTeams(seed.orgA, [
      { group_id: G1, name: "One" },
      { group_id: G2, name: "Two" },
    ]);
  };
  /** The state on the screen and whether the approval counts; null when it is not there. */
  const seen = async () => {
    const [approval] = await listApprovals(seed.orgA, admin);
    const [check] = await loadApprovalsForCheck(seed.orgA);
    expect(check?.id).toBe(approval?.id);
    return approval ? [approval.state, check.usable] : null;
  };

  beforeAll(registerAllSyncProviders);

  beforeEach(async () => {
    await cleanupDatabase();
    seed = await seedTwoOrgsAndUsers();
    admin = { userId: seed.userA, role: "Admin" };
    app = await addApp(seed.orgA, "Copilot");
    await saveSettings(seed.orgA, { ai_app_id: app });
    project = await createTestProject(seed.orgA, seed.userA, {
      project_title: "Hiring",
      uc_id: "UC-1",
    });
    purpose = (await createPurpose(seed.orgA, { name: "Ranking applicants" })).id;
  });

  afterAll(cleanupDatabase);

  it("links an unlinked use case, with its history, and is listed and usable", async () => {
    const created = await approve();
    expect(created).toEqual({
      id: expect.any(Number),
      purpose_id: purpose,
      use_case: { id: project, uc_id: "UC-1", title: "Hiring" },
      group_ids: null,
      starts_on: "2020-01-01",
      ends_on: null,
      state: "active",
    });
    expect(await links()).toEqual([{ ai_app_id: app, project_id: project }]);
    const entry = { ai_app_id: app, field_name: "Linked use case", new_value: "UC-1" };
    expect(await history()).toEqual([{ ...entry, changed_by_user_id: seed.userA }]);
    expect((await stored())[0].created_by).toBe(seed.userA);
    expect((await getPurposesOverview(seed.orgA, admin)).approvals).toEqual([created]);
    expect(await loadApprovalsForCheck(seed.orgA)).toEqual([
      {
        id: created.id,
        purposeId: purpose,
        groupIds: null,
        startsOn: "2020-01-01",
        endsOn: null,
        usable: true,
      },
    ]);
    // A second one finds the link there.
    await approve({ starts_on: "2020-02-01" });
    expect(await history()).toHaveLength(1);
  });

  it("keeps no link and no history of a save that is refused", async () => {
    await updatePurpose(seed.orgA, purpose, { rule: "prohibited" });
    expect((await failure(approve())).code).toBe("purpose_prohibited");
    await updatePurpose(seed.orgA, purpose, { rule: "needs_approval" });
    expect((await failure(approve({ group_ids: [G1] }))).code).toBe("invalid_approval");
    await exec(
      `INSERT INTO copilot_usage_approvals (organization_id, purpose_id, project_id, starts_on)
       SELECT :orgId, :purpose, :project, '2027-01-01' FROM generate_series(1, :count)`,
      { orgId: seed.orgA, purpose, project, count: MAX_APPROVALS },
    );
    expect((await failure(approve())).code).toBe("too_many_approvals");
    expect(await stored()).toHaveLength(MAX_APPROVALS);
    expect(await links()).toEqual([]);
    expect(await history()).toEqual([]);
  });

  it("holds the limit for two saved at the same time", async () => {
    await exec(
      `INSERT INTO copilot_usage_approvals (organization_id, purpose_id, project_id, starts_on)
       SELECT :orgId, :purpose, :project, '2027-01-01' FROM generate_series(1, :count)`,
      { orgId: seed.orgA, purpose, project, count: MAX_APPROVALS - 1 },
    );
    const results = await Promise.allSettled([approve(), approve()]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await stored()).toHaveLength(MAX_APPROVALS);
  });

  it("needs a Copilot app in the settings", async () => {
    await saveSettings(seed.orgA, { ai_app_id: null });
    expect(await failure(approve())).toMatchObject({ status: 409, code: "no_ai_app" });
  });

  describe("become unusable", () => {
    beforeEach(() => approve());

    it("when the use case is unlinked, until a save links it again", async () => {
      await sequelize.transaction((t) =>
        unlinkUseCaseFromAiAppQuery(app, project, admin, seed.orgA, t),
      );
      expect(await seen()).toEqual(["not_linked", false]);
      const [{ id }] = await stored();
      await updateApproval(seed.orgA, admin, id, { ends_on: null });
      expect(await seen()).toEqual(["active", true]);
    });

    it("while the latest decision on the use case is pending or a rejection", async () => {
      const [{ id }] = await stored();
      await decide(seed.orgA, project, "Pending");
      expect(await seen()).toEqual(["use_case_pending", false]);
      await decide(seed.orgA, project, "Rejected");
      expect(await seen()).toEqual(["use_case_rejected", false]);
      // It can still be ended, but nothing new can be recorded on the use case.
      await updateApproval(seed.orgA, admin, id, { ends_on: "2020-06-30" });
      expect(await failure(approve())).toMatchObject({
        status: 409,
        code: "use_case_not_approved",
      });
      await updateApproval(seed.orgA, admin, id, { ends_on: null });
      await decide(seed.orgA, project, "Approved");
      await decide(seed.orgA, project, "Withdrawn");
      expect(await seen()).toEqual(["active", true]);
    });

    it("when another Copilot app is chosen, or none", async () => {
      await saveSettings(seed.orgA, { ai_app_id: await addApp(seed.orgA, "Other") });
      expect(await seen()).toEqual(["not_linked", false]);
      await saveSettings(seed.orgA, { ai_app_id: null });
      expect(await seen()).toEqual(["not_linked", false]);
      await saveSettings(seed.orgA, { ai_app_id: app });
      expect(await seen()).toEqual(["active", true]);
    });

    it("but go away with their use case", async () => {
      await sequelize.transaction((t) => deleteProjectByIdQuery(project, seed.orgA, t));
      expect(await seen()).toBeNull();
    });
  });

  it("refuses a use case that cannot be linked", async () => {
    await decide(seed.orgA, project, "Pending");
    expect((await failure(approve())).code).toBe("use_case_not_approved");
    const organizational = await createTestProject(seed.orgA, seed.userA);
    await exec(`UPDATE projects SET is_organizational = true WHERE id = :organizational`, {
      organizational,
    });
    expect((await failure(approve({ project_id: organizational }))).code).toBe(
      "use_case_not_approved",
    );
    expect(await links()).toEqual([]);
  });

  it("keeps its groups when a team is removed and the tenant disconnected", async () => {
    await connectWithTeams();
    const { id } = await approve({ group_ids: [G1, G2] });
    await saveTeams(seed.orgA, [{ group_id: G2, name: "Two" }]);
    expect((await listApprovals(seed.orgA, admin))[0].group_ids).toEqual([G1, G2]);
    await disconnect(seed.orgA, seed.userA);
    expect(await rows(`SELECT id FROM copilot_usage_teams`)).toEqual([]);
    expect((await listApprovals(seed.orgA, admin))[0].group_ids).toEqual([G1, G2]);
    expect((await loadApprovalsForCheck(seed.orgA))[0].groupIds).toEqual([G1, G2]);

    // It can still be edited, with what it has.
    const edited = await updateApproval(seed.orgA, admin, id, { ends_on: "2027-01-01" });
    expect(edited.after.group_ids).toEqual([G1, G2]);
    const fewer = await updateApproval(seed.orgA, admin, id, { group_ids: [G1] });
    expect(fewer.after.group_ids).toEqual([G1]);
    expect((await failure(updateApproval(seed.orgA, admin, id, { group_ids: [G2] }))).code).toBe(
      "invalid_approval",
    );
  });

  describe("another organization's, a hidden and a missing id", () => {
    it("give one refusal for a use case", async () => {
      const { id } = await approve();
      const viewer = { userId: await addUser(seed.orgA, REVIEWER), role: "Reviewer" };
      const own = await createTestProject(seed.orgA, viewer.userId);
      const foreign = await createTestProject(seed.orgB, seed.userB);
      const hidden = await createTestProject(seed.orgA, seed.userA);
      // The refusal does not depend on the purpose, which would tell them apart.
      const prohibited = await createPurpose(seed.orgA, { name: "B", rule: "prohibited" });
      for (const project_id of [hidden, foreign, MISSING]) {
        for (const work of [
          createApproval(seed.orgA, viewer, input({ project_id })),
          createApproval(seed.orgA, viewer, input({ project_id, purpose_id: prohibited.id })),
          updateApproval(seed.orgA, viewer, id, { project_id }),
        ]) {
          expect(await failure(work)).toMatchObject({ status: 400, code: "invalid_use_case" });
        }
      }
      expect((await stored()).map((row) => row.project_id)).toEqual([project]);
      expect(await links()).toHaveLength(1);

      await createApproval(seed.orgA, viewer, input({ project_id: own }));
      const titles = (await listApprovals(seed.orgA, viewer)).map(({ use_case }) => use_case);
      expect(titles).toContainEqual({ id: project, uc_id: "UC-1", title: null });
      expect(titles).toContainEqual(
        expect.objectContaining({ id: own, title: expect.any(String) }),
      );
    });

    it("give one refusal for a purpose and for an approval", async () => {
      const { id } = await approve();
      const theirs = await createPurpose(seed.orgB, { name: "Theirs" });
      for (const purpose_id of [theirs.id, MISSING]) {
        for (const work of [
          approve({ purpose_id }),
          updateApproval(seed.orgA, admin, id, { purpose_id }),
        ]) {
          expect(await failure(work)).toMatchObject({ status: 404, code: "purpose_not_found" });
        }
      }
      const other = { userId: seed.userB, role: "Admin" };
      for (const missing of [id, MISSING]) {
        for (const work of [
          updateApproval(seed.orgB, other, missing, { ends_on: null }),
          deleteApproval(seed.orgB, missing),
        ]) {
          expect(await failure(work)).toMatchObject({ status: 404, code: "approval_not_found" });
        }
      }
      expect(await stored()).toHaveLength(1);
      await deleteApproval(seed.orgA, id);
      expect(await stored()).toEqual([]);
      expect(await links()).toHaveLength(1);
    });

    it("are neither shown nor used when a row points at one", async () => {
      const foreign = await createTestProject(seed.orgB, seed.userB);
      const theirs = await createPurpose(seed.orgB, { name: "Theirs" });
      for (const [purposeId, projectId] of [
        [purpose, foreign],
        [theirs.id, project],
      ]) {
        await exec(
          `INSERT INTO copilot_usage_approvals (organization_id, purpose_id, project_id, starts_on)
           VALUES (:orgId, :purposeId, :projectId, '2020-01-01')`,
          { orgId: seed.orgA, purposeId, projectId },
        );
      }
      expect(await seen()).toBeNull();
    });
  });

  it("changes every field, and links the new use case", async () => {
    await connectWithTeams();
    const { id } = await approve();
    const [old] = await listApprovals(seed.orgA, admin);
    const other = await createTestProject(seed.orgA, seed.userA, { project_title: "Pay" });
    const purpose_id = (await createPurpose(seed.orgA, { name: "B" })).id;
    const changes = { group_ids: [G2], starts_on: "2030-01-01", ends_on: "2030-12-31" };
    const values = { id, purpose_id, ...changes };
    expect(
      await updateApproval(seed.orgA, admin, id, { ...changes, purpose_id, project_id: other }),
    ).toEqual({
      before: {
        id,
        purpose_id: old.purpose_id,
        use_case: { id: project },
        group_ids: null,
        ...DATES,
      },
      after: {
        ...values,
        use_case: { id: other, uc_id: expect.any(String), title: "Pay" },
        state: "upcoming",
      },
    });
    expect(await links()).toHaveLength(2);
    // What a deletion answers is for the event log: no title, and not who recorded it.
    expect(await deleteApproval(seed.orgA, id)).toEqual({ ...values, use_case: { id: other } });
  });

  describe("next to a deletion", () => {
    /** Locks a row as its deletion does, lets the save run into it, then deletes the row. */
    async function during(
      lock: string,
      id: number,
      remove: (t: Transaction) => Promise<unknown>,
      save: () => Promise<unknown>,
    ): Promise<string> {
      let saving!: Promise<string>;
      await sequelize.transaction(async (t) => {
        await sequelize.query(`${lock} FOR UPDATE`, { replacements: { id }, transaction: t });
        saving = save().then(
          () => "saved",
          (error) => error.code ?? error.message,
        );
        await new Promise((resolve) => setTimeout(resolve, 300));
        await remove(t);
      });
      return saving;
    }

    it("of the use case, the app or the purpose, refuses the save without a deadlock", async () => {
      const { id } = await approve();
      const other = await createTestProject(seed.orgA, seed.userA);
      const spare = (await createPurpose(seed.orgA, { name: "B" })).id;
      const project_id = other;
      const removeProject = (t: Transaction) => deleteProjectByIdQuery(other, seed.orgA, t);
      expect(
        await during(`SELECT id FROM projects WHERE id = :id`, other, removeProject, () =>
          approve({ project_id }),
        ),
      ).toBe("invalid_use_case");

      const removePurpose = (t: Transaction) =>
        sequelize.query(`DELETE FROM copilot_usage_purposes WHERE id = :spare`, {
          replacements: { spare },
          transaction: t,
        });
      expect(
        await during(
          `SELECT id FROM copilot_usage_purposes WHERE id = :id`,
          spare,
          removePurpose,
          () => updateApproval(seed.orgA, admin, id, { purpose_id: spare }),
        ),
      ).toBe("purpose_not_found");

      const removeApp = (t: Transaction) => deleteAiAppByIdQuery(app, seed.orgA, t);
      expect(
        await during(`SELECT id FROM ai_apps WHERE id = :id`, app, removeApp, () => approve()),
      ).toBe("no_ai_app");
      expect(await stored()).toHaveLength(1);
    });

    /**
     * Runs the deletion up to the statement that deletes the account, lets the save run into
     * it, then goes on. Answers how both ended.
     */
    async function beforeAccountGoes(
      remove: (t: Transaction) => Promise<unknown>,
      save: () => Promise<unknown>,
    ): Promise<string[]> {
      const outcome = (work: Promise<unknown>) =>
        work.then(
          () => "done",
          (error) => error.code ?? error.message,
        );
      const query = sequelize.query.bind(sequelize) as (...args: unknown[]) => Promise<unknown>;
      let saving: Promise<string> | undefined;
      const spy = jest.spyOn(sequelize, "query").mockImplementation((async (...args: unknown[]) => {
        if (!saving && /^\s*DELETE FROM users/.test(String(args[0]))) {
          saving = outcome(save());
          await Promise.race([saving, new Promise((resolve) => setTimeout(resolve, 500))]);
        }
        return query(...args);
      }) as any);
      try {
        const removed = await outcome(sequelize.transaction(remove));
        return [removed, (await saving) ?? "not started"];
      } finally {
        spy.mockRestore();
      }
    }

    describe("of the account of the person who saves", () => {
      let leaver: { userId: number; role: string };
      let own: number;
      const removal = (t: Transaction) =>
        removeUserFromOrganizationQuery(leaver.userId, seed.orgA, t);
      const accountDeletion = (t: Transaction) => deleteUserAccountQuery(leaver.userId, t);
      const create = () => createApproval(seed.orgA, leaver, input());
      const update = () => updateApproval(seed.orgA, leaver, own, { ends_on: "2027-01-01" });

      // Their only organization is this one, and the use case is not linked.
      beforeEach(async () => {
        leaver = { userId: await addUser(seed.orgA, ADMIN), role: "Admin" };
        own = (await create()).id;
        await sequelize.transaction((t) =>
          unlinkUseCaseFromAiAppQuery(app, project, admin, seed.orgA, t),
        );
      });
      afterEach(async () => {
        expect(await rows(`SELECT id FROM users WHERE id = :id`, { id: leaver.userId })).toEqual(
          [],
        );
        expect(await stored()).toEqual([
          expect.objectContaining({ id: own, created_by: null, ends_on: null }),
        ]);
        expect(await links()).toEqual([]);
      });

      it.each([
        ["removing them", "a new approval", removal, create],
        ["removing them", "a change of their own approval", removal, update],
        ["deleting their account", "a new approval", accountDeletion, create],
        ["deleting their account", "a change of their own approval", accountDeletion, update],
      ])("%s refuses %s without a deadlock", async (_removal, _save, remove, save) => {
        expect(await beforeAccountGoes(remove, save)).toEqual(["done", "not_a_member"]);
      });

      it("refuses both saves once they are gone", async () => {
        await sequelize.transaction(removal);
        for (const save of [create, update]) {
          expect(await failure(save())).toMatchObject({ status: 403, code: "not_a_member" });
        }
      });
    });

    it("of the membership of the person who saves, refuses the save", async () => {
      const leaver = await addUser(seed.orgA, ADMIN);
      const save = () => createApproval(seed.orgA, { userId: leaver, role: "Admin" }, input());
      await approve();
      const remove = (t: Transaction) => removeUserFromOrganizationQuery(leaver, seed.orgA, t);
      await exec(
        `INSERT INTO organization_members (organization_id, user_id, role_id)
         VALUES (:orgId, :leaver, :roleId)`,
        { orgId: seed.orgB, leaver, roleId: ADMIN },
      );
      expect(
        await during(
          `SELECT user_id FROM organization_members
            WHERE user_id = :id AND organization_id = ${seed.orgA}`,
          leaver,
          remove,
          save,
        ),
      ).toBe("not_a_member");
      expect((await stored()).map((row) => row.created_by)).toEqual([seed.userA]);
    });

    it("at the same moment, ends in no approval of what was deleted", async () => {
      for (let round = 0; round < 5; round += 1) {
        const projectId = await createTestProject(seed.orgA, seed.userA);
        const results = await Promise.allSettled([
          approve({ project_id: projectId }),
          sequelize.transaction((t) => deleteProjectByIdQuery(projectId, seed.orgA, t)),
        ]);
        expect(results[1].status).toBe("fulfilled");
        if (results[0].status === "rejected") {
          expect(results[0].reason.code).toBe("invalid_use_case");
        }
        expect(await stored()).toEqual([]);
      }
    });
  });
});
