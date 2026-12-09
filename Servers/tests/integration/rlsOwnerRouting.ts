/**
 * Owner connection for test code when the suite runs as the RLS app role.
 *
 * On the RLS-enforced CI leg the application connects as the non-owner
 * `verifywise_app` role (DB_APP_USER), so the tenant_isolation policies apply
 * to every request. The tests themselves also query the database directly:
 * fixtures, `cleanupDatabase()`'s TRUNCATE, and cross-tenant assertions. As
 * the app role those fail: TRUNCATE is not granted, and inserts or reads with
 * no `app.current_org` are refused by the policies (fail closed).
 *
 * This routes every query outside an RLS scope (no explicit app-role
 * `transaction` option, no transaction and no per-query organization in the
 * AsyncLocalStorage context) to an owner connection. Request queries run inside the request's RLS
 * transaction and keep going to the app role, so the policies are evaluated
 * on them. An explicit transaction opened as the app role stays on it too.
 *
 * Queries with no transaction inside a request reach the owner as well: the
 * SuperAdmin and no-organization paths, which rlsEnforcement exempts and the
 * rollout runbook leaves to the owner/bypass role.
 *
 * Transactions follow the same rule. One opened outside any scope (a test
 * calling a query function or migration that opens its own, a super admin
 * request) is opened on the owner connection, and every query given an owner
 * transaction runs there. In the application such code runs inside a request
 * or an organization scope, where enableRlsQueryScoping binds the transaction
 * to the organization. The request transaction itself, which rlsEnforcement
 * opens once authentication has put the organization in the context, stays
 * on the app role, and so does everything run in a per-query scope
 * (inOrganizationQueryScope).
 *
 * A no-op unless RLS_ENFORCEMENT_ENABLED=true and DB_APP_USER are both set.
 */

import { Sequelize, type Dialect } from "sequelize";
import { sequelize } from "../../database/db";
import { asyncLocalStorage } from "../../utils/context/context";

const INSTALLED = Symbol.for("verifywise.tests.rlsOwnerRouting");

const usesAppRole = (): boolean =>
  (process.env.RLS_ENFORCEMENT_ENABLED ?? "").trim().toLowerCase() === "true" &&
  !!process.env.DB_APP_USER;

export function installRlsOwnerRouting(): void {
  type TransactionArg = { transaction?: { sequelize?: unknown } } | ((t: unknown) => unknown);
  const target = sequelize as unknown as Record<PropertyKey, unknown> & {
    query: (sql: unknown, options?: { transaction?: { sequelize?: unknown } }) => Promise<unknown>;
    transaction: (first?: TransactionArg, second?: (t: unknown) => unknown) => Promise<unknown>;
  };
  if (!usesAppRole() || target[INSTALLED]) return;

  const owner = new Sequelize(
    process.env.DB_NAME as string,
    process.env.DB_USER as string,
    process.env.DB_PASSWORD,
    {
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      dialect: "postgres" as Dialect,
      schema: "verifywise",
      logging: false,
      hooks: {
        afterConnect: async (connection: unknown) => {
          await (connection as { query: (sql: string) => Promise<unknown> }).query(
            "SET search_path TO verifywise;",
          );
        },
      },
    },
  );

  // A context is scoped when it holds an RLS transaction (request or job
  // scope) or names an organization for per-query scoping. Its work stays on
  // the app role so the policies are evaluated; everything else is the
  // owner's.
  const inScope = (): boolean => {
    const store = asyncLocalStorage.getStore();
    return !!store?.transaction || !!store?.rlsOrganizationId;
  };

  const appQuery = target.query.bind(sequelize);
  target.query = (sql, options) => {
    const onOwner = options?.transaction ? options.transaction.sequelize === owner : !inScope();
    return onOwner ? owner.query(sql as string, options as never) : appQuery(sql, options);
  };

  // rlsEnforcement opens the request transaction before the context holds
  // it: a context with an organization but no transaction yet is that
  // moment, and the transaction must be the app role's. A super admin's
  // context carries organization 0 and stays with the owner.
  const opensRequestTransaction = (): boolean => {
    const store = asyncLocalStorage.getStore();
    return !store?.transaction && (store?.organizationId ?? 0) > 0;
  };

  const appTransaction = target.transaction.bind(sequelize);
  const ownerTransaction = owner.transaction.bind(owner) as typeof target.transaction;
  target.transaction = (first, second) => {
    const parent = typeof first === "function" ? undefined : first?.transaction;
    const onOwner = parent ? parent.sequelize === owner : !inScope() && !opensRequestTransaction();
    return onOwner ? ownerTransaction(first, second) : appTransaction(first, second);
  };
  target[INSTALLED] = true;

  afterAll(async () => {
    await owner.close();
  });
}

installRlsOwnerRouting();
