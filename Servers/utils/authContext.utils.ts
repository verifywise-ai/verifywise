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

/** Runs a Redis command, or answers undefined when Redis is down, slow or failing. */
async function tryRedis<T>(command: () => Promise<T>): Promise<T | undefined> {
  if (redisClient.status !== "ready") return undefined;
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      command(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), REDIS_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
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

/** Drops every cached context of a user, in all organizations and on all replicas. */
export async function invalidateAuthContext(userId: number): Promise<void> {
  await tryRedis(() =>
    redisClient
      .multi()
      .incr(versionKey(userId))
      .expire(versionKey(userId), VERSION_TTL_SECONDS)
      .exec(),
  );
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
