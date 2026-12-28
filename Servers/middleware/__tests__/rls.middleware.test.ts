import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import express, { Request, Response } from "express";
import request from "supertest";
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

import {
  enableRlsQueryScoping,
  inRequestSavepoint,
  isRlsEnforcementEnabled,
  rlsEnforcement,
} from "../rls.middleware";
import { asyncLocalStorage } from "../../utils/context/context";

const buildRes = () => {
  const handlers: Record<string, () => void> = {};
  const res = {
    statusCode: 200,
    getHeaders: () => ({}),
    end: jest.fn(),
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

const flush = () => new Promise((resolve) => setImmediate(resolve));

const waitUntil = async (condition: () => boolean) => {
  for (let i = 0; i < 200 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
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

    it("rolls back when the connection closes before a response", async () => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
      const req = { organizationId: 7 } as unknown as Request;
      const res = buildRes();

      await rlsEnforcement(req, res, next as any);
      res.emit("close");
      await flush();

      expect(mockTransaction.rollback).toHaveBeenCalledTimes(1);
      expect(mockTransaction.commit).not.toHaveBeenCalled();
    });
  });

  // Over a real HTTP response: what matters is what the client has received
  // when the transaction settles.
  describe("settling before the response is sent", () => {
    const gate = () => {
      let open!: () => void;
      const opened = new Promise<void>((resolve) => (open = resolve));
      return { open, opened };
    };

    const appWith = (handler: (req: Request, res: Response) => unknown) => {
      const app = express();
      app.use((req, res, nextFn) => {
        res.setHeader("X-Before", "kept");
        (req as any).organizationId = 7;
        req.t = getTranslator("en");
        asyncLocalStorage.run({ organizationId: 7 }, () => {
          void rlsEnforcement(req, res, nextFn);
        });
      });
      app.get("/", handler as any);
      return app;
    };

    beforeEach(() => {
      process.env.RLS_ENFORCEMENT_ENABLED = "true";
    });

    it("sends nothing until the commit has finished", async () => {
      const commit = gate();
      mockTransaction.commit.mockImplementationOnce(() => commit.opened);
      let received = false;
      const response = request(appWith((_req, res) => res.status(201).json({ id: 1 })))
        .get("/")
        .then((r) => {
          received = true;
          return r;
        });

      await waitUntil(() => mockTransaction.commit.mock.calls.length > 0);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(received).toBe(false);

      commit.open();
      const r = await response;
      expect(r.status).toBe(201);
      expect(r.body).toEqual({ id: 1 });
      expect(mockTransaction.commit).toHaveBeenCalledTimes(1);
      expect(mockTransaction.rollback).not.toHaveBeenCalled();
    });

    it("rolls back before sending an error response", async () => {
      const r = await request(appWith((_req, res) => res.status(422).json({ bad: true }))).get("/");
      expect(r.status).toBe(422);
      expect(r.body).toEqual({ bad: true });
      expect(mockTransaction.rollback).toHaveBeenCalledTimes(1);
      expect(mockTransaction.commit).not.toHaveBeenCalled();
    });

    it("answers 500 when the commit fails, without the handler's headers", async () => {
      mockTransaction.commit.mockRejectedValueOnce(new Error("deferred constraint"));
      const r = await request(
        appWith((_req, res) => {
          res.setHeader("Content-Disposition", "attachment");
          res.status(201).json({ id: 1 });
        }),
      ).get("/");
      expect(r.status).toBe(500);
      expect(JSON.stringify(r.body)).not.toContain("deferred constraint");
      expect(r.headers["content-disposition"]).toBeUndefined();
      expect(r.headers["x-before"]).toBe("kept");
    });

    it("cuts a started stream off when the commit fails", async () => {
      mockTransaction.commit.mockRejectedValueOnce(new Error("boom"));
      await expect(
        request(
          appWith((_req, res) => {
            res.write("part");
            res.end("rest");
          }),
        ).get("/"),
      ).rejects.toThrow();
    });

    it("keeps the first response when the handler answers again after it", async () => {
      const commit = gate();
      mockTransaction.commit.mockImplementationOnce(() => commit.opened);
      const r = await request(
        appWith((_req, res) => {
          res.status(200).json({ first: true });
          res.status(500).json({ second: "a longer body" });
          commit.open();
        }),
      ).get("/");
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ first: true });
    });

    it("lets a running query finish first and runs later ones in their own bound transaction", async () => {
      const running = gate();
      const order: string[] = [];
      const own = { tx: "own" };
      const original = jest.fn(async (sql: string, options?: any) => {
        if (sql === "RUNNING") await running.opened;
        order.push(`${sql}:${options.transaction === mockTransaction ? "request" : "own"}`);
      });
      const instance: any = {
        query: original,
        transaction: jest.fn(async (work: any) => work(own)),
      };
      enableRlsQueryScoping(instance);
      mockTransaction.commit.mockImplementationOnce(async () => {
        order.push("COMMIT");
      });
      let late!: Promise<unknown>;
      const r = await request(
        appWith((_req, res) => {
          void instance.query("RUNNING");
          res.json({ ok: true });
          late = instance.query("LATE");
          setTimeout(running.open, 20);
        }),
      ).get("/");
      await late;

      expect(r.status).toBe(200);
      expect(order).toEqual([
        "RUNNING:request",
        "COMMIT",
        "SET LOCAL app.current_org = :orgId:own",
        "LATE:own",
      ]);
    });

    it("refuses later queries when the commit failed", async () => {
      mockTransaction.commit.mockRejectedValueOnce(new Error("boom"));
      const original = jest.fn(async (..._args: unknown[]) => undefined);
      const openTransaction = jest.fn();
      const instance: any = { query: original, transaction: openTransaction };
      enableRlsQueryScoping(instance);
      let late!: Promise<unknown>;
      const r = await request(
        appWith((_req, res) => {
          res.status(201).json({ id: 1 });
          late = instance.query("AUDIT").then(
            () => "ran",
            () => "refused",
          );
        }),
      ).get("/");

      expect(r.status).toBe(500);
      expect(await late).toBe("refused");
      expect(openTransaction).not.toHaveBeenCalled();
      expect(original).not.toHaveBeenCalled();
    });

    it("does not give queries their own transaction after the client went away", async () => {
      const original = jest.fn(async (..._args: unknown[]) => undefined);
      const openTransaction = jest.fn();
      const instance: any = { query: original, transaction: openTransaction };
      enableRlsQueryScoping(instance);
      const req = { organizationId: 7 } as unknown as Request;
      const res = buildRes();

      await asyncLocalStorage.run({ organizationId: 7 }, async () => {
        await rlsEnforcement(req, res, next as any);
        res.emit("close");
        await flush();
        await asyncLocalStorage.run(
          { organizationId: 7, transaction: mockTransaction as any },
          () => instance.query("WRITE"),
        );
      });

      expect(openTransaction).not.toHaveBeenCalled();
      expect(original).toHaveBeenCalledWith("WRITE", { transaction: mockTransaction });
    });

    describe("inRequestSavepoint", () => {
      const own = { tx: "own" };
      const order: string[] = [];
      const nameOf = (transaction: unknown) =>
        transaction === mockTransaction ? "request" : transaction === own ? "own" : "none";

      beforeEach(() => {
        order.length = 0;
        mockSequelizeQuery.mockImplementation((async (sql: string, options: any) => {
          const statement = sql.replace(/_\d+$/, "");
          if (!sql.startsWith("SET LOCAL")) {
            order.push(`${statement}:${nameOf(options?.transaction)}`);
          }
        }) as any);
        // The first transaction is the request's own (rlsEnforcement).
        mockSequelizeTransaction.mockImplementation((async (work?: any) => {
          if (!work) return mockTransaction;
          const result = await work(own);
          order.push("OWN COMMIT");
          return result;
        }) as any);
        mockTransaction.commit.mockImplementation(async () => {
          order.push("COMMIT");
        });
        mockTransaction.rollback.mockImplementation(async () => {
          order.push("ROLLBACK");
        });
      });

      afterEach(() => {
        mockSequelizeQuery.mockReset();
        mockSequelizeQuery.mockResolvedValue(undefined);
        mockSequelizeTransaction.mockReset();
        mockSequelizeTransaction.mockResolvedValue(mockTransaction);
        for (const end of [mockTransaction.commit, mockTransaction.rollback]) {
          end.mockReset();
          end.mockResolvedValue(undefined);
        }
      });

      const work = async (transaction: unknown) => {
        order.push(`WORK:${nameOf(transaction)}`);
        return "done";
      };
      const afterCommit = async () => {
        order.push("AFTER");
      };
      const SAVEPOINT = "SAVEPOINT request_work:request";
      const RELEASE = "RELEASE SAVEPOINT request_work:request";
      const UNDO = "ROLLBACK TO SAVEPOINT request_work:request";

      it("without a request scope opens a transaction of its own", async () => {
        expect(await inRequestSavepoint(work, afterCommit)).toBe("done");
        // A job scope holds a transaction that no request settles.
        const job = { organizationId: 7, transaction: { tx: "job" } as any };
        await asyncLocalStorage.run(job, () => inRequestSavepoint(work, afterCommit));
        const once = ["WORK:own", "OWN COMMIT", "AFTER"];
        expect(order).toEqual([...once, ...once]);
      });

      it("without a request scope passes a failure on and skips what follows the commit", async () => {
        await expect(
          inRequestSavepoint(async () => {
            throw new Error("boom");
          }, afterCommit),
        ).rejects.toThrow("boom");
        expect(order).toEqual([]);
      });

      it("works in a savepoint and runs what follows after the commit, before the answer", async () => {
        const r = await request(
          appWith(async (_req, res) => {
            expect(await inRequestSavepoint(work, afterCommit)).toBe("done");
            res.json({ ok: true });
          }),
        ).get("/");
        order.push("ANSWERED");
        expect(r.status).toBe(200);
        expect(order).toEqual([SAVEPOINT, "WORK:request", RELEASE, "COMMIT", "AFTER", "ANSWERED"]);
      });

      it("undoes only its own work on a failure, and the request still commits", async () => {
        const r = await request(
          appWith(async (_req, res) => {
            await expect(
              inRequestSavepoint(async () => {
                throw new Error("boom");
              }, afterCommit),
            ).rejects.toThrow("boom");
            res.json({ ok: true });
          }),
        ).get("/");
        expect(r.status).toBe(200);
        expect(order).toEqual([SAVEPOINT, UNDO, RELEASE, "COMMIT"]);
      });

      it.each([
        ["the request answers with an error", 500, async () => undefined],
        [
          "the commit fails",
          200,
          async () => {
            mockTransaction.commit.mockRejectedValueOnce(new Error("commit failed"));
          },
        ],
      ])("skips what follows the commit when %s", async (_case, status, prepare) => {
        await prepare();
        const r = await request(
          appWith(async (_req, res) => {
            await inRequestSavepoint(work, afterCommit);
            res.status(status).json({});
          }),
        ).get("/");
        expect(r.status).toBe(500);
        expect(order).not.toContain("AFTER");
      });

      it("still answers when what follows the commit fails", async () => {
        const r = await request(
          appWith(async (_req, res) => {
            await inRequestSavepoint(work, async () => {
              throw new Error("ledger down");
            });
            res.json({ ok: true });
          }),
        ).get("/");
        expect(r.status).toBe(200);
      });

      it("holds the commit until work that is still running is done", async () => {
        const running = gate();
        await request(
          appWith((_req, res) => {
            void inRequestSavepoint(async (transaction) => {
              await running.opened;
              return work(transaction);
            }, afterCommit);
            res.json({ ok: true });
            setTimeout(running.open, 20);
          }),
        ).get("/");
        expect(order).toEqual([SAVEPOINT, "WORK:request", RELEASE, "COMMIT", "AFTER"]);
      });

      it("holds the rollback of a closed connection too, and refuses work after it", async () => {
        const running = gate();
        const res = buildRes();
        let late: unknown;
        await asyncLocalStorage.run({ organizationId: 7 }, async () => {
          await rlsEnforcement({ organizationId: 7 } as unknown as Request, res, next as any);
          await asyncLocalStorage.run(
            { organizationId: 7, transaction: mockTransaction as any },
            async () => {
              const run = inRequestSavepoint(async (transaction) => {
                await running.opened;
                return work(transaction);
              }, afterCommit);
              res.emit("close");
              await flush();
              expect(order).toEqual([SAVEPOINT]);
              running.open();
              await run;
              late = await inRequestSavepoint(work, afterCommit).catch((error) => error);
            },
          );
        });
        expect(late).toBeInstanceOf(Error);
        expect(order).toEqual([SAVEPOINT, "WORK:request", RELEASE, "ROLLBACK"]);
      });

      it("runs two at once one after the other, also when the first fails", async () => {
        await request(
          appWith(async (_req, res) => {
            await Promise.allSettled([
              inRequestSavepoint(async () => {
                await flush();
                throw new Error("boom");
              }),
              inRequestSavepoint(work),
            ]);
            res.json({ ok: true });
          }),
        ).get("/");
        expect(order).toEqual([
          SAVEPOINT,
          UNDO,
          RELEASE,
          SAVEPOINT,
          "WORK:request",
          RELEASE,
          "COMMIT",
        ]);
      });

      it.each([
        [200, ["COMMIT", "WORK:own", "OWN COMMIT", "AFTER"], "done"],
        [400, ["ROLLBACK"], "refused"],
      ])("after a %i answer: %j", async (status, expected, outcome) => {
        let late!: Promise<string>;
        await request(
          appWith((_req, res) => {
            res.status(status as number).json({});
            late = inRequestSavepoint(work, afterCommit).catch(() => "refused");
          }),
        ).get("/");
        expect(await late).toBe(outcome);
        expect(order).toEqual(expected);
      });

      it("lets later queries of the request go on while what follows the commit runs", async () => {
        const original = jest.fn(async (..._args: unknown[]) => undefined);
        const instance: any = {
          query: original,
          transaction: jest.fn(async (callback: any) => callback(own)),
        };
        enableRlsQueryScoping(instance);
        let late!: Promise<unknown>;
        const r = await request(
          appWith(async (_req, res) => {
            // As a ledger append does that waits for a lock the late query's caller holds.
            await inRequestSavepoint(work, async () => {
              await late;
            });
            res.json({ ok: true });
            late = instance.query("LATE");
          }),
        )
          .get("/")
          .timeout(2000);
        expect(r.status).toBe(200);
        expect(original).toHaveBeenCalledWith("LATE", { transaction: own });
      });

      it("does not wait for its own request when the work sends an unbound query", async () => {
        const running = gate();
        const original = jest.fn(async (..._args: unknown[]) => undefined);
        const instance: any = {
          query: original,
          transaction: jest.fn(async (callback: any) => callback(own)),
        };
        enableRlsQueryScoping(instance);
        const r = await request(
          appWith((_req, res) => {
            void inRequestSavepoint(async () => {
              await running.opened;
              await instance.query("UNBOUND");
            });
            res.json({ ok: true });
            setTimeout(running.open, 20);
          }),
        ).get("/");
        expect(r.status).toBe(200);
        expect(original).toHaveBeenCalledWith("UNBOUND", { transaction: own });
      });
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
