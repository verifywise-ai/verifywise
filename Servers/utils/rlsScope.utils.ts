/**
 * @fileoverview RLS organization scope for background work.
 *
 * `withOrganizationScope` runs `work` inside a transaction with the
 * transaction-local GUC `app.current_org` set to one organization, so every
 * query `work` issues is constrained by the RLS tenant_isolation policies
 * (verifywise#4618 item 6, docs/technical/security/rls-rollout.md).
 *
 * Background jobs and BullMQ workers run outside a request context, so the
 * RLS middleware's AsyncLocalStorage scoping never applies to them; without
 * this helper their scoped-table queries would fail closed (zero rows) once
 * RLS_ENFORCEMENT_ENABLED connects the runtime as the non-owner
 * `verifywise_app` role.
 *
 * A managed transaction: it commits when `work` resolves and rolls back when
 * it throws. `set_config(..., true)` is transaction-local, so the
 * organization never leaks into the next user of the pooled connection.
 * Harmless while RLS enforcement is off.
 *
 * @module utils/rlsScope
 */

import { sequelize } from "../database/db";
import { asyncLocalStorage } from "./context/context";
import { isRlsEnforcementEnabled } from "../middleware/rls.middleware";
import { QueryTypes, Transaction } from "sequelize";

export const withOrganizationScope = <T>(
  organizationId: number,
  work: (transaction: Transaction) => Promise<T>,
): Promise<T> =>
  sequelize.transaction(async (transaction) => {
    await sequelize.query(`SELECT set_config('app.current_org', :org, true)`, {
      replacements: { org: String(organizationId) },
      type: QueryTypes.SELECT,
      transaction,
    });
    return work(transaction);
  });

const DEADLOCK = "40P01";

/**
 * Like withOrganizationScope, and once more if PostgreSQL ended it over a
 * deadlock. `work` must only touch the database.
 */
export const withDeadlockRetry = async <T>(
  organizationId: number,
  work: (transaction: Transaction) => Promise<T>,
): Promise<T> => {
  try {
    return await withOrganizationScope(organizationId, work);
  } catch (error) {
    if ((error as { original?: { code?: string } }).original?.code !== DEADLOCK) throw error;
    return withOrganizationScope(organizationId, work);
  }
};

/**
 * Run `work` with `app.current_org` bound to one organization, without
 * threading a transaction through every query. The transaction is stored in
 * the AsyncLocalStorage request context for the duration of `work`, so
 * `enableRlsQueryScoping` (wired in database/db.ts) routes every unbound
 * `sequelize.query` issued inside through it — the same mechanism the
 * per-request RLS middleware uses.
 *
 * This is the helper for background jobs, BullMQ workers, and any code whose
 * callees do not accept a `transaction` parameter: wrap the per-organization
 * loop body and every scoped-table query inside automatically runs inside the
 * RLS transaction. The GUC is set with `SET LOCAL`, transaction-bound, so it
 * can never leak into the next user of the pooled connection, and the store
 * only lives for `work`'s duration.
 *
 * A managed transaction: it commits when `work` resolves and rolls back when
 * it throws, so one tenant's failure never persists partial writes.
 *
 * With RLS enforcement off, `work` runs directly, with no transaction: the
 * query-scoping wrapper is not installed then, so a transaction here would
 * route nothing and only hold a pooled connection idle for the whole
 * per-organization body, while `work`'s own queries take other connections.
 * Under concurrent jobs that exhausts the pool.
 *
 * Do not start un-awaited work inside `work` that issues queries: it inherits
 * the store and would reach the transaction after it committed. Start it with
 * `inOrganizationQueryScope(organizationId, ...)`, or with
 * `outsideOrganizationScope` when it must not be bound to the organization.
 *
 * NOTE: replaces the whole ALS store for `work`'s duration — meant for
 * non-request contexts (jobs). Do not nest inside request handling.
 */
export const inOrganizationScope = <T>(
  organizationId: number,
  work: () => Promise<T>,
): Promise<T> => {
  if (!isRlsEnforcementEnabled()) {
    return work();
  }
  return sequelize.transaction(async (transaction) => {
    await sequelize.query(`SET LOCAL app.current_org = :orgId`, {
      replacements: { orgId: String(organizationId) },
      transaction,
    });
    return asyncLocalStorage.run({ organizationId, transaction }, work);
  });
};

/**
 * Bind an explicit transaction to one organization when RLS enforcement is on.
 * A transaction opened inside a request or scope already starts with that
 * context's `app.current_org` (enableRlsQueryScoping); this is for one opened
 * outside any scope, or bound to a different organization. A no-op while
 * enforcement is off.
 */
export const setOrganizationScope = async (
  transaction: Transaction,
  organizationId: number,
): Promise<void> => {
  if (!isRlsEnforcementEnabled()) return;
  await sequelize.query(`SET LOCAL app.current_org = :orgId`, {
    replacements: { orgId: String(organizationId) },
    transaction,
  });
};

/**
 * Run `work` without the caller's RLS transaction, so none of its queries is
 * routed into a transaction that the caller's scope (or request) commits
 * while `work` is still running. The rest of the context (user, organization,
 * client date) is kept. For fire-and-forget work started from inside a scope.
 */
export const outsideOrganizationScope = <T>(work: () => T): T => {
  const store = asyncLocalStorage.getStore();
  if (!store?.transaction) return work();
  return asyncLocalStorage.run({ ...store, transaction: undefined }, work);
};

/**
 * Run long-running `work` bound to one organization without holding a
 * transaction for its whole duration. While RLS enforcement is on, each
 * unbound query inside `work` runs in its own short transaction with
 * `app.current_org` set (see enableRlsQueryScoping), so progress writes are
 * visible to other connections at once and no pooled connection sits idle
 * between steps. Any transaction already in the context is dropped, so
 * nothing in `work` reaches a transaction its caller commits meanwhile; the
 * rest of the context (user, organization, client date) is kept.
 *
 * A transaction that code inside `work` opens itself is bound to the
 * organization too (enableRlsQueryScoping). With enforcement off, `work`
 * runs directly.
 */
export const inOrganizationQueryScope = <T>(organizationId: number, work: () => T): T => {
  if (!isRlsEnforcementEnabled()) {
    return work();
  }
  const store = asyncLocalStorage.getStore();
  return asyncLocalStorage.run(
    { ...store, transaction: undefined, rlsOrganizationId: organizationId },
    work,
  );
};
