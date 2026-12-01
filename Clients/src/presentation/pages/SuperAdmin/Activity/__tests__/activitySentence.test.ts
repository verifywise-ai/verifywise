import { describe, it, expect } from "vitest";
import {
  ACTIVITY_ACTION_LABELS,
  actionLabel,
  activitySentence,
  personName,
} from "../activitySentence";
import type { SuperAdminActivityEntry } from "../../../../../domain/types/SuperAdminActivity";
import { de, es, fr } from "../../../../../i18n/modules/superAdmin";

const entry = (overrides: Partial<SuperAdminActivityEntry>): SuperAdminActivityEntry => ({
  id: 1,
  createdAt: "2026-11-29T10:00:00.000Z",
  action: "organization.create",
  channel: "console",
  actor: { userId: 7, name: "Root User", email: "root@acme.com" },
  target: { type: "organization", id: 2, label: "Acme" },
  organization: { id: 2, name: "Acme" },
  details: {},
  ...overrides,
});
const user = { type: "user", id: 9, label: "Jane Doe <jane@acme.com>" };

describe("activitySentence", () => {
  it.each<[string, Partial<SuperAdminActivityEntry>, string]>([
    ["organization.create", {}, "Created organization Acme"],
    [
      "organization.create_with_user (direct)",
      {
        action: "organization.create_with_user",
        details: { mode: "direct", user: "Ann Lee <a@acme.com>", role: "Admin" },
      },
      "Created organization Acme with Ann Lee as Admin",
    ],
    [
      "organization.create_with_user (invite)",
      {
        action: "organization.create_with_user",
        details: { mode: "invite", user: "Ann Lee <a@acme.com>", role: "Admin" },
      },
      "Created organization Acme and invited Ann Lee as Admin",
    ],
    [
      "organization.update (rename)",
      {
        action: "organization.update",
        details: { changes: { name: { from: "Acme", to: "Acme Corp" } } },
      },
      "Renamed organization Acme to Acme Corp",
    ],
    [
      "organization.update (logo)",
      { action: "organization.update", details: { changes: { logo: { changed: true } } } },
      "Changed the logo of Acme",
    ],
    [
      "organization.delete",
      { action: "organization.delete", details: { users_removed: 3 } },
      "Deleted organization Acme and removed 3 users",
    ],
    [
      "user.invite",
      { action: "user.invite", target: user, details: { role: "Editor", email_sent: false } },
      "Invited Jane Doe to Acme as Editor (email not sent)",
    ],
    [
      "user.invite_resend",
      { action: "user.invite_resend", target: user, details: { role: "Editor", email_sent: true } },
      "Resent Jane Doe's invitation to Acme",
    ],
    [
      "user.invite_resend (email not sent)",
      { action: "user.invite_resend", target: user, details: { email_sent: false } },
      "Resent Jane Doe's invitation to Acme (email not sent)",
    ],
    [
      "user.invite_revoke",
      { action: "user.invite_revoke", target: user, details: { role: "Editor" } },
      "Revoked Jane Doe's invitation to Acme",
    ],
    [
      "user.reset_link",
      { action: "user.reset_link", target: user, details: { email_sent: true } },
      "Created a password reset link for Jane Doe",
    ],
    [
      "user.reset_link (email not sent)",
      { action: "user.reset_link", target: user, details: { email_sent: false } },
      "Created a password reset link for Jane Doe (email not sent)",
    ],
    [
      "user.create",
      { action: "user.create", target: user, details: { role: "Editor" } },
      "Created user Jane Doe in Acme as Editor",
    ],
    [
      "user.create (existing account)",
      { action: "user.create", target: user, details: { role: "Editor", existing_account: true } },
      "Added Jane Doe to Acme as Editor",
    ],
    [
      "user.update (role)",
      {
        action: "user.update",
        target: user,
        details: { changes: { role: { from: "Editor", to: "Admin" } } },
      },
      "Changed Jane Doe's role in Acme from Editor to Admin",
    ],
    [
      "user.update (several fields)",
      {
        action: "user.update",
        target: user,
        details: {
          changes: {
            name: { from: "Jane", to: "Janet" },
            email: { from: "jane@acme.com", to: "janet@acme.com" },
            role: { from: "Editor", to: "Admin" },
          },
        },
      },
      "Changed Jane Doe's first name from Jane to Janet, email from jane@acme.com to janet@acme.com and role in Acme from Editor to Admin",
    ],
    [
      "user.remove_from_organization",
      { action: "user.remove_from_organization", target: user, details: { account_deleted: true } },
      "Removed Jane Doe from Acme and deleted their account",
    ],
    [
      "user.delete",
      { action: "user.delete", target: user, organization: null },
      "Deleted the account of Jane Doe",
    ],
    [
      "monitoring.update (on)",
      {
        action: "monitoring.update",
        organization: null,
        details: { changes: { enabled: { from: false, to: true } } },
      },
      "Turned monitoring on",
    ],
    [
      "monitoring.update (fields)",
      {
        action: "monitoring.update",
        organization: null,
        details: { changes: { otlp_endpoint: {}, deployment_name: {} } },
      },
      "Changed the monitoring observability URL and deployment name",
    ],
    [
      "monitoring.token_generate",
      {
        action: "monitoring.token_generate",
        organization: null,
        target: { type: "monitoring", id: null, label: "prod" },
      },
      "Generated a monitoring token for prod",
    ],
    [
      "super_admin.grant",
      { action: "super_admin.grant", target: user },
      "Made Jane Doe a super admin",
    ],
    [
      "super_admin.revoke",
      { action: "super_admin.revoke", target: user },
      "Removed super admin access from Jane Doe",
    ],
  ])("%s", (_name, overrides, expected) => {
    expect(activitySentence(entry(overrides))).toBe(expected);
  });

  it("reads an action it does not know yet", () => {
    expect(activitySentence(entry({ action: "user.password_reset_link", target: user }))).toBe(
      "User password reset link: Jane Doe",
    );
  });

  it("names a deleted organization by its id when the name is missing", () => {
    expect(activitySentence(entry({ organization: { id: 4, name: null } }))).toBe(
      "Created organization organization 4",
    );
  });

  it("personName drops the email", () => {
    expect(personName("Jane Doe <jane@acme.com>")).toBe("Jane Doe");
    expect(personName("jane@acme.com")).toBe("jane@acme.com");
    expect(personName(null)).toBe("a user");
  });
});

describe("activitySentence translations", () => {
  const german = (key: string) => de[key] ?? key;

  it("translates the template and fills in the names", () => {
    expect(
      activitySentence(
        entry({
          action: "user.update",
          target: user,
          details: { changes: { role: { from: "Editor", to: "Admin" } } },
        }),
        german,
      ),
    ).toBe("Bei Jane Doe geändert: Rolle in Acme von Editor zu Admin");
    expect(
      activitySentence(
        entry({
          action: "user.invite",
          target: user,
          details: { role: "Editor", email_sent: false },
        }),
        german,
      ),
    ).toBe("Jane Doe als Editor zu Acme eingeladen (E-Mail nicht gesendet)");
    expect(actionLabel("user.delete", german)).toBe("Benutzer gelöscht");
  });

  it("has a de, fr and es entry for every template it can use", () => {
    const used = new Set<string>();
    const record = (key: string) => {
      used.add(key);
      return key;
    };
    const changes = (keys: string[]) =>
      Object.fromEntries(keys.map((key) => [key, { from: "", to: "x" }]));
    const cases: Partial<SuperAdminActivityEntry>[] = [
      {},
      { organization: { id: 4, name: null } },
      { organization: null },
      ...["invite", "direct"].flatMap((mode) =>
        [true, false].flatMap((existing_account) =>
          [undefined, "Admin"].map((role) => ({
            action: "organization.create_with_user",
            details: { mode, existing_account, role },
          })),
        ),
      ),
      { action: "organization.update", details: { changes: changes(["name", "logo"]) } },
      { action: "organization.update", details: { changes: changes(["name"]) } },
      { action: "organization.update", details: { changes: changes(["logo"]) } },
      ...[0, 1, 2].map((users_removed) => ({
        action: "organization.delete",
        details: { users_removed },
      })),
      ...[undefined, "Editor"].flatMap((role) => [
        { action: "user.invite", details: { role, email_sent: false } },
        { action: "user.create", details: { role } },
        { action: "user.create", details: { role, existing_account: true } },
      ]),
      {
        action: "user.update",
        details: { changes: changes(["name", "surname", "email", "role"]) },
      },
      { action: "user.update" },
      { action: "user.remove_from_organization", details: { account_deleted: true } },
      { action: "user.remove_from_organization" },
      { action: "user.delete", target: { type: "user", id: 9, label: null } },
      { action: "user.invite_resend", details: { email_sent: false } },
      { action: "user.invite_revoke" },
      { action: "user.reset_link", details: { email_sent: false } },
      { action: "monitoring.update", details: { changes: { enabled: { to: true } } } },
      { action: "monitoring.update", details: { changes: { enabled: { to: false } } } },
      {
        action: "monitoring.update",
        details: { changes: changes(["enabled", "otlp_endpoint", "deployment_name"]) },
      },
      { action: "monitoring.update" },
      { action: "monitoring.token_generate" },
      {
        action: "monitoring.token_generate",
        target: { type: "monitoring", id: null, label: null },
      },
      { action: "super_admin.grant" },
      { action: "super_admin.revoke" },
    ];
    cases.forEach((overrides) => activitySentence(entry(overrides), record));
    Object.keys(ACTIVITY_ACTION_LABELS).forEach((action) => actionLabel(action, record));

    expect(used.size).toBeGreaterThan(50);
    for (const [lang, dictionary] of Object.entries({ de, fr, es })) {
      const missing = [...used].filter((key) => !(key in dictionary));
      expect(missing, lang).toEqual([]);
    }
  });
});
