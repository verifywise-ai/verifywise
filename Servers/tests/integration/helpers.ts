import { sequelize } from "../../database/db";
import "./rlsOwnerRouting";
import bcrypt from "bcrypt";
import { execSync } from "child_process";
import path from "path";
import { QueryTypes, Transaction } from "sequelize";

/**
 * Run pending Sequelize migrations against the configured test database.
 * This ensures integration tests see the same schema the application expects
 * without relying on a manually migrated local database.
 */
export function runMigrations(): void {
  execSync("npx sequelize db:migrate", {
    cwd: path.join(__dirname, "../.."),
    stdio: "pipe",
    env: { ...process.env, NODE_ENV: "test" },
  });
}

export async function createTestOrganization(name?: string): Promise<number> {
  const orgName = name || `Test Org ${Date.now()}`;
  const [result] = await sequelize.query(
    `INSERT INTO organizations (name, created_at, updated_at) VALUES (:name, NOW(), NOW()) RETURNING id`,
    { replacements: { name: orgName } },
  );
  return (result as any[])[0].id;
}

export async function createTestUser(
  orgId: number,
  roleId: number,
  email: string,
  password: string,
): Promise<number> {
  const hash = await bcrypt.hash(password, 10);
  const suffix = String(Date.now()).slice(-6);
  // One statement, so the user and their membership commit together (a user
  // with no membership and no super_admins row is refused at commit).
  const [result] = await sequelize.query(
    `WITH created AS (
       INSERT INTO users (name, surname, email, password_hash, created_at, updated_at)
       VALUES (:name, :surname, :email, :hash, NOW(), NOW()) RETURNING id
     )
     INSERT INTO organization_members (organization_id, user_id, role_id)
     SELECT :orgId, id, :roleId FROM created
     RETURNING user_id AS id`,
    {
      replacements: {
        name: `Test${suffix}`,
        surname: `User${suffix}`,
        email,
        hash,
        roleId,
        orgId,
      },
    },
  );
  return (result as any[])[0].id;
}

/** Webhooks are off until an Admin turns them on. Here they were on for a year. */
export async function turnWebhooksOn(...organizationIds: number[]): Promise<void> {
  await sequelize.query(
    `INSERT INTO feature_settings (organization_id, webhooks_enabled, webhooks_enabled_at)
     SELECT id, true, now() - interval '1 year' FROM organizations WHERE id IN (:organizationIds)`,
    { replacements: { organizationIds } },
  );
}

export interface TwoOrgsSeed {
  orgA: number;
  orgB: number;
  userA: number;
  userB: number;
  emailA: string;
  emailB: string;
}

/**
 * Create two organizations, each with one user of the requested role.
 * Useful for cross-tenant isolation tests.
 */
export async function seedTwoOrgsAndUsers(roleId: number = 1): Promise<TwoOrgsSeed> {
  const suffix = Date.now();
  const orgA = await createTestOrganization(`Org A ${suffix}`);
  const orgB = await createTestOrganization(`Org B ${suffix}`);
  const emailA = `org-a-${suffix}@test.com`;
  const emailB = `org-b-${suffix}@test.com`;
  const userA = await createTestUser(orgA, roleId, emailA, "Password123!");
  const userB = await createTestUser(orgB, roleId, emailB, "Password123!");
  return { orgA, orgB, userA, userB, emailA, emailB };
}

export async function seedFrameworks(): Promise<void> {
  await sequelize.query(
    `INSERT INTO frameworks (id, name, description, is_organizational)
     VALUES
       (1, 'EU AI Act', 'EU AI Act framework', false),
       (2, 'ISO 42001', 'ISO 42001 framework', true),
       (3, 'ISO 27001', 'ISO 27001 framework', true),
       (4, 'NIST AI RMF', 'NIST AI RMF framework', true)
     ON CONFLICT (id) DO NOTHING`,
  );
}

export async function cleanupDatabase(): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await sequelize.query(
        `TRUNCATE TABLE
          governance_control_mappings,
          governance_coverage_cache,
          governance_scenario_rules,
          governance_scenario_activations,
          governance_scenarios,
          audit_ledger,
          event_logs,
          task_assignees,
          ai_incident_managements,
          model_inventories,
          projects_risks,
          vendors_projects,
          projects_members,
          projects_frameworks,
          files,
          evidence_hub,
          notifications,
          risks,
          tasks,
          vendors,
          vendor_vrdb_matches,
          vrdb_lookups,
          vrdb_sync_runs,
          vrdb_records,
          vrdb_sources,
          assessments,
          controls_eu,
          subcontrols_eu,
          projects,
          users,
          organizations
        RESTART IDENTITY CASCADE`,
      );
      // Re-seed the built-in roles: truncating `organizations` cascades into
      // `roles` via roles.organization_id (issue #4588), and the seeds depend
      // on the fixed built-in role ids 1-4 from the base migration.
      await sequelize.query(
        `INSERT INTO roles (id, name, description) VALUES
          (1, 'Admin', 'Administrator with full access to the system.'),
          (2, 'Reviewer', 'Reviewer with access to review compliance and reports.'),
          (3, 'Editor', 'Editor with permission to modify and update project details.'),
          (4, 'Auditor', 'Auditor with access to compliance and security audits.')
        ON CONFLICT (id) DO NOTHING`,
      );
      // Advance the id sequence past the re-seeded ids — TRUNCATE RESTART
      // IDENTITY reset it to 1, and explicit inserts do not move it.
      await sequelize.query(`SELECT setval(pg_get_serial_sequence('roles', 'id'), 4, true)`);
      return;
    } catch (err: any) {
      if (err?.original?.code === "40P01" && attempt < 2) {
        // Deadlock with a write the test left running: wait and retry
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      throw err;
    }
  }
}

/** Resolves once this many statements on this database wait for a lock. */
export async function untilBlocked(statements = 1): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const [{ waiting }] = await sequelize.query<{ waiting: number }>(
      `SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      { type: QueryTypes.SELECT },
    );
    if (waiting >= statements) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Nothing waited for a lock");
}

/**
 * Runs `work` while a transaction that ran `hold` is open. Commits that once
 * `work` waits for it and `beforeRelease` is done.
 */
export async function whileHolding<T>(
  hold: (transaction: Transaction) => Promise<unknown>,
  work: () => Promise<T>,
  beforeRelease?: () => Promise<unknown>,
): Promise<T> {
  const transaction = await sequelize.transaction();
  let running: Promise<T>;
  try {
    await hold(transaction);
    running = work();
    // Awaited below; a rejection meanwhile must not end the process.
    running.catch(() => undefined);
    await untilBlocked();
    await beforeRelease?.();
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
  await transaction.commit();
  return running;
}
