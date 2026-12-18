/**
 * The people of the chosen teams against a real database: who is read and from when, what a
 * change of teams, of the names setting or a disconnect does to them, and that nothing about
 * them is stored in the clear. Run with RLS_ENFORCEMENT_ENABLED=true and DB_APP_USER set to
 * check the row-level security policies too.
 */

import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { disconnect } from "../../extensions/copilot-usage/connection.service";
import type { GraphPerson } from "../../extensions/copilot-usage/graphClient";
import {
  listPeopleToRead,
  listPeopleWithEarlier,
  listPeopleWithoutName,
  refreshPeople,
  storePersonName,
} from "../../extensions/copilot-usage/people.service";
import { hashKeyFor } from "../../extensions/copilot-usage/credentials.service";
import { deletePurpose } from "../../extensions/copilot-usage/purposes.service";
import { saveSettings } from "../../extensions/copilot-usage/settings.service";
import { listTeams, saveTeams, type Team } from "../../extensions/copilot-usage/teams.service";
import { registerAllSyncProviders } from "../../extensions/sync-engine/providers";
import { decrypt } from "../../utils/encryption.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { cleanupDatabase, seedTwoOrgsAndUsers, type TwoOrgsSeed } from "./helpers";

jest.setTimeout(60_000);

const TENANT = "aaaaaaaa-1111-4111-8111-111111111111";
const TENANT_B = "bbbbbbbb-2222-4222-8222-222222222222";
const G1 = "cccccccc-0000-4000-8000-000000000001";
const G2 = "cccccccc-0000-4000-8000-000000000002";
const user = (n: number) => `dddddddd-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [U1, U2, U3] = [user(1), user(2), user(3)];
const DAY_1 = new Date("2026-03-01T08:00:00Z");
const DAY_2 = new Date("2026-03-02T08:00:00Z");
const DAY_30 = new Date("2026-03-30T08:00:00Z");
const PERSON: GraphPerson = { name: "Sample Person", email: "sample.person@contoso.test" };

type Row = Record<string, any>;

const rows = (sql: string, replacements: Row = {}) =>
  sequelize.query(sql, { replacements, type: QueryTypes.SELECT }) as Promise<Row[]>;
const exec = (sql: string, replacements: Row = {}) => sequelize.query(sql, { replacements });
const count = async (table: string, orgId: number): Promise<number> =>
  (
    await rows(`SELECT count(*)::int AS n FROM ${table} WHERE organization_id = :orgId`, { orgId })
  )[0].n;

/** The stored people by Microsoft id. */
async function people(orgId: number): Promise<Record<string, Row>> {
  const stored = await rows(
    `SELECT * FROM copilot_usage_people WHERE organization_id = :orgId ORDER BY id`,
    { orgId },
  );
  return Object.fromEntries(stored.map((row) => [decrypt(row.user_id_encrypted), row]));
}

const teamRows = (orgId: number) =>
  rows(
    `SELECT group_id, member_count, not_found FROM copilot_usage_teams
      WHERE organization_id = :orgId ORDER BY position`,
    { orgId },
  );

const inTransaction = <T>(orgId: number, work: (t: Transaction) => Promise<T>): Promise<T> =>
  inOrganizationQueryScope(orgId, () => sequelize.transaction(work));

/** One refresh with the saved teams. A group left out of `groups` is empty, null is not found. */
async function refresh(
  orgId: number,
  groups: Record<string, string[] | null>,
  now: Date,
  teams?: Team[],
): Promise<void> {
  const members = (teams ?? (await listTeams(orgId))).map((team) => ({
    team,
    userIds: groups[team.group_id] === undefined ? [] : groups[team.group_id],
  }));
  const hashKey = await hashKeyFor(orgId);
  await inTransaction(orgId, (transaction) =>
    refreshPeople({
      orgId,
      tenantId: TENANT,
      hashKey,
      members,
      now,
      transaction,
    }),
  );
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("copilot usage people", () => {
  let seed: TwoOrgsSeed;
  let org: number;

  const connect = (orgId: number, tenantId: string) =>
    exec(
      `INSERT INTO copilot_usage_connections (organization_id, status, tenant_id, connected_at)
       VALUES (:orgId, 'active', :tenantId, now())`,
      { orgId, tenantId },
    );
  const bothTeams = [
    { group_id: G1, name: "One" },
    { group_id: G2, name: "Two" },
  ];
  const setWatermark = (userRow: Row, watermark: Date) =>
    exec(`UPDATE copilot_usage_people SET watermark = :watermark WHERE id = :id`, {
      id: userRow.id,
      watermark,
    });

  /** A finding with one occurrence of this person. Returns the finding's id. */
  async function addOccurrence(
    orgId: number,
    personId: number,
    purposeId: number | null = null,
  ): Promise<number> {
    const [finding] = await rows(
      `INSERT INTO copilot_usage_findings
         (organization_id, purpose_name, rule, group_id, team_name, prompt_count, people_count,
          first_seen_at, last_seen_at)
       VALUES (:orgId, 'Screening', 'prohibited', :group, 'One', 1, 1, now(), now())
       RETURNING id`,
      { orgId, group: G1 },
    );
    await exec(
      `INSERT INTO copilot_usage_occurrences
         (organization_id, finding_id, purpose_id, purpose_name, rule, person_id, group_id,
          team_name, interaction_id_encrypted, occurred_at, app_class, certainty, reason_code)
       VALUES (:orgId, :finding, :purposeId, 'Screening', 'prohibited', :personId, :group, 'One', 'x', now(),
               'Word', 'likely', 'other')`,
      { orgId, finding: finding.id, purposeId, personId, group: G1 },
    );
    return finding.id;
  }

  beforeAll(async () => {
    await cleanupDatabase();
    process.env.COPILOT_USAGE_HASH_KEY = "placeholder-hash-key";
    registerAllSyncProviders();
  });

  beforeEach(async () => {
    await exec(`DELETE FROM copilot_usage_connections`);
    await exec(`DELETE FROM extension_sync_runs`);
    seed = await seedTwoOrgsAndUsers();
    org = seed.orgA;
    await connect(org, TENANT);
    await saveTeams(org, bothTeams);
  });

  afterAll(cleanupDatabase);

  describe("refreshPeople", () => {
    it("starts a new person at now, and leaves both dates on the next refresh", async () => {
      await refresh(org, { [G1]: [U1] }, DAY_1);
      const first = await people(org);
      expect(first[U1]).toMatchObject({
        group_id: G1,
        covered_since: DAY_1,
        watermark: DAY_1,
        last_tried_at: null,
        last_result: null,
        name_encrypted: null,
        email_encrypted: null,
      });
      await refresh(org, { [G1]: [U1, U2] }, DAY_2);
      const second = await people(org);
      expect(second[U1]).toEqual(first[U1]);
      expect(second[U2]).toMatchObject({ covered_since: DAY_2, watermark: DAY_2 });
    });

    it("keeps the dates of somebody who moves to another team", async () => {
      await refresh(org, { [G1]: [U1] }, DAY_1);
      const before = (await people(org))[U1];
      await setWatermark(before, DAY_2);
      await refresh(org, { [G2]: [U1] }, DAY_30);
      expect((await people(org))[U1]).toMatchObject({
        id: before.id,
        user_id_encrypted: before.user_id_encrypted,
        group_id: G2,
        covered_since: DAY_1,
        watermark: DAY_2,
      });
    });

    it("clears the dates of somebody who left every team, and starts anew when they return", async () => {
      await refresh(org, { [G1]: [U1, U2] }, DAY_1);
      const before = (await people(org))[U1];
      await refresh(org, { [G1]: [U2] }, DAY_2);
      expect((await people(org))[U1]).toMatchObject({
        id: before.id,
        group_id: null,
        covered_since: null,
        watermark: null,
      });
      expect((await listPeopleToRead(org)).map((person) => person.userId)).toEqual([U2]);

      await refresh(org, { [G1]: [U1, U2] }, DAY_30);
      const after = await people(org);
      expect(after[U1]).toMatchObject({
        id: before.id,
        user_id_encrypted: before.user_id_encrypted,
        group_id: G1,
        covered_since: DAY_30,
        watermark: DAY_30,
      });
      expect(after[U2]).toMatchObject({ covered_since: DAY_1, watermark: DAY_1 });
    });

    it("keeps the people of a group that was not found, also when another group lists them", async () => {
      await refresh(org, { [G1]: [U1, U2], [G2]: [U3] }, DAY_1);
      const before = await people(org);
      await refresh(org, { [G1]: null, [G2]: [U2] }, DAY_2);
      const after = await people(org);
      expect(after[U1]).toEqual(before[U1]);
      expect(after[U2]).toEqual(before[U2]);
      expect(after[U3]).toMatchObject({ group_id: null, watermark: null });
    });

    it("writes the size and whether the group was found, and keeps the size of one that was not", async () => {
      await refresh(org, { [G1]: [U1, U2], [G2]: [U2, U3] }, DAY_1);
      expect(await teamRows(org)).toEqual([
        { group_id: G1, member_count: 2, not_found: false },
        { group_id: G2, member_count: 1, not_found: false },
      ]);
      await refresh(org, { [G1]: null, [G2]: [] }, DAY_2);
      expect(await teamRows(org)).toEqual([
        { group_id: G1, member_count: 2, not_found: true },
        { group_id: G2, member_count: 0, not_found: false },
      ]);
      await refresh(org, { [G1]: [U1] }, DAY_30);
      expect((await teamRows(org))[0]).toEqual({
        group_id: G1,
        member_count: 1,
        not_found: false,
      });
    });

    it("treats the members of a team removed since the groups were read as in no team", async () => {
      const teams = await listTeams(org);
      await refresh(org, { [G1]: [U1], [G2]: [U2] }, DAY_1);
      await saveTeams(org, [bothTeams[1]]);
      await refresh(org, { [G1]: [U1, U2, U3], [G2]: [U2] }, DAY_2, teams);
      const after = await people(org);
      expect(Object.keys(after)).toEqual([U1, U2]);
      expect(after[U1]).toMatchObject({ group_id: null, covered_since: null, watermark: null });
      expect(after[U2]).toMatchObject({ group_id: G2, covered_since: DAY_1 });
      expect(await teamRows(org)).toEqual([{ group_id: G2, member_count: 1, not_found: false }]);
    });

    it("uses the order the teams have now", async () => {
      const teams = await listTeams(org);
      await saveTeams(org, [...bothTeams].reverse());
      await refresh(org, { [G1]: [U1], [G2]: [U1] }, DAY_1, teams);
      expect((await people(org))[U1].group_id).toBe(G2);
    });

    it("waits for a save of the teams that is under way, and sees its result", async () => {
      const teams = await listTeams(org);
      let refreshed: Promise<void> | undefined;
      let settled = false;
      await inTransaction(org, async (transaction) => {
        const on = { replacements: { org, G1 }, transaction };
        await sequelize.query(
          `SELECT id FROM copilot_usage_connections WHERE organization_id = :org FOR UPDATE`,
          on,
        );
        refreshed = refresh(org, { [G1]: [U1], [G2]: [U2] }, DAY_1, teams);
        refreshed.then(
          () => (settled = true),
          () => (settled = true),
        );
        await pause(300);
        expect(settled).toBe(false);
        await sequelize.query(
          `DELETE FROM copilot_usage_teams WHERE organization_id = :org AND group_id = :G1`,
          on,
        );
      });
      await refreshed;
      expect(Object.keys(await people(org))).toEqual([U2]);
    });

    it("handles thousands of members in few queries", async () => {
      const many = Array.from({ length: 2500 }, (_, i) => user(i + 1));
      const query = jest.spyOn(sequelize, "query");
      try {
        await refresh(org, { [G1]: many }, DAY_1);
        await refresh(org, { [G2]: many }, DAY_2);
        await refresh(org, {}, DAY_30);
        expect(query.mock.calls.length).toBeLessThan(80);
      } finally {
        query.mockRestore();
      }
      const [totals] = await rows(
        `SELECT count(*)::int AS n, count(group_id)::int AS covered, count(watermark)::int AS marked
           FROM copilot_usage_people WHERE organization_id = :org`,
        { org },
      );
      expect(totals).toEqual({ n: 2500, covered: 0, marked: 0 });
    });

    it("leaves another organization's people alone", async () => {
      await connect(seed.orgB, TENANT_B);
      await saveTeams(seed.orgB, bothTeams);
      await refresh(seed.orgB, { [G1]: [U1] }, DAY_1);
      const other = await people(seed.orgB);
      await refresh(org, { [G1]: [U1] }, DAY_2);
      await refresh(org, {}, DAY_30);
      await saveTeams(org, []);
      expect(await people(seed.orgB)).toEqual(other);
    });
  });

  describe("earlier prompts", () => {
    const read = (result = "no_activity") =>
      exec(`UPDATE copilot_usage_people SET last_result = :result`, { result });
    const NEXT_DAY = new Date(DAY_30.getTime() + 24 * 60 * 60 * 1000);
    const listed = async (days: number, now = NEXT_DAY) =>
      (await listPeopleWithEarlier(org, days, now)).map(({ userId }) => userId).sort();

    it("start at the coverage of somebody new, stay with a move and end with leaving", async () => {
      await saveTeams(org, bothTeams);
      await refresh(org, { [G1]: [U1] }, DAY_1);
      expect((await people(org))[U1]).toMatchObject({
        earlier_before: DAY_1,
        earlier_from: null,
        earlier_handled: [],
        earlier_failed_runs: 0,
      });
      await refresh(org, { [G2]: [U1] }, DAY_2);
      expect((await people(org))[U1].earlier_before).toEqual(DAY_1);
      await refresh(org, {}, DAY_2);
      expect((await people(org))[U1].earlier_before).toBeNull();
      await refresh(org, { [G1]: [U1] }, DAY_30);
      expect((await people(org))[U1]).toMatchObject({
        covered_since: DAY_30,
        earlier_before: null,
      });
    });

    it("end too when the team is removed and added again before the next check", async () => {
      await saveTeams(org, bothTeams);
      await refresh(org, { [G1]: [U1] }, DAY_1);
      await saveTeams(org, [bothTeams[1]]);
      await saveTeams(org, bothTeams);
      await refresh(org, { [G1]: [U1] }, DAY_2);
      expect((await people(org))[U1].earlier_before).toBeNull();
    });

    it("are none for somebody the cleanup deleted, in this organization only", async () => {
      await connect(seed.orgB, TENANT_B);
      for (const orgId of [org, seed.orgB]) {
        await saveTeams(orgId, bothTeams);
        await refresh(orgId, { [G1]: [U1] }, DAY_1);
      }
      const { person_hash: hash } = (await people(org))[U1];
      await exec(`DELETE FROM copilot_usage_people`);
      await exec(
        `INSERT INTO copilot_usage_former_people (organization_id, person_hash)
         VALUES (:org, :hash)`,
        { org, hash },
      );
      for (const orgId of [org, seed.orgB]) {
        await refresh(orgId, { [G1]: [U1, U2] }, DAY_2);
      }
      expect((await people(org))[U1].earlier_before).toBeNull();
      expect((await people(org))[U2].earlier_before).toEqual(DAY_2);
      expect((await people(seed.orgB))[U1].earlier_before).toEqual(DAY_2);
    });

    it("are listed until the days are done, if the new ones could be read", async () => {
      await saveTeams(org, bothTeams);
      await refresh(org, { [G1]: [U1, U2], [G2]: [U3] }, DAY_30);
      expect(await listed(30)).toEqual([]);
      await read("not_readable");
      expect(await listed(30)).toEqual([]);
      await read();
      expect(await listed(30)).toEqual([U1, U2, U3]);
      expect(await listed(0)).toEqual([]);
      expect(await listed(30, new Date(NEXT_DAY.getTime() - 1))).toEqual([]);

      const stored = await people(org);
      const set = (id: string, sql: string) =>
        exec(`UPDATE copilot_usage_people SET ${sql} WHERE id = :id`, { id: stored[id].id });
      await set(U1, "earlier_before = covered_since - interval '168 hours'");
      await set(U2, "earlier_from = covered_since");
      expect(await listed(7)).toEqual([U3]);
      expect(await listed(30)).toEqual([U1, U3]);

      await refresh(org, { [G1]: [U1], [G2]: null }, DAY_30);
      expect(await listed(30)).toEqual([U1]);
    });
  });

  it("stores no Microsoft id, name or email in the clear", async () => {
    await refresh(org, { [G1]: [U1] }, DAY_1);
    const { id } = (await people(org))[U1];
    await addOccurrence(org, id);
    await inTransaction(org, (t) => storePersonName(org, id, PERSON, t));
    const [{ text }] = await rows(
      `SELECT string_agg(p::text, ' ') AS text FROM copilot_usage_people p
        WHERE organization_id = :org`,
      { org },
    );
    expect(text).toContain(G1);
    for (const secret of [U1, U1.replace(/-/g, ""), "Sample", "Person", "contoso"]) {
      expect(text.toLowerCase()).not.toContain(secret.toLowerCase());
    }
    const stored = (await people(org))[U1];
    expect(decrypt(stored.name_encrypted)).toBe(PERSON.name);
    expect(decrypt(stored.email_encrypted)).toBe(PERSON.email);
  });

  it.each<[string, () => Promise<unknown>]>([
    ["their group", () => refresh(org, { [G2]: [U2] }, DAY_2)],
    ["the list of teams", () => saveTeams(org, [bothTeams[1]])],
  ])("somebody who leaves %s loses their last attempt, and nobody else does", async (_n, leave) => {
    await refresh(org, { [G1]: [U1], [G2]: [U2] }, DAY_1);
    await exec(`UPDATE copilot_usage_people SET last_result = 'read', last_tried_at = :DAY_2`, {
      DAY_2,
    });
    await leave();
    const after = await people(org);
    expect(after[U1]).toMatchObject({ group_id: null, last_result: null, last_tried_at: null });
    expect(after[U2]).toMatchObject({ last_result: "read", last_tried_at: DAY_2 });
    await saveTeams(org, bothTeams);
    await refresh(org, { [G1]: [U1, U2] }, DAY_2);
    const back = await people(org);
    expect(back[U1]).toMatchObject({ group_id: G1, last_result: null, last_tried_at: null });
    // Moved to another team: the attempt still counts.
    expect(back[U2]).toMatchObject({ group_id: G1, last_result: "read", last_tried_at: DAY_2 });
  });

  describe("removing a team", () => {
    it("clears its people at once, so that adding it again does not read the time between", async () => {
      await refresh(org, { [G1]: [U1], [G2]: [U2] }, DAY_1);
      await saveTeams(org, [bothTeams[1]]);
      const removed = await people(org);
      expect(removed[U1]).toMatchObject({ group_id: null, covered_since: null, watermark: null });
      expect(removed[U2]).toMatchObject({ group_id: G2, covered_since: DAY_1, watermark: DAY_1 });

      await saveTeams(org, bothTeams);
      await refresh(org, { [G1]: [U1], [G2]: [U2] }, DAY_30);
      const after = await people(org);
      expect(after[U1]).toMatchObject({ covered_since: DAY_30, watermark: DAY_30 });
      expect(after[U2]).toMatchObject({ covered_since: DAY_1, watermark: DAY_1 });
    });

    it("clears everybody when the list is emptied, and nobody when a team is renamed", async () => {
      await refresh(org, { [G1]: [U1], [G2]: [U2] }, DAY_1);
      const before = await people(org);
      await saveTeams(org, [bothTeams[1], { group_id: G1, name: "Renamed" }]);
      expect(await people(org)).toEqual(before);
      await saveTeams(org, []);
      const after = await people(org);
      for (const id of [U1, U2]) {
        expect(after[id]).toMatchObject({ group_id: null, covered_since: null, watermark: null });
      }
    });
  });

  describe("listPeopleToRead", () => {
    it("gives never tried people first, then the longest ago, then by id", async () => {
      await refresh(org, { [G1]: [U1, U2], [G2]: [U3, user(4)] }, DAY_1);
      const stored = await people(org);
      const tried = (id: string, at: Date) =>
        exec(`UPDATE copilot_usage_people SET last_tried_at = :at WHERE id = :id`, {
          id: stored[id].id,
          at,
        });
      await tried(U1, DAY_30);
      await tried(U2, DAY_2);
      const listed = await listPeopleToRead(org);
      expect(listed.map((person) => person.userId)).toEqual([U3, user(4), U2, U1]);
      expect(listed[2]).toEqual({
        id: stored[U2].id,
        userId: U2,
        groupId: G1,
        teamName: "One",
        coveredSince: DAY_1,
        watermark: DAY_1,
      });
      expect(await listPeopleToRead(seed.orgB)).toEqual([]);
    });

    it("leaves out somebody whose group is not a team now", async () => {
      await refresh(org, { [G1]: [U1], [G2]: [U2] }, DAY_1);
      await exec(
        `DELETE FROM copilot_usage_teams WHERE organization_id = :org AND group_id = :G1`,
        { org, G1 },
      );
      expect((await listPeopleToRead(org)).map((person) => person.userId)).toEqual([U2]);
    });
  });

  it("leaves out the people of a group that was not found, and goes on from their watermark once it is", async () => {
    await refresh(org, { [G1]: [U1], [G2]: [U2] }, DAY_1);
    await setWatermark((await people(org))[U1], DAY_2);
    await refresh(org, { [G1]: null, [G2]: [U2] }, DAY_2);
    expect((await listPeopleToRead(org)).map((person) => person.userId)).toEqual([U2]);

    await refresh(org, { [G1]: [U1], [G2]: [U2] }, DAY_30);
    expect(await listPeopleToRead(org)).toEqual([
      expect.objectContaining({ userId: U1, coveredSince: DAY_1, watermark: DAY_2 }),
      expect.objectContaining({ userId: U2 }),
    ]);
  });

  describe("names", () => {
    let ids: Record<string, number>;
    const store = (id: number, person: GraphPerson) =>
      inTransaction(org, (t) => storePersonName(org, id, person, t));

    beforeEach(async () => {
      await refresh(org, { [G1]: [U1, U2] }, DAY_1);
      const stored = await people(org);
      ids = { [U1]: stored[U1].id, [U2]: stored[U2].id };
      await addOccurrence(org, ids[U1]);
    });

    it("asks only for people with an occurrence and without a name", async () => {
      expect(await listPeopleWithoutName(org)).toEqual([{ id: ids[U1], userId: U1 }]);
      expect(await listPeopleWithoutName(seed.orgB)).toEqual([]);
      await addOccurrence(org, ids[U1]);
      expect(await listPeopleWithoutName(org)).toHaveLength(1);
      await store(ids[U1], PERSON);
      expect(await listPeopleWithoutName(org)).toEqual([]);
    });

    it("stores nothing for somebody without an occurrence", async () => {
      await store(ids[U2], PERSON);
      expect((await people(org))[U2]).toMatchObject({
        name_encrypted: null,
        email_encrypted: null,
      });
    });

    it("leaves null what Microsoft did not give", async () => {
      await store(ids[U1], { name: PERSON.name, email: null });
      expect((await people(org))[U1].email_encrypted).toBeNull();
      await store(ids[U1], { name: null, email: PERSON.email });
      const stored = (await people(org))[U1];
      expect(stored.name_encrypted).toBeNull();
      expect(decrypt(stored.email_encrypted)).toBe(PERSON.email);
    });

    it("does not store a name for another organization's person", async () => {
      await connect(seed.orgB, TENANT_B);
      await inTransaction(seed.orgB, (t) => storePersonName(seed.orgB, ids[U1], PERSON, t));
      expect((await people(org))[U1].name_encrypted).toBeNull();
    });

    it("turning the names off clears them in the same save, and none is asked for or stored", async () => {
      await store(ids[U1], PERSON);
      await saveSettings(org, { daily_limit: 900 });
      await saveSettings(org, { show_employee_names: true });
      expect((await people(org))[U1].name_encrypted).not.toBeNull();

      const before = (await people(org))[U1];
      await saveSettings(org, { show_employee_names: false });
      const cleared = { name_encrypted: null, email_encrypted: null };
      expect((await people(org))[U1]).toEqual({
        ...before,
        ...cleared,
        updated_at: expect.any(Date),
      });
      expect(await listPeopleWithoutName(org)).toEqual([]);
      await store(ids[U1], PERSON);
      expect((await people(org))[U1]).toMatchObject(cleared);
    });

    it("turning the names off leaves another organization's names", async () => {
      await store(ids[U1], PERSON);
      await saveSettings(seed.orgB, { show_employee_names: false });
      expect((await people(org))[U1].name_encrypted).not.toBeNull();
    });

    it("a name waits for a save that turns the names off, and is then not stored", async () => {
      let stored: Promise<void> | undefined;
      let settled = false;
      await inTransaction(org, async (transaction) => {
        await sequelize.query(
          `UPDATE copilot_usage_connections SET show_employee_names = false
            WHERE organization_id = :org`,
          { replacements: { org }, transaction },
        );
        stored = store(ids[U1], PERSON);
        stored.then(
          () => (settled = true),
          () => (settled = true),
        );
        await pause(300);
        expect(settled).toBe(false);
      });
      await stored;
      expect((await people(org))[U1].name_encrypted).toBeNull();
    });
  });

  it("a disconnect and the deletion of a sensitive use at the same time both succeed", async () => {
    await refresh(org, { [G1]: [U1, U2, U3] }, DAY_1);
    const stored = Object.values(await people(org));
    const [purpose] = await rows(
      `INSERT INTO copilot_usage_purposes (organization_id, name, description, rule)
       VALUES (:org, 'Screening', 'Text', 'prohibited') RETURNING id`,
      { org },
    );
    // The disconnect reaches the flagged prompts by person, the deletion in the order stored.
    // Opposite orders, and both held at the one in the middle, make them meet.
    for (const person of [...stored].reverse()) await addOccurrence(org, person.id, purpose.id);

    let both: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await inTransaction(org, async (transaction) => {
      await sequelize.query(
        `SELECT id FROM copilot_usage_occurrences
          WHERE organization_id = :org AND person_id = :middle FOR UPDATE`,
        { replacements: { org, middle: stored[1].id }, transaction },
      );
      const disconnected = disconnect(org, seed.userA);
      await pause(500);
      both = Promise.allSettled([disconnected, deletePurpose(org, purpose.id)]);
      await pause(500);
    });
    const reasons = ((await both) ?? []).map((result) =>
      result.status === "rejected" ? result.reason : "fulfilled",
    );
    expect(reasons).toEqual(["fulfilled", "fulfilled"]);
    expect(await count("copilot_usage_people", org)).toBe(0);
    expect(await count("copilot_usage_purposes", org)).toBe(0);
  });

  it("a disconnect deletes people, occurrences and hashes, and leaves findings and statistics", async () => {
    await connect(seed.orgB, TENANT_B);
    await saveTeams(seed.orgB, bothTeams);
    for (const orgId of [org, seed.orgB]) {
      await refresh(orgId, { [G1]: [U1] }, DAY_1);
      await addOccurrence(orgId, (await people(orgId))[U1].id);
      await exec(
        `INSERT INTO copilot_usage_processed (organization_id, interaction_hash)
         VALUES (:orgId, :hash)`,
        { orgId, hash: "a".repeat(64) },
      );
      await exec(
        `INSERT INTO copilot_usage_daily_stats (organization_id, day, group_id)
         VALUES (:orgId, '2026-03-01', :group)`,
        { orgId, group: G1 },
      );
    }
    const findings = () =>
      rows(`SELECT * FROM copilot_usage_findings WHERE organization_id = :org`, { org });
    const finding = await findings();

    await disconnect(org, seed.userA);

    const personal = [
      "copilot_usage_people",
      "copilot_usage_occurrences",
      "copilot_usage_processed",
    ];
    for (const table of personal) {
      expect([table, await count(table, org)]).toEqual([table, 0]);
      expect([table, await count(table, seed.orgB)]).toEqual([table, 1]);
    }
    expect(await findings()).toEqual(finding);
    expect(finding).toHaveLength(1);
    expect(await count("copilot_usage_daily_stats", org)).toBe(1);

    // The member counts went with the teams: the same group starts as never read.
    await exec(
      `UPDATE copilot_usage_connections SET status = 'active', tenant_id = :TENANT
        WHERE organization_id = :org`,
      { org, TENANT },
    );
    await saveTeams(org, bothTeams);
    expect((await teamRows(org))[0]).toEqual({
      group_id: G1,
      member_count: null,
      not_found: false,
    });
  });
});
