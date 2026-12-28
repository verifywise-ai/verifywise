/**
 * @fileoverview RLS Phase 2 — Runtime Tenant Enforcement (feature-flagged)
 *
 * OFF by default (RLS_ENFORCEMENT_ENABLED=false). When enabled, every
 * authenticated request runs its queries inside a transaction scoped by
 * `SET LOCAL app.current_org = :orgId`, so the Phase 1 row-level-security
 * policies enforce tenant isolation in the database itself — independent of
 * application-level WHERE clauses.
 *
 * Design (see docs/technical/security/rls-rollout.md, Phase 2):
 * - `rlsEnforcement` is invoked by `authenticateJWT` at the downstream
 *   boundary, after req.organizationId has been resolved (routes mount
 *   authenticateJWT individually, so there is no global post-auth hook).
 * - `SET LOCAL` is mandatory (transaction-scoped): a plain `SET` would leak
 *   the org id into the next request reusing the pooled connection.
 * - The org id is always bound via replacements, never interpolated.
 * - Fail closed: a non-super-admin request without an organization context
 *   is rejected with 500 instead of running unscoped.
 * - Exempt: SuperAdmin / no-org contexts (public share links, AI Trust
 *   Centre). Per the runbook these must go through the owner/bypass role and
 *   are designed separately before enforcement is switched on.
 * - `enableRlsQueryScoping` (called once from database/db.ts) routes every
 *   sequelize.query issued inside the request's AsyncLocalStorage context
 *   through the request's RLS transaction.
 *
 * @module middleware/rls
 */

// Triple-slash reference: ts-node (used by scripts/*.ts) compiles files
// lazily and does not load the tsconfig `include` set, so the global Request
// augmentation in types/express.d.ts would otherwise be invisible here.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="../types/express.d.ts" />

import { NextFunction, Request, Response } from "express";
import type { Sequelize, Transaction } from "sequelize";
import { asyncLocalStorage } from "../utils/context/context";
import { STATUS_CODE } from "../utils/statusCode.utils";
import logger from "../utils/logger/fileLogger";

/**
 * Whether RLS runtime enforcement is active. Fail closed: only the explicit
 * string "true" enables it; anything else (including unset) keeps the
 * historical behavior.
 */
export const isRlsEnforcementEnabled = (): boolean =>
  (process.env.RLS_ENFORCEMENT_ENABLED ?? "").trim().toLowerCase() === "true";

/** How a request's RLS transaction ends; see rlsEnforcement. */
interface RequestScope {
  organizationId: number;
  /** Queries running on the transaction; it settles once they are done. */
  pending: Set<Promise<unknown>>;
  /** Set once the transaction is being committed or rolled back. */
  settled?: Promise<boolean>;
  /** The handler has answered, so later queries no longer belong to it. */
  responded: boolean;
  /** The transaction was committed. `settled` is true after a rollback too. */
  committed?: boolean;
  /** The latest inRequestSavepoint run; the next one waits for it. */
  lastSavepoint?: Promise<unknown>;
  /** What inRequestSavepoint runs left to do once the transaction is committed. */
  afterCommit: Array<() => Promise<void>>;
}

const requestScopes = new WeakMap<object, RequestScope>();

const replaceHeaders = (res: Response, headers: ReturnType<Response["getHeaders"]>): void => {
  for (const name of res.getHeaderNames()) res.removeHeader(name);
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined) res.setHeader(name, value);
  }
};

/**
 * Establishes the per-request RLS transaction and GUC. Invoked from
 * authenticateJWT once req.organizationId (and req.isSuperAdmin) are set.
 * Pass-through when the flag is off.
 *
 * @async
 * @param {Request} req - Express request (organizationId set by authenticateJWT)
 * @param {Response} res - Express response
 * @param {NextFunction} next - Express next middleware function
 * @returns {Promise<void|Response>} Continues downstream or fails closed
 */
export const rlsEnforcement = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void | Response> => {
  if (!isRlsEnforcementEnabled()) {
    return next();
  }

  const organizationId = req.organizationId;

  if (organizationId === undefined || organizationId === null) {
    // Exempt: SuperAdmin cross-org / no-org contexts go through the
    // owner/bypass role per the runbook and are out of scope for the
    // app-role GUC.
    if (req.isSuperAdmin) {
      return next();
    }
    // Fail closed: an authenticated non-super-admin request without an org
    // context must never reach the query layer unscoped.
    logger.error("RLS enforcement enabled but the request has no organization context");
    return res.status(500).json(STATUS_CODE[500](req.t!("Missing organization context")));
  }

  // Lazy require: the Sequelize pool must not be initialized when the flag
  // is off or in unit tests that never reach this branch.

  const { sequelize } = require("../database/db");

  let transaction: Transaction;
  try {
    transaction = await sequelize.transaction();
    // Bind the org id — never interpolate it into the SQL string.
    await sequelize.query("SET LOCAL app.current_org = :orgId", {
      replacements: { orgId: organizationId },
      transaction,
    });
  } catch (error) {
    logger.error(`Failed to establish RLS tenant context: ${(error as Error).message}`);
    return res
      .status(500)
      .json(STATUS_CODE[500](req.t!("Failed to establish tenant security context")));
  }

  req.rlsTransaction = transaction;

  // Propagate the transaction through AsyncLocalStorage so
  // enableRlsQueryScoping() can route this request's queries through it.
  const store = asyncLocalStorage.getStore();
  if (store) {
    asyncLocalStorage.enterWith({ ...store, transaction });
  }

  const scope: RequestScope = {
    organizationId,
    pending: new Set(),
    responded: false,
    afterCommit: [],
  };
  requestScopes.set(transaction, scope);

  // Resolves to false only when a commit failed, so the handler's success
  // answer is not true. Never rejects.
  const settle = (commit: boolean): Promise<boolean> => {
    scope.settled ??= (async () => {
      await Promise.allSettled([...scope.pending]);
      try {
        await (commit ? transaction.commit() : transaction.rollback());
        if (commit) scope.committed = true;
        return true;
      } catch (error) {
        logger.error(
          `Failed to ${commit ? "commit" : "rollback"} RLS transaction: ${(error as Error).message}`,
        );
        return !commit;
      }
    })();
    return scope.settled;
  };

  // Settle before the response goes out, not on "finish": a client that has
  // its answer must be able to read what it just wrote, and must not be told a
  // write succeeded when the commit failed. Commit only a successful response.
  const headersBefore = res.getHeaders();
  const sendResponse = res.end;
  let ended = false;
  res.end = function (this: Response, ...args: any[]) {
    if (ended) return res;
    ended = true;
    const statusCode = res.statusCode;
    const headers = res.headersSent ? undefined : res.getHeaders();
    // A connection closed earlier has rolled back; later queries must fail.
    scope.responded = !scope.settled;

    void settle(statusCode < 400).then(async (saved) => {
      // Not in settle: queries waiting for it may hold a lock these need.
      if (scope.committed) for (const follow of scope.afterCommit) await follow();
      res.end = sendResponse;
      if (!saved) {
        if (res.headersSent) {
          res.destroy();
          return;
        }
        replaceHeaders(res, headersBefore);
        res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
        return;
      }
      // Code running after the response may have tried to answer again.
      if (headers && !res.headersSent) {
        res.statusCode = statusCode;
        replaceHeaders(res, headers);
      }
      (sendResponse as any).apply(res, args);
    });
    return res;
  } as Response["end"];

  // An aborted connection rolls back, so nothing half-written persists.
  res.on("close", () => void settle(false));

  return next();
};

/**
 * The organization an RLS-scoped context is bound to, or undefined when the
 * context is not scoped. A per-query scope names it (`rlsOrganizationId`); a
 * request or job scope holds a transaction next to its `organizationId`.
 * `organizationId` alone is not enough: authentication stores 0 for a super
 * admin, whose requests rlsEnforcement leaves unscoped.
 */
const validOrganizationId = (organizationId: unknown): number | undefined =>
  typeof organizationId === "number" && Number.isInteger(organizationId) && organizationId > 0
    ? organizationId
    : undefined;

const scopedOrganizationId = (
  store: ReturnType<typeof asyncLocalStorage.getStore>,
): number | undefined =>
  validOrganizationId(
    store?.rlsOrganizationId ?? (store?.transaction ? store.organizationId : undefined),
  );

/**
 * Wraps sequelize.query so that, when enforcement is enabled, every query
 * issued inside a request's AsyncLocalStorage context automatically runs in
 * that request's RLS-scoped transaction (unless an explicit transaction was
 * already provided). Also wraps sequelize.transaction so that a transaction
 * opened inside a scoped context starts with that context's
 * `app.current_org`: it runs on its own connection and would otherwise carry
 * no organization, so the policies would refuse its writes. No-op when the
 * flag is off. Called once at startup from database/db.ts.
 *
 * @param {Sequelize} sequelizeInstance - The shared Sequelize instance
 */
export const enableRlsQueryScoping = (sequelizeInstance: Sequelize): void => {
  if (!isRlsEnforcementEnabled()) {
    return;
  }

  const originalQuery = sequelizeInstance.query.bind(sequelizeInstance);
  const originalTransaction = sequelizeInstance.transaction.bind(sequelizeInstance) as (
    ...args: any[]
  ) => Promise<any>;

  const bindOrganization = (transaction: Transaction, organizationId: number) =>
    (originalQuery as any)("SET LOCAL app.current_org = :orgId", {
      replacements: { orgId: String(organizationId) },
      transaction,
    });

  const queryInOwnTransaction = (organizationId: number, sql: any, options?: any) =>
    originalTransaction(async (transaction: Transaction) => {
      await bindOrganization(transaction, organizationId);
      return (originalQuery as any)(sql, { ...(options ?? {}), transaction });
    });

  (sequelizeInstance as any).transaction = (optionsOrCallback?: any, maybeCallback?: any) => {
    const callback = typeof optionsOrCallback === "function" ? optionsOrCallback : maybeCallback;
    const options = typeof optionsOrCallback === "function" ? undefined : optionsOrCallback;
    const organizationId = scopedOrganizationId(asyncLocalStorage.getStore());
    // A savepoint (options.transaction) shares its parent's connection and
    // GUC; an unscoped context has no organization to bind.
    if (organizationId === undefined || options?.transaction) {
      return originalTransaction(optionsOrCallback, maybeCallback);
    }
    if (typeof callback === "function") {
      return originalTransaction(options ?? {}, async (transaction: Transaction) => {
        await bindOrganization(transaction, organizationId);
        return callback(transaction);
      });
    }
    return originalTransaction(options).then(async (transaction: Transaction) => {
      try {
        await bindOrganization(transaction, organizationId);
      } catch (error) {
        await transaction.rollback().catch(() => undefined);
        throw error;
      }
      return transaction;
    });
  };
  (sequelizeInstance as any).query = (sql: any, options?: any) => {
    if (options?.transaction) {
      return (originalQuery as any)(sql, options);
    }
    const store = asyncLocalStorage.getStore();
    if (store?.transaction) {
      const scope = requestScopes.get(store.transaction);
      // Work a handler does after answering (an audit entry, a notification):
      // the request's transaction is closing, so it gets its own.
      if (scope?.responded && scope.settled) {
        return scope.settled.then((saved) => {
          // Nothing may be recorded about a write that was never saved.
          if (!saved) throw new Error("The request's RLS transaction failed to commit");
          return queryInOwnTransaction(scope.organizationId, sql, options);
        });
      }
      const result = (originalQuery as any)(sql, {
        ...(options ?? {}),
        transaction: store.transaction,
      });
      if (scope) {
        const done = () => scope.pending.delete(result);
        scope.pending.add(result);
        result.then(done, done);
      }
      return result;
    }
    // Per-query scope (inOrganizationQueryScope in utils/rlsScope.utils.ts):
    // long-running work bound to one organization runs each query in its own
    // short transaction with the GUC set, instead of holding one transaction
    // (and its connection) for the whole run.
    const organizationId = validOrganizationId(store?.rlsOrganizationId);
    if (organizationId !== undefined) {
      return queryInOwnTransaction(organizationId, sql, options);
    }
    return (originalQuery as any)(sql, options);
  };
};

/**
 * Runs `work` on a transaction that is saved or lost with the current request,
 * for a write that must not outlive the change it belongs to, such as change
 * history written after the change.
 *
 * - In a request with enforcement on, `work` gets the request's transaction and
 *   runs in a savepoint of it: a failure undoes `work` only, and is rethrown.
 *   The request waits for it before it commits or rolls back.
 * - Once that request has ended, `work` gets a transaction of its own if the
 *   request was committed, and is refused if not. This is stricter than a plain
 *   query, which also runs after an error answer.
 * - Anywhere else it gets a transaction of its own.
 *
 * Every query in `work` must name the transaction. One that does not runs in a
 * separate transaction, as with enforcement off. Await the call before sending
 * other queries: one that runs at the same time is undone with a failed `work`.
 *
 * `afterCommit` runs once the commit was accepted, before the answer goes out.
 * Use it for audit ledger entries, which can never be removed: a hook
 * registered on the transaction would stay after the savepoint is undone. An
 * accepted commit is not always a save: if an earlier query of the request
 * failed and the error was caught, PostgreSQL turns the commit into a rollback
 * without an error, and `afterCommit` still runs.
 */
export const inRequestSavepoint = async <T>(
  work: (transaction: Transaction) => Promise<T>,
  afterCommit?: () => Promise<void>,
): Promise<T> => {
  const store = asyncLocalStorage.getStore();
  const requestTransaction = store?.transaction;
  const scope = requestTransaction && requestScopes.get(requestTransaction);

  if (!scope || scope.settled) {
    if (scope) {
      await scope.settled;
      if (!scope.committed) throw new Error("The request's changes were not saved");
    }
    // Lazy, as in rlsEnforcement; database/db also imports this module.
    const { sequelize } = require("../database/db") as { sequelize: Sequelize };
    const result = await sequelize.transaction(work);
    await afterCommit?.();
    return result;
  }

  // Without the request's transaction in its context, a query that names none
  // cannot wait for the request to end while the request waits for this run.
  const context = {
    ...store,
    transaction: undefined,
    rlsOrganizationId: scope.organizationId,
  };
  const previous = scope.lastSavepoint;
  const run = (async () => {
    // Savepoints of one connection must not overlap.
    await previous?.catch(() => undefined);
    const { runInSavepoint } =
      require("../config/changeHistory.config") as typeof import("../config/changeHistory.config");
    const result = await asyncLocalStorage.run(context, () =>
      runInSavepoint(() => work(requestTransaction), requestTransaction, "request_work"),
    );
    if (afterCommit) {
      scope.afterCommit.push(() =>
        asyncLocalStorage.run(context, afterCommit).catch((error) => {
          logger.error(`Work after the request's commit failed: ${(error as Error).message}`);
        }),
      );
    }
    return result;
  })();
  scope.lastSavepoint = run;
  scope.pending.add(run);
  const done = () => scope.pending.delete(run);
  run.then(done, done);
  return run;
};
