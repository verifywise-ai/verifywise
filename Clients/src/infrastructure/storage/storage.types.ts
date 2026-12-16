/**
 * Types for the typed StorageService.
 *
 * Extend `StorageValueMap` (and the matching `KEYS` registry in `storageKeys.ts`)
 * as more callers are migrated onto the service.
 */

/** Supported UI languages. */
export type UserLanguage = "en" | "de" | "fr" | "es";

/** User preferences blob persisted under `verifywise_preferences`. */
export interface UserPreferences {
  date_format?: string;
  language?: UserLanguage;
  theme?: "light" | "dark" | "system";
  parallel_agents?: boolean;
  [key: string]: unknown;
}

/** A single cached metric entry. */
export interface CacheEntry<T = unknown> {
  data: T;
  timestamp: number;
}

/** The user and organization a stored value belongs to. */
export interface StorageScope {
  userId: number;
  organizationId: number;
}

/**
 * A value stamped with the session that wrote it. `getScoped` returns
 * `entries` only to the same user in the same organization, and removes a
 * value stamped for anyone else (or in an unstamped older format).
 */
export interface ScopedValue<T> extends StorageScope {
  entries: T;
}

/** Dashboard metrics cache persisted under `verifywise_dashboard_metrics_cache`. */
export type DashboardMetricsCache = ScopedValue<Record<string, CacheEntry>>;

/** A recently-viewed experiment in the Evals dashboard. */
export interface RecentExperiment {
  id: string;
  name: string;
  projectId: string;
}

/** A recently-viewed project in the Evals dashboard. */
export interface RecentProject {
  id: string;
  name: string;
}

/** A locally-configured LLM provider in the Evals dashboard. */
export interface LocalProvider {
  id: string;
  type: "ollama" | "local";
  name: string;
  url: string;
  addedAt: string;
}

/**
 * Logical storage key -> value type. The keys of this interface are the only
 * names accepted by the typed `get`/`set`/`removeKey` accessors.
 */
export interface StorageValueMap {
  preferences: UserPreferences;
  tasksViewTab: string;
  dashboardMetricsCache: DashboardMetricsCache | null;

  // UI language (transient; server remains source of truth for persisted language)
  language: UserLanguage;

  // Theme toggle state (transient until backend persistence is added)
  darkMode: boolean;

  // Dashboard demo data button dismissal
  dashboardDemoHidden: boolean;

  // AI Gateway dashboards
  aiGatewayAnalyticsPeriod: string;
  aiGatewayAgentActivityDays: string;

  // Shadow AI, Microsoft 365 Copilot report
  copilotUsagePeriod: string;

  // Evals dashboard
  evalsLastProjectId: string;
  evalsRecentExperiments: ScopedValue<RecentExperiment[]> | null;
  evalsRecentProjects: ScopedValue<RecentProject[]> | null;
  evalsLocalProviders: LocalProvider[];

  // Start here onboarding
  startHereProgress: boolean[];
  startHereConfettiFired: boolean;

  // Framework selection / tabs
  frameworkSelected: string;
  iso27001Tab: string;
  iso42001Tab: string;
  nistAiRmfTab: string;
}

/** Registry keys whose value is a `ScopedValue`, mapped to the type of its entries. */
export type ScopedKeyName = {
  [K in keyof StorageValueMap]: NonNullable<StorageValueMap[K]> extends ScopedValue<unknown>
    ? K
    : never;
}[keyof StorageValueMap];

export type ScopedEntries<K extends ScopedKeyName> =
  NonNullable<StorageValueMap[K]> extends ScopedValue<infer T> ? T : never;

/** Options controlling how a value is read from / written to storage. */
export interface StorageOptions {
  /** Store and read the value as a raw string instead of JSON. Default: false. */
  raw?: boolean;
  /**
   * Legacy (old / un-namespaced) key to migrate from. On the first `get`, if the
   * canonical key is absent but the legacy key is present, the value is copied to
   * the canonical key, the legacy key is removed, and the value is returned.
   */
  legacyKey?: string;
}

/** Registry entry: canonical namespaced key + read/write options. */
export interface StorageKeyConfig extends StorageOptions {
  key: string;
  /**
   * Holds one session's server data (names, counts, ids of an organization's
   * records), so it is removed whenever a session starts or ends; see
   * `StorageService.clearSessionData`. UI preferences leave this unset.
   */
  sessionScoped?: boolean;
}
