/**
 * Permission catalog and built-in role matrix for custom organization roles
 * (issue #4588).
 *
 * Every `authorize(<permission>)` call site in Servers/routes (and
 * Servers/extensions) maps to exactly one key in this catalog. `legacyRoles`
 * records which hardcoded role-name allowlist the key replaced — a unit test
 * (`rolePermissions.config.test.ts`) asserts the built-in matrix reproduces
 * those legacy allowlists exactly, so the four/five built-in roles keep their
 * pre-matrix behavior with zero drift.
 *
 * Custom roles do NOT appear here: they are resolved per-organization from the
 * `role_permissions` table (see utils/rolePermissions.utils.ts). A custom role
 * with no rows is denied everything.
 */

export interface PermissionMeta {
  /** Module area, shown in the admin UI when granting permissions. */
  module: string;
  /** Human-readable description of what the permission allows. */
  description: string;
  /**
   * The exact role-name allowlist this permission replaces. Used only by the
   * parity test to prove the built-in matrix equals the old behavior. Empty
   * only for the keys in CUSTOM_ROLE_ONLY_PERMISSIONS.
   */
  legacyRoles: readonly string[];
}

const ADMIN = ["Admin"] as const;
const EDITOR = ["Admin", "Editor"] as const;
const CONTRIBUTOR = ["Admin", "Reviewer", "Editor"] as const;
const READER = ["Admin", "Editor", "Reviewer", "Auditor"] as const;
const SUPER = ["Admin", "SuperAdmin"] as const;
/** Editors plus Auditors, who record audit results on framework controls. */
const AUDIT = ["Admin", "Editor", "Auditor"] as const;
/** Admins plus Reviewers, who sign off without editing (incident approval). */
const APPROVER = ["Admin", "Reviewer"] as const;
/** Admins plus Auditors, who read what is hidden from other roles. */
const AUDITOR = ["Admin", "Auditor"] as const;
/** No built-in role, not even Admin: see CUSTOM_ROLE_ONLY_PERMISSIONS. */
const CUSTOM_ONLY = [] as const;

export const ROLE_PERMISSIONS = {
  // ── Admin tier (was authorize(["Admin"])) ────────────────────────────────
  "aiDetection.admin": {
    module: "AI detection",
    description: "Delete scans and configure risk scoring",
    legacyRoles: ADMIN,
  },
  "aiDetectionRepository.admin": {
    module: "AI detection",
    description: "Delete registered repositories",
    legacyRoles: ADMIN,
  },
  "agentDiscovery.admin": {
    module: "AI agent discovery",
    description: "Configure AI agent discovery runs and sources",
    legacyRoles: ADMIN,
  },
  "aiApp.admin": {
    module: "AI applications",
    description: "Delete AI applications",
    legacyRoles: ADMIN,
  },
  "aiApproval.admin": {
    module: "AI approvals",
    description: "Manage AI approval rules",
    legacyRoles: ADMIN,
  },
  "aiAudit.admin": {
    module: "AI audit",
    description: "Run and view AI audits",
    legacyRoles: ADMIN,
  },
  "aiTrustIndex.admin": {
    module: "AI Trust Index",
    description: "View and choose who receives AI Trust Index alerts",
    // Replaced an Admin/SuperAdmin role-name check; SuperAdmin is dropped on
    // purpose (a pure super admin has no organization's settings to manage).
    legacyRoles: ADMIN,
  },
  "aiConfirmation.admin": {
    module: "AI confirmations",
    description: "Manage AI confirmation rules",
    legacyRoles: ADMIN,
  },
  "approvalRequest.admin": {
    module: "Approval requests",
    description: "Manage approval requests",
    legacyRoles: ADMIN,
  },
  "approvalWorkflow.admin": {
    module: "Approval workflows",
    description: "Create and delete approval workflows",
    legacyRoles: ADMIN,
  },
  "auditLedger.admin": {
    module: "Audit ledger",
    description: "Verify and export the audit ledger",
    legacyRoles: ADMIN,
  },
  "autoDriver.admin": {
    module: "Automation driver",
    description: "Configure the automation driver",
    legacyRoles: ADMIN,
  },
  "customField.admin": {
    module: "Custom fields",
    description: "Define and delete custom fields",
    legacyRoles: ADMIN,
  },
  "extension.admin": {
    module: "Extensions",
    description: "Enable, configure and disable extensions",
    legacyRoles: ADMIN,
  },
  "file.admin": {
    module: "Files",
    description: "Read raw file content",
    legacyRoles: ADMIN,
  },
  "githubIntegration.admin": {
    module: "GitHub integration",
    description: "Configure the GitHub integration",
    legacyRoles: ADMIN,
  },
  "governanceOs.admin": {
    module: "Governance OS",
    description: "Delete mappings/scenarios and edit preferences",
    legacyRoles: ADMIN,
  },
  "llmKeys.admin": {
    module: "LLM keys",
    description:
      "Add, edit and delete LLM API keys, including the AI Gateway provider keys LLM Evals uses",
    legacyRoles: ADMIN,
  },
  "logs.admin": {
    module: "Event tracker",
    description: "View the organization's server logs",
    legacyRoles: ADMIN,
  },
  "organization.admin": {
    module: "Organization",
    description: "Update organization settings",
    legacyRoles: ADMIN,
  },
  "reporting.admin": {
    module: "Reporting",
    description: "Configure reporting integrations",
    legacyRoles: ADMIN,
  },
  "roles.manage": {
    module: "Roles",
    description: "Create, update and delete custom organization roles",
    legacyRoles: ADMIN,
  },
  "groups.manage": {
    module: "Groups",
    description: "Create, update and delete groups and manage their membership",
    legacyRoles: ADMIN,
  },
  "policyTemplate.edit": {
    module: "Policy templates",
    description: "Create, update and delete organization policy templates",
    legacyRoles: EDITOR,
  },
  "ssoConfig.admin": {
    module: "SSO",
    description: "Configure SSO",
    legacyRoles: ADMIN,
  },
  "training.admin": {
    module: "Training registry",
    description: "Delete training records",
    legacyRoles: ADMIN,
  },
  "evidence.admin": {
    module: "Evidence",
    description: "Run the evidence freshness check on demand",
    legacyRoles: ADMIN,
  },
  "readiness.admin": {
    module: "AI readiness",
    description: "Delete other people's public readiness calculations",
    legacyRoles: ADMIN,
  },
  "incident.delete": {
    module: "Incidents",
    description: "Permanently delete AI incidents",
    legacyRoles: ADMIN,
  },

  // ── Editor tier (was authorize(["Admin", "Editor"])) ─────────────────────
  "aiDetection.edit": {
    module: "AI detection",
    description: "Start and cancel scans, manage finding governance and suppressions",
    legacyRoles: EDITOR,
  },
  "aiDetectionRepository.edit": {
    module: "AI detection",
    description: "Register and update repositories, trigger scans",
    legacyRoles: EDITOR,
  },
  "aiApp.edit": {
    module: "AI applications",
    description: "Create and update AI applications",
    legacyRoles: EDITOR,
  },
  "aiContent.edit": {
    module: "AI content",
    description: "Manage AI content",
    legacyRoles: EDITOR,
  },
  "automation.edit": {
    module: "Automations",
    description: "Create, update, turn on or off and delete automations",
    // New gate: the routes needed only a login before. Granted to existing
    // custom roles with an editor key by 20261129120000.
    legacyRoles: EDITOR,
  },
  "ext.datasetBulkUpload.edit": {
    module: "Extensions",
    description: "Bulk-upload datasets",
    legacyRoles: EDITOR,
  },
  "ext.riskImport.edit": {
    module: "Extensions",
    description: "Import risks",
    legacyRoles: EDITOR,
  },
  "ext.frameworkImport.edit": {
    module: "Extensions",
    description: "Import frameworks from a spreadsheet",
    legacyRoles: EDITOR,
  },
  "file.edit": {
    module: "Files",
    description: "Bulk-tag files and manage folders",
    legacyRoles: EDITOR,
  },
  "intakeForm.edit": {
    module: "Intake forms",
    description: "Create and manage intake forms and submissions",
    legacyRoles: EDITOR,
  },
  "useCase.edit": {
    module: "Use cases",
    description: "Create, update and delete use cases",
    legacyRoles: EDITOR,
  },
  "vendor.edit": {
    module: "Vendors",
    description:
      "Create, update and delete vendors and vendor risks; start vendor research and accept or dismiss its findings; track AI Trust Index apps",
    legacyRoles: EDITOR,
  },
  "model.edit": {
    module: "Model inventory",
    description:
      "Create, update and delete models and model risks; change model risk management records (tiers, validations, findings, thresholds, roles, settings)",
    legacyRoles: EDITOR,
  },
  // New key (2026-11), no legacy allowlist: signing off an MRM validation
  // needed only a login before. Reviewers sign off without editing; Auditors
  // stay read only.
  "mrm.signoff": {
    module: "Model inventory",
    description: "Sign off model validations",
    legacyRoles: CONTRIBUTOR,
  },
  "training.edit": {
    module: "Training registry",
    description: "Create and update training records",
    legacyRoles: EDITOR,
  },
  "useCase.classify": {
    module: "Use cases",
    description: "Classify a use case with the EU AI Act risk questionnaire",
    legacyRoles: EDITOR,
  },
  "fria.edit": {
    module: "FRIA",
    description: "Create and update FRIA assessments",
    legacyRoles: EDITOR,
  },
  "governanceOs.edit": {
    module: "Governance OS",
    description: "Create and update mappings and scenarios",
    legacyRoles: EDITOR,
  },
  "policy.edit": {
    module: "Policies",
    description: "Create and update policies",
    legacyRoles: EDITOR,
  },
  "reportRun.edit": {
    module: "Reporting",
    description: "Run reports",
    legacyRoles: EDITOR,
  },
  "reportTemplate.edit": {
    module: "Reporting",
    description: "Create and update report templates",
    legacyRoles: EDITOR,
  },
  "risks.edit": {
    module: "Risks",
    description: "Create and update risks",
    legacyRoles: EDITOR,
  },
  "scheduledReport.edit": {
    module: "Reporting",
    description: "Schedule reports",
    legacyRoles: EDITOR,
  },
  "task.edit": {
    module: "Tasks",
    description: "Create and update tasks",
    legacyRoles: EDITOR,
  },
  "incident.create": {
    module: "Incidents",
    description: "Report new AI incidents",
    legacyRoles: EDITOR,
  },
  // Deliberate narrowing (2026-11), not a like-for-like swap: until then this
  // key was contributor tier (Reviewers too) and also covered approval,
  // because the incident drawer is where approval is recorded. Approval moved
  // to incident.approve; Reviewers keep approval and lose editing and
  // archiving. Custom roles follow the same split: migration 20261122180000
  // gives incident.edit to Editor-like and Admin-like roles, 20261123120000
  // gives incident.approve to Reviewer-like and Admin-like roles.
  "incident.edit": {
    module: "Incidents",
    description: "Edit and archive AI incidents",
    legacyRoles: EDITOR,
  },
  "riskLinks.edit": {
    module: "Risks",
    description: "Link related risks and acknowledge inherited risk level changes",
    legacyRoles: EDITOR,
  },

  // ── Contributor tier (was authorize(["Admin", "Reviewer", "Editor"])) ────
  "file.contribute": {
    module: "Files",
    description: "Upload files",
    legacyRoles: CONTRIBUTOR,
  },
  "fileManager.contribute": {
    module: "File manager",
    description: "Manage files and folders",
    legacyRoles: CONTRIBUTOR,
  },
  "riskLinks.review": {
    module: "Risks",
    description: "Confirm or dismiss suggested risk links",
    legacyRoles: CONTRIBUTOR,
  },

  // ── Reader tier (was authorize(["Admin", "Editor", "Reviewer", "Auditor"])) ──
  "aiDetection.read": {
    module: "AI detection",
    description: "View AI detection scans, findings and statistics",
    legacyRoles: READER,
  },
  "aiDetectionRepository.read": {
    module: "AI detection",
    description: "View registered repositories and scan history",
    legacyRoles: READER,
  },

  // ── Super tier (was authorize(["Admin", "SuperAdmin"])) ──────────────────
  "auditLedger.super": {
    module: "Audit ledger",
    description: "Read the audit ledger",
    legacyRoles: SUPER,
  },
  "invitation.super": {
    module: "Invitations",
    description: "Invite and manage users",
    legacyRoles: SUPER,
  },
  "user.deleteSuper": {
    module: "Users",
    description: "Delete users",
    legacyRoles: SUPER,
  },
  "riskLinks.admin": {
    module: "Risks",
    description:
      "View the organization-wide risk link graph and reports, and rerun link suggestions",
    legacyRoles: SUPER,
  },

  // ── Keys from the client's role-name gates (issue #5314) ─────────────────
  // These replace the client's role-name allowlists (the old
  // Clients/src/application/constants/permissions.ts `allowedRoles`);
  // `legacyRoles` is the client allowlist each one replaced, so built-in roles
  // see exactly what they saw before. postMarketMonitoring.edit (config and
  // question writes) and apiKeys.admin (token create/revoke/delete, plus any
  // super admin) are enforced by the server, and so are:
  // - framework.edit and framework.audit: the framework save routes check
  //   which fields a save changes (middleware/frameworkWriteAccess), so an
  //   Auditor still records audit results through the drawer it shares with
  //   Editors; adding and removing frameworks needs framework.edit. One
  //   exception: an EU AI Act answer's status, which the assessment tracker
  //   lets every role change.
  // - evals.edit, partly: the EvalServer writes listed in EVALS_EDIT_WRITES
  //   (routes/deepEvalRoutes.route.ts). The app lets every role create and
  //   change projects and experiments and upload datasets, so those stay open.
  // useCase.members is screen only: the use case form lets anyone with
  // useCase.edit (Editors included) choose team members, so the server
  // cannot refuse it without taking that away.
  "useCase.members": {
    module: "Use cases",
    description:
      "Choose team members in a use case's settings (screen only, not checked by the server)",
    legacyRoles: ADMIN,
  },
  "framework.edit": {
    module: "Frameworks",
    description:
      "Edit framework controls and answers, add or remove frameworks, and calculate readiness",
    legacyRoles: EDITOR,
  },
  "framework.audit": {
    module: "Frameworks",
    description: "Record audit results on framework controls",
    legacyRoles: AUDIT,
  },
  "postMarketMonitoring.edit": {
    module: "Post-market monitoring",
    description: "Configure post-market monitoring and its questions",
    legacyRoles: EDITOR,
  },
  "evals.edit": {
    module: "LLM evals",
    description:
      "Create and change eval projects, experiments, scorers and datasets (the server checks deleting projects, experiments and datasets, and scorer and saved model changes)",
    legacyRoles: EDITOR,
  },
  "apiKeys.admin": {
    module: "API keys",
    description: "Create, revoke and delete API keys",
    legacyRoles: ADMIN,
  },

  // ── Incident approval (2026-11) ──────────────────────────────────────────
  // New key, no legacy allowlist: split out of incident.edit (see there).
  // The update route accepts incident.edit or incident.approve, and the write
  // path (services/incidentManagement.service.ts) then requires this key for
  // approval_status and approval_notes changes. Built-in Reviewers record
  // approval; Editors do not.
  "incident.approve": {
    module: "Incidents",
    description: "Approve or reject AI incidents",
    legacyRoles: APPROVER,
  },

  // ── Agent skills (2026-12) ───────────────────────────────────────────────
  // New keys, no legacy allowlist. Approving, retiring and changing the owner
  // of a skill use agentDiscovery.admin.
  "agentSkill.write": {
    module: "Agent skills",
    description: "Create agent skills, and edit and submit the ones you own or created",
    legacyRoles: EDITOR,
  },
  "agentSkill.audit": {
    module: "Agent skills",
    description: "View every agent skill's drafts, reviews and change history",
    legacyRoles: AUDITOR,
  },

  // ── Original AI Gateway prompts (2026-12) ────────────────────────────────
  // New key, no legacy allowlist, and no built-in role holds it.
  "gatewayRawPrompts.read": {
    module: "AI Gateway",
    description: "Read original AI Gateway prompts",
    legacyRoles: CUSTOM_ONLY,
  },

  // ── Outbound webhooks (2026-12) ─────────────────────────────────────────
  // New key, no legacy allowlist.
  "webhooks.admin": {
    module: "Webhooks",
    description: "Manage webhooks",
    legacyRoles: ADMIN,
  },
} satisfies Record<string, PermissionMeta>;

export type PermissionKey = keyof typeof ROLE_PERMISSIONS;

export const ALL_PERMISSION_KEYS = Object.keys(ROLE_PERMISSIONS) as PermissionKey[];

/**
 * Permissions no built-in role holds, not even Admin: only a custom role can be
 * given one. Giving one to a role or taking it away is written to the audit
 * ledger (utils/rolePermissionAudit.utils.ts), so every write to
 * `role_permissions` has to go through replaceRolePermissionsQuery or
 * deleteRolePermissionsForRoleQuery, and no migration may grant one.
 */
export const CUSTOM_ROLE_ONLY_PERMISSIONS: ReadonlySet<PermissionKey> = new Set<PermissionKey>([
  "gatewayRawPrompts.read",
]);

/** Permissions granted to each built-in role — mirrors the legacy allowlists. */
function buildBuiltinMatrix(): Record<string, ReadonlySet<PermissionKey>> {
  // Parity rule: a built-in role is granted exactly the permissions whose
  // legacy allowlist names it — `legacyRoles.includes(role)` is precisely what
  // the old `allowedRoles.includes(req.role)` check did. This is what keeps
  // the five built-in roles' behavior identical to the literal allowlists
  // (e.g. Editor keeps its contributor-tier access, SuperAdmin stays limited
  // to the three super-tier routes).
  const forRole = (role: string): ReadonlySet<PermissionKey> =>
    new Set(
      ALL_PERMISSION_KEYS.filter((key) =>
        (ROLE_PERMISSIONS[key].legacyRoles as readonly string[]).includes(role),
      ),
    );

  return {
    Admin: forRole("Admin"),
    Editor: forRole("Editor"),
    Reviewer: forRole("Reviewer"),
    Auditor: forRole("Auditor"),
    SuperAdmin: forRole("SuperAdmin"),
  };
}

export const BUILTIN_ROLE_PERMISSIONS: Record<
  string,
  ReadonlySet<PermissionKey>
> = buildBuiltinMatrix();

/** Built-in roles are global (organization_id IS NULL) and immutable. */
export const BUILTIN_ROLE_NAMES: ReadonlySet<string> = new Set(
  Object.keys(BUILTIN_ROLE_PERMISSIONS),
);
