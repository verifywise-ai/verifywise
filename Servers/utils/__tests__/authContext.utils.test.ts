import { describe, it, expect, jest, beforeEach } from "@jest/globals";

const mockQuery = jest.fn(async (..._args: any[]): Promise<any[]> => []);
const mockRedis = {
  status: "ready" as string,
  get: jest.fn(async (_key: string): Promise<string | null> => null),
  setex: jest.fn(async (..._args: any[]): Promise<string> => "OK"),
  del: jest.fn(async (..._keys: string[]): Promise<number> => 1),
};

jest.mock("../../database/db", () => ({
  sequelize: { query: (...args: any[]) => mockQuery(...args) },
}));
jest.mock("../../database/redis", () => ({ __esModule: true, default: mockRedis }));
jest.mock("../logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

import {
  clearAuthContextCache,
  getAuthContextForUserQuery,
  getCachedAuthContext,
  invalidateAllAuthContextsForUser,
  invalidateAuthContext,
} from "../authContext.utils";
import { updateOrganizationMemberRoleQuery } from "../organizationMember.utils";
import { grantSuperAdmin, revokeSuperAdmin } from "../superAdmin.utils";

const row = { id: 1, role_id: 1, role_name: "Admin", is_super_admin: false };

beforeEach(() => {
  clearAuthContextCache();
  jest.clearAllMocks();
  mockRedis.status = "ready";
  mockRedis.get.mockResolvedValue(null);
  mockQuery.mockResolvedValue([row]);
});

describe("getAuthContextForUserQuery", () => {
  it("fetches user, org role, and super-admin flag in a single joined query", async () => {
    const result = await getAuthContextForUserQuery(1, 10);

    expect(result).toEqual(row);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [sql, options] = mockQuery.mock.calls[0] as [string, any];
    const flat = sql.replace(/\s+/g, " ");
    expect(flat).toContain("FROM users u");
    expect(flat).toContain("LEFT JOIN organization_members om");
    expect(flat).toContain("LEFT JOIN roles r ON r.id = om.role_id");
    expect(flat).toContain("LEFT JOIN super_admins sa ON sa.user_id = u.id");
    expect(options.replacements).toEqual({ userId: 1, organizationId: 10 });
  });

  it("returns null when the user does not exist", async () => {
    mockQuery.mockResolvedValue([]);
    await expect(getAuthContextForUserQuery(99, 10)).resolves.toBeNull();
  });
});

describe("getCachedAuthContext", () => {
  it("serves the second request from L1 memory without Redis or DB calls", async () => {
    const first = await getCachedAuthContext(1, 10);
    const second = await getCachedAuthContext(1, 10);

    expect(first).toEqual(row);
    expect(second).toEqual(row);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    // Only the first (cold) request checked Redis; the second was served by L1.
    expect(mockRedis.get).toHaveBeenCalledTimes(1);
    expect(mockRedis.setex).toHaveBeenCalledTimes(1);
  });

  it("serves a warm Redis L2 entry without hitting the DB", async () => {
    mockRedis.get.mockResolvedValue(JSON.stringify(row));

    const result = await getCachedAuthContext(1, 10);

    expect(result).toEqual(row);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockRedis.get).toHaveBeenCalledWith("auth:ctx:1:10");
  });

  it("coalesces concurrent cache misses into one DB query", async () => {
    const results = await Promise.all([
      getCachedAuthContext(1, 10),
      getCachedAuthContext(1, 10),
      getCachedAuthContext(1, 10),
    ]);

    expect(results).toEqual([row, row, row]);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("falls back to the DB when Redis is not ready", async () => {
    mockRedis.status = "end";

    const result = await getCachedAuthContext(1, 10);

    expect(result).toEqual(row);
    expect(mockRedis.get).not.toHaveBeenCalled();
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("does not hang auth when a Redis read stalls", async () => {
    jest.useFakeTimers();
    mockRedis.get.mockImplementation(() => new Promise<string | null>(() => {}));

    const pending = getCachedAuthContext(1, 10);
    await jest.advanceTimersByTimeAsync(200);

    await expect(pending).resolves.toEqual(row);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });
});

describe("auth context invalidation", () => {
  it("invalidates a single (user, org) entry so the next request re-reads the DB", async () => {
    await getCachedAuthContext(1, 10);
    invalidateAuthContext(1, 10);
    await getCachedAuthContext(1, 10);

    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(mockRedis.del).toHaveBeenCalledWith("auth:ctx:1:10");
  });

  it("invalidates all cached org contexts for a user", async () => {
    await getCachedAuthContext(1, 10);
    await getCachedAuthContext(1, 20);
    await getCachedAuthContext(1, null);
    invalidateAllAuthContextsForUser(1);
    await getCachedAuthContext(1, 10);
    await getCachedAuthContext(1, 20);

    expect(mockQuery).toHaveBeenCalledTimes(5);
  });

  it("invalidates the member's auth context after a role update commits", async () => {
    const afterCommit = jest.fn();
    await updateOrganizationMemberRoleQuery(10, 1, 2, { afterCommit } as any);
    await getCachedAuthContext(1, 10);
    (afterCommit.mock.calls[0] as [() => void])[0]();
    await getCachedAuthContext(1, 10);

    expect(mockQuery).toHaveBeenCalledTimes(3);
  });

  it("invalidates the user's auth contexts when super-admin is granted or revoked", async () => {
    await getCachedAuthContext(1, null);
    await grantSuperAdmin(1);
    await getCachedAuthContext(1, null);
    await revokeSuperAdmin(1);
    await getCachedAuthContext(1, null);

    expect(mockQuery).toHaveBeenCalledTimes(5);
  });
});
