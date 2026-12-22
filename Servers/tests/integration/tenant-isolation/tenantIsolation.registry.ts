/**
 * Tenant isolation registry.
 *
 * This file declares every tenant-scoped entity covered by the cross-tenant
 * isolation test matrix and the schema-drift CI gate.
 *
 * Entries built with `crudEntity(...)` carry a `matrix` spec, and
 * tenantIsolation.matrix.test.ts generates their list / read / update /
 * delete / create isolation tests. Adding a conventional entity is one line
 * here plus a fixture in tenantIsolation.fixtures.ts. Entries without a
 * `matrix` spec are covered by a hand-written `{name}.isolation.test.ts`.
 *
 * The schema-drift audit script imports this file, so it must never import
 * the harness (which loads the whole test app) at runtime.
 *
 * @see docs/technical/security/tenant-isolation.md
 */

import { crudEntity } from "./tenantIsolation.matrix";
import type { MatrixSpec } from "./tenantIsolation.matrix";
import {
  fileFixture,
  groupFixture,
  policyTemplateFixture,
  projectFixture,
  riskFixture,
  taskFixture,
} from "./tenantIsolation.fixtures";

export interface IsolationEntity {
  /** Human-readable entity name (kebab-case). */
  name: string;
  /** Database tables that store this entity's tenant-scoped data. */
  tables: string[];
  /** Base REST route for the entity. */
  baseRoute: string;
  /**
   * Declarative isolation spec. Entries built with `crudEntity(...)` have one
   * and are tested by tenantIsolation.matrix.test.ts.
   */
  matrix?: MatrixSpec;
  /**
   * Hand-written test file covering this entry, when it isn't the default
   * `{name with _ → -}.isolation.test.ts`. Checked by tenantIsolation.coverage.test.ts.
   */
  testFile?: string;
}

/**
 * Registry of entities covered by the isolation matrix.
 *
 * Keep this list in sync with the per-entity test files under
 * `tests/integration/tenant-isolation/` and with the `sharedTables`
 * allow-list in `scripts/auditTenantIsolationCoverage.ts`.
 */
export const tenantIsolationRegistry: IsolationEntity[] = [
  crudEntity("projects", "/api/projects", ["projects"], projectFixture, {
    extractCreatedId: (res) => res.body?.data?.project?.id,
  }),
  // Update, delete and create live on the file-manager routes (same `files` table);
  // /api/files has only list and the Admin-only download.
  crudEntity("files", "/api/files", ["files"], fileFixture, {
    routes: {
      update: (id) => `/api/file-manager/${id}/metadata`,
      delete: (id) => `/api/file-manager/${id}`,
      create: "/api/file-manager",
    },
    denial: { read: [403, 404] },
  }),
  // users is identity only; a user's organizations and roles are their
  // organization_members rows.
  {
    name: "users",
    tables: ["organization_members"],
    baseRoute: "/api/users",
  },
  // Custom organization roles and their permission matrix (issue #4588):
  // hand-written role-permissions.isolation.test.ts.
  {
    name: "role-permissions",
    tables: ["role_permissions", "roles"],
    baseRoute: "/api/roles",
    testFile: "role-permissions.isolation.test.ts",
  },
  // The risks controller answers "not found" and an empty list with 204.
  crudEntity("risks", "/api/projectRisks", ["risks", "projects_risks"], riskFixture, {
    updateVerb: "PUT",
    denial: { read: [204, 404] },
    attackerListStatuses: [200, 204],
  }),
  crudEntity("tasks", "/api/tasks", ["tasks", "task_assignees"], taskFixture, {
    updateVerb: "PUT",
  }),
  // Groups / teams with group-level use-case access (#5253). The group itself
  // runs through the matrix; its members and its use case links are
  // sub-resources with no read-by-id route, covered by a hand-written test.
  crudEntity("groups", "/api/v1/groups", ["groups"], groupFixture),
  {
    name: "group_members",
    tables: ["group_members"],
    baseRoute: "/api/v1/groups/:id/members",
    testFile: "groups-sub-resources.isolation.test.ts",
  },
  {
    name: "project_groups",
    tables: ["project_groups"],
    baseRoute: "/api/v1/groups/projects/:projectId/groups",
    testFile: "groups-sub-resources.isolation.test.ts",
  },
  // Organisation-owned policy templates (#5261).
  crudEntity(
    "policy_templates",
    "/api/v1/policy-templates",
    ["policy_templates"],
    policyTemplateFixture,
  ),
  {
    name: "ai_incidents",
    tables: ["ai_incident_managements"],
    baseRoute: "/api/ai-incident-managements",
    testFile: "incidents.isolation.test.ts",
  },
  {
    name: "vendors",
    tables: ["vendors", "vendors_projects"],
    baseRoute: "/api/vendors",
  },
  {
    name: "assessments",
    tables: ["assessments"],
    baseRoute: "/api/assessments",
  },
  {
    name: "controls_eu",
    tables: ["controls_eu", "subcontrols_eu"],
    baseRoute: "/api/eu-ai-act",
  },
  {
    name: "projects_frameworks",
    tables: ["projects_frameworks"],
    baseRoute: "/api/frameworks",
  },
  {
    name: "evidence_hub",
    tables: ["evidence_hub"],
    baseRoute: "/api/evidenceHub",
  },
  {
    name: "audit_ledger",
    tables: ["audit_ledger"],
    baseRoute: "/api/audit-ledger",
  },
  {
    name: "event_logs",
    tables: ["event_logs"],
    baseRoute: "/api/logger/events",
  },
  {
    name: "file_entity_links",
    tables: ["file_entity_links"],
    baseRoute: "/api/files",
  },
  {
    name: "file_org_settings",
    tables: ["file_org_settings"],
    baseRoute: "/api/file-manager/org-settings",
    testFile: "file-org-settings.isolation.test.ts",
  },
  {
    name: "use_case_org_settings",
    tables: ["use_case_org_settings"],
    baseRoute: "/api/v1/use-case-org-settings",
    testFile: "use-case-org-settings.isolation.test.ts",
  },
  {
    name: "raci_entries",
    tables: ["raci_entries"],
    baseRoute: "/api/v1/projects",
  },
  {
    // Clauses are sub-resources of a policy (no read-by-id route), so a
    // hand-written file covers them.
    name: "policy_clauses",
    tables: ["policy_clauses"],
    baseRoute: "/api/v1/policies/:id/clauses",
  },
  {
    name: "training_assignments",
    tables: ["training_assignments"],
    baseRoute: "/api/v1/training/assignments",
  },
  {
    // One row per user per organization; the JWT alone picks the row.
    name: "dashboard_preferences",
    tables: ["dashboard_preferences"],
    baseRoute: "/api/v1/dashboard/preferences",
    testFile: "dashboard-preferences.isolation.test.ts",
  },
  {
    name: "lifecycle_org_settings",
    tables: ["lifecycle_org_settings"],
    baseRoute: "/api/v1/lifecycle-settings",
    testFile: "lifecycle-org-settings.isolation.test.ts",
  },
  {
    name: "data_retention",
    tables: [
      "data_retention_settings",
      "data_retention_runs",
      "audit_ledger_retention_checkpoints",
    ],
    baseRoute: "/api/data-retention",
    testFile: "data-retention.isolation.test.ts",
  },
  {
    // Sync engine runs and schedules. The routes are keyed by extension key
    // (/api/extensions/:key/runs…), not by row id, so a hand-written file covers them.
    name: "extension_sync",
    tables: ["extension_sync_runs", "extension_sync_settings"],
    baseRoute: "/api/extensions/:key/runs",
    testFile: "extensionRuns.isolation.test.ts",
  },
  {
    // Jira incidents extension. Routes are keyed by the caller's organization
    // (/api/extensions/jira-incidents/…), not by row id, so a hand-written file covers them.
    name: "jira_incidents",
    tables: ["jira_incidents_config", "jira_incident_links", "jira_incident_sync_events"],
    baseRoute: "/api/extensions/jira-incidents",
    testFile: "jiraIncidents.isolation.test.ts",
  },
  {
    // Copilot usage extension: connection, connect attempts, chosen teams, purposes
    // and approvals, and the tables of the sync (people, processed prompts, findings,
    // occurrences, daily statistics, approved use per day). Most routes are keyed by the caller's organization
    // (/api/v1/copilot-usage/…), not by row id, so a hand-written file covers them.
    name: "copilot_usage",
    tables: [
      "copilot_usage_connections",
      "copilot_usage_connect_attempts",
      "copilot_usage_teams",
      "copilot_usage_credentials",
      "copilot_usage_purposes",
      "copilot_usage_approvals",
      "copilot_usage_people",
      "copilot_usage_former_people",
      "copilot_usage_processed",
      "copilot_usage_findings",
      "copilot_usage_occurrences",
      "copilot_usage_daily_stats",
      "copilot_usage_approved_daily",
    ],
    baseRoute: "/api/v1/copilot-usage",
    testFile: "copilotUsage.isolation.test.ts",
  },
  {
    // Vendor assessments extension: questionnaire templates. Both organizations need the
    // extension on for a denial to be the organization filter, so a hand-written file covers it.
    name: "vendor_questionnaire_templates",
    tables: ["vendor_questionnaire_templates"],
    baseRoute: "/api/v1/vendor-questionnaire-templates",
  },
  {
    // Vendor assessments extension: assessments, their rounds and their evidence files,
    // through the staff routes (send, resend, revoke and cancel are not CRUD).
    name: "vendor_assessments",
    tables: ["vendor_assessments", "vendor_assessment_responses", "vendor_assessment_files"],
    baseRoute: "/api/v1/vendor-assessments",
  },
  {
    name: "eu_ai_act_classifications",
    tables: ["eu_ai_act_classifications"],
    baseRoute: "/api/projects/:id/eu-ai-act-classification",
    testFile: "eu-ai-act-classifications.isolation.test.ts",
  },
  {
    name: "vendor_research_runs",
    tables: ["vendor_research_runs"],
    baseRoute: "/api/v1/vendors/:id/research",
  },
  {
    name: "vendor_research_settings",
    tables: ["vendor_research_settings"],
    baseRoute: "/api/v1/vendor-research/settings",
  },
  // No route of its own: the research pipeline writes it and the scheduled scan reads it.
  {
    name: "vendor_research_sources",
    tables: ["vendor_research_sources"],
    baseRoute: "/api/v1/vendors/:id/research",
  },
  // No route of its own: the research pipeline writes it and reads it back at the next run.
  {
    name: "vendor_research_snapshots",
    tables: ["vendor_research_snapshots"],
    baseRoute: "/api/v1/vendors/:id/research",
  },
  // No route of its own: the worker writes it when a run starts, and the start of a run reads it
  // (the daily cap). It holds no vendor data and outlives the run's vendor.
  {
    name: "vendor_research_run_ledger",
    tables: ["vendor_research_run_ledger"],
    baseRoute: "/api/v1/vendors/:id/research",
  },
  // No route of its own: the research pipeline writes it.
  {
    name: "vendor_vrdb_matches",
    tables: ["vendor_vrdb_matches"],
    baseRoute: "/api/v1/vendors/:id/research",
  },
  {
    name: "vendor_risk_findings",
    tables: ["vendor_risk_findings"],
    baseRoute: "/api/v1/vendor-risk-findings",
  },
  {
    // AI Detection review decisions kept per repository, and what was done with
    // a scan's suggested risks. Routes are nested under a scan, so a hand-written file covers them.
    name: "ai_detection_decisions",
    tables: ["ai_detection_governance_decisions", "ai_detection_suggested_risk_actions"],
    baseRoute: "/api/ai-detection/scans",
    testFile: "ai-detection-decisions.isolation.test.ts",
  },
  {
    name: "file_change_history",
    tables: ["file_change_history"],
    baseRoute: "/api/file-change-history",
  },
  {
    // Evidence AI analyses of a file. Routes are keyed by file id and also
    // check per-file access within the organization, so a hand-written file
    // covers them.
    name: "evidence_ai",
    tables: ["evidence_ai_analysis"],
    baseRoute: "/api/evidence-ai",
    testFile: "evidence-ai.isolation.test.ts",
  },
  {
    name: "ai_app_change_history",
    tables: ["ai_app_change_history"],
    baseRoute: "/api/v1/ai-app-lifecycle",
  },
  {
    // Links between AI apps and use cases (#5259); both sides are org-checked.
    name: "ai_apps_projects",
    tables: ["ai_apps_projects"],
    baseRoute: "/api/v1/ai-apps",
    testFile: "ai-apps-projects.isolation.test.ts",
  },
  {
    // Bulk assessment questionnaires (#5258).
    name: "ai_app_questionnaires",
    tables: ["ai_app_questionnaires"],
    baseRoute: "/api/v1/ai-apps/questionnaires",
  },
  {
    // Bulk assessments (#5258); ids from another org behave as nonexistent.
    name: "ai_app_assessments",
    tables: ["ai_app_assessments"],
    baseRoute: "/api/v1/ai-apps/assessments",
  },
  {
    name: "mrm_validations",
    tables: ["mrm_validations"],
    baseRoute: "/api/mrm/validations",
  },
  {
    name: "mrm_findings",
    tables: ["mrm_findings"],
    baseRoute: "/api/mrm/findings",
  },
  {
    name: "mrm_model_roles",
    tables: ["mrm_model_roles"],
    baseRoute: "/api/mrm/model-roles",
  },
  {
    name: "mrm_metric_keys",
    tables: ["mrm_metric_keys"],
    baseRoute: "/api/mrm/metric-keys",
  },
  {
    name: "mrm_thresholds",
    tables: ["mrm_thresholds"],
    baseRoute: "/api/mrm/thresholds",
  },
  {
    name: "mrm_metrics",
    tables: ["mrm_metrics"],
    baseRoute: "/api/mrm/metrics",
  },
  {
    name: "mrm_metric_evaluations",
    tables: ["mrm_metric_evaluations"],
    baseRoute: "/api/mrm/metric-evaluations",
  },
  {
    name: "mrm_ingestion_tokens",
    tables: ["mrm_ingestion_tokens"],
    baseRoute: "/api/mrm/ingestion-tokens",
  },
  {
    name: "mrm_revalidation_events",
    tables: ["mrm_revalidation_events"],
    baseRoute: "/api/mrm/revalidation-events",
  },
  {
    name: "mrm_org_settings",
    tables: ["mrm_org_settings"],
    baseRoute: "/api/mrm/settings",
    testFile: "mrm-alerts.isolation.test.ts",
  },
  {
    name: "mrm_alert_recipients",
    tables: ["mrm_alert_recipients"],
    baseRoute: "/api/mrm/settings",
    testFile: "mrm-alerts.isolation.test.ts",
  },
  {
    name: "report_templates",
    tables: ["report_templates"],
    baseRoute: "/api/reporting/templates",
  },
  {
    name: "report_runs",
    tables: ["report_runs", "report_run_analyses"],
    baseRoute: "/api/reporting/runs",
  },
  {
    name: "scheduled_reports",
    tables: ["scheduled_reports"],
    baseRoute: "/api/reporting/scheduled-reports",
  },
  {
    // No conventional CRUD surface (links are scored by the engine, then
    // confirmed or dismissed), so the hand-written file covers it.
    name: "risk_links",
    tables: ["risk_links"],
    baseRoute: "/api/riskLinks",
    testFile: "riskLinks.isolation.test.ts",
  },
  {
    // Evidence suggested for a use case's framework requirements. Rows are
    // written by a background job and only decided over REST (no CRUD), so
    // a hand-written file covers both tables.
    name: "framework_evidence_suggestions",
    tables: [
      "framework_evidence_suggestions",
      "framework_evidence_suggestion_runs",
      "framework_evidence_analysis_attempts",
      "framework_evidence_matched_files",
    ],
    baseRoute: "/api/v1/framework-evidence-suggestions",
  },
  {
    // Framework import extension (#5254). The list is keyed by the caller's
    // organization and topics/subtopics are only reachable through their
    // framework, so a hand-written file covers all three tables.
    name: "imported_frameworks",
    tables: ["imported_frameworks", "imported_framework_topics", "imported_framework_subtopics"],
    baseRoute: "/api/v1/framework-import/imported",
    testFile: "framework-import.isolation.test.ts",
  },
  {
    // Imported frameworks attached to use cases and assessed (#5254). Impl
    // rows and their risk links are only reachable through their link, so a
    // hand-written file covers all five tables.
    name: "imported_framework_assessments",
    tables: [
      "projects_imported_frameworks",
      "imported_framework_topic_impl",
      "imported_framework_subtopic_impl",
      "imported_framework_topic_impl__risks",
      "imported_framework_subtopic_impl__risks",
    ],
    baseRoute: "/api/v1/imported-framework-assessments",
    testFile: "imported-framework-assessment.isolation.test.ts",
  },
  {
    // OSFI E-23 (bundled framework 26, organization wide). Its requirement
    // rows and their risk junction are served only through the generic
    // /api/frameworks impl routes, keyed by the organization's own
    // projects_frameworks link, so a hand-written file covers both tables.
    name: "osfi_e23_requirements",
    tables: ["osfi_e23_requirements", "osfi_e23_requirements__risks"],
    baseRoute: "/api/frameworks",
    testFile: "osfi-e23-requirements.isolation.test.ts",
  },
  {
    // EN 18286 and EN 18286 AI systems (framework ids 27 and 28). Impl rows
    // and risk links are only reachable through a project's framework on the
    // generic registry framework routes, so a hand-written file covers all
    // four tables.
    name: "en_18286_requirements",
    tables: [
      "en_18286_requirements",
      "en_18286_requirements__risks",
      "en_18286_ai_systems_requirements",
      "en_18286_ai_systems_requirements__risks",
    ],
    baseRoute: "/api/frameworks",
    testFile: "en-18286.isolation.test.ts",
  },
  {
    // Saudi National AI Index (framework id 30). Impl rows and risk links are
    // only reachable through a project's framework on the generic registry
    // framework routes, so a hand-written file covers both tables.
    name: "saudi_naii_domains",
    tables: ["saudi_naii_domains", "saudi_naii_domains__risks"],
    baseRoute: "/api/frameworks",
    testFile: "saudi-naii.isolation.test.ts",
  },
  {
    // Alberta Protection of Privacy Act (bundled framework 31, organization
    // wide). Its requirement rows and their risk junction are served only
    // through the generic /api/frameworks impl routes, keyed by the
    // organization's own projects_frameworks link, so a hand-written file
    // covers both tables.
    name: "alberta_popa_requirements",
    tables: ["alberta_popa_requirements", "alberta_popa_requirements__risks"],
    baseRoute: "/api/frameworks",
    testFile: "alberta-popa.isolation.test.ts",
  },
  {
    // Slack extension connections. Every connection belongs to an
    // organization; management routes and delivery filter by it, so a
    // hand-written file covers the routes and the delivery query.
    name: "slack-webhooks",
    tables: ["slack_webhooks"],
    baseRoute: "/api/extensions/slack",
    testFile: "slack-webhooks.isolation.test.ts",
  },
  {
    // Model Lifecycle extension. Setup rows are keyed by the caller's
    // organization; every per-model row is reached through a model and an
    // item that must both be in the organization, so a hand-written file
    // covers all seven tables.
    name: "model-lifecycle",
    tables: [
      "model_lifecycle_phases",
      "model_lifecycle_items",
      "model_lifecycle_values",
      "model_lifecycle_item_files",
      "model_lifecycle_item_people",
      "model_lifecycle_item_approvals",
      "model_lifecycle_change_history",
    ],
    baseRoute: "/api/extensions/model-lifecycle",
  },
  {
    // MLflow extension. Sync, list and read are keyed by the caller's
    // organization (its own tracking server and records). mlflow_integrations
    // is the pre-extension config table no route uses any more; the file
    // checks nothing another organization does touches the owner's row.
    name: "mlflow",
    tables: ["mlflow_integrations", "mlflow_model_records"],
    baseRoute: "/api/extensions/mlflow",
  },
  {
    // Azure AI Foundry extension. Sync, discovery, list and read are keyed by
    // the caller's organization (its own endpoint, key and records).
    name: "azure-ai-foundry",
    tables: ["azure_ai_model_records"],
    baseRoute: "/api/extensions/azure-ai-foundry",
  },
  {
    // Jira Assets extension. Config, schedule and selection writes are keyed
    // by the caller's organization; use case removal and delete take ids. One
    // file covers use case visibility and the writes across organizations.
    // jira_assets_sync_history stays deferred: it is no longer written and a
    // follow-up migration drops it.
    name: "jira-assets",
    tables: ["jira_assets_config", "jira_assets_use_cases"],
    baseRoute: "/api/extensions/jira-assets",
    testFile: "jira-assets-use-cases.isolation.test.ts",
  },
  {
    // Extension catalog enablement. Enable, disable and configuration are
    // keyed by extension key and always act on the caller's organization's
    // row, so a hand-written file covers them.
    name: "extension-enablements",
    tables: ["extension_enablements"],
    baseRoute: "/api/extensions/:key",
  },
  {
    // MCP sign-in (mcp/oauth.ts). A connection and the code that creates it
    // belong to one user in the organization of the session that allowed it;
    // connections are listed and revoked per user, and an access token is
    // accepted only for its grant's user and organization.
    name: "mcp-oauth-connections",
    tables: ["oauth_grants", "oauth_authorization_codes"],
    baseRoute: "/api/v1/oauth/connections",
  },
  {
    // Organization use case templates: Admin-managed library of use case
    // starting points (frameworks and risks), pushed to linked use cases.
    name: "use_case_templates",
    tables: ["use_case_templates", "use_case_template_frameworks", "use_case_template_risks"],
    baseRoute: "/api/v1/organization-use-case-templates",
    testFile: "use-case-templates.isolation.test.ts",
  },
  {
    // The MCP call log (mcp/callLog.ts): append-only, written by the /api/mcp
    // router, read per organization by its Admins. Rows without an
    // organization are deployment-wide and read only by super admins.
    name: "mcp-call-logs",
    tables: ["mcp_call_logs"],
    baseRoute: "/api/v1/mcp-calls",
  },
  {
    // SSO email domains an organization claims. No RLS policy: the public sign-in
    // lookup and the cross-organization conflict check read across organizations,
    // as for sso_configurations. Isolation is enforced in the queries.
    name: "sso-domains",
    tables: ["sso_domains"],
    baseRoute: "/api/ssoConfig/domains",
    testFile: "sso-domains.isolation.test.ts",
  },
];

/** Flat set of all tenant-scoped tables declared in the registry. */
export const getRegisteredTenantTables = (): string[] =>
  tenantIsolationRegistry.flatMap((entity) => entity.tables);

/** Registry entry lookup by entity name. */
export const getIsolationEntity = (name: string): IsolationEntity | undefined =>
  tenantIsolationRegistry.find((entity) => entity.name === name);
