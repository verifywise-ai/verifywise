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
 * `verifywise_app` role. An explicit transaction also does not inherit a
 * request's RLS scope, so request handlers that open their own transaction
 * use the same helper.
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
 * it throws, so one tenant's failure never persists partial writes. Harmless
 * while RLS enforcement is off (the query-scoping wrapper is not installed,
 * the transaction simply commits).
 *
 * NOTE: replaces the whole ALS store for `work`'s duration — meant for
 * non-request contexts (jobs). Do not nest inside request handling.
 */
export const inOrganizationScope = <T>(
  organizationId: number,
  work: () => Promise<T>,
): Promise<T> =>
  sequelize.transaction(async (transaction) => {
    await sequelize.query(`SET LOCAL app.current_org = :orgId`, {
      replacements: { orgId: String(organizationId) },
      transaction,
    });
    return asyncLocalStorage.run({ transaction }, work);
  });
