import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request, Response } from "express";
import { getTranslator } from "../../utils/i18n.utils";

jest.mock("../../utils/logger/fileLogger", () => ({
  warn: jest.fn(),
  info: jest.fn(),
  error: jest.fn(),
}));

const mockTransaction = {
  commit: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
  rollback: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
};
const mockSequelizeQuery = jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined);
const mockSequelizeTransaction = jest
  .fn<() => Promise<typeof mockTransaction>>()
  .mockResolvedValue(mockTransaction);

jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: mockSequelizeTransaction,
    query: mockSequelizeQuery,
  },
}));

import { enableRlsQueryScoping, isRlsEnforcementEnabled, rlsEnforcement } from "../rls.middleware";
import { asyncLocalStorage } from "../../utils/context/context";

const buildRes = () => {
  const handlers: Record<string, () => void> = {};
  const res = {
    statusCode: 200,
    on: jest.fn((event: string, handler: () => void) => {
      handlers[event] = handler;
      return res;
    }),
    emit: (event: string) => handlers[event]?.(),
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  } as unknown as Response & { emit: (event: string) => void };
  return res;
};

describe("rls.middleware", () => {
  const originalEnv = process.env.RLS_ENFORCEMENT_ENABLED;
  let next: jest.Mock;

  beforeEach(() => {
    next = jest.fn();
    jest.clearAllMocks();
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.RLS_ENFORCEMENT_ENABLED;
    } else {
      process.env.RLS_ENFORCEMENT_ENABLED = originalEnv;
    }
  });

  describe("isRlsEnforcementEnabled", () => {
    it("is false when the flag is unset", () => {
      delete process.env.RLS_ENFORCEMENT_ENABLED;
      expect(isRlsEnforcementEnabled()).toBe(false);
    });

    it("is false for any value other than explicit 'true' (fail closed)", () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "1";
      expect(isRlsEnforcementEnabled()).toBe(false);
      process.env.RLS_ENFORCEMENT_ENABLED = "yes";
      expect(isRlsEnforcementEnabled()).toBe(false);
    });

    it("is true only for explicit 'true'", () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      expect(isRlsEnforcementEnabled()).toBe(true);
    });
  });

  describe("rlsEnforcement", () => {
    it("is a pass-through when the flag is off", async () => {
      delete process.env.RLS_ENFORCEMENT_ENABLED;
      const req = { organizationId: 42 } as unknown as Request;
      const res = buildRes();

      await rlsEnforcement(req, res, next as any);

      expect(next).toHaveBeenCalledTimes(1);
      expect(mockSequelizeTransaction).not.toHaveBeenCalled();
    });

    it("fails closed (500) when enabled and a non-super-admin request has no org context", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const req = { t: getTranslator("en") } as unknown as Request;
      const res = buildRes();

      await rlsEnforcement(req, res, next as any);

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
      expect(mockSequelizeTransaction).not.toHaveBeenCalled();
    });

    it("exempts SuperAdmin requests without an org context", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const req = { isSuperAdmin: true } as unknown as Request;
      const res = buildRes();

      await rlsEnforcement(req, res, next as any);

      expect(next).toHaveBeenCalledTimes(1);
      expect(mockSequelizeTransaction).not.toHaveBeenCalled();
    });

    it("opens a transaction and binds SET LOCAL app.current_org when enabled with an org", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const req = { organizationId: 42 } as unknown as Request;
      const res = buildRes();

      await rlsEnforcement(req, res, next as any);

      expect(mockSequelizeTransaction).toHaveBeenCalledTimes(1);
      expect(mockSequelizeQuery).toHaveBeenCalledWith(
        "SET LOCAL app.current_org = :orgId",
        expect.objectContaining({
          replacements: { orgId: 42 },
          transaction: mockTransaction,
        }),
      );
      expect((req as any).rlsTransaction).toBe(mockTransaction);
      expect(next).toHaveBeenCalledTimes(1);
    });

    it("commits the transaction when the response finishes successfully", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const req = { organizationId: 7 } as unknown as Request;
      const res = buildRes();

      await rlsEnforcement(req, res, next as any);
      res.emit("finish");

      expect(mockTransaction.commit).toHaveBeenCalledTimes(1);
      expect(mockTransaction.rollback).not.toHaveBeenCalled();
    });

    it("rolls back when the response finishes with an error status", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const req = { organizationId: 7 } as unknown as Request;
      const res = buildRes();
      res.statusCode = 500;

      await rlsEnforcement(req, res, next as any);
      res.emit("finish");

      expect(mockTransaction.rollback).toHaveBeenCalledTimes(1);
      expect(mockTransaction.commit).not.toHaveBeenCalled();
    });

    it("rolls back when the connection closes before finishing", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const req = { organizationId: 7 } as unknown as Request;
      const res = buildRes();

      await rlsEnforcement(req, res, next as any);
      res.emit("close");

      expect(mockTransaction.rollback).toHaveBeenCalledTimes(1);
      expect(mockTransaction.commit).not.toHaveBeenCalled();
    });

    it("settles the transaction only once (finish then close)", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const req = { organizationId: 7 } as unknown as Request;
      const res = buildRes();

      await rlsEnforcement(req, res, next as any);
      res.emit("finish");
      res.emit("close");

      expect(mockTransaction.commit).toHaveBeenCalledTimes(1);
      expect(mockTransaction.rollback).not.toHaveBeenCalled();
    });
  });
  describe("enableRlsQueryScoping", () => {
    const build = () => {
      const original = jest.fn<(sql: unknown, options?: any) => Promise<unknown>>();
      original.mockResolvedValue("result");
      const openTransaction = jest.fn(async (first?: any, second?: any) => {
        const run = typeof first === "function" ? first : second;
        const transaction = { tx: "own", rollback: jest.fn(async () => undefined) };
        return typeof run === "function" ? run(transaction) : transaction;
      });
      const instance: any = { query: original, transaction: openTransaction };
      enableRlsQueryScoping(instance);
      return { instance, original, openTransaction };
    };

    it("leaves query untouched while the flag is off", () => {
      delete process.env.RLS_ENFORCEMENT_ENABLED;
      const { instance, original } = build();
      expect(instance.query).toBe(original);
    });

    it("passes an explicit transaction through", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const { instance, original, openTransaction } = build();
      await asyncLocalStorage.run({ transaction: { tx: "store" } as any }, () =>
        instance.query("SELECT 1", { transaction: { tx: "explicit" } }),
      );
      expect(original).toHaveBeenCalledWith("SELECT 1", { transaction: { tx: "explicit" } });
      expect(openTransaction).not.toHaveBeenCalled();
    });

    it("routes an unbound query through the context's transaction", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const { instance, original } = build();
      await asyncLocalStorage.run({ transaction: { tx: "store" } as any }, () =>
        instance.query("SELECT 1", { type: "SELECT" }),
      );
      expect(original).toHaveBeenCalledWith("SELECT 1", {
        type: "SELECT",
        transaction: { tx: "store" },
      });
    });

    it("runs each query of a per-query scope in its own transaction bound to the organization", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const { instance, original, openTransaction } = build();
      const result = await asyncLocalStorage.run({ rlsOrganizationId: 7 }, () =>
        instance.query("SELECT 1", { type: "SELECT" }),
      );
      expect(result).toBe("result");
      expect(openTransaction).toHaveBeenCalledTimes(1);
      expect(original).toHaveBeenNthCalledWith(1, "SET LOCAL app.current_org = :orgId", {
        replacements: { orgId: "7" },
        transaction: expect.objectContaining({ tx: "own" }),
      });
      expect(original).toHaveBeenNthCalledWith(2, "SELECT 1", {
        type: "SELECT",
        transaction: expect.objectContaining({ tx: "own" }),
      });
      expect(original).toHaveBeenCalledTimes(2);
    });

    it("does not bind a per-query scope whose organization is not a positive id", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const { instance, original, openTransaction } = build();
      await asyncLocalStorage.run({ rlsOrganizationId: 0 }, () => instance.query("SELECT 1"));
      await asyncLocalStorage.run({ rlsOrganizationId: 0 }, () =>
        instance.transaction(async () => undefined),
      );
      expect(original).toHaveBeenCalledTimes(1);
      expect(original).toHaveBeenCalledWith("SELECT 1", undefined);
      expect(openTransaction).toHaveBeenCalledTimes(1);
    });

    it("leaves a query with no context unscoped", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const { instance, original, openTransaction } = build();
      await instance.query("SELECT 1");
      expect(original).toHaveBeenCalledWith("SELECT 1", undefined);
      expect(openTransaction).not.toHaveBeenCalled();
    });

    describe("explicit transactions", () => {
      const bindCall = (orgId: string) => [
        "SET LOCAL app.current_org = :orgId",
        { replacements: { orgId }, transaction: expect.objectContaining({ tx: "own" }) },
      ];

      it("binds a managed transaction opened in a request to the request's organization", async () => {
        process.env.RLS_ENFORCEMENT_ENABLED = "true";
        const { instance, original } = build();
        const work = jest.fn(async (t: unknown) => t);
        const result = await asyncLocalStorage.run(
          { organizationId: 3, transaction: { tx: "request" } as any },
          () => instance.transaction(work),
        );
        expect(original).toHaveBeenCalledTimes(1);
        expect(original).toHaveBeenCalledWith(...bindCall("3"));
        expect(work).toHaveBeenCalledTimes(1);
        expect(result).toEqual(expect.objectContaining({ tx: "own" }));
      });

      it("binds a managed transaction given options before running the callback", async () => {
        process.env.RLS_ENFORCEMENT_ENABLED = "true";
        const { instance, original, openTransaction } = build();
        const order: string[] = [];
        original.mockImplementation(async () => {
          order.push("bind");
          return "result";
        });
        await asyncLocalStorage.run({ rlsOrganizationId: 5 }, () =>
          instance.transaction({ isolationLevel: "SERIALIZABLE" }, async () => {
            order.push("work");
          }),
        );
        expect(openTransaction.mock.calls[0][0]).toEqual({ isolationLevel: "SERIALIZABLE" });
        expect(original).toHaveBeenCalledWith(...bindCall("5"));
        expect(order).toEqual(["bind", "work"]);
      });

      it("binds an unmanaged transaction before returning it", async () => {
        process.env.RLS_ENFORCEMENT_ENABLED = "true";
        const { instance, original } = build();
        const transaction = await asyncLocalStorage.run(
          { organizationId: 4, transaction: { tx: "request" } as any },
          () => instance.transaction(),
        );
        expect(original).toHaveBeenCalledWith(...bindCall("4"));
        expect(transaction).toEqual(expect.objectContaining({ tx: "own" }));
      });

      it("rolls an unmanaged transaction back when binding fails", async () => {
        process.env.RLS_ENFORCEMENT_ENABLED = "true";
        const { instance, original, openTransaction } = build();
        original.mockRejectedValueOnce(new Error("bind failed"));
        let opened: any;
        openTransaction.mockImplementationOnce(async () => {
          opened = { tx: "own", rollback: jest.fn(async () => undefined) };
          return opened;
        });
        await expect(
          asyncLocalStorage.run({ organizationId: 4, transaction: { tx: "r" } as any }, () =>
            instance.transaction(),
          ),
        ).rejects.toThrow("bind failed");
        expect(opened.rollback).toHaveBeenCalledTimes(1);
      });

      it("does not bind outside a scoped context", async () => {
        process.env.RLS_ENFORCEMENT_ENABLED = "true";
        const { instance, original } = build();
        await instance.transaction(async () => undefined);
        // A super admin's context carries organizationId 0 and no transaction.
        await asyncLocalStorage.run({ organizationId: 0 }, () =>
          instance.transaction(async () => undefined),
        );
        // An organization without a scope transaction is not a scoped context.
        await asyncLocalStorage.run({ organizationId: 9 }, () =>
          instance.transaction(async () => undefined),
        );
        expect(original).not.toHaveBeenCalled();
      });

      it("does not bind a savepoint, which shares its parent's connection", async () => {
        process.env.RLS_ENFORCEMENT_ENABLED = "true";
        const { instance, original } = build();
        const parent = { tx: "parent" };
        await asyncLocalStorage.run({ organizationId: 3, transaction: parent as any }, () =>
          instance.transaction({ transaction: parent }, async () => undefined),
        );
        expect(original).not.toHaveBeenCalled();
      });
    });
  });
});
