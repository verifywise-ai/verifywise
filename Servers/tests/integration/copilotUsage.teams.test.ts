/**
 * The teams an organization covers, against a real database. Only Microsoft is faked (the
 * member count of a group). The order, the kept row ids, the clearing and above all the
 * lock on the connection row are the database's work. Run with RLS_ENFORCEMENT_ENABLED=true
 * and DB_APP_USER set to check the row-level security policies too.
 */

const mockMembers = jest.fn();
jest.mock("../../extensions/copilot-usage/graphClient", () => ({
  ...jest.requireActual("../../extensions/copilot-usage/graphClient"),
  createGraphClient: (_orgId: number, tenantId: string) => ({
    getGroupMembers: (groupId: string) => mockMembers(tenantId, groupId),
  }),
}));

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { disconnect } from "../../extensions/copilot-usage/connection.service";
import { CopilotUsageError } from "../../extensions/copilot-usage/copilotUsage.errors";
import { GraphError } from "../../extensions/copilot-usage/graphClient";
import { checkTeam, listTeams, saveTeams } from "../../extensions/copilot-usage/teams.service";
import { registerAllSyncProviders } from "../../extensions/sync-engine/providers";
import { cleanupDatabase, seedTwoOrgsAndUsers, type TwoOrgsSeed } from "./helpers";

jest.setTimeout(60_000);

const TENANT = "aaaaaaaa-1111-4111-8111-111111111111";
const G1 = "cccccccc-0000-4000-8000-000000000001";
const G2 = "cccccccc-0000-4000-8000-000000000002";
const G3 = "cccccccc-0000-4000-8000-000000000003";

type Row = Record<string, any>;

async function rows(sql: string, replacements: Row = {}): Promise<Row[]> {
  return (await sequelize.query(sql, { replacements, type: QueryTypes.SELECT })) as Row[];
}
async function exec(sql: string, replacements: Row = {}): Promise<void> {
  await sequelize.query(sql, { replacements });
}
const connectionRow = async (orgId: number) =>
  (
    await rows(`SELECT * FROM copilot_usage_connections WHERE organization_id = :orgId`, { orgId })
  )[0];
const stored = (orgId: number) =>
  rows(
    `SELECT id, group_id, name, position FROM copilot_usage_teams
      WHERE organization_id = :orgId ORDER BY position, id`,
    { orgId },
  );

async function connect(orgId: number, status = "active", tenantId: string | null = TENANT) {
  await exec(
    `INSERT INTO copilot_usage_connections (organization_id, status, tenant_id, connected_at)
     VALUES (:orgId, :status, :tenantId, now())
     ON CONFLICT (organization_id) DO UPDATE
       SET status = :status, tenant_id = :tenantId, updated_at = now()`,
    { orgId, status, tenantId },
  );
}

async function failure(promise: Promise<unknown>): Promise<CopilotUsageError> {
  const error = await promise.then(
    () => undefined,
    (e) => e,
  );
  expect(error).toBeInstanceOf(CopilotUsageError);
  return error;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Whatever a test does, afterEach ends every held transaction and waits for every save, so a
// failed expectation fails the test instead of leaving a lock open for the cleanup to wait on.
const holders: Array<{ release: (action?: "commit" | "rollback") => void; done: Promise<void> }> =
  [];
const inFlight: Array<Promise<unknown>> = [];
const track = <T>(promise: Promise<T>): Promise<T> => {
  inFlight.push(promise.catch(() => undefined));
  return promise;
};

/** Holds the connection row's lock the way a tenant change or a disconnect does. */
async function holdConnectionLock(orgId: number) {
  let release!: (action: "commit" | "rollback") => void;
  const decision = new Promise<"commit" | "rollback">((resolve) => (release = resolve));
  let locked!: () => void;
  const ready = new Promise<void>((resolve) => (locked = resolve));
  let tx!: Transaction;
  const done = sequelize
    .transaction(async (transaction) => {
      tx = transaction;
      await sequelize.query(
        `SELECT id FROM copilot_usage_connections WHERE organization_id = :orgId FOR UPDATE`,
        { replacements: { orgId }, transaction },
      );
      locked();
      if ((await decision) === "rollback") throw new Error("rollback");
    })
    .catch((error) => {
      if (error.message !== "rollback") throw error;
    });
  await ready;
  const holder = {
    query: (sql: string, replacements: Row) =>
      sequelize.query(sql, { replacements, transaction: tx }),
    // Safe to call twice: the first decision stands.
    release: (action: "commit" | "rollback" = "commit") => release(action),
    done,
  };
  holders.push(holder);
  return holder;
}

describe("copilot usage teams", () => {
  let seed: TwoOrgsSeed;

  beforeAll(async () => {
    await cleanupDatabase();
    registerAllSyncProviders();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await exec(`DELETE FROM copilot_usage_connections`);
    await exec(`DELETE FROM extension_sync_runs`);
    seed = await seedTwoOrgsAndUsers();
    await connect(seed.orgA);
  });

  afterEach(async () => {
    for (const holder of holders.splice(0)) {
      holder.release("rollback");
      await holder.done.catch(() => undefined);
    }
    await Promise.all(inFlight.splice(0));
  });

  afterAll(cleanupDatabase);

  it("keeps the order of the input and lists it back", async () => {
    const { after: saved } = await saveTeams(seed.orgA, [
      { group_id: G3, name: "Third id, first place" },
      { group_id: G1, name: "Second place" },
      { group_id: G2, name: "Last" },
    ]);
    expect(saved.map((team) => [team.group_id, team.position])).toEqual([
      [G3, 0],
      [G1, 1],
      [G2, 2],
    ]);
    expect(await listTeams(seed.orgA)).toEqual(saved);
    expect(await stored(seed.orgA)).toEqual(saved);
  });

  it("keeps the row id of a group that stays, whatever happens to its name or place", async () => {
    const {
      after: [first, second],
    } = await saveTeams(seed.orgA, [
      { group_id: G1, name: "One" },
      { group_id: G2, name: "Two" },
    ]);
    const { after: saved } = await saveTeams(seed.orgA, [
      { group_id: ` {${G2.toUpperCase()}} `, name: "Two, renamed" },
      { group_id: G3, name: "Three" },
    ]);
    expect(saved).toEqual([
      { id: second.id, group_id: G2, name: "Two, renamed", position: 0 },
      expect.objectContaining({ group_id: G3, name: "Three", position: 1 }),
    ]);
    expect(saved.map((team) => team.id)).not.toContain(first.id);
  });

  it("clears the teams with an empty list", async () => {
    await saveTeams(seed.orgA, [{ group_id: G1, name: "One" }]);
    expect((await saveTeams(seed.orgA, [])).after).toEqual([]);
    expect(await stored(seed.orgA)).toEqual([]);
  });

  it("stores nothing when any entry is refused", async () => {
    await saveTeams(seed.orgA, [{ group_id: G1, name: "One" }]);
    await failure(
      saveTeams(seed.orgA, [
        { group_id: G2, name: "Fine" },
        { group_id: "nope", name: "Bad" },
      ]),
    );
    expect((await stored(seed.orgA)).map((team) => team.group_id)).toEqual([G1]);
  });

  it.each(["pending", "needs_attention", "not_connected"])(
    "is 409 not_connected when the connection is %s",
    async (status) => {
      await connect(seed.orgA, status, status === "not_connected" ? null : TENANT);
      expect(await failure(saveTeams(seed.orgA, [{ group_id: G1, name: "One" }]))).toMatchObject({
        status: 409,
        code: "not_connected",
      });
      expect(await stored(seed.orgA)).toEqual([]);
    },
  );

  it("is 409 not_connected for an organization with no connection row at all", async () => {
    expect(await failure(saveTeams(seed.orgB, [{ group_id: G1, name: "One" }]))).toMatchObject({
      status: 409,
      code: "not_connected",
    });
  });

  it("leaves another organization's teams alone, and does not list them", async () => {
    await connect(seed.orgB, "active", "bbbbbbbb-2222-4222-8222-222222222222");
    const { after: other } = await saveTeams(seed.orgB, [
      { group_id: G1, name: "Theirs" },
      { group_id: G2, name: "Theirs too" },
    ]);
    await saveTeams(seed.orgA, [{ group_id: G1, name: "Ours" }]);
    await saveTeams(seed.orgA, []);
    expect(await stored(seed.orgB)).toEqual(other);
    expect(await listTeams(seed.orgA)).toEqual([]);
    expect(await listTeams(seed.orgB)).toEqual(other);
  });

  describe("racing a change of the connection", () => {
    it("waits for the lock, and is refused when the tenant was removed meanwhile", async () => {
      const hold = await holdConnectionLock(seed.orgA);
      let settled = false;
      const save = track(saveTeams(seed.orgA, [{ group_id: G1, name: "One" }]));
      save.then(
        () => (settled = true),
        () => (settled = true),
      );
      await pause(500);
      expect(settled).toBe(false);

      await hold.query(
        `UPDATE copilot_usage_connections
            SET status = 'not_connected', tenant_id = NULL WHERE organization_id = :orgId`,
        { orgId: seed.orgA },
      );
      hold.release("commit");
      await hold.done;

      expect(await failure(save)).toMatchObject({ status: 409, code: "not_connected" });
      expect(await stored(seed.orgA)).toEqual([]);
    });

    it("saves once the lock is released with the connection unchanged", async () => {
      const hold = await holdConnectionLock(seed.orgA);
      const save = track(saveTeams(seed.orgA, [{ group_id: G1, name: "One" }]));
      await pause(300);
      hold.release("rollback");
      await hold.done;
      expect((await save).after).toHaveLength(1);
    });

    it("a tenant change that already holds the lock sees no team added beside it", async () => {
      const hold = await holdConnectionLock(seed.orgA);
      const save = track(saveTeams(seed.orgA, [{ group_id: G1, name: "One" }]));
      await pause(300);
      // The change looks for teams under the lock, as assertTenantAllowed does.
      const [teamsSeen] = (await hold.query(
        `SELECT id FROM copilot_usage_teams WHERE organization_id = :orgId`,
        { orgId: seed.orgA },
      )) as unknown as [unknown[]];
      expect(teamsSeen).toEqual([]);
      await hold.query(
        `UPDATE copilot_usage_connections SET tenant_id = :tenant, status = 'pending'
          WHERE organization_id = :orgId`,
        { orgId: seed.orgA, tenant: "dddddddd-4444-4444-8444-444444444444" },
      );
      hold.release("commit");
      await hold.done;
      expect(await failure(save)).toMatchObject({ code: "not_connected" });
      expect((await connectionRow(seed.orgA)).tenant_id).toBe(
        "dddddddd-4444-4444-8444-444444444444",
      );
      expect(await stored(seed.orgA)).toEqual([]);
    });

    it("a save and a disconnect started together leave no team behind", async () => {
      await saveTeams(seed.orgA, [{ group_id: G1, name: "One" }]);
      const results = await Promise.allSettled([
        saveTeams(seed.orgA, [
          { group_id: G1, name: "One" },
          { group_id: G2, name: "Two" },
        ]),
        disconnect(seed.orgA, seed.userA),
      ]);
      expect(results[1].status).toBe("fulfilled");
      if (results[0].status === "rejected") {
        expect(results[0].reason).toMatchObject({ code: "not_connected" });
      }
      expect(await stored(seed.orgA)).toEqual([]);
      expect((await connectionRow(seed.orgA)).status).toBe("not_connected");
    });
  });

  describe("checkTeam", () => {
    it("counts the members of a group that is not saved", async () => {
      mockMembers.mockResolvedValue(["u1", "u2"]);
      expect(await checkTeam(seed.orgA, ` {${G1.toUpperCase()}} `)).toEqual({ members: 2 });
      expect(mockMembers).toHaveBeenCalledWith(TENANT, G1);
      expect(await stored(seed.orgA)).toEqual([]);
    });

    it("is 404 for a group Microsoft does not know, and leaves the connection as it was", async () => {
      const before = await connectionRow(seed.orgA);
      mockMembers.mockRejectedValue(new GraphError("not_found"));
      expect(await failure(checkTeam(seed.orgA, G1))).toMatchObject({
        status: 404,
        code: "group_not_found",
      });
      expect(await connectionRow(seed.orgA)).toEqual(before);
    });

    it("is 409 without an active connection, and does not call Microsoft", async () => {
      await connect(seed.orgA, "pending");
      expect(await failure(checkTeam(seed.orgA, G1))).toMatchObject({ status: 409 });
      expect(mockMembers).not.toHaveBeenCalled();
    });
  });
});
