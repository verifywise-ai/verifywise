import { describe, it, expect, jest, beforeEach } from "@jest/globals";

/**
 * Giving a custom role a permission no built-in role holds, or taking it away,
 * leaves an audit ledger entry in the transaction that changes the role. These
 * tests run the real controllers and queries against a small in-memory stand-in
 * for the roles and role_permissions tables, so what they check is what was
 * committed.
 */

type Row = { permission_key: string; allowed: boolean };
type Tables = { roles: any[]; rows: Row[]; entries: any[] };

const KEY = "gatewayRawPrompts.read";
const ROLE = { id: 9, name: "Incident lead", description: "d", organization_id: 1 };

let committed: Tables;
let working: Tables;
let steps: string[];
/** What is in the way of the ledger write, if anything. */
let mockLedger: "on" | "off" | "failing";
/** Runs once the role row is locked, as a save that got there first would. */
let whileWaitingForLock: (() => void) | null;
/** Runs while the ledger entry is written: after the role's rows, before the commit. */
let beforeCommit: (() => Promise<void>) | null;
/** Holds back the next permission lookup, once it has read its rows. */
let lookupHeldBy: Promise<void> | null;
let afterCommitHooks: Array<() => unknown>;

const copy = (tables: Tables): Tables => JSON.parse(JSON.stringify(tables));

const mockTransaction = {
  commit: jest.fn(async () => {
    steps.push("commit");
    committed = copy(working);
    for (const hook of afterCommitHooks) await hook();
  }),
  afterCommit: (hook: () => unknown) => {
    afterCommitHooks.push(hook);
  },
  rollback: jest.fn(async () => {
    steps.push("rollback");
    working = copy(committed);
  }),
};

const mockQuery = jest.fn(async (sql: string, options: any = {}): Promise<any> => {
  const { roleId, id, organizationId, permissionKey, allowed } = options.replacements ?? {};
  const inTransaction = options.transaction === mockTransaction;
  const tables = inTransaction ? working : committed;
  if (/FROM organization_members/.test(sql)) return [{ count: 0 }];
  if (/SELECT.* FROM roles/s.test(sql)) {
    if (/FOR (NO KEY )?UPDATE/.test(sql)) {
      steps.push("lock");
      whileWaitingForLock?.();
      whileWaitingForLock = null;
      return tables.roles.filter((r) => r.id === roleId && r.organization_id === organizationId);
    }
    // Without an id: the role map, which also needs the caller's own role.
    if (id === undefined) return [{ id: 1, name: "Admin", organization_id: null }, ...tables.roles];
    return tables.roles.filter((r) => r.id === id);
  }
  if (/SELECT.* FROM role_permissions/s.test(sql)) {
    const found = tables.rows.map((row) => ({ ...row }));
    if (!inTransaction && lookupHeldBy) {
      const held = lookupHeldBy;
      lookupHeldBy = null;
      await held;
    }
    return found;
  }
  if (!inTransaction) throw new Error(`write outside the transaction: ${sql}`);
  if (/DELETE FROM role_permissions/.test(sql)) {
    working.rows = [];
    return [];
  }
  if (/INSERT INTO role_permissions/.test(sql)) {
    if (working.rows.some((r) => r.permission_key === permissionKey)) {
      throw new Error("duplicate key value violates unique constraint");
    }
    // Postgres reads "yes", "t" and "on" as true.
    working.rows.push({
      permission_key: permissionKey,
      allowed: [true, "true", "t", "yes", "on"].includes(allowed),
    });
    return [];
  }
  if (/DELETE FROM roles/.test(sql)) {
    working.roles = working.roles.filter((r) => r.id !== id);
    return [{ id }];
  }
  throw new Error(`unexpected query: ${sql}`);
});

jest.mock("../../database/db", () => ({
  sequelize: {
    query: (sql: string, options: any) => mockQuery(sql, options),
    transaction: async () => mockTransaction,
  },
}));

const mockAppend = jest.fn(async (entry: any, transaction?: unknown): Promise<boolean> => {
  steps.push("ledger");
  expect(transaction).toBe(mockTransaction);
  // An append that was not awaited would still be pending at the commit.
  await new Promise((resolve) => setImmediate(resolve));
  await beforeCommit?.();
  if (mockLedger === "failing") throw new Error("ledger down");
  if (mockLedger === "off") return false;
  working.entries.push(entry);
  return true;
});
jest.mock("../../utils/auditLedger.utils", () => ({
  appendToAuditLedger: (entry: any, transaction: unknown) => mockAppend(entry, transaction),
}));

const mockLogFailure = jest.fn<(...args: any[]) => Promise<void>>(async () => undefined);
jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn(async () => undefined),
  logFailure: (...args: any[]) => mockLogFailure(...args),
}));
jest.mock("../../utils/i18n.utils", () => ({
  translateError: (_req: unknown, error: Error) => error.message,
}));

import { replaceRolePermissions } from "../rolePermissions.ctrl";
import { deleteRoleById } from "../role.ctrl";
import {
  invalidateRolePermissionsCache,
  loadCustomRolePermissions,
  setRolePermissionQuery,
} from "../../utils/rolePermissions.utils";

async function call(handler: any, body: unknown = {}): Promise<number> {
  const req = {
    userId: 5,
    organizationId: 1,
    role: "Admin",
    params: { id: "9" },
    body,
    t: (k: string) => k,
  };
  const res: any = { json: jest.fn() };
  res.status = jest.fn(() => res);
  await handler(req, res);
  return res.status.mock.calls[0][0];
}
const save = (...permissions: Array<{ permission_key: string; allowed: any }>) =>
  call(replaceRolePermissions, { permissions });
const holdsKey = () => committed.rows.some((r) => r.permission_key === KEY && r.allowed);

const entry = (verb: "Granted" | "Removed", eventType = "Update") => ({
  organizationId: 1,
  entryType: "event_log",
  userId: 5,
  eventType,
  entityType: "role",
  entityId: 9,
  description: `${verb} "Read original AI Gateway prompts" ${verb === "Granted" ? "to" : "from"} role Incident lead`,
});

function start(...rows: Row[]) {
  committed = { roles: [ROLE], rows, entries: [] };
  working = copy(committed);
}

beforeEach(() => {
  jest.clearAllMocks();
  invalidateRolePermissionsCache();
  steps = [];
  mockLedger = "on";
  whileWaitingForLock = null;
  beforeCommit = null;
  lookupHeldBy = null;
  afterCommitHooks = [];
  start();
});

describe("granting the permission", () => {
  it("writes the entry in the transaction, before the commit", async () => {
    expect(await save({ permission_key: KEY, allowed: true })).toBe(202);
    expect(holdsKey()).toBe(true);
    expect(committed.entries).toEqual([entry("Granted")]);
    expect(steps).toEqual(["lock", "ledger", "commit"]);
  });

  it("is rolled back with an error when the entry cannot be written", async () => {
    mockLedger = "failing";
    expect(await save({ permission_key: KEY, allowed: true })).toBe(500);
    expect(holdsKey()).toBe(false);
    expect(mockTransaction.commit).not.toHaveBeenCalled();
  });

  it("goes through without an entry while the ledger is off", async () => {
    mockLedger = "off";
    expect(await save({ permission_key: KEY, allowed: true })).toBe(202);
    expect(holdsKey()).toBe(true);
    expect(committed.entries).toEqual([]);
  });

  it("is refused when the request spells the value another way", async () => {
    expect(await save({ permission_key: KEY, allowed: "yes" })).toBe(400);
    expect(holdsKey()).toBe(false);
    expect(committed.entries).toEqual([]);
  });

  it("names the role as it is when the save gets its turn", async () => {
    whileWaitingForLock = () => {
      working.roles = [{ ...ROLE, name: "Response lead" }];
    };
    expect(await save({ permission_key: KEY, allowed: true })).toBe(202);
    expect(committed.entries[0].description).toBe(
      'Granted "Read original AI Gateway prompts" to role Response lead',
    );
  });
});

describe("removing the permission", () => {
  beforeEach(() => start({ permission_key: KEY, allowed: true }));

  it.each([
    ["set to deny", [{ permission_key: KEY, allowed: false }]],
    ["left out of the save", [{ permission_key: "risks.edit", allowed: true }]],
  ])("writes the entry when it is %s", async (_label, permissions) => {
    expect(await save(...permissions)).toBe(202);
    expect(holdsKey()).toBe(false);
    expect(committed.entries).toEqual([entry("Removed")]);
    expect(steps).toEqual(["lock", "ledger", "commit"]);
  });

  it("goes through, and is logged, when the entry cannot be written", async () => {
    mockLedger = "failing";
    expect(await save({ permission_key: KEY, allowed: false })).toBe(202);
    expect(holdsKey()).toBe(false);
    expect(mockLogFailure).toHaveBeenCalledTimes(1);
    expect((mockLogFailure.mock.calls[0][0] as any).description).toContain(
      "the audit ledger entry could not be written",
    );
  });
});

describe("saves that do not change the permission", () => {
  it("write no entry for other permissions", async () => {
    expect(await save({ permission_key: "risks.edit", allowed: true })).toBe(202);
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("write no entry when the role keeps it", async () => {
    start({ permission_key: KEY, allowed: true });
    expect(await save({ permission_key: KEY, allowed: true })).toBe(202);
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("write no entry when a stored denial is dropped", async () => {
    start({ permission_key: KEY, allowed: false });
    expect(await save()).toBe(202);
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("compare with the rows found after waiting for another save", async () => {
    whileWaitingForLock = () => {
      working.rows = [{ permission_key: KEY, allowed: true }];
    };
    expect(await save({ permission_key: KEY, allowed: true })).toBe(202);
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("answer 404 when the role was deleted meanwhile", async () => {
    whileWaitingForLock = () => {
      working.roles = [];
    };
    expect(await save({ permission_key: KEY, allowed: true })).toBe(404);
    expect(steps).toEqual(["lock", "rollback"]);
  });
});

describe("deleting a role", () => {
  it("writes the removal entry for a role that holds the permission", async () => {
    start({ permission_key: KEY, allowed: true });
    expect(await call(deleteRoleById)).toBe(202);
    expect(committed.roles).toEqual([]);
    expect(committed.entries).toEqual([entry("Removed", "Delete")]);
    expect(steps).toEqual(["lock", "ledger", "commit"]);
  });

  it("goes through when the entry cannot be written", async () => {
    start({ permission_key: KEY, allowed: true });
    mockLedger = "failing";
    expect(await call(deleteRoleById)).toBe(202);
    expect(committed.roles).toEqual([]);
    expect(mockLogFailure).toHaveBeenCalledTimes(1);
  });

  it("writes no entry for a role without it", async () => {
    start({ permission_key: "risks.edit", allowed: true });
    expect(await call(deleteRoleById)).toBe(202);
    expect(mockAppend).not.toHaveBeenCalled();
  });
});

describe("permission lookups while a role changes", () => {
  /** What a request made now is told about the role. */
  const lookup = async () =>
    (await loadCustomRolePermissions(1, { id: 9, name: ROLE.name, organizationId: 1 })).has(KEY);
  const remove = () => save({ permission_key: KEY, allowed: false });
  const deleteRole = () => call(deleteRoleById);

  it.each([
    ["a removal", remove],
    ["a deletion", deleteRole],
  ])("one between the write and the commit of %s does not outlive it", async (_label, change) => {
    start({ permission_key: KEY, allowed: true });
    let meanwhile: boolean | undefined;
    beforeCommit = async () => {
      meanwhile = await lookup();
    };
    expect(await change()).toBe(202);
    expect(meanwhile).toBe(true);
    expect(await lookup()).toBe(false);
  });

  it.each([
    ["a removal", remove],
    ["a deletion", deleteRole],
  ])(
    "one that starts before the commit of %s and ends after it is not kept",
    async (_l, change) => {
      start({ permission_key: KEY, allowed: true });
      let release = () => {};
      lookupHeldBy = new Promise((resolve) => (release = resolve));
      const slow = lookup();
      expect(await change()).toBe(202);
      release();
      expect(await slow).toBe(true);
      expect(await lookup()).toBe(false);
    },
  );

  it("see a grant once it is committed", async () => {
    beforeCommit = async () => {
      expect(await lookup()).toBe(false);
    };
    expect(await save({ permission_key: KEY, allowed: true })).toBe(202);
    expect(await lookup()).toBe(true);
  });

  it("are right after a grant is rolled back", async () => {
    mockLedger = "failing";
    beforeCommit = async () => {
      expect(await lookup()).toBe(false);
    };
    expect(await save({ permission_key: KEY, allowed: true })).toBe(500);
    expect(await lookup()).toBe(false);
  });

  it("are right after a removal is rolled back", async () => {
    start({ permission_key: KEY, allowed: true });
    const twice = { permission_key: "risks.edit", allowed: true };
    expect(await save(twice, twice)).toBe(500);
    expect(await lookup()).toBe(true);
  });
});

describe("setRolePermissionQuery", () => {
  it("refuses the permission, because it records nothing", async () => {
    await expect(setRolePermissionQuery(1, 9, KEY, true)).rejects.toThrow("audit ledger");
    await expect(setRolePermissionQuery(1, 9, KEY, false)).rejects.toThrow("audit ledger");
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
