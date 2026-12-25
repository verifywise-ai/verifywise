/**
 * @file rolePermissions.utils.ts
 * @description Per-organization role permission matrix (issue #4588).
 *
 * Resolution rules for `roleHasPermission(orgId, roleName, key)`:
 *   - Built-in roles (global rows, organization_id IS NULL) resolve against
 *     the static BUILTIN_ROLE_PERMISSIONS matrix — byte-for-byte parity with
 *     the old hardcoded `authorize(["Admin", ...])` allowlists.
 *   - Custom roles (org-scoped rows) resolve against the `role_permissions`
 *     table; a missing row means DENIED, so a freshly created custom role can
 *     authenticate but cannot do anything until an Admin grants permissions.
 *
 * Custom-role permission sets are cached in-memory with a TTL and coalesced
 * loads (same strategy as roleMap.ts). The writes below drop a role's cached
 * set once their change is committed. Other processes keep theirs up to the TTL.
 */

import { sequelize } from "../database/db";
import { QueryTypes, type Transaction } from "sequelize";
import {
  ALL_PERMISSION_KEYS,
  BUILTIN_ROLE_PERMISSIONS,
  CUSTOM_ROLE_ONLY_PERMISSIONS,
  ROLE_PERMISSIONS,
  type PermissionKey,
} from "../config/rolePermissions.config";
import { getRoleByName, type RoleInfo } from "./roleMap";
import { ValidationException } from "../domain.layer/exceptions/custom.exception";

export const ROLE_PERMISSIONS_TTL_MS = 60_000;

const VALID_KEYS = new Set<string>(ALL_PERMISSION_KEYS);

interface PermissionRow {
  permission_key: string;
  allowed: boolean;
}

interface CachedSet {
  permissions: ReadonlySet<string>;
  expiresAt: number;
}

/** Keyed `${orgId}:${roleId}`. */
const cache = new Map<string, CachedSet>();
/**
 * Counts the drops. A lookup that began before a drop may have read the rows
 * from before the change, so its result is not cached. One counter for all
 * roles: a drop is rare and costs the other roles one more lookup at most.
 */
let cacheGeneration = 0;
let inflight: Promise<void> | null = null;

function cacheKey(orgId: number, roleId: number): string {
  return `${orgId}:${roleId}`;
}

function assertValidPermissionKey(key: string): asserts key is PermissionKey {
  if (!VALID_KEYS.has(key)) {
    throw new ValidationException(`Unknown permission key "${key}"`, "permission_key", key);
  }
}

export async function getRolePermissionsQuery(
  organizationId: number,
  roleId: number,
  transaction?: Transaction,
): Promise<PermissionRow[]> {
  const rows = await sequelize.query(
    `SELECT permission_key, allowed FROM role_permissions
      WHERE organization_id = :organizationId AND role_id = :roleId`,
    {
      replacements: { organizationId, roleId },
      type: QueryTypes.SELECT,
      ...(transaction ? { transaction } : {}),
    },
  );
  return rows as PermissionRow[];
}

/**
 * What a write did to the permissions in CUSTOM_ROLE_ONLY_PERMISSIONS. The
 * caller passes it to recordCustomRoleOnlyChange before it commits.
 */
export interface CustomRoleOnlyChange {
  organizationId: number;
  roleId: number;
  /** The role's name in this transaction. */
  roleName: string;
  granted: PermissionKey[];
  removed: PermissionKey[];
}

/** The custom-role-only permissions the role holds, as stored. */
async function heldCustomRoleOnlyPermissions(
  organizationId: number,
  roleId: number,
  transaction: Transaction,
): Promise<PermissionKey[]> {
  const rows = await getRolePermissionsQuery(organizationId, roleId, transaction);
  const held = new Set(rows.filter((r) => r.allowed).map((r) => r.permission_key));
  return [...CUSTOM_ROLE_ONLY_PERMISSIONS].filter((key) => held.has(key));
}

/**
 * Lock the role until the transaction ends and answer its name, or null when
 * the organization has no such role any more. Changes to one role's
 * permissions, its name or its existence then happen one after the other, so
 * each compares with what the one before it left.
 */
async function lockCustomRole(
  organizationId: number,
  roleId: number,
  transaction: Transaction,
): Promise<string | null> {
  const rows = await sequelize.query<{ name: string }>(
    `SELECT name FROM roles
      WHERE id = :roleId AND organization_id = :organizationId
      FOR NO KEY UPDATE`,
    { replacements: { organizationId, roleId }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0]?.name ?? null;
}

/**
 * The organization's custom roles that hold the permission, as stored. Waits
 * for changes of its roles under way, and holds off new ones until the
 * transaction ends, so none is missed in between.
 */
export async function getCustomRolesHoldingQuery(
  organizationId: number,
  permissionKey: PermissionKey,
  transaction: Transaction,
): Promise<{ id: number; name: string }[]> {
  assertValidPermissionKey(permissionKey);
  await sequelize.query(
    `SELECT id FROM roles WHERE organization_id = :organizationId ORDER BY id FOR SHARE`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  );
  // A statement of its own: it sees what the changes waited for have saved.
  return sequelize.query<{ id: number; name: string }>(
    `SELECT r.id, r.name FROM roles r
       JOIN role_permissions p ON p.role_id = r.id AND p.organization_id = r.organization_id
      WHERE r.organization_id = :organizationId
        AND p.permission_key = :permissionKey AND p.allowed
      ORDER BY r.id`,
    { replacements: { organizationId, permissionKey }, type: QueryTypes.SELECT, transaction },
  );
}

/**
 * Load (and cache) the effective permission set for a CUSTOM role. Callers
 * must only pass org-scoped roles; built-ins resolve via BUILTIN_ROLE_PERMISSIONS.
 * Exported for callers that already hold the role row (read from the
 * database rather than the role-map cache).
 */
export async function loadCustomRolePermissions(
  organizationId: number,
  role: RoleInfo,
): Promise<ReadonlySet<string>> {
  const key = cacheKey(organizationId, role.id);
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now < hit.expiresAt) return hit.permissions;

  if (inflight) await inflight;

  const generation = cacheGeneration;
  const rows = await getRolePermissionsQuery(organizationId, role.id);
  const permissions = new Set(rows.filter((r) => r.allowed).map((r) => r.permission_key));
  if (generation === cacheGeneration) {
    cache.set(key, { permissions, expiresAt: Date.now() + ROLE_PERMISSIONS_TTL_MS });
  }
  return permissions;
}

/**
 * Resolve whether `roleName` (in `organizationId`) holds `permissionKey`.
 * This is the single enforcement point behind authorize().
 */
export async function roleHasPermission(
  organizationId: number | null,
  roleName: string,
  permissionKey: PermissionKey,
): Promise<boolean> {
  assertValidPermissionKey(permissionKey);

  const role = await getRoleByName(organizationId, roleName);
  if (!role) return false; // unknown role: deny (fail-closed, as before)
  return roleInfoHasPermission(organizationId, role, permissionKey);
}

/**
 * Whether an already-resolved role (built-in or custom) holds `permissionKey`
 * in `organizationId`. Use it when the role is known by id, so a built-in is
 * never mistaken for an org custom role with the same name.
 */
export async function roleInfoHasPermission(
  organizationId: number | null,
  role: RoleInfo,
  permissionKey: PermissionKey,
): Promise<boolean> {
  assertValidPermissionKey(permissionKey);

  if (role.organizationId === null) {
    return BUILTIN_ROLE_PERMISSIONS[role.name]?.has(permissionKey) ?? false;
  }

  // Custom role: only its own org's matrix applies. Without org context
  // (routes mounted without tenant middleware) custom roles cannot resolve
  // and are denied — these routes are Admin/super-tier only in practice.
  if (organizationId == null || role.organizationId !== organizationId) return false;
  const permissions = await loadCustomRolePermissions(organizationId, role);
  return permissions.has(permissionKey);
}

/**
 * Whether the person's role in the organization holds `permissionKey`, as stored
 * at this moment. authorize() answers from the role in the token and from caches;
 * this is for content that somebody must not see for another minute after losing
 * the permission, the role or the membership. Throws when it cannot be read.
 */
export async function userHoldsPermissionNow(
  userId: number,
  organizationId: number,
  permissionKey: PermissionKey,
): Promise<boolean> {
  assertValidPermissionKey(permissionKey);
  const [role] = await sequelize.query<{
    name: string;
    organization_id: number | null;
    allowed: boolean | null;
  }>(
    `SELECT r.name, r.organization_id, p.allowed
       FROM organization_members m
       JOIN roles r ON r.id = m.role_id
        AND (r.organization_id IS NULL OR r.organization_id = m.organization_id)
       LEFT JOIN role_permissions p ON p.role_id = r.id
        AND p.organization_id = m.organization_id AND p.permission_key = :permissionKey
      WHERE m.organization_id = :organizationId AND m.user_id = :userId`,
    { replacements: { userId, organizationId, permissionKey }, type: QueryTypes.SELECT },
  );
  if (!role) return false;
  if (role.organization_id === null) {
    return BUILTIN_ROLE_PERMISSIONS[role.name]?.has(permissionKey) ?? false;
  }
  return role.allowed === true;
}

/**
 * All effective permissions for a role (built-in or custom) — used by the
 * GET endpoints that feed the admin UI and the client's permission context.
 */
export async function getEffectivePermissions(
  organizationId: number | null,
  roleName: string,
): Promise<ReadonlySet<string>> {
  const role = await getRoleByName(organizationId, roleName);
  if (!role) return new Set<string>();
  if (role.organizationId === null) {
    return BUILTIN_ROLE_PERMISSIONS[role.name] ?? new Set<string>();
  }
  if (organizationId == null || role.organizationId !== organizationId) return new Set<string>();
  return loadCustomRolePermissions(organizationId, role);
}

/**
 * Grant or revoke one permission for a custom role (upsert). It leaves no
 * audit ledger entry, so it refuses the permissions that need one.
 */
export async function setRolePermissionQuery(
  organizationId: number,
  roleId: number,
  permissionKey: string,
  allowed: boolean,
): Promise<void> {
  assertValidPermissionKey(permissionKey);
  if (CUSTOM_ROLE_ONLY_PERMISSIONS.has(permissionKey)) {
    throw new ValidationException(
      `"${permissionKey}" can only change together with an audit ledger entry`,
      "permission_key",
      permissionKey,
    );
  }
  await sequelize.query(
    `INSERT INTO role_permissions (organization_id, role_id, permission_key, allowed)
      VALUES (:organizationId, :roleId, :permissionKey, :allowed)
      ON CONFLICT (organization_id, role_id, permission_key)
      DO UPDATE SET allowed = :allowed, updated_at = now()`,
    {
      replacements: { organizationId, roleId, permissionKey, allowed },
      type: QueryTypes.INSERT,
    },
  );
  invalidateRolePermissionsCache(organizationId, roleId);
}

/**
 * Replace the whole matrix for a custom role in the caller's transaction.
 * Answers what that did to the custom-role-only permissions, or null when the
 * organization has no such role any more (nothing is written then).
 */
export async function replaceRolePermissionsQuery(
  organizationId: number,
  roleId: number,
  permissions: Array<{ permission_key: string; allowed: boolean }>,
  transaction: Transaction,
): Promise<CustomRoleOnlyChange | null> {
  for (const p of permissions) assertValidPermissionKey(p.permission_key);
  const roleName = await lockCustomRole(organizationId, roleId, transaction);
  if (roleName === null) return null;
  const before = await heldCustomRoleOnlyPermissions(organizationId, roleId, transaction);
  await sequelize.query(
    `DELETE FROM role_permissions WHERE organization_id = :organizationId AND role_id = :roleId`,
    {
      replacements: { organizationId, roleId },
      type: QueryTypes.DELETE,
      transaction,
    },
  );
  for (const p of permissions) {
    await sequelize.query(
      `INSERT INTO role_permissions (organization_id, role_id, permission_key, allowed)
        VALUES (:organizationId, :roleId, :permissionKey, :allowed)`,
      {
        replacements: {
          organizationId,
          roleId,
          permissionKey: p.permission_key,
          allowed: p.allowed,
        },
        type: QueryTypes.INSERT,
        transaction,
      },
    );
  }
  // Read back rather than taken from the request: Postgres also stores true for
  // values such as "yes".
  const after = await heldCustomRoleOnlyPermissions(organizationId, roleId, transaction);
  invalidateRolePermissionsCacheAfterCommit(organizationId, roleId, transaction);
  return {
    organizationId,
    roleId,
    roleName,
    granted: after.filter((key) => !before.includes(key)),
    removed: before.filter((key) => !after.includes(key)),
  };
}

/**
 * Drop all permission rows for a role being deleted, in the caller's
 * transaction. Answers which custom-role-only permissions the role lost, or
 * null when the organization has no such role any more.
 */
export async function deleteRolePermissionsForRoleQuery(
  organizationId: number,
  roleId: number,
  transaction: Transaction,
): Promise<CustomRoleOnlyChange | null> {
  const roleName = await lockCustomRole(organizationId, roleId, transaction);
  if (roleName === null) return null;
  const removed = await heldCustomRoleOnlyPermissions(organizationId, roleId, transaction);
  await sequelize.query(
    `DELETE FROM role_permissions WHERE organization_id = :organizationId AND role_id = :roleId`,
    { replacements: { organizationId, roleId }, type: QueryTypes.DELETE, transaction },
  );
  invalidateRolePermissionsCacheAfterCommit(organizationId, roleId, transaction);
  return { organizationId, roleId, roleName, granted: [], removed };
}

/** Invalidate one role's cached set, or the whole cache when args are omitted. */
export function invalidateRolePermissionsCache(organizationId?: number, roleId?: number): void {
  cacheGeneration++;
  if (organizationId == null || roleId == null) {
    cache.clear();
    return;
  }
  cache.delete(cacheKey(organizationId, roleId));
}

/**
 * Invalidate one role's cached set once the transaction commits. Any earlier,
 * a lookup before the commit would cache the old rows again. A rollback leaves
 * the cached set, which is still right.
 */
function invalidateRolePermissionsCacheAfterCommit(
  organizationId: number,
  roleId: number,
  transaction: Transaction,
): void {
  transaction.afterCommit(() => invalidateRolePermissionsCache(organizationId, roleId));
}

/** Catalog metadata for the admin UI (key, module, description). */
export function listPermissionCatalog() {
  return ALL_PERMISSION_KEYS.map((key) => ({
    key,
    module: ROLE_PERMISSIONS[key].module,
    description: ROLE_PERMISSIONS[key].description,
  }));
}

/** The request fields the permission checks read (set by authenticateJWT). */
export interface PermissionRequest {
  role?: string;
  organizationId?: number | null;
  isSuperAdmin?: boolean;
}

/**
 * True for a pure super admin: signed in without an organization, carrying
 * the "SuperAdmin" role name that loginUser mints. authenticateJWT only lets
 * that name through after checking the super_admins row. There is no
 * SuperAdmin row in `roles` any more (migration 20260813133028), so the role
 * map cannot resolve it; it answers from the built-in SuperAdmin matrix,
 * which keeps the old authorize(["Admin", "SuperAdmin"]) lists working.
 */
export function isPureSuperAdmin(req: PermissionRequest): boolean {
  return req.role === "SuperAdmin" && req.isSuperAdmin === true && req.organizationId == null;
}

/**
 * Whether the authenticated request holds `permissionKey`: the single check
 * behind authorize() and the in-code checks that need the same answer.
 */
export async function requestHasPermission(
  req: PermissionRequest,
  permissionKey: PermissionKey,
): Promise<boolean> {
  assertValidPermissionKey(permissionKey);
  if (!req.role) return false;
  if (isPureSuperAdmin(req)) {
    return BUILTIN_ROLE_PERMISSIONS.SuperAdmin?.has(permissionKey) ?? false;
  }
  return roleHasPermission(req.organizationId ?? null, req.role, permissionKey);
}

/** All permission keys the request holds (the client's permission context). */
export async function requestEffectivePermissions(
  req: PermissionRequest,
): Promise<ReadonlySet<string>> {
  if (!req.role) return new Set<string>();
  if (isPureSuperAdmin(req)) return BUILTIN_ROLE_PERMISSIONS.SuperAdmin ?? new Set<string>();
  return getEffectivePermissions(req.organizationId ?? null, req.role);
}
