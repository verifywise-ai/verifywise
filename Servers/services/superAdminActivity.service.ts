/**
 * Super admin activity log: who did what, to whom, from where.
 *
 * Recording an action is one call, made after the action succeeded:
 *
 *   await recordSuperAdminActivity(actor, {
 *     action: "user.delete",
 *     target: { type: "user", id: userId, label: "Jane Doe <jane@acme.com>" },
 *     organization: { id: orgId },            // name looked up when omitted
 *     details: { organizations: ["Acme"] },
 *   }, transaction);                          // optional
 *
 * With a transaction, the row is written inside it, in a savepoint, so it
 * commits or rolls back with the change, and a failed insert rolls back only
 * the savepoint. Without one, it is written straight away. Either way a
 * recording failure is logged and never thrown: it must not fail the action.
 *
 * The services take an optional `activity` actor: REST controllers and the
 * super-admin MCP tools pass one, an organization Admin's MCP tools (which
 * call the same services) do not, so only super admin actions are recorded.
 *
 * To add an action: add its key to SUPER_ADMIN_ACTIONS, make the call, and add
 * its sentence to Clients/src/presentation/pages/SuperAdmin/Activity/activitySentence.ts.
 */

import type { Request } from "express";
import type { Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { getRoleNameById } from "../utils/roleMap";
import { logStructured, logStructuredError } from "../utils/logger/fileLogger";
import {
  getActivityActorSnapshotQuery,
  insertSuperAdminActivityQuery,
  type ActivityChannel,
} from "../utils/superAdminActivity.utils";

export type { ActivityChannel };

export const SUPER_ADMIN_ACTIONS = [
  "organization.create",
  "organization.create_with_user",
  "organization.update",
  "organization.delete",
  "user.invite",
  "user.invite_resend",
  "user.invite_revoke",
  "user.create",
  "user.update",
  "user.remove_from_organization",
  "user.delete",
  "user.reset_link",
  "monitoring.update",
  "monitoring.token_generate",
  "super_admin.grant",
  "super_admin.revoke",
] as const;

export type SuperAdminAction = (typeof SUPER_ADMIN_ACTIONS)[number];

/** Who acted, and through which surface. */
export interface ActivityActor {
  userId: number;
  channel: ActivityChannel;
  /**
   * The actor's email and name, read before an action that can delete the
   * actor's own account (snapshotActivityActor). When absent, they are copied
   * from users when the row is written.
   */
  email?: string | null;
  name?: string | null;
}

export interface ActivityEntry {
  action: SuperAdminAction;
  target: {
    type: "organization" | "user" | "monitoring";
    id?: number | null;
    /** A readable name, kept as it was at the time: the target may be renamed or deleted. */
    label?: string | null;
  };
  /** The organization the action touched. Informational, not tenancy. */
  organization?: { id: number; name?: string | null } | null;
  /** What changed. Keys that look like secrets are dropped (sanitizeActivityDetails). */
  details?: Record<string, unknown>;
}

/**
 * A secret-looking word in a key, matched as a whole word so "author" or
 * "hashtag" are kept: keys are split into words first (see isSecretKey).
 */
const SECRET_WORD =
  /(^|_)(pass(word|wd|phrase)?|tokens?|secrets?|auth(orization)?|bearer|hash|api_?keys?|private_?keys?|credentials?|cookies?)(_|$)/;

/** "authHeader", "x-api-key" and "password_hash" become auth_header, x_api_key, password_hash. */
function isSecretKey(key: string): boolean {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_");
  return SECRET_WORD.test(words);
}

/**
 * Drop every key that looks like a secret, at any depth. A belt over the
 * callers, who never pass one: passwords, tokens and auth headers must not
 * reach the log even if a future caller spreads a request body into details.
 */
export function sanitizeActivityDetails(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeActivityDetails);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key, v]) => !isSecretKey(key) && v !== undefined)
        .map(([key, v]) => [key, sanitizeActivityDetails(v)]),
    );
  }
  return value;
}

/** "Jane Doe <jane@acme.com>", or whichever part exists. */
export function userLabel(user: {
  name?: string | null;
  surname?: string | null;
  email?: string | null;
}): string | null {
  const name = [user.name, user.surname]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ");
  const email = (user.email ?? "").trim();
  if (name && email) return `${name} <${email}>`;
  return name || email || null;
}

/** A role's name for the log, or null when it cannot be read. Never throws. */
export async function activityRoleName(roleId: number): Promise<string | null> {
  try {
    return (await getRoleNameById(roleId)) ?? null;
  } catch {
    return null;
  }
}

/** The actor of a REST request: an API token, or the console's session. */
export function activityActorFromRequest(req: Request): ActivityActor {
  return {
    userId: req.userId!,
    channel: req.authMethod === "api_token" ? "api_token" : "console",
  };
}

/**
 * The actor with their current email and name. Call it before an action that
 * can delete the actor's own account in the same transaction (deleting their
 * organization or themselves): the row is written after the delete, when the
 * account can no longer be read. Read in a savepoint and never throws: on a
 * failure the actor is returned as is and the row falls back to users.
 */
export async function snapshotActivityActor(
  actor: ActivityActor,
  transaction?: Transaction,
): Promise<ActivityActor> {
  try {
    const snapshot = transaction
      ? await sequelize.transaction({ transaction }, (savepoint) =>
          getActivityActorSnapshotQuery(actor.userId, savepoint),
        )
      : await getActivityActorSnapshotQuery(actor.userId);
    return snapshot ? { ...actor, email: snapshot.email, name: snapshot.name } : actor;
  } catch (error) {
    logStructuredError(
      `Failed to read the super admin activity actor user:${actor.userId}`,
      error,
      "snapshotActivityActor",
      "superAdminActivity.service.ts",
    );
    return actor;
  }
}

function logLine(actor: ActivityActor, entry: ActivityEntry): void {
  // Ids only: names and emails stay in the table, out of the shipped log.
  const target = `${entry.target.type}${entry.target.id != null ? `:${entry.target.id}` : ""}`;
  const organization = entry.organization ? ` organization:${entry.organization.id}` : "";
  logStructured(
    "successful",
    `super admin activity: ${entry.action} by user:${actor.userId} via ${actor.channel} on ${target}${organization}`,
    "recordSuperAdminActivity",
    "superAdminActivity.service.ts",
  );
}

/**
 * Record one super admin action. Never throws.
 */
export async function recordSuperAdminActivity(
  actor: ActivityActor,
  entry: ActivityEntry,
  transaction?: Transaction,
): Promise<void> {
  const row = {
    actorUserId: actor.userId ?? null,
    actorEmail: actor.email?.slice(0, 255) ?? null,
    actorName: actor.name?.slice(0, 255) ?? null,
    action: entry.action,
    targetType: entry.target.type,
    targetId: entry.target.id ?? null,
    // Cut to the column widths: a long name must not lose the whole entry.
    targetLabel: entry.target.label?.slice(0, 512) ?? null,
    organizationId: entry.organization?.id ?? null,
    organizationName: entry.organization?.name?.slice(0, 255) ?? null,
    details: (sanitizeActivityDetails(entry.details ?? {}) as Record<string, unknown>) ?? {},
    channel: actor.channel,
  };

  try {
    if (transaction) {
      // A savepoint: a failed insert must not abort the caller's transaction.
      await sequelize.transaction({ transaction }, (savepoint) =>
        insertSuperAdminActivityQuery(row, savepoint),
      );
      if (typeof transaction.afterCommit === "function") {
        transaction.afterCommit(() => logLine(actor, entry));
      } else {
        logLine(actor, entry);
      }
    } else {
      await insertSuperAdminActivityQuery(row);
      logLine(actor, entry);
    }
  } catch (error) {
    logStructuredError(
      `Failed to record super admin activity ${entry.action} by user:${actor.userId}`,
      error,
      "recordSuperAdminActivity",
      "superAdminActivity.service.ts",
    );
  }
}
