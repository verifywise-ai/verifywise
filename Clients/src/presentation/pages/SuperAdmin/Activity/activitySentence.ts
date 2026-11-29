/**
 * Readable sentences for super admin activity entries.
 *
 * The server stores what happened (action key, target, organization, details);
 * this turns it into "Changed Jane Doe's role in Acme from Editor to Admin".
 * A new action needs a label in ACTIVITY_ACTION_LABELS and a case below; an
 * action this file does not know yet still reads sensibly (fallbackSentence).
 */

import type {
  SuperAdminActivityChannel,
  SuperAdminActivityEntry,
} from "../../../../domain/types/SuperAdminActivity";

/** Filter labels, in the order the filter lists them. */
export const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  "organization.create": "Organization created",
  "organization.create_with_user": "Organization created with first user",
  "organization.update": "Organization changed",
  "organization.delete": "Organization deleted",
  "user.invite": "User invited",
  "user.create": "User created",
  "user.update": "User changed",
  "user.remove_from_organization": "User removed from organization",
  "user.delete": "User deleted",
  "monitoring.update": "Monitoring settings changed",
  "monitoring.token_generate": "Monitoring token generated",
  "super_admin.grant": "Super admin granted",
  "super_admin.revoke": "Super admin revoked",
};

export const CHANNEL_LABELS: Record<SuperAdminActivityChannel, string> = {
  console: "Console",
  mcp: "MCP",
  api_token: "API token",
};

type Change = { from?: unknown; to?: unknown };

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** "Jane Doe <jane@acme.com>" reads as "Jane Doe" in a sentence. */
export function personName(label: string | null | undefined): string {
  if (!label) return "a user";
  const match = /^(.*\S)\s*<[^>]+>$/.exec(label);
  return match ? match[1] : label;
}

function organizationName(entry: SuperAdminActivityEntry): string {
  const { organization } = entry;
  if (organization?.name) return organization.name;
  if (organization?.id) return `organization ${organization.id}`;
  return "an organization";
}

function changesOf(entry: SuperAdminActivityEntry): Record<string, Change> {
  const changes = entry.details?.changes;
  return changes && typeof changes === "object" ? (changes as Record<string, Change>) : {};
}

/** "a, b and c". */
function joinPhrases(phrases: string[]): string {
  if (phrases.length <= 1) return phrases.join("");
  return `${phrases.slice(0, -1).join(", ")} and ${phrases[phrases.length - 1]}`;
}

const asRole = (role: unknown): string => (text(role) ? ` as ${text(role)}` : "");

function userUpdateSentence(entry: SuperAdminActivityEntry): string {
  const who = personName(entry.target.label);
  const changes = changesOf(entry);
  const fromTo = (change: Change) =>
    `from ${text(change.from) ?? "empty"} to ${text(change.to) ?? "empty"}`;

  const phrases: string[] = [];
  if (changes.name) phrases.push(`first name ${fromTo(changes.name)}`);
  if (changes.surname) phrases.push(`last name ${fromTo(changes.surname)}`);
  if (changes.email) phrases.push(`email ${fromTo(changes.email)}`);
  if (changes.role) phrases.push(`role in ${organizationName(entry)} ${fromTo(changes.role)}`);

  return phrases.length
    ? `Changed ${who}'s ${joinPhrases(phrases)}`
    : `Changed the details of ${who}`;
}

function monitoringSentence(entry: SuperAdminActivityEntry): string {
  const changes = changesOf(entry);
  const fields = Object.keys(changes);
  if (fields.length === 1 && changes.enabled) {
    return changes.enabled.to ? "Turned monitoring on" : "Turned monitoring off";
  }
  const names: Record<string, string> = {
    enabled: "on or off",
    otlp_endpoint: "observability URL",
    deployment_name: "deployment name",
  };
  const changed = fields.map((field) => names[field] ?? field);
  return changed.length
    ? `Changed the monitoring ${joinPhrases(changed)}`
    : "Changed the monitoring settings";
}

/** "user.password_reset" with no case below: "User password reset: Jane Doe". */
function fallbackSentence(entry: SuperAdminActivityEntry): string {
  const label =
    ACTIVITY_ACTION_LABELS[entry.action] ??
    entry.action.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  const target = entry.target.label ? personName(entry.target.label) : null;
  return target ? `${label}: ${target}` : label;
}

export function activitySentence(entry: SuperAdminActivityEntry): string {
  const details = entry.details ?? {};
  const org = organizationName(entry);
  const who = personName(entry.target.label);

  switch (entry.action) {
    case "organization.create":
      return `Created organization ${org}`;
    case "organization.create_with_user": {
      const user = personName(text(details.user));
      if (details.mode === "invite") {
        return `Created organization ${org} and invited ${user}${asRole(details.role)}`;
      }
      return details.existing_account
        ? `Created organization ${org} and added ${user}${asRole(details.role)}`
        : `Created organization ${org} with ${user}${asRole(details.role)}`;
    }
    case "organization.update": {
      const changes = changesOf(entry);
      if (changes.name && changes.logo) {
        return `Renamed organization ${text(changes.name.from) ?? org} to ${text(changes.name.to) ?? org} and changed its logo`;
      }
      if (changes.name) {
        return `Renamed organization ${text(changes.name.from) ?? org} to ${text(changes.name.to) ?? org}`;
      }
      return `Changed the logo of ${org}`;
    }
    case "organization.delete": {
      const removed = Number(details.users_removed) || 0;
      if (removed === 0) return `Deleted organization ${org}`;
      return `Deleted organization ${org} and removed ${removed} ${removed === 1 ? "user" : "users"}`;
    }
    case "user.invite":
      return `Invited ${who} to ${org}${asRole(details.role)}${details.email_sent === false ? " (email not sent)" : ""}`;
    case "user.create":
      return details.existing_account
        ? `Added ${who} to ${org}${asRole(details.role)}`
        : `Created user ${who} in ${org}${asRole(details.role)}`;
    case "user.update":
      return userUpdateSentence(entry);
    case "user.remove_from_organization":
      return details.account_deleted
        ? `Removed ${who} from ${org} and deleted their account`
        : `Removed ${who} from ${org}`;
    case "user.delete":
      return `Deleted the account of ${who}`;
    case "monitoring.update":
      return monitoringSentence(entry);
    case "monitoring.token_generate":
      return entry.target.label
        ? `Generated a monitoring token for ${entry.target.label}`
        : "Generated a monitoring token";
    case "super_admin.grant":
      return `Made ${who} a super admin`;
    case "super_admin.revoke":
      return `Removed super admin access from ${who}`;
    default:
      return fallbackSentence(entry);
  }
}
