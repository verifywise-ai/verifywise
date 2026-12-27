/**
 * Switching the restricted store of original prompts through
 * PUT /api/ai-gateway/guardrails/settings. The controller runs with the real
 * switch service; the gateway, the ledger and the database are faked.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../utils/aiGatewayInternal.utils", () => {
  class AiGatewayError extends Error {
    constructor(
      public readonly status: number,
      public readonly body: unknown,
      message: string,
    ) {
      super(message);
    }
  }
  return { AiGatewayError, aiGatewayRequest: jest.fn<any>() };
});
jest.mock("../../utils/auditLedger.utils", () => ({ appendToAuditLedger: jest.fn<any>() }));
jest.mock("../../utils/logger/logHelper", () => ({
  logFailure: jest.fn<any>().mockResolvedValue(undefined),
  logProcessing: jest.fn<any>(),
  logSuccess: jest.fn<any>().mockResolvedValue(undefined),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));
jest.mock("../../utils/roleMap", () => ({ getRoleByName: jest.fn<any>() }));

/** What the fake database holds. */
const db = {
  saved: false,
  readFails: false,
  lockFree: true,
  /** No connection for the lock. */
  beginFails: false,
  /** Opened for the lock. */
  connections: 0,
  /** Value found by the second read, once the lock is held. */
  savedUnderLock: undefined as boolean | undefined,
  holders: [] as { id: number; name: string }[],
  holdersFail: false,
};
/** Everything that happened, in order. */
let events: string[] = [];

jest.mock("../../database/db", () => {
  let transactions = 0;
  const begin = () => {
    const id = ++transactions;
    return {
      id,
      commit: async () => void events.push("commit"),
      rollback: async () => void events.push("rollback"),
    };
  };
  return {
    sequelize: {
      transaction: async (work?: (t: unknown) => Promise<unknown>) => {
        if (!work) {
          db.connections++;
          if (db.beginFails) throw new Error("no connection");
          return begin();
        }
        const t = begin();
        try {
          const result = await work(t);
          await t.commit();
          return result;
        } catch (error) {
          await t.rollback();
          throw error;
        }
      },
      query: async (sql: string) => {
        if (sql.includes("pg_try_advisory_xact_lock")) {
          events.push("lock");
          if (db.savedUnderLock !== undefined) db.saved = db.savedUnderLock;
          return [{ locked: db.lockFree }];
        }
        if (sql.includes("pg_attribute")) {
          if (db.readFails) throw new Error("connection lost");
          return [{ present: true }];
        }
        if (sql.includes("FROM ai_gateway_guardrail_settings")) return [{ on: db.saved }];
        if (sql.includes("FOR SHARE")) return [];
        if (sql.includes("role_permissions")) {
          if (db.holdersFail) throw new Error("roles unreadable");
          return db.holders;
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
    },
  };
});

import { updateGuardrailSettings } from "../aiGatewaySettings.ctrl";
import { AiGatewayError, aiGatewayRequest } from "../../utils/aiGatewayInternal.utils";
import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import { logFailure } from "../../utils/logger/logHelper";
import { getRoleByName } from "../../utils/roleMap";

const m = (fn: unknown) => fn as jest.MockedFunction<any>;
const LABEL = '"Keep original prompts in a restricted store"';

function createReq(body: unknown, role = "Admin"): any {
  return { userId: 5, organizationId: 2, role, body, requestId: "req-1" };
}
function createRes(): any {
  const res: any = {};
  res.status = jest.fn<any>().mockReturnValue(res);
  res.json = jest.fn<any>().mockReturnValue(res);
  res.send = jest.fn<any>().mockReturnValue(res);
  return res;
}
async function put(body: unknown, role?: string) {
  const res = createRes();
  await updateGuardrailSettings(createReq(body, role), res);
  return { status: res.status.mock.calls[0]?.[0], body: res.json.mock.calls[0]?.[0] };
}

const sentBodies = () =>
  m(aiGatewayRequest)
    .mock.calls.filter((call: any[]) => call[0] === "PUT")
    .map((call: any[]) => call[2].body);
const entries = () => m(appendToAuditLedger).mock.calls.map((call: any[]) => call[0].description);

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(db, {
    saved: false,
    readFails: false,
    lockFree: true,
    beginFails: false,
    connections: 0,
    savedUnderLock: undefined,
    holders: [],
    holdersFail: false,
  });
  events = [];
  m(getRoleByName).mockResolvedValue(undefined);
  m(appendToAuditLedger)
    .mockReset()
    .mockImplementation(async (entry: any) => {
      events.push(`entry: ${entry.description}`);
      return true;
    });
  // Saves what it is sent, as the gateway does.
  m(aiGatewayRequest)
    .mockReset()
    .mockImplementation(async (_method: string, _path: string, options: any) => {
      events.push("save");
      if ("store_raw_prompts" in options.body) db.saved = options.body.store_raw_prompts;
      return {
        settings: { ...options.body, store_raw_prompts: db.saved },
        previous_retention: {},
      };
    });
});

describe("a changed switch", () => {
  it.each([
    [true, `Switched on ${LABEL}`],
    [false, `Switched off ${LABEL}`],
  ])("to %s is committed to the ledger before it is saved", async (on, description) => {
    db.saved = !on;

    const answer = await put({ store_raw_prompts: on, log_request_body: true });

    expect(answer.status).toBe(200);
    expect(answer.body.settings.store_raw_prompts).toBe(on);
    expect(sentBodies()).toEqual([{ store_raw_prompts: on, log_request_body: true }]);
    // The last commit gives the lock back, after the save.
    expect(events).toEqual(["lock", `entry: ${description}`, "commit", "save", "commit"]);
    const [entry, transaction] = m(appendToAuditLedger).mock.calls[0];
    expect(entry).toMatchObject({ organizationId: 2, userId: 5, eventType: "Update" });
    expect(transaction).toBeDefined();
  });

  it("is still recorded together with a retention change", async () => {
    await put({ store_raw_prompts: true, raw_prompt_retention_days: 30 });
    expect(entries()).toEqual([
      `Switched on ${LABEL}`,
      "AI Gateway retention changed: original prompt retention from indefinitely to 30 days",
    ]);
  });

  it.each(["Compliance lead", "Editor", "SuperAdmin"])(
    "is refused for %s, also with permission to change retention",
    async (role) => {
      m(getRoleByName).mockResolvedValue({ id: 9, name: "Admin", organizationId: null });

      const answer = await put({ store_raw_prompts: true, raw_prompt_retention_days: 30 }, role);

      expect(answer.status).toBe(403);
      expect(answer.body.detail).toEqual({
        message: "Only an Admin can switch the restricted prompt store on or off",
        code: "raw_prompt_store_admin_only",
      });
      expect(events).toEqual([]);
    },
  );

  it.each(["true", 1, null, [true], {}])("is refused as %j", async (value) => {
    const answer = await put({ store_raw_prompts: value, log_request_body: true });
    expect(answer.status).toBe(400);
    expect(events).toEqual([]);
  });
});

describe("an unchanged switch", () => {
  it.each([true, false])("at %s adds no entry and is not sent on", async (value) => {
    db.saved = value;

    const answer = await put({ store_raw_prompts: value, log_request_body: true });

    // Left out: another Admin may switch it between the read and this save.
    expect(answer.status).toBe(200);
    expect(sentBodies()).toEqual([{ log_request_body: true }]);
    expect(events).toEqual(["save"]);
  });

  it("does not stop a role that may change retention", async () => {
    m(getRoleByName).mockResolvedValue({ id: 1, name: "Admin", organizationId: null });
    await put({ store_raw_prompts: false, raw_prompt_retention_days: 30 }, "Compliance lead");
    expect(m(aiGatewayRequest).mock.calls[0][2]).toMatchObject({
      role: "Admin",
      body: { raw_prompt_retention_days: 30 },
    });
  });

  it("is noticed when another Admin made the same change first", async () => {
    db.savedUnderLock = true;
    const answer = await put({ store_raw_prompts: true, log_request_body: true });
    expect(answer.status).toBe(200);
    expect(sentBodies()).toEqual([{ log_request_body: true }]);
    expect(entries()).toEqual([]);
  });
});

describe("nothing is saved", () => {
  it("when the ledger is off", async () => {
    m(appendToAuditLedger).mockResolvedValue(false);
    const answer = await put({ store_raw_prompts: true, log_request_body: true });
    expect(answer.status).toBe(409);
    expect(answer.body.detail.code).toBe("audit_ledger_off");
    expect(sentBodies()).toEqual([]);
  });

  it("when the entry cannot be written", async () => {
    m(appendToAuditLedger).mockRejectedValue(new Error("disk full"));
    const answer = await put({ store_raw_prompts: true });
    expect(answer.status).toBe(503);
    expect(answer.body.detail.code).toBe("audit_ledger_unavailable");
    expect(JSON.stringify(answer.body)).not.toContain("disk full");
    expect(sentBodies()).toEqual([]);
    expect(m(logFailure)).toHaveBeenCalledTimes(1);
  });

  it("when the saved value cannot be read", async () => {
    db.readFails = true;
    const answer = await put({ store_raw_prompts: true });
    expect(answer.status).toBe(503);
    expect(answer.body.detail.code).toBe("raw_prompt_store_unknown");
    expect(events).toEqual([]);
  });

  it("while another Admin's switch is running", async () => {
    db.lockFree = false;
    const answer = await put({ store_raw_prompts: true });
    expect(answer.status).toBe(409);
    expect(answer.body.detail.code).toBe("raw_prompt_store_busy");
    expect(entries()).toEqual([]);
    expect(sentBodies()).toEqual([]);
  });
});

describe("switches at the same time", () => {
  const busy = { status: 409, body: { detail: { code: "raw_prompt_store_busy" } } };
  /** Two switches the gateway has not answered yet. */
  async function twoRunning() {
    const answers: ((saved: boolean) => void)[] = [];
    m(aiGatewayRequest).mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          answers.push((saved) =>
            saved
              ? resolve({ settings: { store_raw_prompts: true }, previous_retention: {} })
              : reject(new Error("timeout")),
          );
        }),
    );
    const running = [put({ store_raw_prompts: true }), put({ store_raw_prompts: true })];
    while (answers.length < 2) await new Promise((resolve) => setImmediate(resolve));
    return { answers, running };
  }

  it("are two at most, and a third takes no connection", async () => {
    const { answers, running } = await twoRunning();
    expect(await put({ store_raw_prompts: true })).toMatchObject(busy);
    expect(db.connections).toBe(2);

    // Saves that change nothing about the switch are not counted.
    m(aiGatewayRequest).mockResolvedValue({ settings: {}, previous_retention: {} });
    expect((await put({ store_raw_prompts: false, log_request_body: true })).status).toBe(200);

    answers.forEach((answer) => answer(true));
    expect((await Promise.all(running)).map((answer) => answer.status)).toEqual([200, 200]);
  });

  it("make room again however they end", async () => {
    const both = () =>
      Promise.all([put({ store_raw_prompts: true }), put({ store_raw_prompts: true })]);

    const { answers, running } = await twoRunning();
    answers.forEach((answer) => answer(false));
    expect((await Promise.all(running)).map((answer) => answer.status)).toEqual([502, 502]);

    db.beginFails = true;
    for (const answer of await both()) expect(answer).not.toMatchObject(busy);
    db.beginFails = false;

    db.lockFree = false;
    await both();
    db.lockFree = true;

    m(appendToAuditLedger).mockResolvedValue(false);
    for (const answer of await both()) expect(answer).not.toMatchObject(busy);

    m(appendToAuditLedger).mockResolvedValue(true);
    const next = await twoRunning();
    expect(await put({ store_raw_prompts: true })).toMatchObject(busy);
    next.answers.forEach((answer) => answer(true));
    expect((await Promise.all(next.running)).map((answer) => answer.status)).toEqual([200, 200]);
  });
});

describe("a save that fails", () => {
  const refusal = { detail: { message: "No key", code: "raw_prompt_key_missing" } };
  const failSave = (error: Error, savedAnyway = false) =>
    m(aiGatewayRequest).mockImplementation(async (_m: string, _p: string, options: any) => {
      events.push("save");
      if (savedAnyway) db.saved = options.body.store_raw_prompts;
      throw error;
    });

  it.each([
    [true, "Switching on"],
    [false, "Switching off"],
  ])("leaves a second entry when switching to %s", async (on, words) => {
    db.saved = !on;
    failSave(new AiGatewayError(409, refusal, "refused"));

    const answer = await put({ store_raw_prompts: on });

    expect(answer).toEqual({ status: 409, body: refusal });
    expect(entries()[1]).toBe(`${words} ${LABEL} failed`);
    expect(entries()).toHaveLength(2);
  });

  const timeout = () => new Error("The operation was aborted due to timeout");
  const proxyPage = (status: number) => new AiGatewayError(status, "<html>Bad gateway</html>", "");

  it.each([
    [true, "Switching on"],
    [false, "Switching off"],
  ])("without an answer leaves open whether it switched to %s", async (on, words) => {
    db.saved = !on;
    failSave(timeout());
    const answer = await put({ store_raw_prompts: on });
    expect(answer.status).toBe(502);
    expect(entries()[1]).toBe(`${words} ${LABEL} could not be confirmed`);
    expect(entries()).toHaveLength(2);
  });

  it("without an answer can be committed later, and the next switch is recorded as usual", async () => {
    failSave(timeout());
    await put({ store_raw_prompts: true });
    db.saved = true; // the gateway's commit, after the value was read again
    m(aiGatewayRequest).mockImplementation(async (_m: string, _p: string, options: any) => {
      db.saved = options.body.store_raw_prompts;
      return { settings: { store_raw_prompts: db.saved }, previous_retention: {} };
    });
    expect((await put({ store_raw_prompts: false })).status).toBe(200);
    expect(entries()).toEqual([
      `Switched on ${LABEL}`,
      `Switching on ${LABEL} could not be confirmed`,
      `Switched off ${LABEL}`,
    ]);
  });

  it.each([
    ["the gateway's own refusal", new AiGatewayError(503, refusal, ""), false, "failed"],
    ["the gateway's own refusal", new AiGatewayError(503, refusal, ""), true, "failed"],
    [
      "an error of the gateway",
      new AiGatewayError(500, "Internal Server Error", ""),
      false,
      "failed",
    ],
    [
      "an error of the gateway",
      new AiGatewayError(500, "Internal Server Error", ""),
      true,
      "could not be confirmed",
    ],
    ["a server in between", proxyPage(502), false, "could not be confirmed"],
    ["a server in between", proxyPage(504), false, "could not be confirmed"],
    ["nobody", timeout(), true, "could not be confirmed"],
  ])(
    "answered by %s (%s), value unreadable: %s, is recorded as %s",
    async (_by, error, unreadable, words) => {
      m(aiGatewayRequest).mockImplementation(async () => {
        db.readFails = unreadable;
        throw error;
      });
      await put({ store_raw_prompts: true });
      expect(entries()).toEqual([`Switched on ${LABEL}`, `Switching on ${LABEL} ${words}`]);
    },
  );

  it("leaves no second entry when the gateway saved it all the same", async () => {
    failSave(new Error("The operation was aborted due to timeout"), true);
    const answer = await put({ store_raw_prompts: true });
    expect(answer.status).toBe(502);
    expect(entries()).toEqual([`Switched on ${LABEL}`]);
  });

  it.each([
    ["throws", async () => Promise.reject(new Error("disk full"))],
    ["finds the ledger off", async () => false],
  ])("answers with the save's error when the second entry %s", async (_name, second) => {
    failSave(new AiGatewayError(409, refusal, "refused"));
    m(appendToAuditLedger).mockResolvedValueOnce(true).mockImplementationOnce(second);

    const answer = await put({ store_raw_prompts: true });

    expect(answer).toEqual({ status: 409, body: refusal });
    expect(m(logFailure)).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining(`Switching on ${LABEL} failed`),
      }),
    );
  });

  it("is also one an older gateway answers, which does not know the setting", async () => {
    m(aiGatewayRequest).mockResolvedValue({
      settings: { log_retention_days: 30 },
      previous_retention: { log_retention_days: 90 },
    });

    const answer = await put({ store_raw_prompts: true, log_retention_days: 30 });

    expect(answer).toEqual({
      status: 502,
      body: {
        detail: {
          message: "The AI Gateway did not save the change. Update the AI Gateway and try again",
          code: "raw_prompt_store_not_saved",
        },
      },
    });
    // The other field was saved, and has its own entry.
    expect(entries()).toEqual([
      `Switched on ${LABEL}`,
      `Switching on ${LABEL} failed`,
      "AI Gateway retention changed: guardrail log retention from 90 days to 30 days",
    ]);
  });

  it("is no reason to refuse other fields sent with the unchanged value", async () => {
    m(aiGatewayRequest).mockResolvedValue({ settings: {}, previous_retention: {} });
    expect((await put({ store_raw_prompts: false, log_request_body: true })).status).toBe(200);
    expect(entries()).toEqual([]);
  });
});

describe("roles that can already read originals", () => {
  beforeEach(() => {
    db.holders = [
      { id: 11, name: "Investigators" },
      { id: 14, name: "Legal" },
    ];
  });

  it("are recorded one by one with the switch's entry", async () => {
    await put({ store_raw_prompts: true });

    expect(entries()).toEqual([
      `Switched on ${LABEL}`,
      'Role Investigators can "Read original AI Gateway prompts"',
      'Role Legal can "Read original AI Gateway prompts"',
    ]);
    const calls = m(appendToAuditLedger).mock.calls;
    expect(calls[1][0]).toMatchObject({ entityType: "role", entityId: 11, organizationId: 2 });
    expect(calls[2][0]).toMatchObject({ entityType: "role", entityId: 14, organizationId: 2 });
    expect(new Set(calls.map((call: any[]) => call[1])).size).toBe(1);
    expect(events.slice(-3)).toEqual(["commit", "save", "commit"]);
  });

  it("are not recorded when the store is switched off", async () => {
    db.saved = true;
    await put({ store_raw_prompts: false });
    expect(entries()).toEqual([`Switched off ${LABEL}`]);
  });

  it.each([
    ["throws", async () => Promise.reject(new Error("disk full")), 503],
    ["finds the ledger off", async () => false, 409],
  ])("keep the store off when one entry %s", async (_name, last, status) => {
    m(appendToAuditLedger)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
      .mockImplementationOnce(last);
    const answer = await put({ store_raw_prompts: true });
    expect(answer.status).toBe(status);
    expect(sentBodies()).toEqual([]);
    expect(events).toEqual(["lock", "rollback", "commit"]);
  });

  it("keep the store off when they cannot be read", async () => {
    db.holdersFail = true;
    const answer = await put({ store_raw_prompts: true });
    expect(answer.status).toBe(503);
    expect(sentBodies()).toEqual([]);
  });
});
