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
 * This routes every query that carries no RLS transaction (neither an
 * explicit `transaction` option nor one in the AsyncLocalStorage context) to
 * an owner connection. Request queries run inside the request's RLS
 * transaction and keep going to the app role, so the policies are evaluated
 * on them. An explicit transaction opened as the app role stays on it too.
 *
 * Queries with no transaction inside a request reach the owner as well: the
 * SuperAdmin and no-organization paths, which rlsEnforcement exempts and the
 * rollout runbook leaves to the owner/bypass role.
 *
 * A transaction opened with no request context at all (a test calling a query
 * function that opens its own, or a job helper called straight from a test)
 * is opened on the owner connection too, and every query given an owner
 * transaction runs there. In the application such code runs inside a request
 * or an organization scope, where enableRlsQueryScoping binds the transaction
 * to the organization. Requests always have a context (authentication starts
 * it before rlsEnforcement opens the request transaction), so their
 * transactions stay on the app role.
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

  const appQuery = target.query.bind(sequelize);
  target.query = (sql, options) => {
    if (options?.transaction?.sequelize === owner) {
      return owner.query(sql as string, options as never);
    }
    if (options?.transaction || asyncLocalStorage.getStore()?.transaction) {
      return appQuery(sql, options);
    }
    return owner.query(sql as string, options as never);
  };

  const appTransaction = target.transaction.bind(sequelize);
  const ownerTransaction = owner.transaction.bind(owner) as typeof target.transaction;
  target.transaction = (first, second) => {
    const parent = typeof first === "function" ? undefined : first?.transaction;
    const onOwner = parent ? parent.sequelize === owner : !asyncLocalStorage.getStore();
    return onOwner ? ownerTransaction(first, second) : appTransaction(first, second);
  };
  target[INSTALLED] = true;

  afterAll(async () => {
    await owner.close();
  });
}

installRlsOwnerRouting();
