/**
 * Readable sentences for super admin activity entries.
 *
 * The server stores what happened (action key, target, organization, details);
 * this turns it into "Changed Jane Doe's role in Acme from Editor to Admin".
 * A new action needs a label in ACTIVITY_ACTION_LABELS and a case below; an
 * action this file does not know yet still reads sensibly (fallbackSentence).
 *
 * Every sentence is a whole English template with {placeholders}, translated
 * with `t` and then filled (see i18n/fill.ts), so other languages can reorder
 * the words around the names. Each template needs a de, fr and es entry in
 * i18n/modules/superAdmin.ts.
 */

import type {
  SuperAdminActivityChannel,
  SuperAdminActivityEntry,
} from "../../../../domain/types/SuperAdminActivity";
import { fill } from "../../../../i18n/fill";

/** The page passes useTranslation's `t`; without one the English template is used. */
export type Translate = (key: string) => string;
const english: Translate = (key) => key;

/** Filter labels, in the order the filter lists them. */
export const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  "organization.create": "Organization created",
  "organization.create_with_user": "Organization created with first user",
  "organization.update": "Organization changed",
  "organization.delete": "Organization deleted",
  "user.invite": "User invited",
  "user.invite_resend": "Invitation resent",
  "user.invite_revoke": "Invitation revoked",
  "user.create": "User created",
  "user.update": "User changed",
  "user.remove_from_organization": "User removed from organization",
  "user.delete": "User deleted",
  "user.reset_link": "Reset link created",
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
type Values = Record<string, string | number>;

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** "Jane Doe <jane@acme.com>" reads as "Jane Doe" in a sentence. */
export function personName(label: string | null | undefined, t: Translate = english): string {
  if (!label) return t("a user");
  const match = /^(.*\S)\s*<[^>]+>$/.exec(label);
  return match ? match[1] : label;
}

function organizationName(entry: SuperAdminActivityEntry, t: Translate): string {
  const { organization } = entry;
  if (organization?.name) return organization.name;
  if (organization?.id) return fill(t("organization {id}"), { id: organization.id });
  return t("an organization");
}

function changesOf(entry: SuperAdminActivityEntry): Record<string, Change> {
  const changes = entry.details?.changes;
  return changes && typeof changes === "object" ? (changes as Record<string, Change>) : {};
}

/** "a, b and c". */
function joinPhrases(phrases: string[], t: Translate): string {
  if (phrases.length <= 1) return phrases.join("");
  return fill(t("{list} and {last}"), {
    list: phrases.slice(0, -1).join(", "),
    last: phrases[phrases.length - 1],
  });
}

/** The template with "as {role}" when a role was recorded, the plain one otherwise. */
function withRole(
  t: Translate,
  [plain, asRole]: [string, string],
  values: Values,
  role: unknown,
): string {
  const name = text(role);
  return name ? fill(t(asRole), { ...values, role: name }) : fill(t(plain), values);
}

function userUpdateSentence(entry: SuperAdminActivityEntry, t: Translate): string {
  const who = personName(entry.target.label, t);
  const changes = changesOf(entry);
  const fromTo = (template: string, change: Change, extra: Values = {}) =>
    fill(t(template), {
      ...extra,
      from: text(change.from) ?? t("empty"),
      to: text(change.to) ?? t("empty"),
    });

  const phrases: string[] = [];
  if (changes.name) phrases.push(fromTo("first name from {from} to {to}", changes.name));
  if (changes.surname) phrases.push(fromTo("last name from {from} to {to}", changes.surname));
  if (changes.email) phrases.push(fromTo("email from {from} to {to}", changes.email));
  if (changes.role) {
    phrases.push(
      fromTo("role in {org} from {from} to {to}", changes.role, {
        org: organizationName(entry, t),
      }),
    );
  }

  return phrases.length
    ? fill(t("Changed {user}'s {changes}"), { user: who, changes: joinPhrases(phrases, t) })
    : fill(t("Changed the details of {user}"), { user: who });
}

const MONITORING_FIELDS: Record<string, string> = {
  enabled: "on or off",
  otlp_endpoint: "observability URL",
  deployment_name: "deployment name",
};

function monitoringSentence(entry: SuperAdminActivityEntry, t: Translate): string {
  const changes = changesOf(entry);
  const fields = Object.keys(changes);
  if (fields.length === 1 && changes.enabled) {
    return t(changes.enabled.to ? "Turned monitoring on" : "Turned monitoring off");
  }
  const changed = fields.map((field) =>
    MONITORING_FIELDS[field] ? t(MONITORING_FIELDS[field]) : field,
  );
  return changed.length
    ? fill(t("Changed the monitoring {fields}"), { fields: joinPhrases(changed, t) })
    : t("Changed the monitoring settings");
}

/** The filter label of an action, translated; an unknown key reads as words. */
export function actionLabel(action: string, t: Translate = english): string {
  const label = ACTIVITY_ACTION_LABELS[action];
  return label ? t(label) : action.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export function activitySentence(entry: SuperAdminActivityEntry, t: Translate = english): string {
  const details = entry.details ?? {};
  const org = organizationName(entry, t);
  const who = personName(entry.target.label, t);
  const say = (template: string, values: Values = {}) => fill(t(template), values);

  switch (entry.action) {
    case "organization.create":
      return say("Created organization {org}", { org });
    case "organization.create_with_user": {
      const values = { org, user: personName(text(details.user), t) };
      if (details.mode === "invite") {
        return withRole(
          t,
          [
            "Created organization {org} and invited {user}",
            "Created organization {org} and invited {user} as {role}",
          ],
          values,
          details.role,
        );
      }
      return details.existing_account
        ? withRole(
            t,
            [
              "Created organization {org} and added {user}",
              "Created organization {org} and added {user} as {role}",
            ],
            values,
            details.role,
          )
        : withRole(
            t,
            [
              "Created organization {org} with {user}",
              "Created organization {org} with {user} as {role}",
            ],
            values,
            details.role,
          );
    }
    case "organization.update": {
      const changes = changesOf(entry);
      if (!changes.name) return say("Changed the logo of {org}", { org });
      const names = { from: text(changes.name.from) ?? org, to: text(changes.name.to) ?? org };
      return changes.logo
        ? say("Renamed organization {from} to {to} and changed its logo", names)
        : say("Renamed organization {from} to {to}", names);
    }
    case "organization.delete": {
      const count = Number(details.users_removed) || 0;
      if (count === 0) return say("Deleted organization {org}", { org });
      return count === 1
        ? say("Deleted organization {org} and removed 1 user", { org })
        : say("Deleted organization {org} and removed {count} users", { org, count });
    }
    case "user.invite": {
      const invited = withRole(
        t,
        ["Invited {user} to {org}", "Invited {user} to {org} as {role}"],
        { user: who, org },
        details.role,
      );
      return details.email_sent === false ? `${invited} ${t("(email not sent)")}` : invited;
    }
    case "user.invite_resend": {
      const resent = say("Resent {user}'s invitation to {org}", { user: who, org });
      return details.email_sent === false ? `${resent} ${t("(email not sent)")}` : resent;
    }
    case "user.invite_revoke":
      return say("Revoked {user}'s invitation to {org}", { user: who, org });
    case "user.create":
      return details.existing_account
        ? withRole(
            t,
            ["Added {user} to {org}", "Added {user} to {org} as {role}"],
            { user: who, org },
            details.role,
          )
        : withRole(
            t,
            ["Created user {user} in {org}", "Created user {user} in {org} as {role}"],
            { user: who, org },
            details.role,
          );
    case "user.update":
      return userUpdateSentence(entry, t);
    case "user.remove_from_organization":
      return details.account_deleted
        ? say("Removed {user} from {org} and deleted their account", { user: who, org })
        : say("Removed {user} from {org}", { user: who, org });
    case "user.delete":
      return say("Deleted the account of {user}", { user: who });
    case "user.reset_link": {
      const created = say("Created a password reset link for {user}", { user: who });
      return details.email_sent === false ? `${created} ${t("(email not sent)")}` : created;
    }
    case "monitoring.update":
      return monitoringSentence(entry, t);
    case "monitoring.token_generate":
      return entry.target.label
        ? say("Generated a monitoring token for {deployment}", { deployment: entry.target.label })
        : say("Generated a monitoring token");
    case "super_admin.grant":
      return say("Made {user} a super admin", { user: who });
    case "super_admin.revoke":
      return say("Removed super admin access from {user}", { user: who });
    default: {
      // "user.password_reset" with no case above: "User password reset: Jane Doe".
      const label = actionLabel(entry.action, t);
      return entry.target.label ? `${label}: ${who}` : label;
    }
  }
}
