import type { StorageKeyConfig, StorageValueMap } from "./storage.types";

/** Namespace prefix for all VerifyWise-owned storage keys. */
export const NAMESPACE = "verifywise_";

/**
 * Registry of logical keys -> canonical namespaced key + options.
 * Extend this alongside `StorageValueMap` as more callers are migrated.
 *
 * `as const satisfies ...` keeps the literal key strings (for autocomplete and
 * exact-string tests) while enforcing that every `StorageValueMap` name has an entry.
 */
export const KEYS = {
  preferences: { key: "verifywise_preferences" },
  tasksViewTab: { key: "verifywise_tasks_view_tab", raw: true },
  dashboardMetricsCache: {
    key: "verifywise_dashboard_metrics_cache",
    legacyKey: "dashboard_metrics_cache",
    sessionScoped: true,
  },

  // UI language (transient)
  language: { key: "vw_lang_prototype", raw: true },

  // Theme toggle state (transient)
  // NOT raw: booleans JSON-serialize to "true"/"false" (same strings as before,
  // so the pre-paint script in index.html keeps working), while reads return a
  // real boolean. With raw: true a stored "false" comes back as a truthy string
  // and dark mode wrongly becomes the default.
  darkMode: { key: "vw_dark_mode" },

  // Dashboard demo data button dismissal
  dashboardDemoHidden: {
    key: "verifywise_hide_demo_data_button",
    legacyKey: "hideDemoDataButton",
  },

  // AI Gateway dashboards
  aiGatewayAnalyticsPeriod: {
    key: "verifywise_ai_gateway_analytics_period",
    raw: true,
    legacyKey: "vw_ai_gateway_analytics_period",
  },
  aiGatewayAgentActivityDays: { key: "verifywise_ai_gateway_agent_activity_days", raw: true },

  // Shadow AI, Microsoft 365 Copilot report
  copilotUsagePeriod: { key: "verifywise_copilot_usage_period", raw: true },

  // Evals dashboard
  evalsLastProjectId: {
    key: "verifywise_evals_last_project_id",
    raw: true,
    legacyKey: "evals_last_project_id",
    sessionScoped: true,
  },
  // Stamped with the session (ScopedValue): kept for the same user in the
  // same organization across logins, never returned to anyone else.
  evalsRecentExperiments: {
    key: "verifywise_evals_recent_experiments",
    legacyKey: "evals_recent_experiments",
  },
  evalsRecentProjects: {
    key: "verifywise_evals_recent_projects",
    legacyKey: "evals_recent_projects",
  },
  evalsLocalProviders: {
    key: "verifywise_evals_local_providers",
    legacyKey: "evals_local_providers",
  },

  // Start here onboarding
  startHereProgress: { key: "verifywise_start_here_progress" },
  startHereConfettiFired: {
    key: "verifywise_start_here_confetti_fired",
    raw: true,
  },

  // Framework selection / tabs
  frameworkSelected: {
    key: "verifywise_framework_selected",
    raw: true,
    legacyKey: "framework_selected",
  },
  iso27001Tab: {
    key: "verifywise_iso27001_tab",
    raw: true,
    legacyKey: "iso27001_tab",
  },
  iso42001Tab: {
    key: "verifywise_iso42001_tab",
    raw: true,
    legacyKey: "iso42001_tab",
  },
  nistAiRmfTab: {
    key: "verifywise_nist_ai_rmf_tab",
    raw: true,
    legacyKey: "nist_ai_rmf_tab",
  },
} as const satisfies Record<keyof StorageValueMap, StorageKeyConfig>;

/**
 * Keys stored outside the registry (written with raw `localStorage` calls or
 * `getScopedRaw`). Callers use these constants rather than the strings.
 */
export const RAW_KEYS = {
  /**
   * Wise Search recent queries (useWiseSearch). Stamped with the session's
   * user and organization, so they are kept for that user in that
   * organization across logins and never shown to anyone else.
   */
  recentSearches: "verifywise_recent_searches",
  /**
   * The new organization's name and id, kept for the first-login rename modal
   * (RegisterMultiTenant -> IntegratedDashboard).
   */
  initialOrgName: "initial_org_name",
  initialOrgId: "initial_org_id",
  /** The Evals organization last chosen (deepEvalOrgsService). */
  evalsCurrentOrg: "vw_evals_current_org",
  /** The id of the organization LLM key last chosen in the Advisor (SidebarWrapper). */
  advisorLlmKey: "verifywise-advisor-llm-key",
} as const;

/**
 * Raw keys holding one session's data or ids, removed with the
 * `sessionScoped` registry keys whenever a session starts or ends.
 */
export const SESSION_SCOPED_RAW_KEYS = [
  RAW_KEYS.initialOrgName,
  RAW_KEYS.initialOrgId,
  RAW_KEYS.evalsCurrentOrg,
  RAW_KEYS.advisorLlmKey,
] as const;

/** Prefixes shared by a family of dynamic keys, for `keysWithPrefix` scans. */
export const dynamicKeyPrefixes = {
  /** Every risk analysis draft of one user (the trailing `_` keeps user 1 apart from 12). */
  riskAnalysisDrafts: (userId: number) => `${NAMESPACE}risk_analysis_draft_${userId}_`,
} as const;

/**
 * Factories for dynamic / parameterized keys that cannot be enumerated in `KEYS`.
 * Each returns a fully namespaced key string.
 *
 * Note: `sorting` and `deadlineSnooze` already match their pre-existing key format
 * (`verifywise_<key>_sorting`, `verifywise_deadline_snooze_<id>`), so migrating those
 * callers preserves stored values. `paginationRows` and `columns` gain the namespace
 * prefix and therefore reset once on first load (accepted for these UI preferences).
 */
export const dynamicKeys = {
  paginationRows: (tableKey: string) => `${NAMESPACE}pagination_rows_${tableKey}`,
  sorting: (storageKey: string) => `${NAMESPACE}${storageKey}_sorting`,
  columns: (tableId: string) => `${NAMESPACE}columns_${tableId}`,
  /** The column keys a table's saved visibility has already seen (see useColumnVisibility). */
  columnsKnown: (tableId: string) => `${NAMESPACE}columns_known_${tableId}`,
  deadlineSnooze: (userId: number | string) => `${NAMESPACE}deadline_snooze_${userId}`,
  /** Progress saved by the retired step-by-step onboarding modal; only ever removed now. */
  legacyOnboarding: (userId: number | string) => `${NAMESPACE}onboarding_${userId}`,
  viewMode: (key: string) => `${NAMESPACE}view_mode_${key}`,
  deadlineCollapsedSections: () => `${NAMESPACE}deadline_collapsed_sections`,
  startHereDismissed: (suffix: string) => `${NAMESPACE}start_here_${suffix}_dismissed`,
  aiGatewayPlaygroundEndpoint: () => `${NAMESPACE}playground_endpoint`,
  aiGatewayPlaygroundTemperature: () => `${NAMESPACE}playground_temperature`,
  aiGatewayPlaygroundMaxTokens: () => `${NAMESPACE}playground_max_tokens`,
  /**
   * Unsaved EU AI Act risk analysis answers, per author and use case, so a
   * draft survives its author's logout but is never shown to another user on
   * the same browser. Project ids are unique across organizations.
   */
  riskAnalysisDraft: (userId: number, projectId: string) =>
    `${dynamicKeyPrefixes.riskAnalysisDrafts(userId)}${projectId}`,
  /**
   * The pre-user-scoped draft key. Its author cannot be known, so it is only
   * ever removed, never read.
   */
  legacyRiskAnalysisDraft: (projectId: string) => `riskAnalysis_v2_${projectId}`,
} as const;
