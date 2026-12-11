import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";

// Mock the DB layer so we can inspect the transaction and the GUC statement.
const mockQuery = jest.fn<(...args: any[]) => Promise<any>>();
const mockTransaction = jest.fn<(...args: any[]) => Promise<any>>();
jest.mock("../../database/db", () => ({
  sequelize: {
    query: (...args: any[]) => mockQuery(...args),
    transaction: (...args: any[]) => mockTransaction(...args),
  },
}));

import { withOrganizationScope } from "../rlsScope.utils";
import { QueryTypes } from "sequelize";

beforeEach(() => {
  jest.clearAllMocks();
  // sequelize.transaction(run) invokes run with a transaction handle and
  // resolves with its return value (managed transaction semantics).
  mockTransaction.mockImplementation(async (run: any) => run({ tx: 1 }));
});

describe("inOrganizationScope", () => {
  const original = process.env.RLS_ENFORCEMENT_ENABLED;
  afterEach(() => {
    if (original === undefined) delete process.env.RLS_ENFORCEMENT_ENABLED;
    else process.env.RLS_ENFORCEMENT_ENABLED = original;
  });

  it("runs work directly, with no transaction, while RLS enforcement is off", async () => {
    delete process.env.RLS_ENFORCEMENT_ENABLED;
    const { inOrganizationScope } = await import("../rlsScope.utils");
    let storeDuringWork: unknown = "unset";

    const result = await inOrganizationScope(42, async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      storeDuringWork = require("../context/context").asyncLocalStorage.getStore();
      return "direct";
    });

    expect(result).toBe("direct");
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockQuery).not.toHaveBeenCalled();
    expect(storeDuringWork).toBeUndefined();
  });

  it("opens a transaction, sets the LOCAL GUC, and runs work in the ALS store", async () => {
    process.env.RLS_ENFORCEMENT_ENABLED = "true";
    const { inOrganizationScope } = await import("../rlsScope.utils");
    let storeDuringWork: unknown = null;
    mockQuery.mockClear();

    const result = await inOrganizationScope(42, async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      storeDuringWork = require("../context/context").asyncLocalStorage.getStore();
      return "scoped";
    });

    expect(result).toBe("scoped");
    expect(mockTransaction).toHaveBeenCalled();
    const setCall = mockQuery.mock.calls[0];
    expect(setCall[0]).toBe(`SET LOCAL app.current_org = :orgId`);
    expect(setCall[1].replacements).toEqual({ orgId: "42" });
    expect(setCall[1].transaction).toEqual({ tx: 1 });
    // The ALS store must carry the transaction so enableRlsQueryScoping
    // routes unbound queries through it.
    expect(storeDuringWork).toEqual({ organizationId: 42, transaction: { tx: 1 } });
  });
});

describe("outsideOrganizationScope", () => {
  it("runs work without the scope's transaction, keeping the rest of the context", async () => {
    const { outsideOrganizationScope } = await import("../rlsScope.utils");
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { asyncLocalStorage } = require("../context/context");
    let inner: unknown = "unset";

    asyncLocalStorage.run({ userId: 5, organizationId: 9, transaction: { tx: 1 } }, () => {
      outsideOrganizationScope(() => {
        inner = asyncLocalStorage.getStore();
      });
    });

    expect(inner).toEqual({ userId: 5, organizationId: 9, transaction: undefined });
  });
});

describe("inOrganizationQueryScope", () => {
  const original = process.env.RLS_ENFORCEMENT_ENABLED;
  afterEach(() => {
    if (original === undefined) delete process.env.RLS_ENFORCEMENT_ENABLED;
    else process.env.RLS_ENFORCEMENT_ENABLED = original;
  });

  it("runs work directly while RLS enforcement is off", async () => {
    delete process.env.RLS_ENFORCEMENT_ENABLED;
    const { inOrganizationQueryScope } = await import("../rlsScope.utils");
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { asyncLocalStorage } = require("../context/context");
    let inner: unknown = "unset";

    inOrganizationQueryScope(42, () => {
      inner = asyncLocalStorage.getStore();
    });

    expect(inner).toBeUndefined();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("binds the organization for per-query scoping and drops the caller's transaction", async () => {
    process.env.RLS_ENFORCEMENT_ENABLED = "true";
    const { inOrganizationQueryScope } = await import("../rlsScope.utils");
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { asyncLocalStorage } = require("../context/context");
    let inner: unknown = "unset";

    asyncLocalStorage.run({ userId: 5, transaction: { tx: 1 } }, () => {
      inOrganizationQueryScope(42, () => {
        inner = asyncLocalStorage.getStore();
      });
    });

    expect(inner).toEqual({ userId: 5, transaction: undefined, rlsOrganizationId: 42 });
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe("withOrganizationScope", () => {
  it("sets the transaction-local app.current_org GUC and runs work inside it", async () => {
    const work = jest.fn<(t: unknown) => Promise<string>>().mockResolvedValue("done");

    const result = await withOrganizationScope(42, work);

    expect(result).toBe("done");
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(work).toHaveBeenCalledWith({ tx: 1 });
    // The GUC statement must be bound to the same transaction, must be
    // transaction-local (set_config third arg true), and must never
    // interpolate the org id (replacements binding).
    expect(mockQuery).toHaveBeenCalledWith(`SELECT set_config('app.current_org', :org, true)`, {
      replacements: { org: "42" },
      type: QueryTypes.SELECT,
      transaction: { tx: 1 },
    });
  });

  it("propagates work's return value and passes the transaction through", async () => {
    const seen: any[] = [];
    const result = await withOrganizationScope(7, async (transaction) => {
      seen.push(transaction);
      return { ok: true };
    });

    expect(result).toEqual({ ok: true });
    expect(seen).toEqual([{ tx: 1 }]);
  });

  it("rejects when work throws (managed transaction rolls back)", async () => {
    mockTransaction.mockImplementation(async (run: any) => {
      await run({ tx: 1 });
      throw new Error("rollback");
    });

    await expect(
      withOrganizationScope(1, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
  });
});
