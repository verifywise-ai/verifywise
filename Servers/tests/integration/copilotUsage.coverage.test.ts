/**
 * What the Overview tab is told, and who may open it, against a real database. Run with
 * RLS_ENFORCEMENT_ENABLED=true and DB_APP_USER set to check the row-level security policies too.
 */

// First, so that its stand-in for the audit ledger is the one this file sees.
import "./setup";
import { sequelize } from "../../database/db";
import { disconnect } from "../../extensions/copilot-usage/connection.service";
import { refreshPeople } from "../../extensions/copilot-usage/people.service";
import { isCurrentReviewer, saveReviewers } from "../../extensions/copilot-usage/settings.service";
import { getCoverage } from "../../extensions/copilot-usage/stats.service";
import { listTeams } from "../../extensions/copilot-usage/teams.service";
import { registerAllSyncProviders } from "../../extensions/sync-engine/providers";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { cleanupDatabase } from "./helpers";
import {
  Clock,
  copilotPrompt,
  exec,
  FakeGraph,
  FakeModel,
  G1,
  G2,
  graphError,
  KEY,
  rows,
  runSync,
  seedReadyOrganization,
  serves,
  setCopilotEnvironment,
  TENANT,
  user,
  type ReadyOrganization,
  type Row,
} from "./copilotUsage.syncFixtures";

jest.setTimeout(60_000);

/** In Toronto it is still 27 April, in Auckland 28 April in the afternoon. */
const NOW = new Date("2026-04-28T02:00:00Z");
const CONNECTED = "2026-04-01T00:00:00Z";
const FORMER = "cccccccc-0000-4000-8000-000000000009";
const G3 = "cccccccc-0000-4000-8000-000000000003";

let made = 0;

/** People of one team, all with the same result. Without one they were not tried yet. */
async function addPeople(
  org: number,
  count: number,
  result: string | null,
  { group = G1 as string | null, at = "2026-04-28T01:00:00Z" } = {},
): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    made += 1;
    await exec(
      `INSERT INTO copilot_usage_people
         (organization_id, person_hash, user_id_encrypted, name_encrypted, group_id, last_result,
          last_tried_at)
       VALUES (:org, lpad(:made, 64, '0'), 'secret-person', 'secret-name', :group, :result, :at)`,
      { org, made: String(made), group, result, at: result && at },
    );
  }
}

async function addStats(org: number, day: string, values: Row = {}): Promise<void> {
  const { apps = {}, ...counts } = values;
  await exec(
    `INSERT INTO copilot_usage_daily_stats
       (organization_id, day, group_id, prompts_read, prompts_checked, prompts_not_checked,
        people_covered, apps)
     VALUES (:org, :day, :group, :read, :checked, :notChecked, :covered, CAST(:apps AS jsonb))`,
    {
      org,
      day,
      group: G1,
      read: 0,
      checked: 0,
      notChecked: 0,
      covered: null,
      ...counts,
      apps: JSON.stringify(apps),
    },
  );
}

const addRun = (org: number, values: Row = {}) =>
  exec(
    `INSERT INTO extension_sync_runs
       (organization_id, extension_key, kind, status, code, started_at, completed_at)
     VALUES (:org, :key, :kind, :status, :code, :start, :end)`,
    {
      org,
      key: KEY,
      kind: "scheduled",
      status: "completed",
      code: null,
      start: "2026-04-28T01:00:00Z",
      end: "2026-04-28T01:30:00Z",
      ...values,
    },
  );

const addFinding = (org: number, status: "open" | "closed", group = G1) =>
  exec(
    `INSERT INTO copilot_usage_findings
       (organization_id, purpose_name, rule, group_id, team_name, status, first_seen_at,
        last_seen_at, closed_at)
     VALUES (:org, 'secret-use', 'prohibited', :group, 'One', :status, now(), now(),
        CASE WHEN :status = 'closed' THEN now() END)`,
    { org, status, group },
  );

const addTeam = (org: number, group: string, name: string, notFound = false) =>
  exec(
    `INSERT INTO copilot_usage_teams (organization_id, group_id, name, position, not_found)
     VALUES (:org, :group, :name, 5, :notFound)`,
    { org, group, name, notFound },
  );

const hideNames = (org: number) =>
  exec(
    `UPDATE copilot_usage_connections SET show_employee_names = false WHERE organization_id = :org`,
    { org },
  );

const NONE = {
  prompts: { read: 0, checked: 0, not_checked: 0 },
  by_day: [] as unknown[],
  apps: [] as unknown[],
  by_team: [] as unknown[],
  people: null as null,
  people_hidden: false,
  people_rounded: false,
  open_findings: 0,
  earlier_days: 0,
  earlier_left: false,
  earlier_read: false,
  earlier_cut: false,
};

/** The 30 UTC days up to NOW, with these prompts and none on the others. */
const days = (prompts: Record<string, number> = {}, now = NOW) =>
  Array.from({ length: 30 }, (_, i) => {
    const day = new Date(now.getTime() - (29 - i) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return { day, prompts: prompts[day] ?? 0 };
  });

describe("copilot usage coverage", () => {
  let ready: ReadyOrganization;
  let org: number;
  let otherOrg: number;

  beforeAll(() => {
    setCopilotEnvironment();
    registerAllSyncProviders();
  });
  beforeEach(async () => {
    made = 0;
    ready = await seedReadyOrganization();
    org = ready.org;
    await exec(`UPDATE copilot_usage_connections SET connected_at = :CONNECTED`, { CONNECTED });
    [{ id: otherOrg }] = await rows(
      `SELECT id FROM organizations WHERE id <> :org ORDER BY id DESC LIMIT 1`,
      { org },
    );
  });
  afterAll(cleanupDatabase);

  describe("status", () => {
    it("is not set up without a connection row", async () => {
      expect(await getCoverage(otherOrg, NOW)).toEqual({
        status: "not_set_up",
        last_finished_at: null,
        last_run_code: null,
        last_check_failed: false,
        automatic_checks: false,
        days: 30,
        ...NONE,
        by_day: days(),
        teams_not_found: [],
      });
    });

    it.each([
      ["a connection", `UPDATE copilot_usage_connections SET connected_at = NULL`],
      ["a team", `DELETE FROM copilot_usage_teams`],
      ["a sensitive use that is on", `UPDATE copilot_usage_purposes SET enabled = false`],
    ])("is not set up without %s, and keeps the numbers there are", async (_name, sql) => {
      await addRun(org);
      await addStats(org, "2026-04-28", { read: 3, checked: 2, notChecked: 1 });
      await addFinding(org, "open");
      await exec(sql);
      expect(await getCoverage(org, NOW)).toMatchObject({
        status: "not_set_up",
        prompts: { read: 3, checked: 2, not_checked: 1 },
        open_findings: 1,
      });
    });

    it.each<[string, Row | null]>([
      ["without a run", null],
      ["with a failed run", { status: "failed" }],
      ["with a run under way", { status: "started", end: null }],
      ["with a disconnect", { kind: "disconnect" }],
      [
        "with a run of an earlier connection",
        { start: "2026-03-31T22:00Z", end: "2026-03-31T23:00Z" },
      ],
      ["with a run of another extension", { key: "mlflow" }],
    ])("waits %s, and gives no numbers", async (_name, run) => {
      if (run?.status === "started") {
        await exec(
          `INSERT INTO extension_sync_runs (organization_id, extension_key, kind, status, run_token)
           VALUES (:org, :KEY, 'scheduled', 'started', 'token')`,
          { org, KEY },
        );
      } else if (run) await addRun(org, run);
      // The run of the other organization does not count either.
      await addRun(otherOrg);
      await addStats(org, "2026-04-28", { read: 3, checked: 3, covered: 5, apps: { Word: 3 } });
      await addPeople(org, 5, "read");
      await addFinding(org, "open");
      expect(await getCoverage(org, NOW)).toEqual({
        status: "waiting",
        last_finished_at: null,
        last_run_code: null,
        last_check_failed: run?.status === "failed",
        automatic_checks: false,
        days: 30,
        ...NONE,
        teams_not_found: [],
      });
    });

    it("is ready after a completed run, also when a later one failed", async () => {
      await addRun(org, { end: "2026-04-28T01:10:00Z" });
      await addRun(org, { end: "2026-04-28T01:20:00Z", kind: "manual" });
      await addRun(org, { end: "2026-04-28T01:50:00Z", status: "failed" });
      expect(await getCoverage(org, NOW)).toMatchObject({
        status: "ready",
        last_finished_at: "2026-04-28T01:20:00.000Z",
      });
    });
  });

  it.each(["daily_limit", "time_limit", "turned_off", "group_not_found", null])(
    "gives the code of the last completed run (%s), whatever ran before or failed after it",
    async (code) => {
      await addRun(org, { end: "2026-04-28T01:10:00Z", code: code ? null : "daily_limit" });
      await addRun(org, { end: "2026-04-28T01:20:00Z", code });
      await addRun(org, { end: "2026-04-28T01:50:00Z", status: "failed", code: "unexpected" });
      expect(await getCoverage(org, NOW)).toMatchObject({
        status: "ready",
        last_finished_at: "2026-04-28T01:20:00.000Z",
        last_run_code: code,
      });
    },
  );

  describe("a later check", () => {
    const COMPLETED = { end: "2026-04-28T01:20:00Z" };
    const failed = async () => (await getCoverage(org, NOW)).last_check_failed;

    it.each<[string, Row[], boolean]>([
      [
        "failed after the completed one",
        [COMPLETED, { end: "2026-04-28T01:50:00Z", status: "failed" }],
        true,
      ],
      [
        "failed before the completed one",
        [{ end: "2026-04-28T01:10:00Z", status: "failed" }, COMPLETED],
        false,
      ],
      ["was skipped", [COMPLETED, { end: "2026-04-28T01:50:00Z", status: "skipped" }], false],
      [
        "was a disconnect",
        [COMPLETED, { end: "2026-04-28T01:50:00Z", status: "failed", kind: "disconnect" }],
        false,
      ],
      [
        "was of another extension",
        [COMPLETED, { end: "2026-04-28T01:50:00Z", status: "failed", key: "mlflow" }],
        false,
      ],
      ["failed, with none completed", [{ status: "failed" }], true],
      [
        "failed for an earlier connection",
        [{ start: "2026-03-31T22:00Z", end: "2026-03-31T23:00Z", status: "failed" }],
        false,
      ],
    ])("that %s", async (_name, runs, expected) => {
      for (const run of runs) await addRun(org, run);
      await addRun(otherOrg, { end: "2026-04-28T01:55:00Z", status: "failed" });
      expect(await failed()).toBe(expected);
      // In every status.
      await exec(`UPDATE copilot_usage_purposes SET enabled = false`);
      expect(await getCoverage(org, NOW)).toMatchObject({
        status: "not_set_up",
        last_check_failed: expected,
      });
    });
  });

  it("says whether the schedule of this extension is on, in every status", async () => {
    const schedule = (orgId: number, enabled: boolean, key = KEY) =>
      exec(
        `INSERT INTO extension_sync_settings (organization_id, extension_key, enabled)
         VALUES (:orgId, :key, :enabled)
         ON CONFLICT (organization_id, extension_key) DO UPDATE SET enabled = EXCLUDED.enabled`,
        { orgId, key, enabled },
      );
    const seen = async (orgId: number) => {
      const { status, automatic_checks } = await getCoverage(orgId, NOW);
      return [status, automatic_checks];
    };
    await schedule(org, true, "mlflow");
    await schedule(otherOrg, true);
    expect(await seen(org)).toEqual(["waiting", false]);
    // Without a connection row, too.
    expect(await seen(otherOrg)).toEqual(["not_set_up", true]);
    await schedule(org, true);
    expect(await seen(org)).toEqual(["waiting", true]);
    await addRun(org);
    expect(await seen(org)).toEqual(["ready", true]);
    await schedule(org, false);
    expect(await seen(org)).toEqual(["ready", false]);
  });

  describe("prompts", () => {
    beforeEach(() => addRun(org));

    it("are those of the last 30 UTC days, of former teams too", async () => {
      await addStats(org, "2026-03-29", { read: 1000, checked: 1000, apps: { Old: 1000 } });
      await addStats(org, "2026-03-30", { read: 1, checked: 1, apps: { Word: 1 } });
      await addStats(org, "2026-04-28", {
        read: 20,
        checked: 15,
        notChecked: 5,
        apps: { Word: 20 },
      });
      await addStats(org, "2026-04-28", {
        group: FORMER,
        read: 300,
        checked: 300,
        apps: { Teams: 300 },
      });
      await addStats(org, "2026-04-29", { read: 1000, checked: 1000, apps: { Later: 1000 } });
      await addStats(otherOrg, "2026-04-28", { read: 5000, checked: 5000, apps: { Word: 5000 } });
      await addFinding(org, "open");
      await addFinding(org, "open", G2);
      await addFinding(org, "closed");
      await addFinding(otherOrg, "open");

      expect(await getCoverage(org, NOW)).toMatchObject({
        days: 30,
        prompts: { read: 321, checked: 316, not_checked: 5 },
        apps: [
          { app_class: "Teams", prompts: 300 },
          { app_class: "Word", prompts: 21 },
        ],
        // Read, so those that were not checked count too, as they do per app and team.
        by_day: days({ "2026-03-30": 1, "2026-04-28": 320 }),
        by_team: [
          { name: "One", prompts: 21 },
          { name: null, prompts: 300 },
        ],
        open_findings: 2,
      });
    });

    it("name 20 apps at most, and sum the rest with those without a name", async () => {
      const apps: Record<string, number> = { "": 100, b: 7, a: 7, B: 7 };
      for (let i = 10; i < 30; i += 1) apps[`app${i}`] = 1000 - i;
      await addStats(org, "2026-04-28", { apps });
      const given = (await getCoverage(org, NOW)).apps;
      expect(given).toHaveLength(21);
      expect(given[0]).toEqual({ app_class: "app10", prompts: 990 });
      expect(given[19]).toEqual({ app_class: "app29", prompts: 971 });
      expect(given[20]).toEqual({ app_class: "", prompts: 121 });
    });

    it("sort apps with the same number by name, and add nothing without a rest", async () => {
      await addStats(org, "2026-04-28", { apps: { b: 7, a: 7, B: 7, c: 8 } });
      expect((await getCoverage(org, NOW)).apps.map((app) => app.app_class)).toEqual([
        "c",
        "B",
        "a",
        "b",
      ]);
    });
  });

  describe("teams", () => {
    const byTeam = async () => (await getCoverage(org, NOW)).by_team;
    beforeEach(() => addRun(org));

    it("are listed at 0 too, most prompts first, without one for former teams", async () => {
      await addTeam(org, G2, "Two");
      expect(await byTeam()).toEqual([
        { name: "One", prompts: 0 },
        { name: "Two", prompts: 0 },
      ]);
      await addStats(org, "2026-04-27", { group: G2, read: 2 });
      await addStats(org, "2026-04-28", { group: G2, read: 3 });
      expect(await byTeam()).toEqual([
        { name: "Two", prompts: 5 },
        { name: "One", prompts: 0 },
      ]);
    });

    it("sum all former teams, and are of this organization only", async () => {
      await addStats(org, "2026-04-28", { group: FORMER, read: 2 });
      await addStats(org, "2026-04-28", { group: G2, read: 3 });
      await addTeam(otherOrg, G2, "Elsewhere");
      await addStats(otherOrg, "2026-04-28", { group: G2, read: 900 });
      expect(await byTeam()).toEqual([
        { name: "One", prompts: 0 },
        { name: null, prompts: 5 },
      ]);
    });

    it("are summed without a name with names off and fewer than 5 people each", async () => {
      await hideNames(org);
      await addTeam(org, G2, "Two");
      await addTeam(org, G3, "Three");
      await addPeople(org, 5, "read");
      await addPeople(org, 4, "read", { group: G2 });
      await addPeople(org, 1, "read", { group: G3 });
      await addStats(org, "2026-04-28", { read: 1 });
      await addStats(org, "2026-04-28", { group: G2, read: 7 });
      await addStats(org, "2026-04-28", { group: FORMER, read: 2 });
      expect(await byTeam()).toEqual([
        { name: "One", prompts: 1 },
        { name: null, prompts: 9 },
      ]);
      await addPeople(org, 1, null, { group: G2 });
      await addPeople(org, 4, null, { group: G3 });
      expect(await byTeam()).toEqual([
        { name: "Two", prompts: 7 },
        { name: "One", prompts: 1 },
        { name: "Three", prompts: 0 },
        { name: null, prompts: 2 },
      ]);
    });

    it("are hidden with names off when those without a name have fewer than 5 people", async () => {
      await hideNames(org);
      await addTeam(org, G2, "Two");
      await addPeople(org, 5, "read");
      await addPeople(org, 1, "read", { group: G2 });
      await addStats(org, "2026-04-28", { read: 3 });
      await addStats(org, "2026-04-28", { group: G2, read: 7 });
      expect(await getCoverage(org, NOW)).toMatchObject({
        by_team: null,
        by_day: days({ "2026-04-28": 10 }),
      });
    });

    it("are hidden with the days when names are off and fewer than 5 are covered", async () => {
      await addPeople(org, 4, "read");
      await addStats(org, "2026-04-28", { read: 3 });
      expect((await getCoverage(org, NOW)).by_day).toEqual(days({ "2026-04-28": 3 }));
      await hideNames(org);
      expect(await getCoverage(org, NOW)).toMatchObject({ by_team: null, by_day: null });
    });
  });

  describe("people", () => {
    beforeEach(() => addRun(org));

    it("are counted by their last result since the newest counted day", async () => {
      await addTeam(org, G2, "Two", true);
      await addStats(org, "2026-04-27", { covered: 1 });
      // Prompts of a run under way: this day has no people counts yet.
      await addStats(org, "2026-04-28", { read: 1 });
      const at = "2026-04-27T00:00:00Z";
      await addPeople(org, 1, "read", { at });
      await addPeople(org, 2, "no_activity");
      await addPeople(org, 3, "not_readable");
      await addPeople(org, 4, "failed");
      await addPeople(org, 5, "read", { at: "2026-04-26T23:59:59Z" });
      await addPeople(org, 1, null);
      // Of the team that was not found.
      await addPeople(org, 1, null, { group: G2 });
      await addPeople(org, 50, "read", { group: null });
      await addPeople(otherOrg, 1, "read");

      expect(await getCoverage(org, NOW)).toMatchObject({
        people: { covered: 17, read: 1, no_activity: 2, not_readable: 3, failed: 4, waiting: 7 },
        people_hidden: false,
        teams_not_found: ["Two"],
      });
    });

    it("are unknown before a run counted them", async () => {
      await addStats(org, "2026-04-28", { read: 1 });
      await addPeople(org, 6, "read");
      expect(await getCoverage(org, NOW)).toMatchObject({ people: null, people_hidden: false });
    });

    const RESULTS = ["read", "no_activity", "not_readable", "failed", null];
    it.each(
      RESULTS.flatMap((result) =>
        [1, 4].map((count) => [count, result] as [number, string | null]),
      ),
    )("are all hidden with names off and %s of %s", async (count, result) => {
      await hideNames(org);
      await addStats(org, "2026-04-28", { read: 9, checked: 9, covered: 1 });
      await addPeople(org, 30, result === "read" ? "no_activity" : "read");
      await addPeople(org, count, result);
      expect(await getCoverage(org, NOW)).toMatchObject({
        people: null,
        people_hidden: true,
        prompts: { read: 9, checked: 9, not_checked: 0 },
      });
    });

    it.each([1, 4])("are hidden with names off and %s covered in all", async (count) => {
      await hideNames(org);
      await addStats(org, "2026-04-28", { covered: count });
      await addPeople(org, count, "read");
      expect(await getCoverage(org, NOW)).toMatchObject({ people: null, people_hidden: true });
    });

    it("are given with names off when each number is 0 or at least 5", async () => {
      await hideNames(org);
      await addStats(org, "2026-04-28", { covered: 1 });
      await addPeople(org, 5, "read");
      await addPeople(org, 5, "failed");
      expect(await getCoverage(org, NOW)).toMatchObject({
        people: { covered: 10, read: 5, no_activity: 0, not_readable: 0, failed: 5, waiting: 0 },
        people_hidden: false,
        people_rounded: true,
      });
    });

    it("are rounded to the nearest 5 with names off, so that one person less changes nothing", async () => {
      await addStats(org, "2026-04-28", { covered: 1 });
      await addPeople(org, 15, "read");
      await addPeople(org, 5, "no_activity");
      const rounded = {
        people: { covered: 20, read: 15, no_activity: 5, not_readable: 0, failed: 0, waiting: 0 },
        people_hidden: false,
        people_rounded: true,
      };
      const exact = { ...rounded, people_rounded: false };
      const removeOne = () =>
        exec(
          `UPDATE copilot_usage_people SET group_id = NULL
            WHERE id = (SELECT min(id) FROM copilot_usage_people WHERE organization_id = :org)`,
          { org },
        );
      expect(await getCoverage(org, NOW)).toMatchObject(exact);
      await hideNames(org);
      expect(await getCoverage(org, NOW)).toMatchObject(rounded);
      await removeOne();
      expect(await getCoverage(org, NOW)).toMatchObject(rounded);
      await exec(
        `UPDATE copilot_usage_connections SET show_employee_names = true
          WHERE organization_id = :org`,
        { org },
      );
      expect(await getCoverage(org, NOW)).toMatchObject({
        ...exact,
        people: { ...exact.people, covered: 19, read: 14 },
      });
    });

    it.each([
      [7, 5],
      [8, 10],
      [12, 10],
      [13, 15],
    ])("with names off %s is given as %s, in every number", async (count, given) => {
      await hideNames(org);
      await addStats(org, "2026-04-28", { covered: 1 });
      for (const result of RESULTS) await addPeople(org, count, result);
      expect((await getCoverage(org, NOW)).people).toEqual({
        covered: count * 5,
        read: given,
        no_activity: given,
        not_readable: given,
        failed: given,
        waiting: given,
      });
    });

    it("wait again after they left every team and came back on the same day", async () => {
      const teams = await listTeams(org);
      const refresh = (userIds: string[]) =>
        inOrganizationQueryScope(org, () =>
          sequelize.transaction((transaction) =>
            refreshPeople({
              orgId: org,
              tenantId: TENANT,
              members: teams.map((team) => ({ team, userIds })),
              now: NOW,
              transaction,
            }),
          ),
        );
      await refresh([user(1), user(2)]);
      await addStats(org, "2026-04-28", { covered: 2 });
      await exec(`UPDATE copilot_usage_people SET last_result = 'read', last_tried_at = :NOW`, {
        NOW,
      });
      expect((await getCoverage(org, NOW)).people).toMatchObject({ read: 2, waiting: 0 });
      await refresh([user(1)]);
      await refresh([user(1), user(2)]);
      expect((await getCoverage(org, NOW)).people).toMatchObject({ read: 1, waiting: 1 });
    });
  });

  it("holds no person, Microsoft id, group id or name of a sensitive use", async () => {
    await addRun(org);
    await addStats(org, "2026-04-28", { read: 1, covered: 1, apps: { Word: 1 } });
    await addPeople(org, 1, "read");
    await addFinding(org, "open");
    const answer = JSON.stringify(await getCoverage(org, NOW));
    expect(answer).not.toMatch(/secret|Emotion|[0-9a-f]{8}-[0-9a-f]{4}/);
  });

  it("agrees with what a real run stored, and a disconnect forgets the people", async () => {
    const clock = new Clock();
    await addTeam(org, G2, "Gone");
    const graph = new FakeGraph();
    const model = new FakeModel();
    graph.groups = { [G1]: [user(1), user(2), user(3)], [G2]: graphError("not_found") };
    await exec(`DELETE FROM extension_sync_runs`);
    await exec(`UPDATE copilot_usage_connections SET connected_at = now() - interval '1 hour'`);
    const deps = { graph, generate: model.generate, now: clock.now };
    await runSync(org, deps);

    clock.set("2026-03-11T10:00:00Z");
    graph.prompts = {
      [user(1)]: [copilotPrompt("2026-03-11T09:00:00Z", "flag this")],
      [user(3)]: graphError("forbidden"),
    };
    model.answer = () => serves(ready.purpose);
    const run = await runSync(org, deps);
    expect(run.status).toBe("completed");

    expect(await getCoverage(org, clock.now())).toEqual({
      status: "ready",
      last_finished_at: run.completed_at.toISOString(),
      last_run_code: "group_not_found",
      last_check_failed: false,
      automatic_checks: false,
      days: 30,
      prompts: { read: 1, checked: 1, not_checked: 0 },
      by_day: days({ "2026-03-11": 1 }, clock.now()),
      apps: [{ app_class: "Word", prompts: 1 }],
      by_team: [
        { name: "One", prompts: 1 },
        { name: "Gone", prompts: 0 },
      ],
      people: { covered: 3, read: 1, no_activity: 1, not_readable: 1, failed: 0, waiting: 0 },
      people_hidden: false,
      people_rounded: false,
      teams_not_found: ["Gone"],
      open_findings: (await rows(`SELECT id FROM copilot_usage_findings`)).length,
      earlier_days: 0,
      earlier_left: false,
      earlier_read: false,
      earlier_cut: false,
    });

    await disconnect(org, ready.userId);
    expect(await getCoverage(org, clock.now())).toMatchObject({
      status: "not_set_up",
      last_finished_at: null,
      prompts: { read: 1 },
      people: null,
      people_hidden: false,
      teams_not_found: [],
    });
  });
});

describe("a reviewer of Copilot usage", () => {
  beforeAll(setCopilotEnvironment);
  afterAll(cleanupDatabase);

  it("counts only in the organization that lists them, and only while a member", async () => {
    const { org, userId } = await seedReadyOrganization();
    const [{ id: otherOrg }] = await rows(
      `SELECT id FROM organizations WHERE id <> :org ORDER BY id DESC LIMIT 1`,
      { org },
    );
    expect(await isCurrentReviewer(org, userId)).toBe(false);

    // Without either flag, too: those are for prompts and employee names.
    await saveReviewers(org, [{ user_id: userId }]);
    expect(await isCurrentReviewer(org, userId)).toBe(true);
    expect(await isCurrentReviewer(org, userId + 1000)).toBe(false);
    expect(await isCurrentReviewer(otherOrg, userId)).toBe(false);

    // They move to the other organization, and the row outlasts the membership.
    await exec(
      `INSERT INTO organization_members (organization_id, user_id, role_id)
       VALUES (:otherOrg, :userId, 1)`,
      { otherOrg, userId },
    );
    await exec(
      `DELETE FROM organization_members WHERE organization_id = :org AND user_id = :userId`,
      { org, userId },
    );
    expect(await rows(`SELECT user_id FROM copilot_usage_reviewers`)).toEqual([
      { user_id: userId },
    ]);
    expect(await isCurrentReviewer(org, userId)).toBe(false);
    expect(await isCurrentReviewer(otherOrg, userId)).toBe(false);
  });
});
