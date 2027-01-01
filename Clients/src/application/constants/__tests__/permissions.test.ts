import {
  BUILTIN_UI_PERMISSIONS,
  canWithPermissions,
  isUiPermissionKey,
  type UiPermissionKey,
} from "../permissions";
// The server's catalog is plain data with no imports, so the client test reads
// it directly: the UI's stand-in table must never drift from what the server
// grants the built-in roles.
import {
  BUILTIN_ROLE_PERMISSIONS,
  ROLE_PERMISSIONS,
} from "../../../../../Servers/config/rolePermissions.config";

const BUILTIN_ROLES = ["Admin", "Editor", "Reviewer", "Auditor", "SuperAdmin"] as const;
const UI_KEYS = Object.keys(BUILTIN_UI_PERMISSIONS) as UiPermissionKey[];
const sorted = (roles: readonly string[]) => [...roles].sort();

/**
 * The role-name table the UI gated on before issue #5314, verbatim (only the
 * entries that were in use), with the permission key each entry moved to.
 * `key: null` marks the gates that stay on the role name, and why.
 */
const LEGACY_ALLOWED_ROLES: Array<{
  gate: string;
  roles: string[];
  key: UiPermissionKey | null;
}> = [
  { gate: "projects.create", roles: ["Admin", "Editor"], key: "useCase.edit" },
  { gate: "projects.edit", roles: ["Admin", "Editor"], key: "useCase.edit" },
  { gate: "projects.delete", roles: ["Admin", "Editor"], key: "useCase.edit" },
  // Project form members field: moved to a key. Settings > Team and the
  // "Manage team" command used the same entry but stay Admin by role name:
  // the server's user edits check the role name too.
  { gate: "projects.editTeamMembers", roles: ["Admin"], key: "useCase.members" },
  { gate: "projects.classify", roles: ["Admin", "Editor"], key: "useCase.classify" },
  { gate: "projectRisks.create", roles: ["Admin", "Editor"], key: "risks.edit" },
  { gate: "projectRisks.edit", roles: ["Admin", "Editor"], key: "risks.edit" },
  { gate: "projectRisks.delete", roles: ["Admin", "Editor"], key: "risks.edit" },
  { gate: "vendors.create", roles: ["Admin", "Editor"], key: "vendor.edit" },
  { gate: "vendors.edit", roles: ["Admin", "Editor"], key: "vendor.edit" },
  { gate: "vendors.delete", roles: ["Admin", "Editor"], key: "vendor.edit" },
  { gate: "frameworks.edit", roles: ["Admin", "Editor"], key: "framework.edit" },
  { gate: "frameworks.manage", roles: ["Admin", "Editor"], key: "framework.edit" },
  { gate: "frameworks.audit", roles: ["Admin", "Editor", "Auditor"], key: "framework.audit" },
  { gate: "organizations.create", roles: ["Admin"], key: "organization.admin" },
  { gate: "organizations.edit", roles: ["Admin"], key: "organization.admin" },
  { gate: "training.create", roles: ["Admin", "Editor"], key: "training.edit" },
  { gate: "training.edit", roles: ["Admin", "Editor"], key: "training.edit" },
  { gate: "training.delete", roles: ["Admin"], key: "training.admin" },
  { gate: "policies.create", roles: ["Admin", "Editor"], key: "policy.edit" },
  { gate: "policies.edit", roles: ["Admin", "Editor"], key: "policy.edit" },
  { gate: "policies.delete", roles: ["Admin", "Editor"], key: "policy.edit" },
  { gate: "modelInventory.create", roles: ["Admin", "Editor"], key: "model.edit" },
  { gate: "modelInventory.edit", roles: ["Admin", "Editor"], key: "model.edit" },
  { gate: "modelInventory.delete", roles: ["Admin", "Editor"], key: "model.edit" },
  // Server: featureSettings.ctrl checks the role name, so no key.
  { gate: "features.manage", roles: ["Admin"], key: null },
  { gate: "apiKeys.view", roles: ["Admin"], key: "apiKeys.admin" },
  { gate: "apiKeys.manage", roles: ["Admin"], key: "apiKeys.admin" },
  { gate: "llmKeys.manage", roles: ["Admin"], key: "llmKeys.admin" },
  { gate: "evals.createProject", roles: ["Admin", "Editor"], key: "evals.edit" },
  { gate: "evals.editProject", roles: ["Admin", "Editor"], key: "evals.edit" },
  { gate: "evals.deleteProject", roles: ["Admin", "Editor"], key: "evals.edit" },
  { gate: "evals.createExperiment", roles: ["Admin", "Editor"], key: "evals.edit" },
  { gate: "evals.deleteExperiment", roles: ["Admin", "Editor"], key: "evals.edit" },
  { gate: "evals.createScorer", roles: ["Admin", "Editor"], key: "evals.edit" },
  { gate: "evals.editScorer", roles: ["Admin", "Editor"], key: "evals.edit" },
  { gate: "evals.deleteScorer", roles: ["Admin", "Editor"], key: "evals.edit" },
  { gate: "evals.uploadDataset", roles: ["Admin", "Editor"], key: "evals.edit" },
  { gate: "evals.deleteDataset", roles: ["Admin", "Editor"], key: "evals.edit" },
  // AI Gateway keys: the gateway checks the role name (require_admin).
  { gate: "evals.manageApiKeys", roles: ["Admin"], key: null },
  {
    gate: "postMarketMonitoring.edit",
    roles: ["Admin", "Editor"],
    key: "postMarketMonitoring.edit",
  },
];

/**
 * Per-screen role-name checks converted in the #5314 review follow-up, with
 * the built-in roles each one admitted. `superAdmin: true` marks the one key
 * a pure super admin also holds: the server always admitted them on those
 * routes, and the screens now say so too.
 */
const SCREEN_GATES: Array<{
  gate: string;
  roles: string[];
  key: UiPermissionKey;
  superAdmin?: boolean;
}> = [
  { gate: "RiskManagement bulk actions, RisksView", roles: ["Admin", "Editor"], key: "risks.edit" },
  {
    gate: "AI Detection finding status and suggested risk actions",
    roles: ["Admin", "Editor"],
    key: "aiDetection.edit",
  },
  {
    gate: "risk graph link and page, link scans and suggestions, vendor blast radius map",
    roles: ["Admin"],
    key: "riskLinks.admin",
    superAdmin: true,
  },
  {
    gate: "risk and vendor risk panels: link a risk, mark a parent change reviewed",
    roles: ["Admin", "Editor"],
    key: "riskLinks.edit",
  },
  {
    gate: "risk and vendor risk panels: confirm, dismiss, remove and restore links",
    roles: ["Admin", "Editor", "Reviewer"],
    key: "riskLinks.review",
  },
  { gate: "ModelInventory and Datasets create", roles: ["Admin", "Editor"], key: "model.edit" },
  { gate: "AIApps create", roles: ["Admin", "Editor"], key: "aiApp.edit" },
  { gate: "IncidentManagement create", roles: ["Admin", "Editor"], key: "incident.create" },
  // Until 2026-11 one key, incident.edit (Admin, Editor, Reviewer), covered
  // editing, approving and archiving. Approval is now its own key: Reviewers
  // approve but no longer edit or archive.
  { gate: "IncidentManagement edit and archive", roles: ["Admin", "Editor"], key: "incident.edit" },
  {
    gate: "IncidentManagement approval status and notes",
    roles: ["Admin", "Reviewer"],
    key: "incident.approve",
  },
  { gate: "Tasks create", roles: ["Admin", "Editor"], key: "task.edit" },
  {
    gate: "dataset bulk upload button",
    roles: ["Admin", "Editor"],
    key: "ext.datasetBulkUpload.edit",
  },
  {
    gate: "Extensions pages, Jira configuration, dashboard link",
    roles: ["Admin"],
    key: "extension.admin",
  },
  { gate: "dashboard approval workflows link", roles: ["Admin"], key: "approvalWorkflow.admin" },
  // Was Admin by role name on screen and Admin/SuperAdmin in the controller.
  {
    gate: "AI Trust Index settings page and sidebar entry",
    roles: ["Admin"],
    key: "aiTrustIndex.admin",
  },
  {
    gate: "Governance OS settings and enable prompts",
    roles: ["Admin"],
    key: "governanceOs.admin",
  },
  { gate: "Settings > Audit ledger tab", roles: ["Admin"], key: "auditLedger.admin" },
  { gate: "Settings > Custom fields tab and page", roles: ["Admin"], key: "customField.admin" },
  { gate: "Generate report", roles: ["Admin"], key: "reporting.admin" },
  {
    gate: "File manager upload (was: not Auditor)",
    roles: ["Admin", "Editor", "Reviewer"],
    key: "fileManager.contribute",
  },
  {
    gate: "File manager folders and bulk tagging (was MANAGE_ROLES)",
    roles: ["Admin", "Editor"],
    key: "file.edit",
  },
];

/** Keys that already gated through the old useHasPermission/useCanEditAiApps hooks. */
const PERMISSION_HOOK_KEYS: UiPermissionKey[] = [
  "agentDiscovery.admin",
  "ext.frameworkImport.edit",
  "groups.manage",
  "roles.manage",
  "logs.admin",
  "policyTemplate.edit",
  "intakeForm.edit",
  "aiApp.edit",
  "aiApp.admin",
];

/** Keys added after the move, gated with useCan from the start. */
const USE_CAN_KEYS: UiPermissionKey[] = [
  "readiness.admin",
  "automation.edit",
  "mrm.signoff",
  "agentSkill.write",
  "agentSkill.audit",
  "gatewayRawPrompts.read",
  "webhooks.admin",
];

describe("BUILTIN_UI_PERMISSIONS", () => {
  it.each(UI_KEYS)("%s is in the server catalog with the same built-in roles", (key) => {
    const meta = (ROLE_PERMISSIONS as Record<string, { legacyRoles: readonly string[] }>)[key];
    expect(meta).toBeDefined();
    expect(sorted(BUILTIN_UI_PERMISSIONS[key])).toEqual(sorted(meta.legacyRoles));
    // And the server's built-in matrix agrees, SuperAdmin included.
    const holders = BUILTIN_ROLES.filter((role) =>
      (BUILTIN_ROLE_PERMISSIONS[role] as ReadonlySet<string>).has(key),
    );
    expect(sorted(holders)).toEqual(sorted(BUILTIN_UI_PERMISSIONS[key]));
  });

  it.each(LEGACY_ALLOWED_ROLES.filter((e) => e.key !== null))(
    "old gate $gate -> $key keeps exactly $roles",
    ({ roles, key }) => {
      expect(sorted(BUILTIN_UI_PERMISSIONS[key as UiPermissionKey])).toEqual(sorted(roles));
    },
  );

  it.each(SCREEN_GATES)("screen gate $gate -> $key keeps $roles", ({ roles, key, superAdmin }) => {
    const orgRoles = BUILTIN_UI_PERMISSIONS[key].filter((role) => role !== "SuperAdmin");
    expect(sorted(orgRoles)).toEqual(sorted(roles));
    expect(BUILTIN_UI_PERMISSIONS[key].includes("SuperAdmin")).toBe(!!superAdmin);
  });

  it("uses every key at least once", () => {
    const used = new Set<UiPermissionKey | null>([
      ...LEGACY_ALLOWED_ROLES.map((e) => e.key),
      ...SCREEN_GATES.map((e) => e.key),
      ...PERMISSION_HOOK_KEYS,
      ...USE_CAN_KEYS,
    ]);
    expect(UI_KEYS.filter((key) => !used.has(key))).toEqual([]);
  });

  it("gives no built-in role the reading of original prompts, loaded or not", () => {
    expect(BUILTIN_UI_PERMISSIONS["gatewayRawPrompts.read"]).toEqual([]);
    for (const role of BUILTIN_ROLES) {
      expect(canWithPermissions("gatewayRawPrompts.read", undefined, role)).toBe(false);
    }
    expect(
      canWithPermissions("gatewayRawPrompts.read", ["gatewayRawPrompts.read"], "Risk team"),
    ).toBe(true);
  });

  it("recognises its own keys only", () => {
    expect(isUiPermissionKey("useCase.edit")).toBe(true);
    expect(isUiPermissionKey("projects.edit")).toBe(false);
    expect(isUiPermissionKey("toString")).toBe(false);
  });
});

describe("canWithPermissions", () => {
  it("answers from the loaded list, for built-in and custom roles alike", () => {
    expect(canWithPermissions("vendor.edit", ["vendor.edit"], "Risk team")).toBe(true);
    expect(canWithPermissions("vendor.edit", [], "Risk team")).toBe(false);
    // The loaded list wins over the role name.
    expect(canWithPermissions("vendor.edit", [], "Admin")).toBe(false);
  });

  it("falls back to the built-in matrix while the list is not loaded", () => {
    expect(canWithPermissions("vendor.edit", undefined, "Editor")).toBe(true);
    expect(canWithPermissions("vendor.edit", undefined, "Auditor")).toBe(false);
    expect(canWithPermissions("framework.audit", undefined, "Auditor")).toBe(true);
  });

  it("denies a custom role (or no role) until its list has loaded", () => {
    expect(canWithPermissions("vendor.edit", undefined, "Risk team")).toBe(false);
    expect(canWithPermissions("vendor.edit", undefined, "")).toBe(false);
    expect(canWithPermissions("vendor.edit", undefined, null)).toBe(false);
  });

  it.each(["Admin", "Editor", "Reviewer", "Auditor"])(
    "gives %s the same answer before and after its list loads",
    (role) => {
      const loaded = [...BUILTIN_ROLE_PERMISSIONS[role]];
      for (const key of UI_KEYS) {
        expect(canWithPermissions(key, undefined, role)).toBe(
          canWithPermissions(key, loaded, role),
        );
      }
    },
  );

  it("gives a custom role with Editor's permissions exactly Editor's gates", () => {
    const editorKeys = [...BUILTIN_ROLE_PERMISSIONS.Editor];
    for (const key of UI_KEYS) {
      const asEditor = canWithPermissions(key, undefined, "Editor");
      expect({ key, allowed: canWithPermissions(key, editorKeys, "Risk analyst") }).toEqual({
        key,
        allowed: asEditor,
      });
    }
    // Spot-check the areas the issue names.
    expect(canWithPermissions("useCase.edit", editorKeys, "Risk analyst")).toBe(true);
    expect(canWithPermissions("risks.edit", editorKeys, "Risk analyst")).toBe(true);
    expect(canWithPermissions("framework.edit", editorKeys, "Risk analyst")).toBe(true);
    expect(canWithPermissions("training.admin", editorKeys, "Risk analyst")).toBe(false);
    expect(canWithPermissions("organization.admin", editorKeys, "Risk analyst")).toBe(false);
  });
});
