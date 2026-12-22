/**
 * @file authContext.utils.ts
 * @description Cached auth context for `auth.middleware.ts`: one joined query
 * instead of separate lookups for the user, the membership and the super-admin
 * flag, behind a 30 s Redis cache.
 *
 * The cache must never outlive a change of access. Each user has a version in
 * Redis, and an entry counts only while it carries the current one, so one
 * INCR drops every entry of the user on every replica. An entry written by a
 * request that read the database before the change carries the old version and
 * is ignored too. There is no in-process copy: other replicas could not be
 * told to drop theirs.
 *
 * The membership, user and super-admin query helpers invalidate after commit.
 * Redis is optional here: whenever it is down or slow, the database answers.
 */

import { QueryTypes } from "sequelize";
import { sequelize } from "../database/db";
import redisClient from "../database/redis";
import logger from "./logger/fileLogger";
import { getRoleNameById } from "./roleMap";

export const AUTH_CONTEXT_TTL_SECONDS = 30;
/** Far longer than an entry lives, so a version never restarts while one is left. */
const VERSION_TTL_SECONDS = 3600;
/** A Redis brownout must never stall the auth hot path. */
const REDIS_TIMEOUT_MS = 150;
/** After a slow or failed command, lookups skip Redis for this long. */
const REDIS_COOLDOWN_MS = 5_000;
const INVALIDATION_RETRY_MS = 1_000;

let skipRedisUntil = 0;
/** Users whose invalidation has not reached Redis yet, and when to give up. */
const pendingInvalidations = new Map<number, number>();
let retryTimer: NodeJS.Timeout | undefined;

/** What is cached. The role name is not: see getCachedAuthContext. */
export interface AuthMembershipRow {
  id: number;
  /** Role in the requested organization; null for non-members or pure super admins. */
  role_id: number | null;
  is_super_admin: boolean;
}

export interface AuthContextRow extends AuthMembershipRow {
  role_name: string | null;
}

interface CacheEntry {
  version: string;
  row: AuthMembershipRow | null;
}

const versionKey = (userId: number) => `auth:ctx:version:${userId}`;
const entryKey = (userId: number, organizationId: number | null) =>
  `auth:ctx:${userId}:${organizationId ?? "global"}`;

/**
 * Runs a Redis command, or answers undefined when Redis is down, slow or
 * failing. After such a failure lookups go straight to the database for a few
 * seconds, so a Redis that hangs does not add its timeout to every request;
 * `always` is for invalidations, which must be tried regardless.
 */
async function tryRedis<T>(command: () => Promise<T>, always = false): Promise<T | undefined> {
  if (redisClient.status !== "ready") return undefined;
  if (!always && Date.now() < skipRedisUntil) return undefined;
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      command(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), REDIS_TIMEOUT_MS);
      }),
    ]);
    if (result === undefined) skipRedisUntil = Date.now() + REDIS_COOLDOWN_MS;
    return result;
  } catch (error) {
    skipRedisUntil = Date.now() + REDIS_COOLDOWN_MS;
    logger.debug(`Auth context cache command failed: ${error}`);
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseEntry(raw: string | null): CacheEntry | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CacheEntry;
  } catch {
    return null;
  }
}

/** The user, their role in the organization and the super-admin flag, in one query. */
export async function getAuthMembershipQuery(
  userId: number,
  organizationId: number | null,
): Promise<AuthMembershipRow | null> {
  const rows = (await sequelize.query(
    `SELECT u.id,
            om.role_id,
            (sa.user_id IS NOT NULL) AS is_super_admin
       FROM users u
       LEFT JOIN organization_members om
         ON om.user_id = u.id AND om.organization_id = :organizationId
       LEFT JOIN super_admins sa ON sa.user_id = u.id
      WHERE u.id = :userId`,
    {
      replacements: { userId, organizationId },
      type: QueryTypes.SELECT,
    },
  )) as AuthMembershipRow[];
  return rows[0] ?? null;
}

async function getMembership(
  userId: number,
  organizationId: number | null,
): Promise<AuthMembershipRow | null> {
  // This user's access changed and Redis has not been told yet: no entry of
  // theirs can be trusted here.
  if (pendingInvalidations.has(userId)) return getAuthMembershipQuery(userId, organizationId);

  const key = entryKey(userId, organizationId);
  const cached = await tryRedis(() => redisClient.mget(versionKey(userId), key));
  if (!cached) return getAuthMembershipQuery(userId, organizationId);

  const version = cached[0] ?? "0";
  const entry = parseEntry(cached[1]);
  if (entry?.version === version) return entry.row;

  const row = await getAuthMembershipQuery(userId, organizationId);
  const fresh: CacheEntry = { version, row };
  void tryRedis(() => redisClient.setex(key, AUTH_CONTEXT_TTL_SECONDS, JSON.stringify(fresh)));
  return row;
}

/**
 * Auth context for `authenticateJWT`; null when the user does not exist.
 *
 * The role name comes from the role map, which role changes already clear, so
 * renaming a role does not lock its members out until an entry expires.
 */
export async function getCachedAuthContext(
  userId: number,
  organizationId: number | null,
): Promise<AuthContextRow | null> {
  const row = await getMembership(userId, organizationId);
  if (!row) return null;
  const roleName = row.role_id === null ? undefined : await getRoleNameById(row.role_id);
  return { ...row, role_name: roleName ?? null };
}

/**
 * Drops every cached context of a user, in all organizations and on all
 * replicas. When Redis cannot be reached the bump is retried until it lands or
 * every entry written before it has expired; until then this replica reads
 * that user from the database.
 */
export async function invalidateAuthContext(userId: number): Promise<void> {
  const bumped = await tryRedis(
    () =>
      redisClient
        .multi()
        .incr(versionKey(userId))
        .expire(versionKey(userId), VERSION_TTL_SECONDS)
        .exec(),
    true,
  );
  if (bumped) {
    pendingInvalidations.delete(userId);
    return;
  }
  if (!pendingInvalidations.has(userId)) {
    logger.warn(`Auth context invalidation for user ${userId} did not reach Redis; retrying`);
    pendingInvalidations.set(userId, Date.now() + (AUTH_CONTEXT_TTL_SECONDS + 5) * 1000);
  }
  scheduleInvalidationRetry();
}

function scheduleInvalidationRetry(): void {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    const now = Date.now();
    for (const [userId, giveUpAt] of pendingInvalidations) {
      // Past this point no entry from before the change is left to drop.
      if (now >= giveUpAt) pendingInvalidations.delete(userId);
      else void invalidateAuthContext(userId);
    }
  }, INVALIDATION_RETRY_MS);
  retryTimer.unref?.();
}

/** Forgets the Redis cooldown and pending retries. For tests. */
export function resetAuthContextCacheState(): void {
  skipRedisUntil = 0;
  pendingInvalidations.clear();
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = undefined;
}

/**
 * Invalidates once the transaction commits (its commit waits for this), or now
 * when there is none.
 */
export async function invalidateAuthContextAfterCommit(
  transaction: { afterCommit?: (fn: () => Promise<void>) => void } | null | undefined,
  userIds: number[],
): Promise<void> {
  const invalidate = async () => {
    await Promise.all(userIds.map(invalidateAuthContext));
  };
  if (typeof transaction?.afterCommit === "function") {
    transaction.afterCommit(invalidate);
  } else {
    await invalidate();
  }
}
