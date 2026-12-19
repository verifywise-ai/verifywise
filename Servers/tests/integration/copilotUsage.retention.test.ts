/**
 * The daily deletion of expired Copilot results and its row in Settings > Data retention,
 * against a real database. Run with RLS_ENFORCEMENT_ENABLED=true and DB_APP_USER set to check
 * the row-level security policies too.
 */

// First, so that its stand-in for the audit ledger is the one this file sees.
import "./setup";
import type { Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { lockConnection } from "../../extensions/copilot-usage/connection.service";
import { hashKeyFor } from "../../extensions/copilot-usage/credentials.service";
import { listPeopleToRead, refreshPeople } from "../../extensions/copilot-usage/people.service";
import { saveStep } from "../../extensions/copilot-usage/saveStep";
import { listTeams } from "../../extensions/copilot-usage/teams.service";
import {
  claimRun,
  createRunContext,
  type EngineRunContext,
} from "../../extensions/sync-engine/claim";
import { registerAllSyncProviders } from "../../extensions/sync-engine/providers";
import { getSyncProvider } from "../../extensions/sync-engine/registry";
import {
  runCopilotUsageRetention,
  runCopilotUsageRetentionAllOrgs,
} from "../../services/automations/actions/copilotUsageRetention";
import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { createTestProject } from "../factories";
import { cleanupDatabase } from "./helpers";
import {
  exec,
  G1,
  G2,
  KEY,
  rows,
  seedReadyOrganization,
  setCopilotEnvironment,
  TENANT,
  user,
  type ReadyOrganization,
  type Row,
} from "./copilotUsage.syncFixtures";
import {
  seedTwoTenantContexts,
  type TenantContext,
} from "./tenant-isolation/tenantIsolation.harness";

jest.setTimeout(60_000);

/**
 * Retention is 90 days, so prompts from before 2026-01-28T02:00Z have expired. In Toronto it
 * is still 27 April now, and the clocks changed in between.
 */
const NOW = new Date("2026-04-28T02:00:00Z");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ago = (days: number, minutes = 0) => new Date(NOW.getTime() - days * DAY - minutes * MINUTE);

const settled = <T>(promise: Promise<T>) => Promise.allSettled([promise]).then(([r]) => r);

/** Waits until this many connections to the test database wait for a lock. */
async function waiters(wanted: number): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const [{ n }] = await rows(
      `SELECT count(DISTINCT l.pid)::int AS n FROM pg_locks l
         JOIN pg_stat_activity a ON a.pid = l.pid
        WHERE NOT l.granted AND a.datname = current_database()`,
    );
    if (n >= wanted) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Fewer than ${wanted} connections wait for a lock`);
}

let made = 0;

async function addPerson(org: number, values: Row = {}): Promise<number> {
  made += 1;
  const [{ id }] = await rows(
    `INSERT INTO copilot_usage_people
       (organization_id, person_hash, user_id_encrypted, name_encrypted, email_encrypted, group_id,
        covered_since, watermark)
     VALUES (:org, lpad(:made, 64, '0'), 'user', 'name', 'email', :group, :at, :at) RETURNING id`,
    { org, made: String(made), group: null, at: ago(1), ...values },
  );
  return id;
}

async function addFinding(org: number, purpose: number | null): Promise<number> {
  const [{ id }] = await rows(
    `INSERT INTO copilot_usage_findings
       (organization_id, purpose_id, purpose_name, rule, group_id, team_name, prompt_count,
        people_count, first_seen_at, last_seen_at)
     VALUES (:org, :purpose, 'Emotion reading', 'prohibited', :group, 'One', 7, 3, :at, :at)
     RETURNING id`,
    { org, purpose, group: G1, at: ago(200) },
  );
  return id;
}

async function addOccurrence(
  org: number,
  person: number,
  at: Date,
  finding: number | null = null,
  transaction?: Transaction,
): Promise<number> {
  const [[{ id }]] = (await sequelize.query(
    `INSERT INTO copilot_usage_occurrences
       (organization_id, finding_id, purpose_name, rule, person_id, group_id, team_name,
        interaction_id_encrypted, occurred_at, app_class, certainty, reason_code)
     VALUES (:org, :finding, 'Emotion reading', 'prohibited', :person, :group, 'One', 'id', :at,
        'Word', 'likely', 'states_purpose') RETURNING id`,
    { replacements: { org, finding, person, group: G1, at }, transaction },
  )) as unknown as [Array<{ id: number }>];
  return id;
}

const addHash = (org: number, name: string, at: Date) =>
  exec(
    `INSERT INTO copilot_usage_processed (organization_id, interaction_hash, handled_at)
     VALUES (:org, rpad(:name, 64, '0'), :at)`,
    { org, name, at },
  );

const addStats = (org: number, day: string) =>
  exec(
    `INSERT INTO copilot_usage_daily_stats (organization_id, day, group_id)
     VALUES (:org, :day, :group)`,
    { org, day, group: G1 },
  );

const ids = async (table: string, org: number): Promise<number[]> =>
  (
    await rows(`SELECT id FROM copilot_usage_${table} WHERE organization_id = :org ORDER BY id`, {
      org,
    })
  ).map((row) => row.id);
const days = async (table: string, org: number): Promise<string[]> =>
  (
    await rows(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day FROM copilot_usage_${table}
        WHERE organization_id = :org ORDER BY day`,
      { org },
    )
  ).map((row) => row.day);
const person = async (id: number): Promise<Row | undefined> =>
  (await rows(`SELECT * FROM copilot_usage_people WHERE id = :id`, { id }))[0];
const runs = (org: number) =>
  rows(`SELECT * FROM data_retention_runs WHERE organization_id = :org ORDER BY id`, { org });

describe("copilot usage retention", () => {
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
    [{ id: otherOrg }] = await rows(
      `SELECT id FROM organizations WHERE id <> :org ORDER BY id DESC LIMIT 1`,
      { org },
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(cleanupDatabase);

  it("deletes occurrences by the time of the prompt and keeps the finding's numbers", async () => {
    const one = await addPerson(org, { group: G1 });
    const finding = await addFinding(org, ready.purpose);
    const [before] = await rows(`SELECT * FROM copilot_usage_findings WHERE id = :finding`, {
      finding,
    });
    await addOccurrence(org, one, ago(90, 1), finding);
    await addOccurrence(org, one, ago(90, 1));
    const kept = [
      await addOccurrence(org, one, ago(90), finding),
      await addOccurrence(org, one, ago(89, 23 * 60)),
    ];

    expect(await runCopilotUsageRetention(org, NOW)).toEqual({ occurrences: 2, people: 0 });

    expect(await ids("occurrences", org)).toEqual(kept);
    expect(
      await rows(`SELECT * FROM copilot_usage_findings WHERE id = :finding`, { finding }),
    ).toEqual([before]);
    expect(await person(one)).toMatchObject({ name_encrypted: "name", email_encrypted: "email" });
    expect(await runs(org)).toEqual([
      expect.objectContaining({
        record_type: "copilot_usage_occurrences",
        cutoff: ago(90),
        deleted_count: 2,
        status: "success",
        error: null,
      }),
    ]);
  });

  it("keeps an occurrence of an earlier prompt for the whole period after its check", async () => {
    const one = await addPerson(org, { group: G1 });
    const expired = await addOccurrence(org, one, ago(120));
    const kept = await addOccurrence(org, one, ago(119));
    const keepFrom = (id: number, at: Date) =>
      exec(`UPDATE copilot_usage_occurrences SET kept_from = :at WHERE id = :id`, { id, at });
    await keepFrom(expired, ago(90, 1));
    await keepFrom(kept, ago(90));
    expect(await runCopilotUsageRetention(org, NOW)).toEqual({ occurrences: 1, people: 0 });
    expect(await ids("occurrences", org)).toEqual([kept]);
  });

  it("remembers the hash of a person it deletes, and nothing else", async () => {
    await addPerson(org);
    const [{ person_hash: hash }] = await rows(`SELECT person_hash FROM copilot_usage_people`);
    expect(await runCopilotUsageRetention(org, NOW)).toEqual({ occurrences: 0, people: 1 });
    expect(await rows(`SELECT * FROM copilot_usage_former_people`)).toEqual([
      {
        id: expect.any(Number),
        organization_id: org,
        person_hash: hash,
        created_at: expect.any(Date),
        updated_at: NOW,
      },
    ]);
  });

  it("forgets that hash 38 days after it was last stored", async () => {
    const add = (name: string, at: Date) =>
      exec(
        `INSERT INTO copilot_usage_former_people (organization_id, person_hash, updated_at)
         VALUES (:org, rpad(:name, 64, '0'), :at)`,
        { org, name, at },
      );
    await add("a", ago(38, 1));
    await add("b", ago(38));
    // Back in a team and gone again: the time starts anew.
    const again = await addPerson(org);
    const [{ person_hash: hash }] = await rows(
      `SELECT person_hash FROM copilot_usage_people WHERE id = :again`,
      { again },
    );
    await exec(
      `INSERT INTO copilot_usage_former_people (organization_id, person_hash, updated_at)
       VALUES (:org, :hash, :at)`,
      { org, hash, at: ago(37) },
    );
    expect(await runCopilotUsageRetention(org, NOW)).toEqual({ occurrences: 0, people: 1 });
    expect(
      await rows(`SELECT person_hash, updated_at FROM copilot_usage_former_people ORDER BY id`),
    ).toEqual([
      { person_hash: "b".padEnd(64, "0"), updated_at: ago(38) },
      { person_hash: hash, updated_at: NOW },
    ]);
  });

  it("uses the period of the organization", async () => {
    const one = await addPerson(org, { group: G1 });
    await addOccurrence(org, one, ago(31));
    const kept = await addOccurrence(org, one, ago(29));
    await exec(
      `UPDATE copilot_usage_connections SET retention_days = 30 WHERE organization_id = :org`,
      { org },
    );
    expect(await runCopilotUsageRetention(org, NOW)).toEqual({ occurrences: 1, people: 0 });
    expect(await ids("occurrences", org)).toEqual([kept]);
  });

  async function addApprovedDays(...values: string[]) {
    const project = await createTestProject(org, ready.userId);
    const [{ id }] = await rows(
      `INSERT INTO copilot_usage_approvals (organization_id, purpose_id, project_id, starts_on)
       VALUES (:org, :purpose, :project, '2025-01-01') RETURNING id`,
      { org, purpose: ready.purpose, project },
    );
    for (const day of values) {
      await exec(
        `INSERT INTO copilot_usage_approved_daily
           (organization_id, approval_id, group_id, day, prompts) VALUES (:org, :id, :group, :day, 1)`,
        { org, id, group: G1, day },
      );
    }
  }

  it.each([["UTC"], ["America/Toronto"], ["Pacific/Auckland"]])(
    "hashes go after 8 days and counts after 365, with the session in %s",
    async (zone) => {
      const begin = sequelize.transaction.bind(sequelize) as (
        work: (t: Transaction) => Promise<unknown>,
      ) => Promise<unknown>;
      jest.spyOn(sequelize, "transaction").mockImplementation(((
        work: (t: Transaction) => Promise<unknown>,
      ) =>
        begin(async (transaction) => {
          await sequelize.query(`SET LOCAL TIME ZONE '${zone}'`, { transaction });
          return work(transaction);
        })) as unknown as typeof sequelize.transaction);
      const one = await addPerson(org, { group: G1 });
      await addOccurrence(org, one, ago(90, 1));
      const kept = await addOccurrence(org, one, ago(90, -1));
      await addHash(org, "a", ago(8, 1));
      await addHash(org, "b", ago(8, -1));
      await addStats(org, "2025-04-27");
      await addStats(org, "2025-04-28");
      await addApprovedDays("2025-04-27", "2025-04-28");

      await runCopilotUsageRetention(org, NOW);

      expect(await ids("occurrences", org)).toEqual([kept]);
      expect(
        await rows(
          `SELECT interaction_hash FROM copilot_usage_processed WHERE organization_id = :org`,
          {
            org,
          },
        ),
      ).toEqual([{ interaction_hash: "b".padEnd(64, "0") }]);
      expect(await days("daily_stats", org)).toEqual(["2025-04-28"]);
      expect(await days("approved_daily", org)).toEqual(["2025-04-28"]);
    },
  );

  it("deletes a person who is in no team once their last occurrence is gone", async () => {
    const left = await addPerson(org);
    const removedTeam = await addPerson(org, { group: G2 });
    const expiring = await addPerson(org);
    const stillFlagged = await addPerson(org);
    await addOccurrence(org, expiring, ago(91));
    await addOccurrence(org, stillFlagged, ago(5));

    expect(await runCopilotUsageRetention(org, NOW)).toEqual({ occurrences: 1, people: 3 });

    expect(await person(left)).toBeUndefined();
    expect(await person(removedTeam)).toBeUndefined();
    expect(await person(expiring)).toBeUndefined();
    expect(await person(stillFlagged)).toMatchObject({
      name_encrypted: "name",
      email_encrypted: "email",
    });
  });

  it.each([
    ["a team", false],
    ["a team whose group was not found", true],
  ])("clears only name and email of a person who is still in %s", async (_name, notFound) => {
    await exec(
      `UPDATE copilot_usage_teams SET not_found = :notFound WHERE organization_id = :org`,
      {
        org,
        notFound,
      },
    );
    const one = await addPerson(org, { group: G1 });
    const before = await person(one);
    await addOccurrence(org, one, ago(91));
    expect(await runCopilotUsageRetention(org, NOW)).toEqual({ occurrences: 1, people: 0 });
    expect(await person(one)).toEqual({
      ...before,
      name_encrypted: null,
      email_encrypted: null,
      updated_at: expect.any(Date),
    });
  });

  it("leaves another organization alone and does nothing without a connection row", async () => {
    const other = await addPerson(otherOrg);
    await addOccurrence(otherOrg, other, ago(400));
    await addHash(otherOrg, "a", ago(400));
    await addStats(otherOrg, "2024-01-01");
    const lone = await addPerson(otherOrg);

    await runCopilotUsageRetention(org, NOW);
    expect(await runCopilotUsageRetention(otherOrg, NOW)).toEqual({ occurrences: 0, people: 0 });

    expect(await ids("occurrences", otherOrg)).toHaveLength(1);
    expect(await ids("processed", otherOrg)).toHaveLength(1);
    expect(await ids("daily_stats", otherOrg)).toHaveLength(1);
    expect(await ids("people", otherOrg)).toEqual([other, lone]);
    expect(await runs(otherOrg)).toEqual([]);
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      "the extension is off",
      () =>
        exec(`UPDATE extension_enablements SET enabled = FALSE WHERE organization_id = :org`, {
          org,
        }),
    ],
    [
      "the deployment no longer has the feature",
      async () => {
        for (const name of Object.keys(process.env)) {
          if (name.startsWith("COPILOT_USAGE_")) delete process.env[name];
        }
      },
    ],
    [
      "the tenant is disconnected",
      () =>
        exec(
          `UPDATE copilot_usage_connections SET status = 'not_connected', tenant_id = NULL
            WHERE organization_id = :org`,
          { org },
        ),
    ],
  ])("the daily job deletes the same while %s", async (_name, change) => {
    try {
      const gone = await addPerson(org);
      await addOccurrence(org, gone, new Date(Date.now() - 91 * DAY));
      const recent = await addPerson(org);
      const kept = await addOccurrence(org, recent, new Date(Date.now() - 10 * DAY));
      await addHash(org, "a", new Date(Date.now() - 9 * DAY));
      await change();

      await runCopilotUsageRetentionAllOrgs();

      expect(await ids("occurrences", org)).toEqual([kept]);
      expect(await ids("people", org)).toEqual([recent]);
      expect(await ids("processed", org)).toEqual([]);
      expect(await runs(org)).toEqual([expect.objectContaining({ deleted_count: 1 })]);
      expect(await runs(otherOrg)).toEqual([]);
    } finally {
      setCopilotEnvironment();
    }
  });

  describe("next to a running save", () => {
    let ctx: EngineRunContext | undefined;
    afterEach(() => ctx?.dispose());

    const whileConnectionIsHeld = (work: (t: Transaction) => Promise<unknown>) =>
      inOrganizationQueryScope(org, () =>
        sequelize.transaction(async (transaction) => {
          await lockConnection(org, transaction);
          await work(transaction);
        }),
      );

    it("keeps a person in no team who gets an occurrence while the deletion waits", async () => {
      const one = await addPerson(org);
      let retention: ReturnType<typeof runCopilotUsageRetention> | undefined;
      await whileConnectionIsHeld(async (transaction) => {
        retention = runCopilotUsageRetention(org, NOW);
        void settled(retention);
        await waiters(1);
        await addOccurrence(org, one, ago(1), null, transaction);
      });
      expect(await retention).toEqual({ occurrences: 0, people: 0 });
      expect(await person(one)).toMatchObject({ name_encrypted: "name" });
      expect(await ids("occurrences", org)).toHaveLength(1);
    });

    it.each(["the save", "the deletion"])("both succeed when %s comes first", async (first) => {
      const [team] = await listTeams(org);
      const hashKey = await hashKeyFor(org);
      await inOrganizationQueryScope(org, () =>
        sequelize.transaction((transaction) =>
          refreshPeople({
            orgId: org,
            tenantId: TENANT,
            hashKey,
            members: [{ team, userIds: [user(1)] }],
            now: ago(10),
            transaction,
          }),
        ),
      );
      const [reader] = await listPeopleToRead(org);
      ctx = createRunContext(getSyncProvider(KEY), await claimRun(KEY, org, "manual", null), null);
      const running = ctx;
      const save = () =>
        saveStep(running, {
          tenantId: TENANT,
          hashKey,
          person: reader,
          handled: [
            {
              id: "interaction-1",
              createdAt: ago(1).toISOString(),
              appClass: "Word",
              result: {
                checked: true,
                purposeId: ready.purpose,
                clear: true,
                aboutRealPeople: "yes",
                reason: "states_purpose",
              },
              sent: true,
            },
          ],
          watermark: ago(0, 1),
          lastResult: "read",
          now: NOW,
        });
      const remove = () => runCopilotUsageRetention(org, NOW);
      let both: Promise<PromiseSettledResult<unknown>[]> | undefined;
      await whileConnectionIsHeld(async () => {
        const work = [first === "the save" ? save() : remove()] as Promise<unknown>[];
        void settled(work[0]);
        await waiters(1);
        work.push(first === "the save" ? remove() : save());
        both = Promise.allSettled(work);
        await waiters(2);
      });
      const results = (await both)!;
      expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
      expect(results).toContainEqual({
        status: "fulfilled",
        value: { saved: true, counts: { read: 1, checked: 1, notChecked: 0 } },
      });
      expect(await ids("people", org)).toEqual([reader.id]);
      expect(await ids("occurrences", org)).toHaveLength(1);
      expect(await ids("processed", org)).toHaveLength(1);
    });
  });
});

describe("the Data retention row", () => {
  let owner: TenantContext;
  let attacker: TenantContext;

  const row = async (who: TenantContext): Promise<Row | undefined> => {
    const response = await who.request.get("/api/data-retention").expect(200);
    return response.body.data.rows.find((one: Row) => one.key === "copilot_usage_occurrences");
  };
  const put = (body: Row) => owner.request.put("/api/v1/copilot-usage/settings").send(body);
  /** The test app replaces the ledger write with a mock (setup.ts). */
  const ledger = () =>
    (appendToAuditLedger as jest.Mock).mock.calls
      .map(([entry]) => entry)
      .filter((entry) => entry.entityType === "data_retention");

  beforeAll(setCopilotEnvironment);
  beforeEach(async () => {
    (appendToAuditLedger as jest.Mock).mockClear();
    await cleanupDatabase();
    await exec(`DELETE FROM copilot_usage_connections`);
    ({ owner, attacker } = await seedTwoTenantContexts());
    await exec(
      `INSERT INTO extension_enablements
         (organization_id, extension_id, enabled, enabled_at, enabled_by)
       SELECT :org, id, TRUE, now(), :userId FROM extensions WHERE key = :key`,
      { org: owner.orgId, userId: owner.userId, key: KEY },
    );
  });
  afterAll(cleanupDatabase);

  it("is there only with a connection row, and read-only while the extension is off", async () => {
    expect(await row(owner)).toBeUndefined();
    await put({ retention_days: 60 }).expect(200);
    await runCopilotUsageRetention(owner.orgId);
    expect(await row(owner)).toEqual({
      key: "copilot_usage_occurrences",
      period: { unit: "days", value: 60 },
      automaticDeletion: "yes",
      lastCleanup: { ranAt: expect.any(String), deletedCount: 0, status: "success" },
      source: "app",
      editable: true,
    });
    expect(await row(attacker)).toBeUndefined();

    await exec(`UPDATE extension_enablements SET enabled = FALSE WHERE organization_id = :org`, {
      org: owner.orgId,
    });
    expect(await row(owner)).toMatchObject({
      period: { unit: "days", value: 60 },
      editable: false,
      readOnlyReason: "extension_off",
    });
    await put({ retention_days: 30 }).expect(403);
  });

  it("a save writes one ledger entry, and only when the number changed", async () => {
    await put({ retention_days: 60, daily_limit: 700 }).expect(200);
    await put({ retention_days: 60 }).expect(200);
    await put({ daily_limit: 800 }).expect(200);
    await put({ retention_days: 10 }).expect(400);
    expect(await ledger()).toEqual([
      {
        organizationId: owner.orgId,
        entryType: "event_log",
        entityType: "data_retention",
        userId: owner.userId,
        eventType: "Update",
        description: "Copilot usage findings retention changed from 90 days to 60 days",
      },
    ]);
  });
});
