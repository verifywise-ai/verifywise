import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

/** A Redis small enough to check the versioning against, not just the calls. */
const mockStore = new Map<string, string>();
const mockRedis = {
  status: "ready" as string,
  mget: jest.fn(async (...keys: string[]) => keys.map((key) => mockStore.get(key) ?? null)),
  setex: jest.fn(async (key: string, _ttl: number, value: string) => {
    mockStore.set(key, value);
    return "OK";
  }),
  multi: jest.fn(() => {
    const chain = {
      incr: (key: string) => {
        mockStore.set(key, String(Number(mockStore.get(key) ?? 0) + 1));
        return chain;
      },
      expire: () => chain,
      exec: async () => [],
    };
    return chain;
  }),
};
const mockQuery = jest.fn(async (..._args: any[]): Promise<any[]> => []);
const mockGetRoleNameById = jest.fn(async (_id: number): Promise<string | undefined> => "Admin");

jest.mock("../../database/db", () => ({
  sequelize: { query: (...args: any[]) => mockQuery(...args) },
}));
jest.mock("../../database/redis", () => ({ __esModule: true, default: mockRedis }));
jest.mock("../roleMap", () => ({ getRoleNameById: (id: number) => mockGetRoleNameById(id) }));
jest.mock("../logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

import {
  getCachedAuthContext,
  invalidateAuthContext,
  resetAuthContextCacheState,
} from "../authContext.utils";
import {
  addOrganizationMemberQuery,
  updateOrganizationMemberRoleQuery,
} from "../organizationMember.utils";
import { grantSuperAdmin, revokeSuperAdmin } from "../superAdmin.utils";
import { deleteOrganizationByIdQuery } from "../organization.utils";

const row = { id: 1, role_id: 1, is_super_admin: false };
const context = { ...row, role_name: "Admin" };
const authQueries = () =>
  mockQuery.mock.calls.filter(([sql]) => String(sql).includes("FROM users u")).length;

beforeEach(() => {
  mockStore.clear();
  jest.clearAllMocks();
  resetAuthContextCacheState();
  mockRedis.status = "ready";
  mockQuery.mockResolvedValue([row]);
  mockGetRoleNameById.mockResolvedValue("Admin");
});

describe("getCachedAuthContext", () => {
  it("reads user, membership and super-admin flag in one query, then from the cache", async () => {
    await expect(getCachedAuthContext(1, 10)).resolves.toEqual(context);
    await expect(getCachedAuthContext(1, 10)).resolves.toEqual(context);

    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [sql, options] = mockQuery.mock.calls[0] as [string, any];
    expect(sql).toContain("LEFT JOIN organization_members om");
    expect(sql).toContain("LEFT JOIN super_admins sa");
    expect(options.replacements).toEqual({ userId: 1, organizationId: 10 });
  });

  it("answers null for a user who does not exist", async () => {
    mockQuery.mockResolvedValue([]);
    await expect(getCachedAuthContext(99, 10)).resolves.toBeNull();
    await expect(getCachedAuthContext(99, 10)).resolves.toBeNull();
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("keeps each organization's role apart", async () => {
    mockQuery.mockImplementation(async (_sql, options: any) => [
      { ...row, role_id: options.replacements.organizationId === 10 ? 1 : 4 },
    ]);
    await getCachedAuthContext(1, 10);
    await getCachedAuthContext(1, 20);

    expect((await getCachedAuthContext(1, 10))?.role_id).toBe(1);
    expect((await getCachedAuthContext(1, 20))?.role_id).toBe(4);
  });

  it("uses a renamed role's new name while the membership is still cached", async () => {
    await getCachedAuthContext(1, 10);
    mockGetRoleNameById.mockResolvedValue("Renamed");

    expect((await getCachedAuthContext(1, 10))?.role_name).toBe("Renamed");
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["is not connected", () => void (mockRedis.status = "reconnecting")],
    ["fails", () => void mockRedis.mget.mockRejectedValueOnce(new Error("down"))],
  ])("asks the database when Redis %s", async (_name, breakRedis) => {
    breakRedis();
    await expect(getCachedAuthContext(1, 10)).resolves.toEqual(context);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  describe("with a Redis that never answers", () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it("asks the database after a short wait", async () => {
      jest.useFakeTimers();
      mockRedis.mget.mockImplementationOnce(() => new Promise(() => {}));
      const pending = getCachedAuthContext(1, 10);
      await jest.advanceTimersByTimeAsync(200);

      await expect(pending).resolves.toEqual(context);
    });
  });
});

describe("invalidation", () => {
  it("drops the user's entries in every organization, and nobody else's", async () => {
    await getCachedAuthContext(1, 10);
    await getCachedAuthContext(1, 20);
    await getCachedAuthContext(1, null);
    await getCachedAuthContext(2, 10);
    expect(mockQuery).toHaveBeenCalledTimes(4);

    await invalidateAuthContext(1);
    await getCachedAuthContext(1, 10);
    await getCachedAuthContext(1, 20);
    await getCachedAuthContext(1, null);
    await getCachedAuthContext(2, 10);

    expect(mockQuery).toHaveBeenCalledTimes(7);
  });

  it("ignores an entry written by a request that read the database before the change", async () => {
    let answer: (rows: any[]) => void = () => {};
    mockQuery.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const slow = getCachedAuthContext(1, 10);
    await new Promise((resolve) => setImmediate(resolve));

    await invalidateAuthContext(1);
    answer([row]);
    await slow;
    mockQuery.mockResolvedValue([{ ...row, role_id: null }]);

    expect((await getCachedAuthContext(1, 10))?.role_id).toBeNull();
  });

  it("waits for the commit when there is a transaction", async () => {
    const afterCommit = jest.fn<(fn: () => Promise<void>) => void>();
    await getCachedAuthContext(1, 10);
    await updateOrganizationMemberRoleQuery(10, 1, 2, { afterCommit } as any);
    await getCachedAuthContext(1, 10);
    expect(authQueries()).toBe(1);

    await afterCommit.mock.calls[0][0]();
    await getCachedAuthContext(1, 10);
    expect(authQueries()).toBe(2);
  });

  it.each([
    ["a new membership", () => addOrganizationMemberQuery(10, 1, 2, undefined as any)],
    ["granting super admin", () => grantSuperAdmin(1)],
    ["revoking super admin", () => revokeSuperAdmin(1)],
  ])("happens on %s", async (_name, change) => {
    await getCachedAuthContext(1, 10);
    await change();
    await getCachedAuthContext(1, 10);
    expect(authQueries()).toBe(2);
  });

  it("happens for every member when their organization is deleted", async () => {
    await getCachedAuthContext(1, 10);
    mockQuery.mockImplementation(async (sql: string) =>
      sql.includes("SELECT user_id FROM organization_members") ? [{ user_id: 1 }] : [row],
    );

    await deleteOrganizationByIdQuery(10, undefined as any);
    await getCachedAuthContext(1, 10);

    expect(authQueries()).toBe(2);
  });
});

describe("when Redis misbehaves", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("skips Redis for a while after a failure instead of waiting on every request", async () => {
    mockRedis.mget.mockRejectedValueOnce(new Error("down"));
    await getCachedAuthContext(1, 10);
    mockRedis.mget.mockClear();

    await getCachedAuthContext(1, 10);
    await getCachedAuthContext(1, 10);

    expect(mockRedis.mget).not.toHaveBeenCalled();
    expect(authQueries()).toBe(3);
  });

  it("retries an invalidation that did not reach Redis, and trusts no entry meanwhile", async () => {
    jest.useFakeTimers();
    await getCachedAuthContext(1, 10);
    expect(authQueries()).toBe(1);

    // Redis drops out while a member is removed.
    mockRedis.status = "reconnecting";
    await invalidateAuthContext(1);
    mockRedis.status = "ready";

    // Back before the retry: the old entry still matches the version in Redis.
    mockQuery.mockResolvedValue([{ ...row, role_id: null }]);
    expect((await getCachedAuthContext(1, 10))?.role_id).toBeNull();

    await jest.advanceTimersByTimeAsync(1100);
    expect(mockStore.get("auth:ctx:version:1")).toBe("1");
    // The retry landed: other replicas ignore their old entries too.
    expect((await getCachedAuthContext(1, 10))?.role_id).toBeNull();
  });
});
