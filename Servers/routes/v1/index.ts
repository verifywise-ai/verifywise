/**
 * API v1 route registry.
 *
 * All new endpoints and changed API contracts live under /api/v1 (see
 * docs/technical/adr/0001-api-versioning.md). This router is mounted once at
 * /api/v1 in app.ts; the version prefix is never repeated inside route files.
 *
 * Registration convention (parsed by scripts/generateSwagger.ts — keep the
 * exact two-arg form so the OpenAPI spec stays in sync):
 *
 *   router.use("/<resource>", <router>);
 *
 * Resource prefixes are kebab-case. Route files live next to this file as
 * routes/v1/<resource>.route.ts and use relative paths only.
 */
import express from "express";
import shadowAiIngestionRoutes from "./shadowAiIngestion.route";
import shadowAiSyslogRoutes from "./shadowAiSyslog.route";
import evidenceHubChangeHistoryRoutes from "./evidenceHubChangeHistory.route";
import modelLifecycleChangeHistoryRoutes from "./modelLifecycleChangeHistory.route";
import controlEUChangeHistoryRoutes from "./controlEUChangeHistory.route";
import subcontrolEUChangeHistoryRoutes from "./subcontrolEUChangeHistory.route";
import annexCategoryChangeHistoryRoutes from "./annexCategoryChangeHistory.route";
import vendorsRoutes from "./vendors.route";
import vendorResearchRoutes from "./vendorResearch.route";
import vendorRiskFindingsRoutes from "./vendorRiskFindings.route";
import intakeFormReviewTimeRoutes from "./intakeFormReviewTime.route";
import intakeTierSuggestionRoutes from "./intakeTierSuggestion.route";
import useCaseOrgSettingsRoutes from "./useCaseOrgSettings.route";
import useCaseTemplatesRoutes from "./useCaseTemplates.route";
import orgUseCaseTemplatesRoutes from "./orgUseCaseTemplates.route";
import useCaseLifecycleRoutes from "./useCaseLifecycle.route";
import lifecycleSettingsRoutes from "./lifecycleSettings.route";
import aiAppsRoutes from "./aiApps.route";
import aiAppLifecycleRoutes from "./aiAppLifecycle.route";
import projectsRoutes from "./projects.route";
import dashboardPreferencesRoutes from "./dashboardPreferences.route";
import trainingRoutes from "./training.route";
import groupsRoutes from "./groups.route";
import policyTemplatesRoutes from "./policyTemplates.route";
import policiesRoutes from "./policies.route";
import frameworkImportRoutes from "./frameworkImport.route";
import riskImportRoutes from "./risk-import.route";
import importedFrameworkAssessmentRoutes from "./importedFrameworkAssessment.route";
import intakeSubmissionsRoutes from "./intakeSubmissions.route";
import aiDetectionRoutes from "./aiDetection.route";
import aiDetectionRepositoriesRoutes from "./aiDetectionRepositories.route";
import homeQueueRoutes from "./homeQueue.route";
import changeNoticeRoutes from "./changeNotice.route";
import modelInventoriesRoutes from "./modelInventories.route";
import modelRisksRoutes from "./modelRisks.route";
import reportTemplatesRoutes from "./reportTemplates.route";
import scheduledReportsRoutes from "./scheduledReports.route";
import reportRunsRoutes from "./reportRuns.route";
import vendorRisksRoutes from "./vendorRisks.route";
import readinessRoutes from "./readiness.route";
import llmKeysRoutes from "./llmKeys.route";
import tasksRoutes from "./tasks.route";
import superAdminRoutes from "./super-admin.route";
import mcpOAuthRoutes from "./mcpOAuth.route";
import mcpCallsRoutes from "./mcp-calls.route";
import frameworkEvidenceSuggestionsRoutes from "./frameworkEvidenceSuggestions.route";
import copilotUsageRoutes from "./copilotUsage.route";
import agentSkillsRoutes from "./agentSkills.route";
import eventLogsRoutes from "./eventLogs.route";
import notificationsRoutes from "./notifications.route";
import authRoutes from "./auth.route";
import rawPromptsRoutes from "./rawPrompts.route";
import webhookEndpointsRoutes from "./webhookEndpoints.route";
import webhookSettingsRoutes from "./webhookSettings.route";

const router = express.Router();

// Browser session identity and logout backed by the httpOnly access_token cookie.
router.use("/auth", authRoutes);

// Machine-ingestion surface: X-API-Key auth handled inside the controller,
// not JWT. See controllers/shadowAiIngestion.ctrl.ts.
router.use("/shadow-ai", shadowAiIngestionRoutes);

// Shadow AI syslog listener status and source key regeneration (JWT, Admin).
router.use("/shadow-ai-syslog", shadowAiSyslogRoutes);

// Change history read paths added with #4977. Older entity types keep their
// legacy /api/<entity>-change-history mounts.
router.use("/evidence-hub-change-history", evidenceHubChangeHistoryRoutes);
router.use("/model-lifecycle-change-history", modelLifecycleChangeHistoryRoutes);
router.use("/control-eu-change-history", controlEUChangeHistoryRoutes);
router.use("/subcontrol-eu-change-history", subcontrolEUChangeHistoryRoutes);
router.use("/annex-category-change-history", annexCategoryChangeHistoryRoutes);

// Vendor research agent and its findings, added after ADR 0001. /vendors holds the research
// sub-routes and the create and the update of a vendor, which take the other names and the
// identifiers (ADR 0001 sections 2 and 5). The code of the vendor reads and the delete did not
// change, so they stay on the legacy /api/vendors; they return the five nullable columns.
router.use("/vendors", vendorsRoutes);
router.use("/vendor-research", vendorResearchRoutes);
router.use("/vendor-risk-findings", vendorRiskFindingsRoutes);

// An intake form's agreed review time (#5189); the legacy /api/intake form
// contracts are frozen, so it is its own resource.
router.use("/intake-form-review-time", intakeFormReviewTimeRoutes);

// Risk tier suggested to an intake applicant, and their response (#5190).
router.use("/intake-tier-suggestion", intakeTierSuggestionRoutes);

// Defaults a new use case starts with (#5192).
router.use("/use-case-org-settings", useCaseOrgSettingsRoutes);

// Built-in templates that prefill the "Create use case" form (read-only).
router.use("/use-case-templates", useCaseTemplatesRoutes);
router.use("/organization-use-case-templates", orgUseCaseTemplatesRoutes);

// Use case lifecycle and the org-wide "still live?" interval (#5187).
router.use("/use-case-lifecycle", useCaseLifecycleRoutes);
router.use("/lifecycle-settings", lifecycleSettingsRoutes);

// AI apps with their lifecycle (#5193).
router.use("/ai-apps", aiAppsRoutes);
router.use("/ai-app-lifecycle", aiAppLifecycleRoutes);

// Use case create and update with external owners (#5256).
router.use("/projects", projectsRoutes);

// Per-user dashboard layout (#5257).
router.use("/dashboard", dashboardPreferencesRoutes);

// Training assignments (#5260); the legacy /api/training contracts are frozen.
router.use("/training", trainingRoutes);
// Groups / teams with RBAC and group-level use-case access (#5253).
router.use("/groups", groupsRoutes);

// Organisation-owned policy templates (#5261).
router.use("/policy-templates", policyTemplatesRoutes);

// Policy approval through the generic approval workflows (PR G). Replaces the
// deprecated legacy /api/policies/:id/review/* endpoints.
router.use("/policies", policiesRoutes);

// Framework import extension (#5254): spreadsheet imports of org-owned
// frameworks. Gated per org with requireExtensionEnabled inside the router.
router.use("/framework-import", frameworkImportRoutes);
// Risk import extension: strict import rules (the legacy path keeps its old ones).
router.use("/risk-import", riskImportRoutes);
// Imported frameworks attached to use cases and assessed there (#5254).
router.use("/imported-framework-assessments", importedFrameworkAssessmentRoutes);
// Intake submission preview and approval with custom field values (#5262).
router.use("/intake-submissions", intakeSubmissionsRoutes);
// AI Detection CI/CD: the public webhook URL for repository setup.
router.use("/ai-detection-repositories", aiDetectionRepositoriesRoutes);

// AI Detection finding reviews and suggested risks; the legacy
// /api/ai-detection router is frozen.
router.use("/ai-detection", aiDetectionRoutes);

// Home action queue: what needs the signed-in user, from every source.
router.use("/home", homeQueueRoutes);

// "What's changed" notices: per-user seen state and show rules.
router.use("/change-notices", changeNoticeRoutes);

// Model and model risk writes with strict validation; the legacy
// /api/modelInventory and /api/modelRisks routers are frozen.
router.use("/model-inventories", modelInventoriesRoutes);
router.use("/model-risks", modelRisksRoutes);

// Report runs and schedules that carry report parameters (OSFI E-23 report);
// the legacy /api/reporting routers are frozen.
router.use("/report-templates", reportTemplatesRoutes);
router.use("/scheduled-reports", scheduledReportsRoutes);
router.use("/report-runs", reportRunsRoutes);
// Reading and restoring deleted vendor risks (vendors audit PR C); the
// /api/vendorRisks router is frozen.
router.use("/vendor-risks", vendorRisksRoutes);
router.use("/readiness", readinessRoutes);
// LLM key create and update that check the key with its provider first; the
// legacy /api/llm-keys writes are frozen and save without a check.
router.use("/llm-keys", llmKeysRoutes);
// Tasks linked to an entity (incident drawer's linked tasks); the legacy
// /api/tasks router is frozen.
router.use("/tasks", tasksRoutes);
// Evidence suggested for a use case's framework requirements from its
// analyzed files; a person accepts or dismisses each one.
router.use("/framework-evidence-suggestions", frameworkEvidenceSuggestionsRoutes);
// Deployment-wide super admin endpoints (invitations, reset links, activity
// log); super admins only. The legacy /api/super-admin router is frozen.
router.use("/super-admin", superAdminRoutes);
// Sign-in for MCP clients (the issuer of mcp/oauth.ts): OAuth endpoints, the
// consent page's request and decision, and the user's connections.
router.use("/oauth", mcpOAuthRoutes);
// The log of calls to the MCP server: an organization's, or the deployment's.
router.use("/mcp-calls", mcpCallsRoutes);
// Copilot usage extension: the Microsoft 365 connection, teams, settings and
// reviewers. Gated per org with requireExtensionEnabled inside the router.
router.use("/copilot-usage", copilotUsageRoutes);
// Agent skill registry: skills, their versions and approval, and the agents
// that use them. The legacy /api/agent-primitives router is frozen.
router.use("/agent-skills", agentSkillsRoutes);
// Paged reads of the event log and of the user's notifications; the legacy
// /api/logger/events and /api/notifications lists keep their plain arrays.
router.use("/event-logs", eventLogsRoutes);
router.use("/notifications", notificationsRoutes);
// Original AI Gateway prompts of the restricted store. Not under the legacy
// /api/ai-gateway proxy, whose requests the gateway refuses here: opening one
// needs a permission of its own and leaves an audit ledger entry.
router.use("/ai-gateway/raw-prompts", rawPromptsRoutes);
// Outbound webhooks: the addresses events are sent to.
router.use("/webhook-endpoints", webhookEndpointsRoutes);
// Whether webhooks are on for the organization.
router.use("/webhook-settings", webhookSettingsRoutes);

export default router;
