/**
 * Saving a step against a real database: what each outcome leaves behind, changes made while
 * a run is under way, a failure in the middle, and saves and deletions at the same time. Run
 * with RLS_ENFORCEMENT_ENABLED=true and DB_APP_USER set to check the row-level security
 * policies too.
 */

import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import * as approvalsService from "../../extensions/copilot-usage/approvals.service";
import { lockConnection } from "../../extensions/copilot-usage/connection.service";
import { hashKeyFor } from "../../extensions/copilot-usage/credentials.service";
import { interactionHash } from "../../extensions/copilot-usage/hash";
import type { RecognitionResult } from "../../extensions/copilot-usage/outcome";
import {
  listPeopleToRead,
  refreshPeople,
  type PersonToRead,
} from "../../extensions/copilot-usage/people.service";
import {
  createPurpose,
  deletePurpose,
  updatePurpose,
} from "../../extensions/copilot-usage/purposes.service";
import { readPromptResults } from "../../extensions/copilot-usage/results.service";
import {
  saveAttempt,
  saveEarlierFailure,
  saveStep,
  type HandledPrompt,
} from "../../extensions/copilot-usage/saveStep";
import { saveSettings } from "../../extensions/copilot-usage/settings.service";
import { listTeams, saveTeams } from "../../extensions/copilot-usage/teams.service";
import {
  claimRun,
  createRunContext,
  type EngineRunContext,
} from "../../extensions/sync-engine/claim";
import { RunSupersededError } from "../../extensions/sync-engine/errors";
import { registerAllSyncProviders } from "../../extensions/sync-engine/providers";
import { getSyncProvider } from "../../extensions/sync-engine/registry";
import { decrypt } from "../../utils/encryption.utils";
import { deleteProjectByIdQuery } from "../../utils/project.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { createTestProject } from "../factories";
import { cleanupDatabase, seedTwoOrgsAndUsers, type TwoOrgsSeed } from "./helpers";

jest.setTimeout(60_000);

const KEY = "copilot-usage";
const TENANT = "aaaaaaaa-1111-4111-8111-111111111111";
const G1 = "cccccccc-0000-4000-8000-000000000001";
const G2 = "cccccccc-0000-4000-8000-000000000002";
const user = (n: number) => `dddddddd-0000-4000-8000-${String(n).padStart(12, "0")}`;
const COVERED = new Date("2026-03-01T08:00:00Z");
/** The prompts are of 9 March, the run is on 10 March. */
const SENT_AT = "2026-03-09T23:30:00Z";
const WATERMARK = new Date("2026-03-09T23:45:00Z");
const NOW = new Date("2026-03-10T00:30:00Z");
const TODAY = "2026-03-10";

type Row = Record<string, any>;

const rows = (sql: string, replacements: Row = {}) =>
  sequelize.query(sql, { replacements, type: QueryTypes.SELECT }) as Promise<Row[]>;
const exec = (sql: string, replacements: Row = {}) => sequelize.query(sql, { replacements });
const inTransaction = <T>(orgId: number, work: (t: Transaction) => Promise<T>): Promise<T> =>
  inOrganizationQueryScope(orgId, () => sequelize.transaction(work));
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until this many connections to the test database wait for a lock. */
async function waiters(wanted: number): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const [{ n }] = await rows(
      `SELECT count(DISTINCT l.pid)::int AS n FROM pg_locks l
         JOIN pg_stat_activity a ON a.pid = l.pid
        WHERE NOT l.granted AND a.datname = current_database()`,
    );
    if (n >= wanted) return;
    await pause(25);
  }
  throw new Error(`Fewer than ${wanted} connections wait for a lock`);
}

/** Keeps a rejection from being reported before the test looks at it. */
const settled = <T>(promise: Promise<T>) => Promise.allSettled([promise]).then(([r]) => r);

describe("copilot usage: saving a step", () => {
  let seed: TwoOrgsSeed;
  let org: number;
  let ctx: EngineRunContext;
  let people: PersonToRead[];
  let hashKey: string;
  let prohibited: number;
  let approvable: number;
  let project: number;
  let made: number;

  const names = (purposeId: number | null, values: Row = {}): RecognitionResult => ({
    checked: true,
    purposeId,
    clear: true,
    aboutRealPeople: "yes",
    reason: "states_purpose",
    ...values,
  });
  const prompt = (
    result: RecognitionResult,
    values: Partial<HandledPrompt> = {},
  ): HandledPrompt => {
    made += 1;
    return {
      id: `interaction-${made}`,
      createdAt: SENT_AT,
      appClass: "Word",
      result,
      sent: true,
      ...values,
    };
  };
  const likely = () => prompt(names(prohibited));

  const save = (handled: HandledPrompt[], values: Partial<Parameters<typeof saveStep>[1]> = {}) =>
    saveStep(ctx, {
      tenantId: TENANT,
      hashKey,
      person: people[0],
      handled,
      watermark: WATERMARK,
      lastResult: "read",
      now: NOW,
      ...values,
    } as Parameters<typeof saveStep>[1]);

  const table = (name: string) => rows(`SELECT * FROM copilot_usage_${name} ORDER BY id`);
  const person = async (index = 0) =>
    (await rows(`SELECT * FROM copilot_usage_people WHERE id = :id`, { id: people[index].id }))[0];
  /** Everything a step can write. */
  const everything = async () => ({
    processed: await table("processed"),
    findings: await table("findings"),
    occurrences: await table("occurrences"),
    stats: await table("daily_stats"),
    approved: await table("approved_daily"),
    people: await table("people"),
  });

  const approve = async (values: Row = {}): Promise<number> =>
    (
      await approvalsService.createApproval(
        org,
        { userId: seed.userA, role: "Admin" },
        {
          purpose_id: approvable,
          project_id: project,
          group_ids: null,
          starts_on: "2026-01-01",
          ends_on: null,
          ...values,
        },
      )
    ).id;
  const addPurpose = async (orgId: number, name: string, rule: string): Promise<number> => {
    const { id } = await createPurpose(orgId, { name, rule, description: "About this use" });
    await exec(`UPDATE copilot_usage_purposes SET enabled = true WHERE id = :id`, { id });
    return id;
  };
  const deleteUseCase = () => inTransaction(org, (t) => deleteProjectByIdQuery(project, org, t));

  /** Runs `work` while another save holds the connection, which lets go when it is done. */
  const whileConnectionIsHeld = (work: (t: Transaction) => Promise<unknown>) =>
    inTransaction(org, async (t) => {
      await lockConnection(org, t);
      await work(t);
    });

  beforeAll(() => {
    process.env.COPILOT_USAGE_HASH_KEY = "placeholder-hash-key";
    registerAllSyncProviders();
  });

  beforeEach(async () => {
    made = 0;
    await cleanupDatabase();
    await exec(`DELETE FROM copilot_usage_connections`);
    await exec(`DELETE FROM extension_sync_runs`);
    seed = await seedTwoOrgsAndUsers();
    org = seed.orgA;
    const [{ id: app }] = await rows(
      `INSERT INTO ai_apps (organization_id, name) VALUES (:org, 'Copilot') RETURNING id`,
      { org },
    );
    await saveSettings(org, { ai_app_id: app });
    await exec(
      `UPDATE copilot_usage_connections SET status = 'active', tenant_id = :TENANT
        WHERE organization_id = :org`,
      { org, TENANT },
    );
    await saveTeams(org, [
      { group_id: G1, name: "One" },
      { group_id: G2, name: "Two" },
    ]);
    const [one] = await listTeams(org);
    hashKey = await hashKeyFor(org);
    await inTransaction(org, (transaction) =>
      refreshPeople({
        orgId: org,
        tenantId: TENANT,
        hashKey,
        members: [{ team: one, userIds: [user(1), user(2), user(3)] }],
        now: COVERED,
        transaction,
      }),
    );
    people = await listPeopleToRead(org);
    prohibited = await addPurpose(org, "Emotion reading", "prohibited");
    approvable = await addPurpose(org, "Screening", "needs_approval");
    project = await createTestProject(org, seed.userA);
    ctx = createRunContext(getSyncProvider(KEY), await claimRun(KEY, org, "manual", null), null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    ctx.dispose();
  });
  afterAll(cleanupDatabase);

  describe("earlier prompts", () => {
    const saveEarlier = (given: HandledPrompt[], before: Date, handled: string[] = []) =>
      saveStep(ctx, {
        tenantId: TENANT,
        hashKey,
        person: people[0],
        handled: given,
        earlier: { before, handled },
        now: NOW,
      });
    const FAR = new Date("2026-02-01T08:00:00Z");
    const NEAR = new Date("2026-02-20T08:00:00Z");

    it("move only their own progress, and only back", async () => {
      const start = await person();
      expect(start.earlier_before).toEqual(COVERED);
      await saveEarlier([prompt(names(null))], NEAR, ["a".repeat(64)]);
      const saved = await person();
      expect(saved).toMatchObject({ earlier_before: NEAR, earlier_handled: ["a".repeat(64)] });
      for (const column of ["watermark", "covered_since", "last_tried_at", "last_result"]) {
        expect([column, saved[column]]).toEqual([column, start[column]]);
      }
      await saveEarlier([], FAR);
      await saveEarlier([], NEAR);
      expect(await person()).toMatchObject({ earlier_before: FAR, earlier_handled: [] });
    });

    it("count the runs in which the model failed, until something is done", async () => {
      const start = await person();
      expect(start.earlier_failed_runs).toBe(0);
      await saveEarlierFailure(ctx, { person: people[0] });
      await saveEarlierFailure(ctx, { person: people[0] });
      expect(await person()).toMatchObject({
        earlier_failed_runs: 2,
        earlier_before: start.earlier_before,
        watermark: start.watermark,
        last_result: start.last_result,
      });
      await save([prompt(names(null))]);
      expect((await person()).earlier_failed_runs).toBe(2);
      await saveEarlier([prompt(names(null))], NEAR);
      expect((await person()).earlier_failed_runs).toBe(0);
    });

    it("count no failed run once the claim is lost", async () => {
      jest.spyOn(ctx, "assertOwned").mockRejectedValue(new RunSupersededError(1));
      await expect(saveEarlierFailure(ctx, { person: people[0] })).rejects.toThrow(
        RunSupersededError,
      );
      expect((await person()).earlier_failed_runs).toBe(0);
    });

    it("give a person without earlier time none", async () => {
      await exec(`UPDATE copilot_usage_people SET earlier_before = NULL`);
      await saveEarlier([], FAR);
      expect((await person()).earlier_before).toBeNull();
    });

    it("are kept from their check on, and others from the prompt on", async () => {
      await saveEarlier([likely()], FAR);
      await save([likely()]);
      const { occurrences } = await everything();
      expect(occurrences.map((row) => row.kept_from)).toEqual([NOW, null]);
    });

    it("are counted once, also when a step is saved twice", async () => {
      const given = [prompt(names(null)), prompt(names(null))];
      expect(await saveEarlier(given, FAR)).toMatchObject({ counts: { read: 2 } });
      expect(await saveEarlier(given, FAR)).toMatchObject({ counts: { read: 0 } });
      expect((await everything()).stats).toEqual([
        expect.objectContaining({ day: TODAY, prompts_read: 2 }),
      ]);
    });
  });

  describe("outcomes", () => {
    it.each([
      ["no sensitive use", () => names(null)],
      ["not about real people", () => names(prohibited, { aboutRealPeople: "no" })],
    ])("%s leaves only a hash and counts", async (_name, result) => {
      const given = prompt(result());
      expect(await save([given])).toEqual({
        saved: true,
        counts: { read: 1, checked: 1, notChecked: 0 },
      });
      const after = await everything();
      expect(after.processed).toEqual([
        expect.objectContaining({
          organization_id: org,
          interaction_hash: interactionHash(hashKey, TENANT, people[0].userId, given.id),
          handled_at: NOW,
        }),
      ]);
      expect(after.stats).toEqual([
        expect.objectContaining({
          organization_id: org,
          day: TODAY,
          group_id: G1,
          prompts_read: 1,
          prompts_sent: 1,
          prompts_checked: 1,
          prompts_not_checked: 0,
          prompts_approved: 0,
          apps: { Word: 1 },
        }),
      ]);
      expect([after.findings, after.occurrences, after.approved]).toEqual([[], [], []]);
      expect(await person()).toMatchObject({
        watermark: WATERMARK,
        last_tried_at: NOW,
        last_result: "read",
      });
    });

    it("approved adds to the approval under the day of the prompt", async () => {
      const approvalId = await approve();
      const { counts } = await save([
        prompt(names(approvable)),
        prompt(names(approvable, { clear: false })),
        prompt(names(approvable), { createdAt: "2026-03-10T00:10:00Z" }),
      ]);
      expect(counts).toEqual({ read: 3, checked: 3, notChecked: 0 });
      const after = await everything();
      expect(after.approved.map((r) => [r.approval_id, r.group_id, r.day, r.prompts])).toEqual([
        [approvalId, G1, "2026-03-09", 2],
        [approvalId, G1, "2026-03-10", 1],
      ]);
      expect(after.stats).toEqual([
        expect.objectContaining({ day: TODAY, prompts_checked: 3, prompts_approved: 3 }),
      ]);
      expect([after.findings, after.occurrences]).toEqual([[], []]);
    });

    it("likely and unclear store the prompt, and the first opens a finding", async () => {
      const clear = likely();
      const vague = prompt(names(approvable, { clear: false, reason: "asks_for_decision" }), {
        appClass: "Teams",
      });
      expect((await save([clear, vague])).counts).toEqual({ read: 2, checked: 2, notChecked: 0 });
      const { findings, occurrences } = await everything();
      expect(findings).toEqual([
        expect.objectContaining({
          purpose_id: prohibited,
          purpose_name: "Emotion reading",
          rule: "prohibited",
          group_id: G1,
          team_name: "One",
          prompt_count: 1,
          people_count: 1,
        }),
      ]);
      const common = {
        organization_id: org,
        person_id: people[0].id,
        group_id: G1,
        team_name: "One",
        occurred_at: new Date(SENT_AT),
      };
      const find = (id: string) =>
        occurrences.find((row) => decrypt(row.interaction_id_encrypted) === id);
      expect(occurrences).toHaveLength(2);
      expect(find(clear.id)).toMatchObject({
        ...common,
        finding_id: findings[0].id,
        purpose_id: prohibited,
        purpose_name: "Emotion reading",
        rule: "prohibited",
        app_class: "Word",
        certainty: "likely",
        reason_code: "states_purpose",
      });
      expect(find(vague.id)).toMatchObject({
        ...common,
        finding_id: null,
        purpose_id: approvable,
        purpose_name: "Screening",
        rule: "needs_approval",
        app_class: "Teams",
        certainty: "unclear",
        reason_code: "asks_for_decision",
      });
    });

    it("not checked leaves a hash and counts, also for one that was too old to send", async () => {
      const { counts } = await save([
        prompt({ checked: false }),
        prompt({ checked: false }, { sent: false, appClass: "Teams" }),
        prompt(names(null)),
      ]);
      expect(counts).toEqual({ read: 3, checked: 1, notChecked: 2 });
      const after = await everything();
      expect(after.processed.map((row) => row.checked)).toEqual([false, false, true]);
      expect(after.stats).toEqual([
        expect.objectContaining({
          prompts_read: 3,
          prompts_sent: 2,
          prompts_checked: 1,
          prompts_not_checked: 2,
          apps: { Word: 2, Teams: 1 },
        }),
      ]);
      expect(after.occurrences).toEqual([]);
    });

    it("a use of another organization counts as not checked", async () => {
      const theirs = await addPurpose(seed.orgB, "Emotion reading", "prohibited");
      expect((await save([prompt(names(theirs))])).counts.notChecked).toBe(1);
      expect(await table("occurrences")).toEqual([]);
    });
  });

  describe("prompts handled before", () => {
    it("are skipped and not counted again", async () => {
      const first = likely();
      await save([first]);
      const again = await save([first, prompt(names(null))]);
      expect(again).toEqual({ saved: true, counts: { read: 1, checked: 1, notChecked: 0 } });
      const after = await everything();
      expect(after.processed).toHaveLength(2);
      expect(after.occurrences).toHaveLength(1);
      expect(after.findings[0].prompt_count).toBe(1);
      expect(after.stats).toEqual([
        expect.objectContaining({ prompts_read: 2, prompts_sent: 2, apps: { Word: 2 } }),
      ]);
    });

    it("an id that comes twice in one step counts once", async () => {
      const twice = likely();
      expect((await save([twice, { ...twice }])).counts.read).toBe(1);
      expect(await table("occurrences")).toHaveLength(1);
      expect(await table("processed")).toHaveLength(1);
    });

    it("the same id of another person is another prompt", async () => {
      const given = likely();
      await save([given]);
      expect((await save([given], { person: people[1] })).counts.read).toBe(1);
      expect((await table("findings"))[0]).toMatchObject({ prompt_count: 2, people_count: 2 });
    });
  });

  describe("the results of single prompts", () => {
    const look = (
      handled: HandledPrompt[],
      { userId = people[0].userId, orgId = org, now = NOW, createdAt = SENT_AT } = {},
    ) =>
      inOrganizationQueryScope(orgId, () =>
        readPromptResults(
          orgId,
          TENANT,
          handled.map(({ id }) => ({ userId, id, createdAt })),
          now,
        ),
      );

    it("tell a finding, a possible match, a checked and an unchecked prompt apart", async () => {
      await approve();
      const possible = prompt(names(prohibited, { clear: false }));
      await save([possible]);
      expect(await look([possible])).toEqual([{ status: "possible", purpose: "Emotion reading" }]);

      const clear = likely();
      const others = [prompt(names(approvable)), prompt(names(null)), prompt({ checked: false })];
      const unseen = prompt(names(null));
      await save([clear, ...others]);
      expect(await look([unseen, ...others, clear, possible])).toEqual([
        { status: "not_checked", purpose: null },
        { status: "checked", purpose: null },
        { status: "checked", purpose: null },
        { status: "not_checked", purpose: null },
        { status: "finding", purpose: "Emotion reading" },
        { status: "finding", purpose: "Emotion reading" },
      ]);
    });

    it("finds a flagged prompt whose time Microsoft gives with more digits", async () => {
      const createdAt = "2026-03-09T23:30:00.1234567Z";
      const clear = prompt(names(prohibited), { createdAt });
      await save([clear]);
      expect((await look([clear], { createdAt }))[0].status).toBe("finding");
    });

    it("belong to one person and one organization", async () => {
      const clear = likely();
      await save([clear]);
      expect((await look([clear], { userId: people[1].userId }))[0].status).toBe("not_checked");
      expect((await look([clear], { orgId: seed.orgB }))[0].status).toBe("not_checked");
    });

    it("say nothing about a prompt that was handled before that was noted", async () => {
      const old = prompt(names(null));
      await save([old]);
      await sequelize.query(
        `UPDATE verifywise.copilot_usage_processed SET checked = NULL WHERE organization_id = :org`,
        { replacements: { org } },
      );
      expect(await look([old])).toEqual([{ status: "unknown", purpose: null }]);
    });

    it("say nothing about a prompt whose hash may be gone", async () => {
      const now = new Date("2026-03-18T00:00:00Z");
      expect(await look([prompt(names(null))], { now })).toEqual([
        { status: "unknown", purpose: null },
      ]);
    });
  });

  it("the watermark never moves back", async () => {
    await save([]);
    await save([], { watermark: COVERED });
    expect((await person()).watermark).toEqual(WATERMARK);
    await save([], { watermark: NOW });
    expect((await person()).watermark).toEqual(NOW);
  });

  it("an empty step moves the watermark and counts nothing", async () => {
    expect(await save([], { lastResult: "no_activity" })).toEqual({
      saved: true,
      counts: { read: 0, checked: 0, notChecked: 0 },
    });
    expect(await person()).toMatchObject({
      watermark: WATERMARK,
      last_tried_at: NOW,
      last_result: "no_activity",
    });
    const { people: _people, ...others } = await everything();
    expect(Object.values(others).flat()).toEqual([]);
    expect((await person(1)).last_tried_at).toBeNull();
  });

  it("drops what PostgreSQL cannot store from the app, for the counts too", async () => {
    await save([
      prompt(names(prohibited), { appClass: "Wo\0rd" }),
      prompt(names(prohibited), { appClass: "\ud83dWord\ude00" }),
      prompt(names(null), { appClass: "\ud83d\0\ude00" }),
      prompt(names(null), { appClass: "😀" }),
      prompt(names(null), { appClass: "__proto__" }),
    ]);
    const [{ apps }] = await table("daily_stats");
    expect(Object.entries(apps).sort()).toEqual(
      [
        ["", 1],
        ["Word", 2],
        ["__proto__", 1],
        ["😀", 1],
      ].sort(),
    );
    expect((await table("occurrences")).map((row) => row.app_class)).toEqual(["Word", "Word"]);
  });

  it("stores neither a text given by mistake nor an id in the clear", async () => {
    await approve();
    const texts = { text: "confidential words", reply: "confidential words" };
    const given = [likely(), prompt(names(approvable)), prompt({ checked: false })].map(
      (handled): HandledPrompt => ({ ...handled, ...texts }),
    );
    // @ts-expect-error A handled prompt has no text.
    const typed: HandledPrompt = { ...given[0], text: "confidential words" };
    await save([typed, ...given]);
    const after = JSON.stringify(await everything());
    expect(after).toContain("Emotion reading");
    expect(after).not.toContain("confidential");
    expect(after).not.toContain("interaction-");
    expect(after).not.toContain(people[0].userId);
  });

  describe("changes while a run is under way", () => {
    it("a use that was deleted or turned off gives not checked", async () => {
      await approve();
      const handled = [likely(), prompt(names(approvable))];
      await deletePurpose(org, prohibited);
      await updatePurpose(org, approvable, { enabled: false });
      expect((await save(handled)).counts).toEqual({ read: 2, checked: 0, notChecked: 2 });
      const after = await everything();
      expect([after.findings, after.occurrences, after.approved]).toEqual([[], [], []]);
      expect(after.processed).toHaveLength(2);
    });

    it("a rule that changed to needs approval, with an approval, gives approved", async () => {
      const handled = [likely()];
      await exec(`UPDATE copilot_usage_purposes SET rule = 'needs_approval' WHERE id = :id`, {
        id: prohibited,
      });
      const approvalId = await approve({ purpose_id: prohibited });
      await save(handled);
      expect(await table("approved_daily")).toEqual([
        expect.objectContaining({ approval_id: approvalId, prompts: 1 }),
      ]);
      expect(await table("occurrences")).toEqual([]);
    });

    it("the team is the one the person is in now, with its name of now", async () => {
      await approve({ group_ids: [G1] });
      const handled = [prompt(names(approvable))];
      await exec(`UPDATE copilot_usage_people SET group_id = :G2 WHERE id = :id`, {
        G2,
        id: people[0].id,
      });
      await saveTeams(org, [
        { group_id: G1, name: "One" },
        { group_id: G2, name: "Renamed" },
      ]);
      await save(handled);
      // The approval is for the team the person was in when the run started.
      expect(await table("occurrences")).toEqual([
        expect.objectContaining({ group_id: G2, team_name: "Renamed" }),
      ]);
      expect((await table("daily_stats")).map((row) => row.group_id)).toEqual([G2]);
    });

    it.each<[string, () => Promise<unknown>]>([
      ["is gone", () => exec(`DELETE FROM copilot_usage_people WHERE id = :id`, people[0])],
      ["is in no team any more", () => saveTeams(org, [{ group_id: G2, name: "Two" }])],
      [
        "has a team that is gone",
        () => exec(`DELETE FROM copilot_usage_teams WHERE group_id = :G1`, { G1 }),
      ],
    ])("nothing is written when the person %s", async (_name, change) => {
      const handled = [likely()];
      await change();
      const before = await everything();
      expect(await save(handled)).toEqual({
        saved: false,
        counts: { read: 0, checked: 0, notChecked: 0 },
      });
      await saveAttempt(ctx, { person: people[0], result: "failed", now: NOW });
      expect(await everything()).toEqual(before);
    });

    it("nothing is written when the claim is lost", async () => {
      const before = await everything();
      await exec(`UPDATE extension_sync_runs SET status = 'abandoned', completed_at = now()`);
      await expect(save([likely()])).rejects.toBeInstanceOf(RunSupersededError);
      await expect(
        saveAttempt(ctx, { person: people[0], result: "failed", now: NOW }),
      ).rejects.toBeInstanceOf(RunSupersededError);
      expect(await everything()).toEqual(before);
    });

    it("a team removed while the save waits leaves nothing written", async () => {
      let saving: ReturnType<typeof save> | undefined;
      await whileConnectionIsHeld(async (transaction) => {
        saving = save([likely()]);
        await waiters(1);
        const on = { replacements: { org, G1 }, transaction };
        await sequelize.query(`DELETE FROM copilot_usage_teams WHERE group_id = :G1`, on);
        await sequelize.query(
          `UPDATE copilot_usage_people SET group_id = NULL, covered_since = NULL, watermark = NULL
            WHERE organization_id = :org`,
          on,
        );
      });
      expect((await saving)?.saved).toBe(false);
      expect(await table("processed")).toEqual([]);
      expect((await person()).watermark).toBeNull();
    });
  });

  it("an error in the last write undoes the whole step", async () => {
    await approve();
    const before = await everything();
    const handled = [likely(), prompt(names(approvable)), prompt(names(null))];
    // The person is written last, and the database refuses this result.
    await expect(save(handled, { lastResult: "unknown" as "read" })).rejects.toThrow(
      "copilot_usage_people_result_chk",
    );
    expect(await everything()).toEqual(before);
    // Nothing is remembered as handled, so the next run saves all of it.
    expect((await save(handled)).counts.read).toBe(3);
  });

  describe("saveAttempt", () => {
    it.each(["not_readable", "failed"] as const)("%s moves no watermark", async (result) => {
      const before = await everything();
      await saveAttempt(ctx, { person: people[0], result, now: NOW });
      const after = await everything();
      expect(after.people[0]).toEqual({
        ...before.people[0],
        last_tried_at: NOW,
        last_result: result,
        updated_at: expect.any(Date),
      });
      expect({ ...after, people: after.people.slice(1) }).toEqual({
        ...before,
        people: before.people.slice(1),
      });
    });
  });

  describe("at the same time", () => {
    it("three people with a likely prompt each give one finding with three prompts", async () => {
      let saves: Array<ReturnType<typeof save>> = [];
      // All three wait for the sensitive use, then go on together.
      await inTransaction(org, async (transaction) => {
        await sequelize.query(`SELECT id FROM copilot_usage_purposes WHERE id = :id FOR UPDATE`, {
          replacements: { id: prohibited },
          transaction,
        });
        saves = people.map((one) => save([likely()], { person: one }));
        saves.forEach((one) => void settled(one));
        await waiters(3);
      });
      expect((await Promise.all(saves)).map((one) => one.saved)).toEqual([true, true, true]);
      const after = await everything();
      expect(after.findings).toEqual([
        expect.objectContaining({ prompt_count: 3, people_count: 3, status: "open" }),
      ]);
      expect(after.occurrences.map((row) => row.finding_id)).toEqual(
        Array(3).fill(after.findings[0].id),
      );
      expect(after.stats).toEqual([
        expect.objectContaining({ prompts_read: 3, apps: { Word: 3 } }),
      ]);
    });

    it("a use deleted during the save is deleted after it, and its finding is closed", async () => {
      let both: Promise<PromiseSettledResult<unknown>[]> | undefined;
      await whileConnectionIsHeld(async () => {
        const saving = save([likely()]);
        void settled(saving);
        await waiters(1);
        both = Promise.allSettled([saving, deletePurpose(org, prohibited)]);
        await waiters(2);
      });
      expect(await both).toEqual([
        expect.objectContaining({ status: "fulfilled" }),
        expect.objectContaining({ status: "fulfilled" }),
      ]);
      expect(await table("findings")).toEqual([
        expect.objectContaining({
          purpose_id: null,
          status: "closed",
          outcome: "purpose_deleted",
          prompt_count: 1,
        }),
      ]);
    });

    it("a use whose deletion came first gives not checked", async () => {
      let both: Promise<PromiseSettledResult<unknown>[]> | undefined;
      await whileConnectionIsHeld(async () => {
        const deleting = deletePurpose(org, prohibited);
        void settled(deleting);
        await waiters(1);
        both = Promise.allSettled([deleting, save([likely()])]);
        await waiters(2);
      });
      expect((await both)?.[0].status).toBe("fulfilled");
      expect((await both)?.[1]).toMatchObject({
        status: "fulfilled",
        value: { saved: true, counts: { read: 1, checked: 0, notChecked: 1 } },
      });
      expect(await table("findings")).toEqual([]);
    });

    it.each(["the approval", "the approved use case"])(
      "%s deleted while the save waits for its turn no longer counts",
      async (deleted) => {
        const approvalId = await approve();
        let deleting: Promise<unknown> | undefined;
        let saving: ReturnType<typeof save> | undefined;
        await whileConnectionIsHeld(async () => {
          if (deleted === "the approval") {
            // This deletion takes its turn on the connection too, before the save.
            deleting = approvalsService.deleteApproval(org, approvalId);
            void settled(deleting);
            await waiters(1);
            saving = save([prompt(names(approvable))]);
            void settled(saving);
            await waiters(2);
          } else {
            saving = save([prompt(names(approvable))]);
            void settled(saving);
            await waiters(1);
            // The save holds no approval yet, so this deletion does not wait for it.
            await deleteUseCase();
          }
        });
        await deleting;
        expect((await saving)?.counts).toEqual({ read: 1, checked: 1, notChecked: 0 });
        expect(await table("approved_daily")).toEqual([]);
        expect(await table("occurrences")).toEqual([
          expect.objectContaining({ purpose_id: approvable, certainty: "likely" }),
        ]);
        expect((await table("daily_stats"))[0].prompts_approved).toBe(0);
      },
    );

    it("a use turned off during the save is turned off after it", async () => {
      let both: Promise<[PromiseSettledResult<unknown>, PromiseSettledResult<unknown>]> | undefined;
      let turnedOff = false;
      await whileConnectionIsHeld(async () => {
        const saving = save([likely(), likely()]);
        void settled(saving);
        await waiters(1);
        const turningOff = updatePurpose(org, prohibited, { enabled: false }).then(() => {
          turnedOff = true;
        });
        both = Promise.allSettled([saving, turningOff]);
        await Promise.race([settled(turningOff), waiters(2)]);
        // The save has read the use as on, so it must stay on until the prompts are stored.
        expect(turnedOff).toBe(false);
      });
      expect(await both).toEqual([
        {
          status: "fulfilled",
          value: { saved: true, counts: { read: 2, checked: 2, notChecked: 0 } },
        },
        { status: "fulfilled", value: undefined },
      ]);
      expect(turnedOff).toBe(true);
      expect(await table("findings")).toEqual([
        expect.objectContaining({ purpose_id: prohibited, prompt_count: 2 }),
      ]);
    });

    it("a use being turned off when the save comes flags nobody", async () => {
      const query = sequelize.query.bind(sequelize) as (...args: unknown[]) => Promise<unknown>;
      let saving: ReturnType<typeof save> | undefined;
      // Starts the save when the use is written as off but not committed yet.
      jest.spyOn(sequelize, "query").mockImplementation((async (...args: unknown[]) => {
        const result = await query(...args);
        if (!saving && String(args[0]).startsWith("UPDATE copilot_usage_purposes")) {
          saving = save([likely(), likely()]);
          await Promise.race([settled(saving), waiters(1)]);
        }
        return result;
      }) as unknown as typeof sequelize.query);
      await updatePurpose(org, prohibited, { enabled: false });
      expect(await saving).toEqual({
        saved: true,
        counts: { read: 2, checked: 0, notChecked: 2 },
      });
      expect(await table("occurrences")).toEqual([]);
      expect(await table("findings")).toEqual([]);
    });

    it("an approval made while the save waits counts, and cannot go before the save ends", async () => {
      const load = approvalsService.loadApprovalsForCheck;
      let removing: Promise<unknown> | undefined;
      jest
        .spyOn(approvalsService, "loadApprovalsForCheck")
        .mockImplementation(async (orgId, transaction) => {
          const approvals = await load(orgId, transaction);
          removing = approvalsService.deleteApproval(org, approvals[0].id);
          await Promise.race([settled(removing), waiters(1)]);
          return approvals;
        });
      // Linked already, so the approval below is usable.
      await approvalsService.deleteApproval(org, await approve());
      let saving: ReturnType<typeof save> | undefined;
      await whileConnectionIsHeld(async (transaction) => {
        saving = save([prompt(names(approvable))]);
        void settled(saving);
        await waiters(1);
        await sequelize.query(
          `INSERT INTO copilot_usage_approvals (organization_id, purpose_id, project_id, starts_on)
           VALUES (:org, :approvable, :project, '2026-01-01')`,
          { replacements: { org, approvable, project }, transaction },
        );
      });
      expect((await saving)?.saved).toBe(true);
      await removing;
      expect(await table("occurrences")).toEqual([]);
      expect((await table("daily_stats"))[0].prompts_approved).toBe(1);
    });

    it.each<[string, (approvalId: number) => Promise<unknown>]>([
      ["the sensitive use", () => deletePurpose(org, approvable)],
      ["its approval", (approvalId) => approvalsService.deleteApproval(org, approvalId)],
      ["the approved use case", () => deleteUseCase()],
    ])("three saves and the deletion of %s all succeed", async (_name, remove) => {
      const approvalId = await approve();
      for (let round = 0; round < 5; round += 1) {
        const work = people.map((one) =>
          save([prompt(names(approvable)), likely()], { person: one }),
        );
        const results = await Promise.allSettled(
          round === 2 ? [...work.slice(0, 1), remove(approvalId), ...work.slice(1)] : work,
        );
        expect(results.filter((one) => one.status === "rejected")).toEqual([]);
      }
      const [{ prompts_read, prompts_checked, prompts_not_checked }] = await table("daily_stats");
      expect(prompts_read).toBe(30);
      expect(prompts_checked + prompts_not_checked).toBe(30);
      expect(await table("processed")).toHaveLength(30);
    });
  });
});
