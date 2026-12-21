/**
 * @file authContext.utils.ts
 * @description Single-query + cached auth context for `auth.middleware.ts`.
 *
 * Replaces the three per-request lookups (org membership / user, role name,
 * and super-admin flag) with one joined query and a short-lived two-tier
 * cache (in-memory L1 + Redis L2, 30s TTL — half the previous role-map TTL).
 *
 * Invalidation happens in the membership, user, and super-admin query helpers
 * (after transaction commit), so role changes and removals take effect on the
 * very next request rather than waiting for TTL expiry.
 */

import { QueryTypes } from "sequelize";
import { sequelize } from "../database/db";
import redisClient from "../database/redis";
import { deleteFromCache, getFromCache, setInCache } from "./cache.utils";
import logger from "./logger/fileLogger";

export const AUTH_CONTEXT_TTL_MS = 30_000;
export const AUTH_CONTEXT_REDIS_KEY_PREFIX = "auth:ctx";
/** A Redis brownout must never stall the auth hot path. */
const REDIS_READ_TIMEOUT_MS = 150;

export interface AuthContextRow {
  id: number;
  /** Role in the requested organization; null for non-members or pure super admins. */
  role_id: number | null;
  role_name: string | null;
  is_super_admin: boolean;
}

interface CacheEntry {
  row: AuthContextRow | null;
  expiresAt: number;
}

const l1Cache = new Map<string, CacheEntry>();
const l1KeysByUser = new Map<number, Set<string>>();
const inflight = new Map<string, Promise<AuthContextRow | null>>();

function cacheKey(userId: number, organizationId: number | null): string {
  return `${AUTH_CONTEXT_REDIS_KEY_PREFIX}:${userId}:${organizationId ?? "global"}`;
}

function rememberUserKey(userId: number, key: string): void {
  let keys = l1KeysByUser.get(userId);
  if (!keys) {
    keys = new Set();
    l1KeysByUser.set(userId, keys);
  }
  keys.add(key);
}

function readL1(key: string): { hit: boolean; row?: AuthContextRow | null } {
  const entry = l1Cache.get(key);
  if (!entry) return { hit: false };
  if (entry.expiresAt <= Date.now()) {
    l1Cache.delete(key);
    return { hit: false };
  }
  return { hit: true, row: entry.row };
}

function writeL1(userId: number, key: string, row: AuthContextRow | null): void {
  l1Cache.set(key, { row, expiresAt: Date.now() + AUTH_CONTEXT_TTL_MS });
  rememberUserKey(userId, key);
}

async function readRedis(key: string): Promise<AuthContextRow | null | undefined> {
  if (redisClient.status !== "ready") return undefined;
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      getFromCache<AuthContextRow | { missing: true }>(key),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), REDIS_READ_TIMEOUT_MS);
        timer.unref?.();
      }),
    ]);
    if (result == null) return undefined;
    if ("missing" in result) return null;
    return result;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function writeRedis(key: string, row: AuthContextRow | null): void {
  if (redisClient.status !== "ready") return;
  const payload = row ?? { missing: true };
  setInCache(key, payload, Math.ceil(AUTH_CONTEXT_TTL_MS / 1000)).catch(() => {
    // Cache writes are best-effort.
  });
}

/**
 * Fetches the user's auth context (existence, org role, and super-admin flag)
 * in a single SQL round-trip.
 */
export async function getAuthContextForUserQuery(
  userId: number,
  organizationId: number | null,
): Promise<AuthContextRow | null> {
  const rows = (await sequelize.query(
    `SELECT u.id,
            om.role_id,
            r.name AS role_name,
            (sa.user_id IS NOT NULL) AS is_super_admin
       FROM users u
       LEFT JOIN organization_members om
         ON om.user_id = u.id AND om.organization_id = :organizationId
       LEFT JOIN roles r ON r.id = om.role_id
       LEFT JOIN super_admins sa ON sa.user_id = u.id
      WHERE u.id = :userId`,
    {
      replacements: { userId, organizationId },
      type: QueryTypes.SELECT,
    },
  )) as AuthContextRow[];
  return rows[0] ?? null;
}

/**
 * Cached auth context for `authenticateJWT`: L1 memory -> L2 Redis -> single
 * joined SQL query, coalescing concurrent misses for the same user/org.
 */
export async function getCachedAuthContext(
  userId: number,
  organizationId: number | null,
): Promise<AuthContextRow | null> {
  const key = cacheKey(userId, organizationId);
  const local = readL1(key);
  if (local.hit) return local.row ?? null;

  const pending = inflight.get(key);
  if (pending) return pending;

  const request = (async () => {
    const remote = await readRedis(key);
    if (remote !== undefined) {
      writeL1(userId, key, remote);
      return remote;
    }
    const row = await getAuthContextForUserQuery(userId, organizationId);
    writeL1(userId, key, row);
    writeRedis(key, row);
    return row;
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, request);
  return request;
}

/**
 * Runs `fn` after the transaction commits, or immediately when no real
 * Sequelize transaction is present (e.g. lightweight unit-test mocks).
 */
export function afterCommitOrNow(
  transaction: { afterCommit?: (fn: () => void) => void } | undefined,
  fn: () => void,
): void {
  if (transaction && typeof transaction.afterCommit === "function") {
    transaction.afterCommit(fn);
  } else {
    fn();
  }
}

/** Invalidate the cached context for one (user, organization) pair. */
export function invalidateAuthContext(userId: number, organizationId: number | null): void {
  const key = cacheKey(userId, organizationId);
  l1Cache.delete(key);
  l1KeysByUser.get(userId)?.delete(key);
  if (redisClient.status === "ready") {
    deleteFromCache(key).catch(() => undefined);
  }
}

/** Invalidate every cached context (all organizations + global) for a user. */
export function invalidateAllAuthContextsForUser(userId: number): void {
  const keys = Array.from(l1KeysByUser.get(userId) ?? []);
  for (const key of keys) l1Cache.delete(key);
  l1KeysByUser.delete(userId);
  inflight.delete(cacheKey(userId, null));
  if (redisClient.status === "ready") {
    // Include the global key even if this replica never cached it.
    if (!keys.includes(cacheKey(userId, null))) keys.push(cacheKey(userId, null));
    Promise.all(keys.map((key) => deleteFromCache(key))).catch((error) =>
      logger.debug(`Auth context invalidation failed for user ${userId}: ${error}`),
    );
  }
}

/** Test helper: clears all in-memory auth context state. */
export function clearAuthContextCache(): void {
  l1Cache.clear();
  l1KeysByUser.clear();
  inflight.clear();
}
