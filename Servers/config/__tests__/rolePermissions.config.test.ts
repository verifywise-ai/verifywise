/**
 * @file rolePermissions.config.test.ts
 * @description Parity tests for the built-in role permission matrix (issue #4588).
 *
 * The built-in matrix must reproduce the legacy hardcoded role-name
 * allowlists exactly, so the five built-in roles (Admin, Editor, Reviewer,
 * Auditor, SuperAdmin) behave identically before and after the migration
 * from `authorize(["Admin", ...])` literals to `authorize(<permission key>)`.
 *
 * Two layers of protection:
 *   1. Structural — every catalog entry has metadata and only names known
 *      built-in roles in its legacy allowlist.
 *   2. Behavioral — the effective permission set of each built-in role is
 *      asserted explicitly against the tiers the legacy literals encoded.
 */

import {
  ALL_PERMISSION_KEYS,
  BUILTIN_ROLE_NAMES,
  BUILTIN_ROLE_PERMISSIONS,
  CUSTOM_ROLE_ONLY_PERMISSIONS,
  ROLE_PERMISSIONS,
  type PermissionKey,
} from "../rolePermissions.config";

const BUILTIN_ROLES = ["Admin", "Editor", "Reviewer", "Auditor", "SuperAdmin"] as const;

/** Keys whose legacy allowlist grants access to `role` — mirrors old includes(). */
function keysFor(role: string): Set<PermissionKey> {
  return new Set(
    ALL_PERMISSION_KEYS.filter((key) =>
      (ROLE_PERMISSIONS[key].legacyRoles as readonly string[]).includes(role),
    ),
  );
}

describe("ROLE_PERMISSIONS catalog", () => {
  it("has entries with module, description and, unless custom roles only, a legacy allowlist", () => {
    for (const key of ALL_PERMISSION_KEYS) {
      const meta = ROLE_PERMISSIONS[key];
      expect(meta.module.length).toBeGreaterThan(0);
      expect(meta.description.length).toBeGreaterThan(0);
      expect({ key, noBuiltinRole: meta.legacyRoles.length === 0 }).toEqual({
        key,
        noBuiltinRole: CUSTOM_ROLE_ONLY_PERMISSIONS.has(key),
      });
    }
  });

  it("only references known built-in roles in legacy allowlists", () => {
    for (const key of ALL_PERMISSION_KEYS) {
      for (const role of ROLE_PERMISSIONS[key].legacyRoles) {
        expect(BUILTIN_ROLE_NAMES.has(role)).toBe(true);
      }
    }
  });
});

describe("BUILTIN_ROLE_PERMISSIONS — legacy parity", () => {
  it("covers exactly the five built-in roles", () => {
    expect(Object.keys(BUILTIN_ROLE_PERMISSIONS).sort()).toEqual([...BUILTIN_ROLES].sort());
  });

  it("grants each built-in role exactly the permissions its legacy allowlists encoded", () => {
    for (const role of BUILTIN_ROLES) {
      expect(BUILTIN_ROLE_PERMISSIONS[role]).toEqual(keysFor(role));
    }
  });

  it("Admin holds every permission outside the custom-role-only set", () => {
    expect(BUILTIN_ROLE_PERMISSIONS["Admin"]).toEqual(
      new Set(ALL_PERMISSION_KEYS.filter((key) => !CUSTOM_ROLE_ONLY_PERMISSIONS.has(key))),
    );
  });

  it("Editor holds exactly the edit, contributor and reader tiers", () => {
    const expected = ALL_PERMISSION_KEYS.filter((key) => {
      const roles = ROLE_PERMISSIONS[key].legacyRoles;
      return roles.includes("Editor");
    });
    expect(BUILTIN_ROLE_PERMISSIONS["Editor"]).toEqual(new Set(expected));
    // And none of those are admin/super-tier keys.
    for (const key of expected) {
      expect(ROLE_PERMISSIONS[key].legacyRoles).not.toContain("SuperAdmin");
      expect(ROLE_PERMISSIONS[key].legacyRoles).not.toEqual(["Admin"]);
    }
  });

  it("Reviewer holds only contributor and reader-tier permissions", () => {
    const expected = ALL_PERMISSION_KEYS.filter((key) =>
      ROLE_PERMISSIONS[key].legacyRoles.includes("Reviewer"),
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(BUILTIN_ROLE_PERMISSIONS["Reviewer"]).toEqual(new Set(expected));
  });

  it("only Admin and Editor may classify a use case", () => {
    expect(keysFor("Admin").has("useCase.classify")).toBe(true);
    expect(keysFor("Editor").has("useCase.classify")).toBe(true);
    expect(keysFor("Reviewer").has("useCase.classify")).toBe(false);
    expect(keysFor("Auditor").has("useCase.classify")).toBe(false);
  });

  it("Auditor holds only reader-tier permissions", () => {
    const expected = ALL_PERMISSION_KEYS.filter((key) =>
      ROLE_PERMISSIONS[key].legacyRoles.includes("Auditor"),
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(BUILTIN_ROLE_PERMISSIONS["Auditor"]).toEqual(new Set(expected));
  });

  it("SuperAdmin holds only the legacy Admin+SuperAdmin allowlists", () => {
    const expected = ALL_PERMISSION_KEYS.filter((key) =>
      ROLE_PERMISSIONS[key].legacyRoles.includes("SuperAdmin"),
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(BUILTIN_ROLE_PERMISSIONS["SuperAdmin"]).toEqual(new Set(expected));
  });
});

describe("keys added for issue #5314 — same built-in roles as the lists they replaced", () => {
  // Server routes that used authorize([...role names]) and the client's
  // role-name allowlists (Clients/src/application/constants/permissions.ts)
  // moved to these keys. Each must be held by exactly the old roles.
  it.each([
    ["riskLinks.admin", ["Admin", "SuperAdmin"]],
    ["riskLinks.edit", ["Admin", "Editor"]],
    ["riskLinks.review", ["Admin", "Editor", "Reviewer"]],
    ["evidence.admin", ["Admin"]],
    ["useCase.members", ["Admin"]],
    ["framework.edit", ["Admin", "Editor"]],
    ["framework.audit", ["Admin", "Auditor", "Editor"]],
    ["postMarketMonitoring.edit", ["Admin", "Editor"]],
    ["evals.edit", ["Admin", "Editor"]],
    ["mrm.signoff", ["Admin", "Editor", "Reviewer"]],
    ["apiKeys.admin", ["Admin"]],
    ["incident.create", ["Admin", "Editor"]],
    ["incident.delete", ["Admin"]],
    ["readiness.admin", ["Admin"]],
    ["automation.edit", ["Admin", "Editor"]],
  ])("%s is held by %j", (key, roles) => {
    const holders = BUILTIN_ROLES.filter((role) =>
      BUILTIN_ROLE_PERMISSIONS[role].has(key as PermissionKey),
    );
    expect([...holders].sort()).toEqual([...roles].sort());
  });
});

// Not parity: a deliberate change (2026-11). incident.edit was Admin, Editor
// and Reviewer and covered approval too, because Reviewers record approval in
// the incident drawer. Approval moved to incident.approve (Admin, Reviewer);
// incident.edit is now Admin and Editor. legacyRoles records the new lists,
// so the parity tests above hold by construction; this block pins the change
// itself, and what each built-in role gained or lost.
describe("incident approval split out of incident.edit", () => {
  const holders = (key: PermissionKey) =>
    BUILTIN_ROLES.filter((role) => BUILTIN_ROLE_PERMISSIONS[role].has(key)).sort();

  it("incident.edit is Admin and Editor (Reviewer removed)", () => {
    expect(holders("incident.edit")).toEqual(["Admin", "Editor"]);
  });

  it("incident.approve is Admin and Reviewer", () => {
    expect(holders("incident.approve")).toEqual(["Admin", "Reviewer"]);
    expect(ROLE_PERMISSIONS["incident.approve"].module).toBe("Incidents");
  });

  it("Reviewers keep approval and lose editing; Editors keep editing and never approve", () => {
    expect(BUILTIN_ROLE_PERMISSIONS["Reviewer"].has("incident.approve")).toBe(true);
    expect(BUILTIN_ROLE_PERMISSIONS["Reviewer"].has("incident.edit")).toBe(false);
    expect(BUILTIN_ROLE_PERMISSIONS["Editor"].has("incident.edit")).toBe(true);
    expect(BUILTIN_ROLE_PERMISSIONS["Editor"].has("incident.approve")).toBe(false);
  });

  it("Auditors and pure super admins hold neither", () => {
    for (const role of ["Auditor", "SuperAdmin"]) {
      expect(BUILTIN_ROLE_PERMISSIONS[role].has("incident.edit")).toBe(false);
      expect(BUILTIN_ROLE_PERMISSIONS[role].has("incident.approve")).toBe(false);
    }
  });
});

// New keys, no legacy allowlist. Reviewers hold neither, Editors cannot read
// other people's drafts, and Auditors read without writing.
describe("agent skill permissions", () => {
  it.each([
    ["agentSkill.write", ["Admin", "Editor"]],
    ["agentSkill.audit", ["Admin", "Auditor"]],
  ])("%s is held by exactly %j", (key, roles) => {
    const holders = BUILTIN_ROLES.filter((role) =>
      BUILTIN_ROLE_PERMISSIONS[role].has(key as PermissionKey),
    );
    expect([...holders].sort()).toEqual(roles);
    expect(ROLE_PERMISSIONS[key as PermissionKey]?.module).toBe("Agent skills");
  });
});

// New key, no legacy allowlist.
describe("webhooks.admin", () => {
  it("is held by Admins only, and can be granted to a custom role", () => {
    const holders = BUILTIN_ROLES.filter((role) =>
      BUILTIN_ROLE_PERMISSIONS[role].has("webhooks.admin"),
    );
    expect(holders).toEqual(["Admin"]);
    expect(CUSTOM_ROLE_ONLY_PERMISSIONS.has("webhooks.admin")).toBe(false);
  });
});

describe("permissions only a custom role can hold", () => {
  // Exactly one. Adding another takes Admins out of something, so it has to be
  // decided, here as well as in the catalog.
  it("is the reading of original AI Gateway prompts and nothing else", () => {
    expect([...CUSTOM_ROLE_ONLY_PERMISSIONS]).toEqual(["gatewayRawPrompts.read"]);
    expect(ROLE_PERMISSIONS["gatewayRawPrompts.read"]).toEqual({
      module: "AI Gateway",
      description: "Read original AI Gateway prompts",
      legacyRoles: [],
    });
  });

  it.each(BUILTIN_ROLES)("%s does not hold it", (role) => {
    for (const key of CUSTOM_ROLE_ONLY_PERMISSIONS) {
      expect(BUILTIN_ROLE_PERMISSIONS[role].has(key)).toBe(false);
    }
  });
});
