/**
 * Copilot usage tables: copilot_usage_connections, copilot_usage_connect_attempts,
 * copilot_usage_teams, copilot_usage_reviewers, copilot_usage_purposes,
 * copilot_usage_approvals and the six tables of the sync: copilot_usage_people,
 * copilot_usage_former_people, copilot_usage_processed, copilot_usage_findings, copilot_usage_occurrences,
 * copilot_usage_daily_stats and copilot_usage_approved_daily.
 *
 * The first part checks the policies themselves. Like mcp-call-logs-rls-policies.test.ts, it
 * SETs LOCAL ROLE to the non-owner runtime role, because PostgreSQL does not apply row-level
 * security to the table owner. The second part goes through /api/v1/copilot-usage, which is
 * keyed by the caller's organization, and for a purpose by its id too. Only Microsoft is faked.
 *
 * CI runs this file with RLS enforcement off and on, so the cases that depend on the
 * request's own transaction are here too.
 */

const mockVerify = jest.fn();
const mockCheckAccess = jest.fn();
const mockMembers = jest.fn();
jest.mock("../../../extensions/copilot-usage/microsoftAuth", () => ({
  ...jest.requireActual("../../../extensions/copilot-usage/microsoftAuth"),
  buildSignInUrl: async (p: { state: string }) => `https://login.example.test/?state=${p.state}`,
  verifyAdminSignIn: (p: unknown) => mockVerify(p),
}));
jest.mock("../../../extensions/copilot-usage/graphClient", () => ({
  ...jest.requireActual("../../../extensions/copilot-usage/graphClient"),
  createGraphClient: () => ({ checkAccess: mockCheckAccess, getGroupMembers: mockMembers }),
}));

import { sequelize } from "../../../database/db";
import { QueryTypes, Transaction } from "sequelize";
import { GraphError } from "../../../extensions/copilot-usage/graphClient";
import { MicrosoftAuthError } from "../../../extensions/copilot-usage/microsoftAuth";
import { createTestProject } from "../../factories";
import { cleanupDatabase, createTestUser, seedTwoOrgsAndUsers, type TwoOrgsSeed } from "../helpers";
import { enableExtension } from "../jira-incidents/fixtures";
import { createTestApp, testRequest } from "../setup";
import { seedTwoTenantContexts, type TenantContext } from "./tenantIsolation.harness";

jest.setTimeout(60_000);

const APP_ROLE = "verifywise_app";
const TABLES = [
  "copilot_usage_connections",
  "copilot_usage_connect_attempts",
  "copilot_usage_teams",
  "copilot_usage_reviewers",
  "copilot_usage_purposes",
  "copilot_usage_approvals",
  "copilot_usage_people",
  "copilot_usage_former_people",
  "copilot_usage_processed",
  "copilot_usage_findings",
  "copilot_usage_occurrences",
  "copilot_usage_daily_stats",
  "copilot_usage_approved_daily",
];

const SYNC_GROUP = "44444444-4444-4444-8444-444444444444";
const HASH = (hex: string) => hex.repeat(64);

/** One row in each table of the sync, for an organization with a purpose and an approval. */
async function addSyncRows(orgId: number, purposeId: number, hex: string) {
  const one = async (sql: string, replacements: Record<string, unknown>) =>
    (
      (await sequelize.query(`${sql} RETURNING id`, { replacements }))[0] as Array<{ id: number }>
    )[0].id;
  const personId = await one(
    `INSERT INTO copilot_usage_people (organization_id, person_hash, user_id_encrypted)
     VALUES (:orgId, :hash, 'encrypted')`,
    { orgId, hash: HASH(hex) },
  );
  await sequelize.query(
    `INSERT INTO copilot_usage_former_people (organization_id, person_hash) VALUES (:orgId, :hash)`,
    { replacements: { orgId, hash: HASH(hex) } },
  );
  await sequelize.query(
    `INSERT INTO copilot_usage_processed (organization_id, interaction_hash) VALUES (:orgId, :hash)`,
    { replacements: { orgId, hash: HASH(hex) } },
  );
  const findingId = await one(
    `INSERT INTO copilot_usage_findings
       (organization_id, purpose_id, purpose_name, rule, group_id, team_name, first_seen_at, last_seen_at)
     VALUES (:orgId, :purposeId, 'Purpose', 'needs_approval', :group, 'Team', now(), now())`,
    { orgId, purposeId, group: SYNC_GROUP },
  );
  await sequelize.query(
    `INSERT INTO copilot_usage_occurrences
       (organization_id, finding_id, purpose_id, purpose_name, rule, person_id, group_id, team_name,
        interaction_id_encrypted, occurred_at, app_class, certainty, reason_code)
     VALUES (:orgId, :findingId, :purposeId, 'Purpose', 'needs_approval', :personId, :group, 'Team',
        'encrypted', now(), 'word', 'likely', 'not_approved')`,
    { replacements: { orgId, findingId, purposeId, personId, group: SYNC_GROUP } },
  );
  await sequelize.query(
    `INSERT INTO copilot_usage_daily_stats (organization_id, day, group_id)
     VALUES (:orgId, '2027-01-01', :group)`,
    { replacements: { orgId, group: SYNC_GROUP } },
  );
  await sequelize.query(
    `INSERT INTO copilot_usage_approved_daily (organization_id, approval_id, group_id, day, prompts)
     SELECT :orgId, id, :group, '2027-01-01', 1 FROM copilot_usage_approvals
      WHERE organization_id = :orgId AND purpose_id = :purposeId`,
    { replacements: { orgId, purposeId, group: SYNC_GROUP } },
  );
}

/** A purpose and an approval of it, straight into the tables. Answers the purpose's id. */
async function addApprovedPurpose(orgId: number, userId: number, name: string): Promise<number> {
  const [purpose] = (await sequelize.query(
    `INSERT INTO copilot_usage_purposes (organization_id, name) VALUES (:orgId, :name)
     RETURNING id`,
    { replacements: { orgId, name }, type: QueryTypes.SELECT },
  )) as Array<{ id: number }>;
  const projectId = await createTestProject(orgId, userId);
  await sequelize.query(
    `INSERT INTO copilot_usage_approvals (organization_id, purpose_id, project_id, starts_on)
     VALUES (:orgId, :purposeId, :projectId, '2027-01-01')`,
    { replacements: { orgId, purposeId: purpose.id, projectId } },
  );
  return purpose.id;
}

async function asAppRole<T>(orgId: number, fn: (t: Transaction) => Promise<T>): Promise<T> {
  const t = await sequelize.transaction();
  try {
    await sequelize.query(`SET LOCAL ROLE ${APP_ROLE}`, { transaction: t });
    await sequelize.query(`SET LOCAL app.current_org = '${orgId}'`, { transaction: t });
    return await fn(t);
  } finally {
    await t.rollback();
  }
}

async function orgIdsSeen(table: string, t: Transaction): Promise<number[]> {
  const rows = (await sequelize.query(
    `SELECT DISTINCT organization_id FROM ${table} ORDER BY organization_id`,
    { type: QueryTypes.SELECT, transaction: t },
  )) as Array<{ organization_id: number }>;
  return rows.map((r) => r.organization_id);
}

describe("copilot usage tenant isolation", () => {
  let seed: TwoOrgsSeed;

  beforeAll(async () => {
    await cleanupDatabase();
    seed = await seedTwoOrgsAndUsers();
    for (const [orgId, userId, group] of [
      [seed.orgA, seed.userA, "11111111-1111-1111-1111-111111111111"],
      [seed.orgB, seed.userB, "22222222-2222-2222-2222-222222222222"],
    ] as const) {
      await sequelize.query(
        `INSERT INTO copilot_usage_connections (organization_id) VALUES (:orgId)`,
        { replacements: { orgId } },
      );
      await sequelize.query(
        `INSERT INTO copilot_usage_connect_attempts
           (organization_id, state_hash, user_id, step, expires_at)
         VALUES (:orgId, repeat(:hex, 64), :userId, 'sign_in', now() + interval '10 minutes')`,
        { replacements: { orgId, userId, hex: orgId === seed.orgA ? "a" : "b" } },
      );
      await sequelize.query(
        `INSERT INTO copilot_usage_teams (organization_id, group_id, name)
         VALUES (:orgId, :group, 'Team')`,
        { replacements: { orgId, group } },
      );
      await sequelize.query(
        `INSERT INTO copilot_usage_reviewers (organization_id, user_id) VALUES (:orgId, :userId)`,
        { replacements: { orgId, userId } },
      );
      const purposeId = await addApprovedPurpose(orgId, userId, "Purpose");
      await addSyncRows(orgId, purposeId, orgId === seed.orgA ? "a" : "b");
    }
  });

  afterAll(cleanupDatabase);

  it.each(TABLES)("%s has row-level security and the tenant_isolation policy", async (table) => {
    const [row] = (await sequelize.query(
      `SELECT c.relrowsecurity AS rls, p.polname AS policy
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         LEFT JOIN pg_policy p ON p.polrelid = c.oid AND p.polname = 'tenant_isolation'
        WHERE n.nspname = 'verifywise' AND c.relname = :table`,
      { replacements: { table }, type: QueryTypes.SELECT },
    )) as Array<{ rls: boolean; policy: string | null }>;
    expect(row.rls).toBe(true);
    expect(row.policy).toBe("tenant_isolation");
  });

  it.each(TABLES)("%s shows an organization only its own rows", async (table) => {
    expect(await asAppRole(seed.orgA, (t) => orgIdsSeen(table, t))).toEqual([seed.orgA]);
    expect(await asAppRole(seed.orgB, (t) => orgIdsSeen(table, t))).toEqual([seed.orgB]);
  });

  it("refuses a purpose and an approval written for another organization", async () => {
    const [{ purpose_id, project_id }] = (await sequelize.query(
      `SELECT purpose_id, project_id FROM copilot_usage_approvals WHERE organization_id = :orgB`,
      { replacements: { orgB: seed.orgB }, type: QueryTypes.SELECT },
    )) as Array<{ purpose_id: number; project_id: number }>;
    for (const sql of [
      `INSERT INTO copilot_usage_purposes (organization_id, name) VALUES (:orgB, 'Other')`,
      `INSERT INTO copilot_usage_approvals (organization_id, purpose_id, project_id, starts_on)
       VALUES (:orgB, :purpose_id, :project_id, '2027-01-01')`,
    ]) {
      await expect(
        asAppRole(seed.orgA, (t) =>
          sequelize.query(sql, {
            replacements: { orgB: seed.orgB, purpose_id, project_id },
            transaction: t,
          }),
        ),
      ).rejects.toThrow(/row-level security/i);
    }
  });

  it("refuses a row of the sync written for another organization", async () => {
    const [{ purpose_id, approval_id }] = (await sequelize.query(
      `SELECT purpose_id, id AS approval_id FROM copilot_usage_approvals WHERE organization_id = :orgB`,
      { replacements: { orgB: seed.orgB }, type: QueryTypes.SELECT },
    )) as Array<{ purpose_id: number; approval_id: number }>;
    const [{ person_id }] = (await sequelize.query(
      `SELECT id AS person_id FROM copilot_usage_people WHERE organization_id = :orgB`,
      { replacements: { orgB: seed.orgB }, type: QueryTypes.SELECT },
    )) as Array<{ person_id: number }>;
    for (const sql of [
      `INSERT INTO copilot_usage_people (organization_id, person_hash, user_id_encrypted)
       VALUES (:orgB, repeat('c', 64), 'x')`,
      `INSERT INTO copilot_usage_former_people (organization_id, person_hash)
       VALUES (:orgB, repeat('c', 64))`,
      `INSERT INTO copilot_usage_processed (organization_id, interaction_hash)
       VALUES (:orgB, repeat('c', 64))`,
      `INSERT INTO copilot_usage_findings
         (organization_id, purpose_id, purpose_name, rule, group_id, team_name, first_seen_at, last_seen_at)
       VALUES (:orgB, :purpose_id, 'P', 'prohibited', '${SYNC_GROUP}', 'T', now(), now())`,
      `INSERT INTO copilot_usage_daily_stats (organization_id, day, group_id)
       VALUES (:orgB, '2027-02-02', '${SYNC_GROUP}')`,
      `INSERT INTO copilot_usage_occurrences
         (organization_id, purpose_name, rule, person_id, group_id, team_name,
          interaction_id_encrypted, occurred_at, app_class, certainty, reason_code)
       VALUES (:orgB, 'P', 'prohibited', :person_id, '${SYNC_GROUP}', 'T', 'x', now(), 'word',
          'likely', 'not_approved')`,
      `INSERT INTO copilot_usage_approved_daily (organization_id, approval_id, group_id, day, prompts)
       VALUES (:orgB, :approval_id, '${SYNC_GROUP}', '2027-02-02', 1)`,
    ]) {
      await expect(
        asAppRole(seed.orgA, (t) =>
          sequelize.query(sql, {
            replacements: { orgB: seed.orgB, purpose_id, person_id, approval_id },
            transaction: t,
          }),
        ),
      ).rejects.toThrow(/row-level security/i);
    }
  });

  describe("the tables of the sync", () => {
    /**
     * The statement is refused by this constraint, and nothing is written. Sequelize hides the
     * name of a unique key in its message, so the name is read from the driver's error.
     */
    const fails = async (
      constraint: string,
      sql: string,
      replacements: Record<string, unknown> = {},
    ) => {
      const error = await sequelize
        .transaction((t) => sequelize.query(sql, { replacements, transaction: t }))
        .then(
          () => null,
          (e: { original?: { constraint?: string } }) => e,
        );
      expect(error).not.toBeNull();
      expect(error?.original?.constraint).toBe(constraint);
    };
    const findingColumns = `organization_id, purpose_name, rule, group_id, team_name, first_seen_at, last_seen_at`;
    const findingValues = `:orgId, 'P', 'prohibited', '${SYNC_GROUP}', 'T', now(), now()`;

    it("refuses a value outside its list", async () => {
      const orgId = seed.orgA;
      await fails(
        "copilot_usage_people_result_chk",
        `INSERT INTO copilot_usage_people (organization_id, person_hash, user_id_encrypted, last_result)
         VALUES (:orgId, repeat('d', 64), 'x', 'sleeping')`,
        { orgId },
      );
      await fails(
        // The check of the closing columns allows no other status.
        "copilot_usage_findings_closed_chk",
        `INSERT INTO copilot_usage_findings (${findingColumns}, status) VALUES (${findingValues}, 'paused')`,
        { orgId },
      );
      await fails(
        "copilot_usage_findings_rule_chk",
        `INSERT INTO copilot_usage_findings (${findingColumns}) VALUES (${findingValues.replace("'prohibited'", "'allowed'")})`,
        { orgId },
      );
      // A closed row, so only the list of outcomes can refuse it.
      await fails(
        "copilot_usage_findings_outcome_chk",
        `INSERT INTO copilot_usage_findings (${findingColumns}, status, closed_at, outcome)
         VALUES (${findingValues}, 'closed', now(), 'dismissed')`,
        { orgId },
      );
      await fails(
        "copilot_usage_occurrences_certainty_chk",
        `INSERT INTO copilot_usage_occurrences
           (organization_id, purpose_name, rule, person_id, group_id, team_name,
            interaction_id_encrypted, occurred_at, app_class, certainty, reason_code)
         SELECT :orgId, 'P', 'prohibited', id, '${SYNC_GROUP}', 'T', 'x', now(), 'word', 'sure', 'r'
           FROM copilot_usage_people WHERE organization_id = :orgId`,
        { orgId },
      );
      await fails(
        "copilot_usage_occurrences_rule_chk",
        `INSERT INTO copilot_usage_occurrences
           (organization_id, purpose_name, rule, person_id, group_id, team_name,
            interaction_id_encrypted, occurred_at, app_class, certainty, reason_code)
         SELECT :orgId, 'P', 'allowed', id, '${SYNC_GROUP}', 'T', 'x', now(), 'word', 'likely', 'r'
           FROM copilot_usage_people WHERE organization_id = :orgId`,
        { orgId },
      );
    });

    it("refuses a negative count", async () => {
      const orgId = seed.orgA;
      for (const column of [
        "prompts_read",
        "prompts_sent",
        "prompts_checked",
        "prompts_not_checked",
        "prompts_approved",
        "people_covered",
        "people_read",
        "people_not_readable",
      ]) {
        await fails(
          "copilot_usage_daily_stats_counts_chk",
          `INSERT INTO copilot_usage_daily_stats (organization_id, day, group_id, ${column})
           VALUES (:orgId, '2027-03-03', '${SYNC_GROUP}', -1)`,
          { orgId },
        );
      }
      await fails(
        "copilot_usage_approved_daily_prompts_chk",
        `INSERT INTO copilot_usage_approved_daily (organization_id, approval_id, group_id, day, prompts)
         SELECT :orgId, id, '${SYNC_GROUP}', '2027-03-03', -1 FROM copilot_usage_approvals
          WHERE organization_id = :orgId`,
        { orgId },
      );
      await fails(
        "copilot_usage_findings_counts_chk",
        `INSERT INTO copilot_usage_findings (${findingColumns}, prompt_count)
         VALUES (${findingValues}, -1)`,
        { orgId },
      );
    });

    it("keeps open and closed findings apart", async () => {
      const orgId = seed.orgA;
      const closed = "copilot_usage_findings_closed_chk";
      // Open with an outcome or a closing time; closed without a closing time.
      await fails(
        closed,
        `INSERT INTO copilot_usage_findings (${findingColumns}, outcome) VALUES (${findingValues}, 'purpose_deleted')`,
        { orgId },
      );
      await fails(
        closed,
        `INSERT INTO copilot_usage_findings (${findingColumns}, closed_at) VALUES (${findingValues}, now())`,
        { orgId },
      );
      await fails(
        closed,
        `INSERT INTO copilot_usage_findings (${findingColumns}, status) VALUES (${findingValues}, 'closed')`,
        { orgId },
      );
      const [created] = await sequelize.query(
        `INSERT INTO copilot_usage_findings (${findingColumns}, status, closed_at, outcome)
         VALUES (${findingValues}, 'closed', now(), 'purpose_deleted') RETURNING id`,
        { replacements: { orgId } },
      );
      await sequelize.query(`DELETE FROM copilot_usage_findings WHERE id = :id`, {
        replacements: { id: (created as Array<{ id: number }>)[0].id },
      });
    });

    it.each([
      [
        "copilot_usage_people_org_hash_unique",
        `INSERT INTO copilot_usage_people (organization_id, person_hash, user_id_encrypted)
         VALUES (:orgId, :hash, 'x')`,
      ],
      [
        "copilot_usage_processed_org_hash_unique",
        `INSERT INTO copilot_usage_processed (organization_id, interaction_hash)
         VALUES (:orgId, :hash)`,
      ],
    ])(
      "%s: the same hash twice is refused, in another organization it is allowed",
      async (name, sql) => {
        const replacementsA = { orgId: seed.orgA, hash: HASH("a") };
        await fails(name, sql, replacementsA);
        // Organization B holds the hash of B; organization A may use it too.
        const t = await sequelize.transaction();
        try {
          await sequelize.query(sql, {
            replacements: { orgId: seed.orgA, hash: HASH("b") },
            transaction: t,
          });
        } finally {
          await t.rollback();
        }
      },
    );

    it.each([
      [
        "copilot_usage_daily_stats_org_day_group_unique",
        `INSERT INTO copilot_usage_daily_stats (organization_id, day, group_id)
         VALUES (:orgId, '2027-01-01', '${SYNC_GROUP}')`,
      ],
      [
        "copilot_usage_approved_daily_unique",
        `INSERT INTO copilot_usage_approved_daily (organization_id, approval_id, group_id, day, prompts)
         SELECT :orgId, id, '${SYNC_GROUP}', '2027-01-01', 1 FROM copilot_usage_approvals
          WHERE organization_id = :orgId`,
      ],
    ])(
      "%s: the same key twice is refused, in another organization it is allowed",
      async (name, sql) => {
        await fails(name, sql, { orgId: seed.orgA });
        // Both organizations hold the key; with both rows gone, each may write it again.
        const table = name.includes("approved")
          ? "copilot_usage_approved_daily"
          : "copilot_usage_daily_stats";
        const t = await sequelize.transaction();
        try {
          await sequelize.query(
            `DELETE FROM ${table} WHERE day = '2027-01-01' AND group_id = '${SYNC_GROUP}'`,
            { transaction: t },
          );
          await sequelize.query(sql, { replacements: { orgId: seed.orgA }, transaction: t });
          await sequelize.query(sql, { replacements: { orgId: seed.orgB }, transaction: t });
          const [{ n }] = (await sequelize.query(
            `SELECT count(*)::int AS n FROM ${table}
            WHERE day = '2027-01-01' AND group_id = '${SYNC_GROUP}'`,
            { type: QueryTypes.SELECT, transaction: t },
          )) as Array<{ n: number }>;
          expect(n).toBe(2);
        } finally {
          await t.rollback();
        }
      },
    );

    it("allows one open finding for a purpose and a team", async () => {
      const [{ purpose_id }] = (await sequelize.query(
        `SELECT purpose_id FROM copilot_usage_findings WHERE organization_id = :orgId`,
        { replacements: { orgId: seed.orgA }, type: QueryTypes.SELECT },
      )) as Array<{ purpose_id: number }>;
      await fails(
        "copilot_usage_findings_one_open",
        `INSERT INTO copilot_usage_findings (${findingColumns}, purpose_id) VALUES (${findingValues}, :purpose_id)`,
        { orgId: seed.orgA, purpose_id },
      );
    });

    it("keeps a finding and an occurrence when their purpose goes, and removes occurrences with the person", async () => {
      const orgId = seed.orgA;
      const count = async (table: string, where = "true") =>
        (
          (await sequelize.query(
            `SELECT count(*)::int AS n FROM ${table} WHERE organization_id = :orgId AND ${where}`,
            {
              replacements: { orgId },
              type: QueryTypes.SELECT,
            },
          )) as Array<{ n: number }>
        )[0].n;
      const t = await sequelize.transaction();
      try {
        await sequelize.query(`DELETE FROM copilot_usage_purposes WHERE organization_id = :orgId`, {
          replacements: { orgId },
          transaction: t,
        });
        const rows = await sequelize.query(
          `SELECT f.purpose_id AS finding_purpose, o.purpose_id AS occurrence_purpose, o.purpose_name
             FROM copilot_usage_findings f JOIN copilot_usage_occurrences o ON o.finding_id = f.id
            WHERE f.organization_id = :orgId`,
          { replacements: { orgId }, type: QueryTypes.SELECT, transaction: t },
        );
        expect(rows).toEqual([
          { finding_purpose: null, occurrence_purpose: null, purpose_name: "Purpose" },
        ]);
        const left = (await sequelize.query(
          `SELECT count(*)::int AS n FROM copilot_usage_approved_daily WHERE organization_id = :orgId`,
          { replacements: { orgId }, type: QueryTypes.SELECT, transaction: t },
        )) as Array<{ n: number }>;
        expect(left[0].n).toBe(0);
      } finally {
        await t.rollback();
      }
      const t2 = await sequelize.transaction();
      try {
        await sequelize.query(`DELETE FROM copilot_usage_people WHERE organization_id = :orgId`, {
          replacements: { orgId },
          transaction: t2,
        });
        const [{ n }] = (await sequelize.query(
          `SELECT count(*)::int AS n FROM copilot_usage_occurrences WHERE organization_id = :orgId`,
          { replacements: { orgId }, type: QueryTypes.SELECT, transaction: t2 },
        )) as Array<{ n: number }>;
        expect(n).toBe(0);
      } finally {
        await t2.rollback();
      }
      expect(await count("copilot_usage_occurrences")).toBe(1);
    });

    it("accepts the retention record type of the occurrences", async () => {
      await sequelize.query(
        `INSERT INTO data_retention_runs (organization_id, record_type, status)
         VALUES (:orgId, 'copilot_usage_occurrences', 'success')`,
        { replacements: { orgId: seed.orgA } },
      );
      await fails(
        "data_retention_runs_record_type_check",
        `INSERT INTO data_retention_runs (organization_id, record_type, status)
         VALUES (:orgId, 'something_else', 'success')`,
        { orgId: seed.orgA },
      );
    });
  });

  it("refuses a row written for another organization", async () => {
    await expect(
      asAppRole(seed.orgA, (t) =>
        sequelize.query(
          `INSERT INTO copilot_usage_teams (organization_id, group_id, name)
           VALUES (:orgId, '33333333-3333-3333-3333-333333333333', 'Other')`,
          { replacements: { orgId: seed.orgB }, transaction: t },
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });
});

describe("copilot usage routes", () => {
  const BASE = "/api/v1/copilot-usage";
  const TENANT_A = "aaaaaaaa-1111-4111-8111-111111111111";
  const TENANT_B = "bbbbbbbb-2222-4222-8222-222222222222";
  const GROUP = "cccccccc-3333-4333-8333-333333333333";
  const CODE = "sign-in-code-value";
  const DEFAULTS = {
    ai_app: null,
    llm_key: null,
    daily_limit: 5000,
    retention_days: 90,
    show_employee_names: true,
    earlier_days: 0,
  };
  type Row = Record<string, any>;

  let a: TenantContext;
  let b: TenantContext;
  const savedEnv = { ...process.env };

  const rows = (sql: string, replacements: Row = {}) =>
    sequelize.query(sql, { replacements, type: QueryTypes.SELECT }) as Promise<Row[]>;
  const insert = async (sql: string, replacements: Row): Promise<number> => {
    const [created] = await sequelize.query(`${sql} RETURNING id`, { replacements });
    return (created as Array<{ id: number }>)[0].id;
  };
  const addApp = (orgId: number, name: string) =>
    insert(`INSERT INTO ai_apps (organization_id, name) VALUES (:orgId, :name)`, { orgId, name });
  const addKey = (orgId: number, model: string) =>
    insert(
      `INSERT INTO llm_keys (organization_id, key, name, model)
       VALUES (:orgId, 'stored-key-value', 'OpenAI', :model)`,
      { orgId, model },
    );
  const everything = (orgId: number) =>
    Promise.all(
      TABLES.map((table) =>
        rows(`SELECT * FROM ${table} WHERE organization_id = :orgId ORDER BY id`, { orgId }),
      ),
    );
  const attempts = (orgId: number) =>
    rows(
      `SELECT step, used_at FROM copilot_usage_connect_attempts
        WHERE organization_id = :orgId ORDER BY id`,
      { orgId },
    );
  const events = async (orgId: number) =>
    (
      await rows(`SELECT description FROM event_logs WHERE organization_id = :orgId ORDER BY id`, {
        orgId,
      })
    ).map((row) => row.description);

  const post = (ctx: TenantContext, path: string, body: object = {}) =>
    ctx.request.post(`${BASE}${path}`).send(body);
  const put = (ctx: TenantContext, path: string, body: object) =>
    ctx.request.put(`${BASE}${path}`).send(body);
  const overview = async (ctx: TenantContext) =>
    (await ctx.request.get(`${BASE}/settings`).expect(200)).body.data;

  const stateOf = (url: string) => new URL(url).searchParams.get("state") as string;
  async function signInState(ctx: TenantContext): Promise<string> {
    await post(ctx, "/connection/notice").expect(200);
    return stateOf((await post(ctx, "/connection/sign-in").expect(200)).body.data.url);
  }
  async function consentState(ctx: TenantContext, tenantId: string): Promise<string> {
    const state = await signInState(ctx);
    mockVerify.mockResolvedValueOnce({ tenantId, email: `admin@${tenantId.slice(0, 4)}.test` });
    const res = await post(ctx, "/connection/sign-in/complete", { code: CODE, state }).expect(200);
    return stateOf(res.body.data.consent_url);
  }
  async function connect(ctx: TenantContext, tenantId: string) {
    const state = await consentState(ctx, tenantId);
    return (await post(ctx, "/connection/consent/complete", { state }).expect(200)).body.data;
  }

  beforeAll(cleanupDatabase);

  beforeEach(async () => {
    Object.assign(process.env, {
      COPILOT_USAGE_CLIENT_ID: "client-1",
      COPILOT_USAGE_CERTIFICATE: "placeholder-certificate",
      COPILOT_USAGE_PRIVATE_KEY: "placeholder-key",
      COPILOT_USAGE_HASH_KEY: "placeholder-hash-key",
      COPILOT_USAGE_ORG_IDS: "*",
      FRONTEND_URL: "https://app.example.test",
    });
    jest.clearAllMocks();
    mockCheckAccess.mockResolvedValue(undefined);
    mockMembers.mockResolvedValue(["1", "2"]);
    await sequelize.query(`DELETE FROM copilot_usage_connections`);
    ({ owner: a, attacker: b } = await seedTwoTenantContexts());
    for (const { orgId, userId } of [a, b]) {
      await enableExtension(orgId, userId, "copilot-usage");
    }
  });

  afterAll(async () => {
    process.env = savedEnv;
    await cleanupDatabase();
  });

  it("never show or change another organization's rows", async () => {
    const appB = await addApp(b.orgId, "Private app B");
    const keyB = await addKey(b.orgId, "private-model-b");
    expect((await connect(b, TENANT_B)).status).toBe("active");
    await put(b, "/teams", [{ group_id: GROUP, name: "Private team B" }]).expect(200);
    await put(b, "/settings", { ai_app_id: appB, llm_key_id: keyB, daily_limit: 777 }).expect(200);
    await put(b, "/reviewers", [{ user_id: b.userId, can_view_prompts: true }]).expect(200);
    const purposeB = await addApprovedPurpose(b.orgId, b.userId, "Private purpose B");
    await addSyncRows(b.orgId, purposeB, "b");
    const policyB = await insert(
      `INSERT INTO policy_manager (organization_id, title) VALUES (:orgId, 'Private policy B')`,
      { orgId: b.orgId },
    );
    await put(b, `/purposes/${purposeB}`, {
      description: "Private description B",
      owner_id: b.userId,
      policy_id: policyB,
      enabled: true,
    }).expect(200);
    const pendingState = await signInState(b);
    const before = await everything(b.orgId);
    // B holds a row in every table, so an unchanged B below means something.
    expect(before.map((table) => table.length > 0)).toEqual(TABLES.map(() => true));
    const seenByB = await overview(b);
    const purposesOfB = (await b.request.get(`${BASE}/purposes`).expect(200)).body.data;
    expect(purposesOfB.purposes).toHaveLength(1);
    expect(purposesOfB.approvals).toHaveLength(1);
    const [{ id: approvalB, use_case: useCaseB }] = purposesOfB.approvals;
    expect(useCaseB.title).toMatch(/Test Project/);

    const answers: Row[] = [];
    const record = async (request: PromiseLike<Row>, status: number, code?: string) => {
      const res = await request;
      expect([res.status, res.body.data?.code]).toEqual([status, code]);
      answers.push(res.body);
    };
    await record(a.request.get(`${BASE}/settings`), 200);
    expect(answers[0].data).toEqual({
      connection: expect.objectContaining({ status: "not_connected", tenant_id: null }),
      teams: [],
      settings: DEFAULTS,
      reviewers: [],
      prompt_preview: false,
    });
    await record(put(a, "/settings", { ai_app_id: appB }), 400, "invalid_ai_app");
    await record(put(a, "/settings", { llm_key_id: keyB }), 400, "invalid_llm_key");
    await record(put(a, "/settings", { daily_limit: 100 }), 200);
    await record(put(a, "/reviewers", [{ user_id: b.userId }]), 400, "invalid_reviewer");
    await record(put(a, "/reviewers", [{ user_id: a.userId }]), 200);
    await record(put(a, "/reviewers", []), 200);
    await record(a.request.get(`${BASE}/purposes`), 200);
    expect(answers[answers.length - 1].data).toEqual({
      purposes: [],
      approvals: [],
      teams: [],
      ai_app: null,
      owners: [expect.objectContaining({ id: a.userId })],
    });
    await record(put(a, `/purposes/${purposeB}`, { name: "Mine" }), 404, "purpose_not_found");
    await record(a.request.delete(`${BASE}/purposes/${purposeB}`), 404, "purpose_not_found");
    await record(post(a, "/purposes", { name: "A", owner_id: b.userId }), 400, "invalid_owner");
    await record(post(a, "/purposes", { name: "A", policy_id: policyB }), 400, "invalid_policy");
    await record(post(a, "/purposes", { name: "Private purpose B".toLowerCase() }), 200);
    answers.pop();
    const appA = await addApp(a.orgId, "App A");
    await put(a, "/settings", { ai_app_id: appA }).expect(200);
    const purposeA = (await post(a, "/purposes", { name: "Purpose A" }).expect(200)).body.data.id;
    const useCaseA = await createTestProject(a.orgId, a.userId, { project_title: "Use case A" });
    const approval = {
      purpose_id: purposeA,
      project_id: useCaseA,
      group_ids: null,
      starts_on: "2027-01-01",
    };
    await record(
      post(a, "/approvals", { ...approval, purpose_id: purposeB }),
      404,
      "purpose_not_found",
    );
    await record(
      post(a, "/approvals", { ...approval, project_id: useCaseB.id }),
      400,
      "invalid_use_case",
    );
    await record(put(a, `/approvals/${approvalB}`, approval), 404, "approval_not_found");
    await record(a.request.delete(`${BASE}/approvals/${approvalB}`), 404, "approval_not_found");
    await record(post(a, "/approvals", approval), 200);
    expect(answers[answers.length - 1].data).not.toHaveProperty("created_by");
    const approvalA = answers[answers.length - 1].data.id;
    await record(put(a, `/approvals/${approvalA}`, { ends_on: "2027-02-01" }), 200);
    await record(a.request.delete(`${BASE}/approvals/${approvalA}`), 200);
    await record(post(a, "/purposes/starter"), 200);
    await record(post(a, "/connection/check"), 409, "not_connected");
    await record(put(a, "/teams", []), 409, "not_connected");
    await record(post(a, "/teams/check", { group_id: GROUP }), 409, "not_connected");
    await record(
      post(a, "/connection/sign-in/complete", { code: CODE, state: pendingState }),
      400,
      "invalid_state",
    );
    await record(
      post(a, "/connection/consent/complete", { state: pendingState, error: "x" }),
      400,
      "invalid_state",
    );
    // B's tenant is refused without saying whose it is.
    await record(
      post(a, "/connection/consent/complete", { state: await consentState(a, TENANT_B) }),
      409,
      "tenant_in_use",
    );
    await connect(a, TENANT_A);
    await record(put(a, "/teams", [{ group_id: GROUP, name: "Team A" }]), 200);
    await record(post(a, "/connection/check"), 200);
    await record(put(a, "/teams", []), 200);
    await record(a.request.delete(`${BASE}/connection`), 200);

    expect(await everything(b.orgId)).toEqual(before);
    expect(await overview(b)).toEqual(seenByB);
    expect((await b.request.get(`${BASE}/purposes`).expect(200)).body.data).toEqual(purposesOfB);
    const text = JSON.stringify(answers);
    const limitOfB = '"daily_limit":777';
    expect(JSON.stringify(seenByB)).toContain(limitOfB);
    for (const secret of [
      "rivate",
      useCaseB.title,
      TENANT_B,
      limitOfB,
      "admin@bbbb",
      "org-b-",
      "stored-key-value",
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  describe("settings", () => {
    it("start with the table's defaults, work before any connection and save only what is sent", async () => {
      expect((await overview(a)).settings).toEqual(DEFAULTS);
      const app = await addApp(a.orgId, "Copilot");
      const key = await addKey(a.orgId, "gpt-4o");
      // The first save creates the row; what it leaves out is the database's default.
      const first = await put(a, "/settings", { ai_app_id: app }).expect(200);
      expect(first.body.data).toEqual({ ...DEFAULTS, ai_app: { id: app, name: "Copilot" } });
      const second = await put(a, "/settings", { llm_key_id: key, retention_days: 30 }).expect(200);
      expect(second.body.data).toEqual({
        ...first.body.data,
        llm_key: { id: key, provider: "OpenAI", model: "gpt-4o" },
        retention_days: 30,
      });
      const cleared = await put(a, "/settings", { ai_app_id: null, llm_key_id: null }).expect(200);
      expect(cleared.body.data).toEqual({ ...DEFAULTS, retention_days: 30 });
      const current = await overview(a);
      expect(current.settings).toEqual(cleared.body.data);
      expect(current.connection.status).toBe("not_connected");
      expect(await events(a.orgId)).toEqual([
        `Updated Copilot usage settings: AI app from none to ${app}`,
        `Updated Copilot usage settings: LLM key from none to ${key}, retention days from 90 to 30`,
        `Updated Copilot usage settings: AI app from ${app} to none, LLM key from ${key} to none`,
      ]);
    });

    it("check earlier prompts only with the confirmation, which the event log names", async () => {
      const refused = await put(a, "/settings", { earlier_days: 7 }).expect(400);
      expect(JSON.stringify(refused.body)).toContain("Confirm that earlier prompts are sent");
      expect((await overview(a)).settings).toEqual(DEFAULTS);
      const saved = await put(a, "/settings", {
        earlier_days: 7,
        confirm_earlier_prompts: true,
      }).expect(200);
      expect(saved.body.data).toEqual({ ...DEFAULTS, earlier_days: 7 });
      await put(a, "/settings", { earlier_days: 0 }).expect(200);
      expect(await events(a.orgId)).toEqual([
        "Updated Copilot usage settings: days of earlier prompts from 0 to 7. Confirmed that earlier prompts are sent to the LLM provider and that employees were told",
        "Updated Copilot usage settings: days of earlier prompts from 7 to 0",
      ]);
    });

    it("leave the connection as it is", async () => {
      const connection = await connect(a, TENANT_A);
      await put(a, "/settings", { daily_limit: 50000, show_employee_names: false }).expect(200);
      expect((await overview(a)).connection).toEqual(connection);
    });

    it("give one answer for another organization's id and one that does not exist", async () => {
      for (const [field, foreign] of [
        ["ai_app_id", await addApp(b.orgId, "B")],
        ["llm_key_id", await addKey(b.orgId, "b")],
      ] as const) {
        const other = await put(a, "/settings", { daily_limit: 600, [field]: foreign }).expect(400);
        const missing = await put(a, "/settings", { [field]: 2147483647 }).expect(400);
        expect(other.body).toEqual(missing.body);
      }
      const other = await put(a, "/reviewers", [{ user_id: b.userId }]).expect(400);
      const missing = await put(a, "/reviewers", [{ user_id: 2147483647 }]).expect(400);
      expect(other.body).toEqual(missing.body);
      expect((await overview(a)).settings).toEqual(DEFAULTS);
      expect(await events(a.orgId)).toEqual([]);
    });

    it("still load when the app, the key and a reviewer are deleted", async () => {
      const app = await addApp(a.orgId, "Copilot");
      const key = await addKey(a.orgId, "gpt-4o");
      const reviewer = await createTestUser(
        a.orgId,
        2,
        `gone-${Date.now()}@test.com`,
        "Password1!",
      );
      await put(a, "/settings", { ai_app_id: app, llm_key_id: key }).expect(200);
      await put(a, "/reviewers", [{ user_id: reviewer }]).expect(200);
      await sequelize.query(`DELETE FROM ai_apps WHERE id = :app`, { replacements: { app } });
      await sequelize.query(`DELETE FROM llm_keys WHERE id = :key`, { replacements: { key } });
      await sequelize.query(`DELETE FROM users WHERE id = :reviewer`, {
        replacements: { reviewer },
      });
      expect(await overview(a)).toMatchObject({ settings: DEFAULTS, reviewers: [] });
    });
  });

  it("record a change of teams with the old and the new list", async () => {
    await connect(a, TENANT_A);
    const before = (await events(a.orgId)).length;
    await put(a, "/teams", [{ group_id: GROUP, name: "Sales" }]).expect(200);
    await put(a, "/teams", [{ group_id: GROUP, name: "Sales" }]).expect(200);
    await put(a, "/teams", [{ group_id: GROUP, name: "" }]).expect(400);
    await put(a, "/teams", []).expect(200);
    expect((await events(a.orgId)).slice(before)).toEqual([
      `Updated Copilot usage teams: from none to "Sales" (${GROUP})`,
      `Updated Copilot usage teams: from "Sales" (${GROUP}) to none`,
    ]);
  });

  it("record changes of purposes without their texts", async () => {
    const body = { name: "Secret name", description: "Secret text", examples: ["Secret example"] };
    const { id } = (await post(a, "/purposes", body).expect(200)).body.data;
    await put(a, `/purposes/${id}`, { rule: "prohibited", owner_id: a.userId }).expect(200);
    await put(a, `/purposes/${id}`, { rule: "prohibited" }).expect(200);
    await a.request.delete(`${BASE}/purposes/${id}`).expect(200);
    expect(await events(a.orgId)).toEqual([
      `Added Copilot usage sensitive use ${id} (rule: needs_approval, enabled: false)`,
      `Updated Copilot usage sensitive use ${id}: owner, rule from needs_approval to prohibited`,
      `Deleted Copilot usage sensitive use ${id} (rule: prohibited, enabled: false)`,
    ]);
  });

  describe("reviewers", () => {
    it("are replaced as a list, and leave it when they leave the organization", async () => {
      const email = `reviewer-${Date.now()}@test.com`;
      const second = await createTestUser(a.orgId, 2, email, "Password1!");
      const both = await put(a, "/reviewers", [
        { user_id: a.userId, can_view_employees: true },
        { user_id: second, can_view_prompts: true },
      ]).expect(200);
      expect(both.body.data).toHaveLength(2);
      expect(both.body.data).toContainEqual({
        user_id: second,
        name: expect.any(String),
        surname: expect.any(String),
        email,
        can_view_prompts: true,
        can_view_employees: false,
      });
      expect((await overview(a)).reviewers).toEqual(both.body.data);

      const one = await put(a, "/reviewers", [{ user_id: second }]).expect(200);
      expect(one.body.data).toEqual([
        expect.objectContaining({ user_id: second, can_view_prompts: false }),
      ]);
      // Saved again unchanged: no third event.
      await put(a, "/reviewers", [{ user_id: second }]).expect(200);
      const entry = (id: number, prompts: boolean, employees: boolean) =>
        `user ${id} (view prompts: ${prompts}, view employees: ${employees})`;
      const first = `${entry(a.userId, false, true)}, ${entry(second, true, false)}`;
      expect(await events(a.orgId)).toEqual([
        `Updated Copilot usage reviewers: from none to ${first}`,
        `Updated Copilot usage reviewers: from ${first} to ${entry(second, false, false)}`,
      ]);

      // The person moves to the other organization.
      await sequelize.query(
        `INSERT INTO organization_members (organization_id, user_id, role_id)
         VALUES (:orgB, :second, 2)`,
        { replacements: { orgB: b.orgId, second } },
      );
      await sequelize.query(
        `DELETE FROM organization_members WHERE organization_id = :orgA AND user_id = :second`,
        { replacements: { orgA: a.orgId, second } },
      );
      expect((await overview(a)).reviewers).toEqual([]);
      await put(a, "/reviewers", [{ user_id: second }]).expect(400);
      expect((await overview(b)).reviewers).toEqual([]);
      // Their row is still stored here, so the entry names it when the list is cleared.
      await put(a, "/reviewers", []).expect(200);
      expect((await events(a.orgId)).pop()).toBe(
        `Updated Copilot usage reviewers: from ${entry(second, false, false)} to none`,
      );
    });

    // Both ways an Admin can be taken off an organization. The person belongs to two.
    it.each(["organization Admin", "instance super admin"])(
      "lose their access when an %s removes them, also after they rejoin",
      async (remover) => {
        const email = `leaver-${Date.now()}@test.com`;
        const person = await createTestUser(a.orgId, 2, email, "Password1!");
        const plain = await createTestUser(a.orgId, 2, `plain-${email}`, "Password1!");
        const join = (orgId: number) =>
          sequelize.query(
            `INSERT INTO organization_members (organization_id, user_id, role_id)
             VALUES (:orgId, :person, 2)`,
            { replacements: { orgId, person } },
          );
        await join(b.orgId);
        const entry = { user_id: person, can_view_prompts: true, can_view_employees: true };
        for (const ctx of [a, b]) await put(ctx, "/reviewers", [entry]).expect(200);

        const superAdmin = testRequest(
          await createTestApp({
            bypassAuth: true,
            mockUser: { userId: a.userId, organizationId: a.orgId, isSuperAdmin: true },
          }),
        );
        const remove = (id: number) =>
          remover === "instance super admin"
            ? superAdmin.delete(`/api/super-admin/organizations/${a.orgId}/users/${id}`)
            : a.request.delete(`/api/users/${id}`);
        const statuses = [(await remove(person)).status, (await remove(plain)).status];
        expect(statuses.every((status) => status >= 200 && status < 300)).toBe(true);
        expect(
          await rows(
            `SELECT user_id FROM organization_members
              WHERE organization_id = :orgId AND user_id IN (:ids)`,
            { orgId: a.orgId, ids: [person, plain] },
          ),
        ).toEqual([]);

        await join(a.orgId);
        expect((await overview(a)).reviewers).toEqual([]);
        expect((await overview(b)).reviewers).toEqual([expect.objectContaining(entry)]);
      },
    );

    it("end as one of two lists saved at the same time, never a mix", async () => {
      const second = await createTestUser(a.orgId, 2, `two-${Date.now()}@test.com`, "Password1!");
      const lists = [[{ user_id: a.userId }], [{ user_id: second }]];
      for (let round = 0; round < 5; round += 1) {
        const saves = await Promise.all(lists.map((list) => put(a, "/reviewers", list)));
        expect(saves.map((res) => res.status)).toEqual([200, 200]);
        expect((await overview(a)).reviewers).toHaveLength(1);
      }
    });
  });

  // An answer of 400 or more rolls the request's transaction back. With row-level security on
  // every query would be part of it, if the services did not commit on their own.
  describe("a request that fails", () => {
    it("leaves the sign-in state consumed", async () => {
      const state = await signInState(a);
      mockVerify.mockRejectedValueOnce(new MicrosoftAuthError("not_admin"));
      const refused = await post(a, "/connection/sign-in/complete", { code: CODE, state });
      expect([refused.status, refused.body.data.code]).toEqual([400, "not_admin"]);
      expect(await attempts(a.orgId)).toEqual([{ step: "sign_in", used_at: expect.any(Date) }]);
      const again = await post(a, "/connection/sign-in/complete", { code: CODE, state });
      expect([again.status, again.body.data.code]).toEqual([400, "invalid_state"]);
      expect(mockVerify).toHaveBeenCalledTimes(1);
    });

    it("leaves the consent state consumed, with the tenant it stored", async () => {
      const state = await consentState(a, TENANT_A);
      mockCheckAccess.mockRejectedValueOnce(new GraphError("unavailable"));
      const failed = await post(a, "/connection/consent/complete", { state });
      expect([failed.status, failed.body.error.code]).toEqual([502, "microsoft_unavailable"]);
      expect((await attempts(a.orgId)).every((row) => row.used_at !== null)).toBe(true);
      expect((await overview(a)).connection).toMatchObject({
        status: "pending",
        tenant_id: TENANT_A,
      });
      expect((await post(a, "/connection/check").expect(200)).body.data.status).toBe("active");
    });
  });

  it("need a valid token", async () => {
    const anonymous = testRequest(await createTestApp());
    // The shared middleware answers 400 without a token and 401 for a bad one.
    await anonymous.get(`${BASE}/settings`).expect(400);
    await anonymous.get(`${BASE}/settings`).set("Authorization", "Bearer nonsense").expect(401);
  });

  it("name the missing step, and let a schedule be turned off without it", async () => {
    await sequelize.query(
      `INSERT INTO extension_sync_settings (organization_id, extension_key, enabled)
       VALUES (:orgId, 'copilot-usage', true)
       ON CONFLICT (organization_id, extension_key) DO UPDATE SET enabled = true`,
      { replacements: { orgId: a.orgId } },
    );
    await sequelize.query(
      `UPDATE copilot_usage_connections SET status = 'needs_attention' WHERE organization_id = :orgId`,
      { replacements: { orgId: a.orgId } },
    );
    const shared = "/api/extensions/copilot-usage";
    const refused = { message: "Microsoft 365 is not connected", code: "not_connected" };
    for (const res of [
      await a.request.post(`${shared}/runs`).send({}),
      await a.request.patch(`${shared}/schedule`).send({ enabled: true }),
      await a.request.patch(`${shared}/schedule`).send({ interval_hours: 12 }),
    ]) {
      expect([res.status, res.body.data]).toEqual([400, refused]);
    }
    const off = await a.request.patch(`${shared}/schedule`).send({ enabled: false });
    expect([off.status, off.body.data.enabled]).toEqual([200, false]);
  });

  it("are closed to an organization off the pilot list, with the shared extension routes", async () => {
    process.env.COPILOT_USAGE_ORG_IDS = String(b.orgId);
    const shared = "/api/extensions/copilot-usage";
    const statuses = [
      await a.request.get(`${BASE}/settings`),
      await a.request.get(shared),
      await a.request.post(`${shared}/enable`).send({}),
      await a.request.patch(`${shared}/configuration`).send({ configuration: {} }),
      await a.request.post(`${shared}/runs`).send({}),
      await a.request.get(`${shared}/runs`),
      await a.request.get(`${shared}/runs/status`),
      await a.request.patch(`${shared}/schedule`).send({ enabled: true }),
      await a.request.post(`${shared}/sync`).send({}),
    ].map((res) => res.status);
    expect(statuses).toEqual(Array(9).fill(404));
    await b.request.get(`${BASE}/settings`).expect(200);
    await b.request.get(`${shared}/runs/status`).expect(200);
  });
});
