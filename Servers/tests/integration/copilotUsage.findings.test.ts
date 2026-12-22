/**
 * Findings and daily statistics against a real database: when a finding opens, what joins it,
 * its numbers, what deleting a sensitive use does, and how the counts of a day add up. Run
 * with RLS_ENFORCEMENT_ENABLED=true and DB_APP_USER set to check the row-level security
 * policies too.
 */

import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { lockConnection } from "../../extensions/copilot-usage/connection.service";
import {
  dismissFinding,
  storeOccurrences,
  type NewOccurrence,
} from "../../extensions/copilot-usage/findings.service";
import { listFindings } from "../../extensions/copilot-usage/findingsList.service";
import { createPurpose, deletePurpose } from "../../extensions/copilot-usage/purposes.service";
import {
  addApproved,
  addStats,
  sentOn,
  setPeopleStats,
  type StatsDelta,
} from "../../extensions/copilot-usage/stats.service";
import { decrypt } from "../../utils/encryption.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { createTestProject } from "../factories";
import { setCopilotEnvironment } from "./copilotUsage.syncFixtures";
import { cleanupDatabase, seedTwoOrgsAndUsers, type TwoOrgsSeed } from "./helpers";

jest.setTimeout(60_000);

const G1 = "cccccccc-0000-4000-8000-000000000001";
const G2 = "cccccccc-0000-4000-8000-000000000002";
const G3 = "cccccccc-0000-4000-8000-000000000003";
const DAY = "2026-03-10";
/** A time on 10 March 2026. */
const at = (hour: number) => new Date(Date.UTC(2026, 2, 10, hour));

type Row = Record<string, any>;

const rows = (sql: string, replacements: Row = {}) =>
  sequelize.query(sql, { replacements, type: QueryTypes.SELECT }) as Promise<Row[]>;
const exec = (sql: string, replacements: Row = {}) => sequelize.query(sql, { replacements });

/** Like a step of the sync: one transaction that holds the connection. */
const inStep = <T>(orgId: number, work: (t: Transaction) => Promise<T>): Promise<T> =>
  inOrganizationQueryScope(orgId, () =>
    sequelize.transaction(async (transaction) => {
      await lockConnection(orgId, transaction);
      return work(transaction);
    }),
  );

describe("copilot usage findings and statistics", () => {
  let seed: TwoOrgsSeed;
  let org: number;
  let purpose: number;
  let otherPurpose: number;
  let people: number[];
  let made: number;

  async function addPerson(orgId: number, values: Row = {}): Promise<number> {
    made += 1;
    const [{ id }] = await rows(
      `INSERT INTO copilot_usage_people
         (organization_id, person_hash, user_id_encrypted, group_id, last_tried_at, last_result)
       VALUES (:orgId, :hash, 'x', :group, :tried, :result) RETURNING id`,
      {
        orgId,
        hash: String(made).padStart(64, "0"),
        group: G1,
        tried: null,
        result: null,
        ...values,
      },
    );
    return id;
  }

  /** An unclear prompt of the first person for the first use in the first team. */
  const prompt = (values: Partial<NewOccurrence> = {}): NewOccurrence => {
    made += 1;
    return {
      purposeId: purpose,
      purposeName: "Screening",
      rule: "prohibited",
      personId: people[0],
      groupId: G1,
      teamName: "One",
      interactionId: `interaction-${made}`,
      occurredAt: at(10),
      appClass: "Word",
      certainty: "unclear",
      reasonCode: "states_purpose",
      ...values,
    };
  };
  const likely = (values: Partial<NewOccurrence> = {}) =>
    prompt({ certainty: "likely", ...values });

  const store = (occurrences: NewOccurrence[], orgId = org) =>
    inStep(orgId, (t) => storeOccurrences(orgId, occurrences, t));
  const findings = (orgId = org) =>
    rows(`SELECT * FROM copilot_usage_findings WHERE organization_id = :orgId ORDER BY id`, {
      orgId,
    });
  const occurrences = (orgId = org) =>
    rows(`SELECT * FROM copilot_usage_occurrences WHERE organization_id = :orgId ORDER BY id`, {
      orgId,
    });
  /** Dismisses it as the list shows it now. */
  const dismiss = async (id: number, reason = "other") => {
    const { version } = (await listFindings(org)).findings.find((f) => f.id === id)!;
    return dismissFinding(org, id, { reason, version });
  };
  const close = (id: number) => dismiss(id);

  beforeAll(setCopilotEnvironment);
  beforeAll(cleanupDatabase);

  beforeEach(async () => {
    made = 0;
    await exec(`DELETE FROM copilot_usage_connections`);
    seed = await seedTwoOrgsAndUsers();
    org = seed.orgA;
    await exec(
      `INSERT INTO copilot_usage_connections (organization_id, status) VALUES (:org, 'active')`,
      { org },
    );
    purpose = (await createPurpose(org, { name: "Screening" })).id;
    otherPurpose = (await createPurpose(org, { name: "Ranking" })).id;
    people = [await addPerson(org), await addPerson(org), await addPerson(org)];
  });

  afterAll(cleanupDatabase);

  describe("opening a finding", () => {
    it("one likely prompt opens one", async () => {
      await store([likely()]);
      const [finding, ...others] = await findings();
      expect(others).toEqual([]);
      expect(finding).toMatchObject({
        purpose_id: purpose,
        purpose_name: "Screening",
        rule: "prohibited",
        group_id: G1,
        team_name: "One",
        status: "open",
        outcome: null,
        closed_at: null,
        prompt_count: 1,
        people_count: 1,
        first_seen_at: at(10),
        last_seen_at: at(10),
      });
      expect((await occurrences())[0].finding_id).toBe(finding.id);
    });

    it("two unclear prompts open none, the third does and all three belong to it", async () => {
      await store([prompt()]);
      await store([prompt()]);
      expect(await findings()).toEqual([]);
      await store([prompt()]);
      const [finding, ...others] = await findings();
      expect(others).toEqual([]);
      expect(finding).toMatchObject({ prompt_count: 3, people_count: 1 });
      expect((await occurrences()).map((row) => row.finding_id)).toEqual(Array(3).fill(finding.id));
    });

    it("three unclear prompts saved together open one", async () => {
      await store([prompt(), prompt(), prompt()]);
      expect(await findings()).toEqual([expect.objectContaining({ prompt_count: 3 })]);
    });

    it("unclear prompts of another team or another use do not count", async () => {
      await store([prompt(), prompt()]);
      await store([
        prompt({ groupId: G2 }),
        prompt({ groupId: G2 }),
        prompt({ purposeId: otherPurpose }),
        prompt({ purposeId: otherPurpose }),
      ]);
      expect(await findings()).toEqual([]);
      await store([prompt({ groupId: G2 })]);
      expect(await findings()).toEqual([
        expect.objectContaining({ purpose_id: purpose, group_id: G2, prompt_count: 3 }),
      ]);
    });

    it("a likely prompt takes the earlier loose ones along, however old", async () => {
      const old = new Date("2025-01-01T00:00:00Z");
      await store([prompt({ personId: people[1], occurredAt: old }), prompt({ groupId: G2 })]);
      await store([likely()]);
      const [finding] = await findings();
      expect(finding).toMatchObject({
        prompt_count: 2,
        people_count: 2,
        first_seen_at: old,
        last_seen_at: at(10),
      });
      expect((await occurrences()).map((row) => row.finding_id)).toEqual([
        finding.id,
        null,
        finding.id,
      ]);
    });

    it("a later prompt of either kind joins the open finding", async () => {
      await store([likely()]);
      await store([prompt()]);
      await store([likely()]);
      const [finding, ...others] = await findings();
      expect(others).toEqual([]);
      expect(finding.prompt_count).toBe(3);
      expect((await occurrences()).every((row) => row.finding_id === finding.id)).toBe(true);
    });

    it("gives the same findings for a mixed list in any order", async () => {
      const list = [
        prompt({ purposeName: "Older name", teamName: "Older team", occurredAt: at(8) }),
        likely({ personId: people[1], rule: "needs_approval", occurredAt: at(12) }),
        prompt({ groupId: G2 }),
        prompt({ groupId: G2, personId: people[1] }),
        prompt({ purposeId: otherPurpose, purposeName: "Ranking", occurredAt: at(7) }),
        prompt({ purposeId: otherPurpose, purposeName: "Ranking", personId: people[2] }),
        prompt({ purposeId: otherPurpose, purposeName: "Ranking", occurredAt: at(9) }),
      ];
      const results: Row[][] = [];
      for (const order of [list, [...list].reverse(), [...list.slice(3), ...list.slice(0, 3)]]) {
        await store(order);
        results.push(
          await rows(
            `SELECT purpose_id, purpose_name, rule, group_id, team_name, prompt_count, people_count,
                    first_seen_at, last_seen_at
               FROM copilot_usage_findings WHERE organization_id = :org ORDER BY purpose_id`,
            { org },
          ),
        );
        await exec(`DELETE FROM copilot_usage_occurrences`);
        await exec(`DELETE FROM copilot_usage_findings`);
      }
      expect(results[0]).toEqual([
        {
          purpose_id: purpose,
          purpose_name: "Screening",
          rule: "needs_approval",
          group_id: G1,
          team_name: "One",
          prompt_count: 2,
          people_count: 2,
          first_seen_at: at(8),
          last_seen_at: at(12),
        },
        {
          purpose_id: otherPurpose,
          purpose_name: "Ranking",
          rule: "prohibited",
          group_id: G1,
          team_name: "One",
          prompt_count: 3,
          people_count: 2,
          first_seen_at: at(7),
          last_seen_at: at(10),
        },
      ]);
      expect(results[1]).toEqual(results[0]);
      expect(results[2]).toEqual(results[0]);
    });

    it("leaves another organization's prompts and findings alone", async () => {
      const theirs = {
        purposeId: (await createPurpose(seed.orgB, { name: "Screening" })).id,
        personId: await addPerson(seed.orgB),
      };
      await store([prompt(theirs), prompt(theirs)], seed.orgB);
      await store([prompt()]);
      expect(await findings()).toEqual([]);
      await store([likely(theirs)], seed.orgB);
      const before = await findings(seed.orgB);
      await store([likely()]);
      expect(await findings(seed.orgB)).toEqual(before);
      expect(await findings()).toEqual([expect.objectContaining({ prompt_count: 2 })]);
    });
  });

  describe("the numbers of a finding", () => {
    it("counts every prompt, and a person once", async () => {
      await store([likely(), prompt()]);
      expect((await findings())[0]).toMatchObject({ prompt_count: 2, people_count: 1 });
      await store([prompt(), prompt({ personId: people[1] })]);
      expect((await findings())[0]).toMatchObject({ prompt_count: 4, people_count: 2 });
    });

    it("keeps the first and last time, also when an older prompt comes later", async () => {
      await store([likely({ occurredAt: at(10) })]);
      await store([prompt({ occurredAt: at(6) })]);
      expect((await findings())[0]).toMatchObject({ first_seen_at: at(6), last_seen_at: at(10) });
      await store([prompt({ occurredAt: at(15) })]);
      expect((await findings())[0]).toMatchObject({ first_seen_at: at(6), last_seen_at: at(15) });
    });

    it("takes the names and the rule of the prompt stored last, and the prompts keep theirs", async () => {
      await store([likely()]);
      await store([
        prompt({
          purposeName: "Renamed",
          rule: "needs_approval",
          teamName: "New team",
          occurredAt: at(5),
        }),
      ]);
      expect((await findings())[0]).toMatchObject({
        purpose_name: "Renamed",
        rule: "needs_approval",
        team_name: "New team",
      });
      expect((await occurrences())[0]).toMatchObject({
        purpose_name: "Screening",
        rule: "prohibited",
        team_name: "One",
      });
    });

    it("does not shrink when prompts expire", async () => {
      await store(people.map((personId) => likely({ personId })));
      await exec(`DELETE FROM copilot_usage_occurrences WHERE organization_id = :org`, { org });
      await store([prompt()]);
      expect((await findings())[0]).toMatchObject({ prompt_count: 4, people_count: 3 });
    });

    it("opens a second finding after a close, and leaves the first as it was", async () => {
      await store([likely()]);
      await close((await findings())[0].id);
      const [first] = await findings();

      await store([prompt()]);
      expect(await findings()).toEqual([first]);
      await store([likely()]);
      const [unchanged, second, ...others] = await findings();
      expect(others).toEqual([]);
      expect(unchanged).toEqual(first);
      expect(second).toMatchObject({ status: "open", prompt_count: 2 });
    });
  });

  it("stores the interaction id only encrypted, and an empty app class as it is", async () => {
    await store([likely({ interactionId: "secret-interaction", appClass: "" })]);
    const [stored] = await occurrences();
    expect(decrypt(stored.interaction_id_encrypted)).toBe("secret-interaction");
    expect(JSON.stringify(stored)).not.toContain("secret-interaction");
    expect(stored).toMatchObject({
      person_id: people[0],
      occurred_at: at(10),
      app_class: "",
      certainty: "likely",
      reason_code: "states_purpose",
    });
  });

  describe("deleting a sensitive use", () => {
    it("closes its open findings, which keep the name, and leaves the others", async () => {
      await store([likely()]);
      await close((await findings())[0].id);
      await store([
        likely(),
        likely({ groupId: G2, teamName: "Two" }),
        likely({ purposeId: otherPurpose, purposeName: "Ranking" }),
      ]);
      const before = await findings();
      await deletePurpose(org, purpose);

      const after = await findings();
      expect(after[0]).toEqual({ ...before[0], purpose_id: null });
      const deleted = after.filter((finding) => finding.outcome === "purpose_deleted");
      expect(deleted.map((finding) => finding.group_id).sort()).toEqual([G1, G2]);
      for (const finding of deleted) {
        expect(finding).toMatchObject({
          purpose_id: null,
          purpose_name: "Screening",
          status: "closed",
          closed_at: expect.any(Date),
          prompt_count: 1,
        });
      }
      const ranking = (list: Row[]) => list.find((row) => row.purpose_name === "Ranking");
      expect(ranking(after)).toEqual(ranking(before));
      expect(ranking(after)?.status).toBe("open");

      const stored = await occurrences();
      expect(stored).toHaveLength(4);
      for (const row of stored.filter((r) => r.purpose_name === "Screening")) {
        expect(row).toMatchObject({ purpose_id: null, finding_id: expect.any(Number) });
      }
    });

    it("leaves its loose prompts, which never open a finding", async () => {
      await store([prompt(), prompt()]);
      await deletePurpose(org, purpose);
      const replacement = (await createPurpose(org, { name: "Screening" })).id;
      await store([prompt({ purposeId: replacement })]);
      await store([likely({ purposeId: otherPurpose, purposeName: "Ranking" })]);
      expect(await findings()).toEqual([
        expect.objectContaining({ purpose_id: otherPurpose, prompt_count: 1 }),
      ]);
      const loose = (await occurrences()).filter((row) => row.finding_id === null);
      expect(loose.map((row) => [row.purpose_name, row.purpose_id])).toEqual([
        ["Screening", null],
        ["Screening", null],
        ["Screening", replacement],
      ]);
    });

    it("does not touch another organization's findings", async () => {
      await store([likely()]);
      const before = await findings();
      const theirs = (await createPurpose(seed.orgB, { name: "Screening" })).id;
      await deletePurpose(seed.orgB, theirs);
      await expect(deletePurpose(seed.orgB, purpose)).rejects.toMatchObject({
        code: "purpose_not_found",
      });
      expect(await findings()).toEqual(before);
    });
  });

  describe("dismissing a finding", () => {
    it.each(["wrong_use", "fictional_data", "acceptable_use", "other"])(
      "closes it with the reason %s and changes nothing else",
      async (reason) => {
        await store([likely(), likely({ groupId: G2, teamName: "Two" })]);
        const [before, other] = await findings();
        const outcome = `dismissed_${reason}`;
        expect(await dismiss(before.id, reason)).toEqual({
          id: before.id,
          outcome,
        });
        expect(await findings()).toEqual([
          {
            ...before,
            status: "closed",
            outcome,
            closed_at: expect.any(Date),
            updated_at: expect.any(Date),
          },
          other,
        ]);
        expect((await occurrences())[0].finding_id).toBe(before.id);
      },
    );

    it.each([
      undefined,
      {},
      [],
      { version: "x" },
      { reason: "bored" },
      { reason: null },
      { reason: "other", x: 1 },
    ])("refuses %j", async (input) => {
      await store([likely()]);
      const before = await findings();
      await expect(dismissFinding(org, before[0].id, input)).rejects.toMatchObject({
        code: "invalid_dismiss_reason",
      });
      expect(await findings()).toEqual(before);
    });

    it("refuses one that is closed already and keeps its first reason", async () => {
      await store([likely()]);
      const [{ id }] = await findings();
      await dismiss(id, "wrong_use");
      const closed = await findings();
      await expect(dismissFinding(org, id, { reason: "other" })).rejects.toMatchObject({
        code: "finding_closed",
      });
      expect(await findings()).toEqual(closed);
    });

    it("does not find one of another organization, or one that does not exist", async () => {
      await store([likely()]);
      const before = await findings();
      for (const [orgId, id] of [
        [seed.orgB, before[0].id],
        [org, 0],
      ]) {
        await expect(dismissFinding(orgId, id, { reason: "other" })).rejects.toMatchObject({
          code: "finding_not_found",
        });
      }
      expect(await findings()).toEqual(before);
    });

    it("refuses one that prompts joined since the list was read, until it is read again", async () => {
      await store([likely()]);
      const [{ id }] = await findings();
      const [{ version }] = (await listFindings(org)).findings;
      await store([likely()]);
      const before = await findings();
      for (const input of [{ reason: "other", version }, { reason: "other" }]) {
        await expect(dismissFinding(org, id, input)).rejects.toMatchObject({
          code: "finding_changed",
        });
      }
      expect(await findings()).toEqual(before);
      await dismiss(id);
      expect((await findings())[0].status).toBe("closed");
    });

    it("waits for a save that is adding prompts to it, and then refuses", async () => {
      await store([likely()]);
      const [{ id }] = await findings();
      const [{ version }] = (await listFindings(org)).findings;
      let dismissal: Promise<unknown> = Promise.resolve();
      let done = false;
      await inStep(org, async (t) => {
        dismissal = dismissFinding(org, id, { reason: "other", version })
          .catch((error) => error)
          .finally(() => (done = true));
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(done).toBe(false);
        await storeOccurrences(org, [likely()], t);
      });
      expect(await dismissal).toMatchObject({ code: "finding_changed" });
      expect(await findings()).toEqual([
        expect.objectContaining({ id, status: "open", prompt_count: 2 }),
      ]);
    });
  });

  describe("daily statistics", () => {
    const delta = (values: Partial<StatsDelta> = {}): StatsDelta => ({
      groupId: G1,
      read: 10,
      sent: 8,
      checked: 7,
      notChecked: 1,
      approved: 2,
      apps: { Word: 6, "": 4 },
      ...values,
    });
    const add = (day: string, values: Partial<StatsDelta> = {}, orgId = org) =>
      inStep(orgId, (t) => addStats(orgId, day, delta(values), t));
    const setPeople = (day: string, purposeIds: number[], orgId = org) =>
      inStep(orgId, (t) => setPeopleStats(orgId, day, purposeIds, t));
    const stats = (orgId = org) =>
      rows(
        `SELECT * FROM copilot_usage_daily_stats WHERE organization_id = :orgId
          ORDER BY day, group_id`,
        { orgId },
      );
    const addTeams = (groups: string[], orgId = org) =>
      Promise.all(
        groups.map((group, position) =>
          exec(
            `INSERT INTO copilot_usage_teams (organization_id, group_id, name, position)
             VALUES (:orgId, :group, :name, :position)`,
            { orgId, group, name: `Team ${position}`, position },
          ),
        ),
      );

    it("adds up two saves of one day and team, also per app", async () => {
      await add(DAY);
      await add(DAY, {
        read: 5,
        sent: 4,
        checked: 3,
        notChecked: 2,
        approved: 1,
        apps: { "": 1, Teams: 4 },
      });
      const [row, ...others] = await stats();
      expect(others).toEqual([]);
      expect(row).toMatchObject({
        day: DAY,
        group_id: G1,
        prompts_read: 15,
        prompts_sent: 12,
        prompts_checked: 10,
        prompts_not_checked: 3,
        prompts_approved: 3,
        people_covered: null,
        people_read: null,
        people_not_readable: null,
        apps: { Word: 6, "": 5, Teams: 4 },
      });
    });

    it("keeps the apps when a save has none", async () => {
      await add(DAY, { apps: {} });
      expect((await stats())[0].apps).toEqual({});
      await add(DAY);
      await add(DAY, { apps: {} });
      expect((await stats())[0].apps).toEqual({ Word: 6, "": 4 });
    });

    it("keeps days, teams and organizations apart", async () => {
      await add(DAY);
      await add("2026-03-11");
      await add(DAY, { groupId: G2, read: 1 });
      await add(DAY, { read: 99 }, seed.orgB);
      expect((await stats()).map((row) => [row.day, row.group_id, row.prompts_read])).toEqual([
        [DAY, G1, 10],
        [DAY, G2, 1],
        ["2026-03-11", G1, 10],
      ]);
      expect(await stats(seed.orgB)).toHaveLength(1);
    });

    it("sentOn gives the sent prompts of all teams on one day", async () => {
      expect(await sentOn(org, DAY)).toBe(0);
      await add(DAY);
      await add(DAY, { groupId: G2, sent: 5 });
      await add("2026-03-11", { sent: 100 });
      await add(DAY, { sent: 1000 }, seed.orgB);
      expect(await sentOn(org, DAY)).toBe(13);
    });

    it("setPeopleStats writes every team, and counts as read only people tried since the day began", async () => {
      await exec(`DELETE FROM copilot_usage_people`);
      await addTeams([G1, G2, G3]);
      const start = new Date("2026-03-10T00:00:00Z");
      const end = new Date("2026-03-10T23:59:59.999Z");
      for (const [group, tried, result] of [
        [G1, start, "read"],
        [G1, end, "no_activity"],
        [G1, end, "not_readable"],
        [G1, start, "failed"],
        [G1, new Date(start.getTime() - 1), "read"],
        [G1, new Date(end.getTime() + 1), "failed"],
        [G1, null, null],
        [G2, start, "not_readable"],
        [null, start, "read"],
      ] as const) {
        await addPerson(org, { group, tried, result });
      }
      await addPerson(seed.orgB, { tried: start, result: "read" });
      // The session's time zone must not move the edges of the day.
      await inStep(org, async (t) => {
        await sequelize.query(`SET LOCAL TIME ZONE 'Pacific/Auckland'`, { transaction: t });
        await setPeopleStats(org, DAY, [purpose, otherPurpose], t);
      });
      const numbers = (await stats()).map((row) => [
        row.day,
        row.group_id,
        row.people_covered,
        row.people_read,
        row.people_not_readable,
        row.purpose_ids,
      ]);
      const uses = [purpose, otherPurpose];
      expect(numbers).toEqual([
        // Also the one tried after the end: the run may have passed midnight.
        [DAY, G1, 7, 2, 3, uses],
        [DAY, G2, 1, 0, 1, uses],
        [DAY, G3, 0, 0, 0, uses],
      ]);
      expect((await stats())[2]).toMatchObject({ prompts_read: 0, apps: {} });
      expect(await stats(seed.orgB)).toEqual([]);
    });

    it("setPeopleStats twice a day keeps the later numbers and leaves the prompts", async () => {
      await addTeams([G1]);
      await add(DAY);
      await setPeople(DAY, [purpose]);
      expect((await stats())[0]).toMatchObject({ people_covered: 3, people_read: 0 });
      await exec(
        `UPDATE copilot_usage_people SET last_tried_at = :tried, last_result = 'read'
          WHERE organization_id = :org`,
        { org, tried: at(9) },
      );
      await exec(`DELETE FROM copilot_usage_people WHERE id = :id`, { id: people[2] });
      await setPeople(DAY, []);
      const [row, ...others] = await stats();
      expect(others).toEqual([]);
      expect(row).toMatchObject({
        prompts_read: 10,
        prompts_sent: 8,
        prompts_checked: 7,
        prompts_not_checked: 1,
        prompts_approved: 2,
        apps: { Word: 6, "": 4 },
        people_covered: 2,
        people_read: 2,
        people_not_readable: 0,
        purpose_ids: [],
      });
      // A later save of prompts leaves the people.
      await add(DAY);
      expect((await stats())[0]).toMatchObject({ prompts_read: 20, people_covered: 2 });
    });

    it("setPeopleStats keeps only the uses that every run of the day checked", async () => {
      await addTeams([G1]);
      const uses = async () => (await stats()).map((row) => row.purpose_ids);
      // Saved prompts alone make a row without uses, which does not mean that none was checked.
      await add(DAY);
      expect(await uses()).toEqual([[]]);
      await setPeople(DAY, [otherPurpose, purpose]);
      expect((await uses())[0].sort()).toEqual([purpose, otherPurpose].sort());
      // Turned off for the second run, on again for the third.
      await setPeople(DAY, [purpose]);
      expect(await uses()).toEqual([[purpose]]);
      await setPeople(DAY, [purpose, otherPurpose]);
      expect(await uses()).toEqual([[purpose]]);
      // Another day starts anew.
      await setPeople("2026-03-11", [otherPurpose]);
      expect(await uses()).toEqual([[purpose], [otherPurpose]]);
    });

    it("adds approved prompts per approval, team and day, also when one comes twice", async () => {
      const [{ id: approvalId }] = await rows(
        `INSERT INTO copilot_usage_approvals (organization_id, purpose_id, project_id, starts_on)
         VALUES (:org, :purpose, :project, '2026-01-01') RETURNING id`,
        { org, purpose, project: await createTestProject(org, seed.userA) },
      );
      const row = { approvalId, groupId: G1, day: DAY, prompts: 2 };
      const save = (list: (typeof row)[]) => inStep(org, (t) => addApproved(org, list, t));
      await save([row, { ...row, prompts: 3 }, { ...row, groupId: G2 }]);
      await save([row, { ...row, day: "2026-03-09", prompts: 1 }]);
      await save([]);
      const stored = await rows(
        `SELECT approval_id, group_id, day, prompts FROM copilot_usage_approved_daily
          WHERE organization_id = :org ORDER BY day, group_id`,
        { org },
      );
      expect(stored).toEqual([
        { approval_id: approvalId, group_id: G1, day: "2026-03-09", prompts: 1 },
        { approval_id: approvalId, group_id: G1, day: DAY, prompts: 7 },
        { approval_id: approvalId, group_id: G2, day: DAY, prompts: 2 },
      ]);
    });
  });
});
