// Types for the enterprise reporting stack (templates / scheduled / runs).
// Phase 1 introduces only what the async generate flow needs; later phases extend.

// The pipeline's own vocabulary (Servers/services/reporting/reportRunOrchestrator).
// partial_success means generated but a delivery channel failed or part of a section
// could not be read — it is still downloadable and must not be presented as an error.
export type ReportRunStatus = "queued" | "running" | "success" | "failed" | "partial_success";

export interface ReportRun {
  id: number;
  organization_id: number;
  status: ReportRunStatus;
  triggered_by: string;
  file_id: number | null;
  output_filename: string | null;
  output_mime_type: string | null;
  companion_file_id?: number | null;
  companion_filename?: string | null;
  companion_mime_type?: string | null;
  /**
   * The run's final flag from its report parameters, as text ("true" or
   * "false"); null when the report takes no such parameter.
   */
  is_final?: string | null;
  error_message: string | null;
  /** Per-channel delivery outcome; carries the delivery reason behind partial_success. */
  delivery_status: Record<string, { status?: string; enabled?: boolean }> | null;
  archived_at: string | null;
  template_id: number | null;
  // The three below are joined by listRunsQuery, so they are present on
  // GET /reporting/runs rows and absent from GET /reporting/runs/:id, which is
  // a plain `SELECT *`. Optional rather than nullable for exactly that reason:
  // undefined means "this endpoint did not join it", null means "there is none".
  /** The run's template — joined, so an archived template still names its runs. */
  template_name?: string | null;
  /** The run's project, or null when it covers the whole organization. */
  scope_project_id?: string | null;
  scope_project_title?: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface GenerateReportRequestBody {
  projectId: number | string;
  /** Absent when the use case has no framework attached. */
  frameworkId?: number | string;
  projectFrameworkId?: number | string;
  reportType: string | string[];
  reportName?: string;
  format?: "pdf" | "docx";
  aiEnhanced?: boolean;
  llmKeyId?: number;
}

export interface GenerateReportResponse {
  runId: number;
}

// ---------------------------------------------------------------------------
// Section catalog (GET /api/reporting/sections)
// ---------------------------------------------------------------------------

export interface ReportSectionCatalogEntry {
  key: string;
  label: string;
  group: string;
  /** Report kinds this section is limited to. Absent means every report. */
  kinds?: string[];
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export type ReportScope = "project" | "organization";

/**
 * The AI blocks the backend runs. Mirrors
 * Servers/domain.layer/interfaces/i.reportTemplate.ts AiBlocksConfig.
 */
export interface AiBlocksConfig {
  sectionSummaries?: boolean;
  executiveSummary?: boolean;
  keyFindings?: boolean;
  recommendedActions?: boolean;
  riskAnalysis?: boolean;
  complianceGap?: boolean;
  vendorRisk?: boolean;
  /** The OSFI E-23 gap analysis; offered only for templates of kind osfi_e23. */
  e23Gap?: boolean;
}

/**
 * A template version's default target frameworks. Mirrors
 * Servers/domain.layer/interfaces/i.reportTemplate.ts FrameworkConfig.
 */
export interface FrameworkConfig {
  /**
   * Namespaced framework ids ("native:1"). Empty or omitted means every
   * framework in scope, which is what every report did before this existed.
   */
  frameworkIds?: string[];
}

export type ReportFrequency = "daily" | "weekly" | "monthly" | "quarterly";

export type ReportParameterFieldType = "text" | "textarea" | "date" | "select" | "boolean";

export interface ReportParameterField {
  key: string;
  label: string;
  type: ReportParameterFieldType;
  required: boolean;
  maxLength?: number;
  options?: { value: string; label: string }[];
}

/** Mirrors Servers/domain.layer/interfaces/i.reportTemplate.ts ReportParametersConfig. */
export interface ReportParametersConfig {
  kind?: string;
  fields?: ReportParameterField[];
}

export type ReportParameters = Record<string, string | boolean>;

/** GET /api/v1/report-templates/:id/last-parameters (without period and isFinal). */
export interface LastReportParameters {
  parameters: ReportParameters;
  periodEnd: string | null;
}

export interface TemplateSectionConfig {
  key: string;
  reportSectionKey: string;
  label: string;
  core: boolean;
  defaultEnabled: boolean;
  supportedScopes: ReportScope[];
}

export interface SectionsConfig {
  sections: TemplateSectionConfig[];
}

export interface ReportTemplateVersion {
  id: number;
  template_id: number;
  version: number;
  sections_config: SectionsConfig;
  ai_blocks_config: AiBlocksConfig;
  // Optional, unlike its siblings, even though the column is NOT NULL DEFAULT
  // '{}': responses generated before the column existed carry no such key.
  framework_config?: FrameworkConfig;
  parameters_config?: ReportParametersConfig;
  format_config: Record<string, unknown>;
  branding_config: Record<string, unknown>;
  schedule_defaults: Record<string, unknown>;
  delivery_defaults: Record<string, unknown>;
  created_at: string;
}

export interface ReportTemplate {
  id: number;
  organization_id: number | null;
  name: string;
  slug: string;
  description: string | null;
  category: string;
  default_scope: ReportScope;
  supported_scopes: ReportScope[];
  recommended_frequency: string | null;
  is_system_template: boolean;
  is_active: boolean;
  created_at: string;
  latestVersion?: ReportTemplateVersion | null;
}

/** Body for POST /templates and PATCH /templates/:id. */
export interface ReportTemplateWriteBody {
  name?: string;
  description?: string | null;
  category?: string;
  default_scope?: ReportScope;
  supported_scopes?: ReportScope[];
  recommended_frequency?: string | null;
  is_active?: boolean;
  sections_config?: SectionsConfig;
  ai_blocks_config?: AiBlocksConfig;
}

// ---------------------------------------------------------------------------
// Per-run AI analyses (GET /api/reporting/runs/:id/analyses)
//
// These payload shapes are hand-mirrored from the backend zod schemas in
// Servers/services/reporting/analyzers/schemas.ts, pinned by
// Servers/services/reporting/analyzers/__tests__/payloadShape.test.ts.
// If that test fails, this block is what needs updating.
// ---------------------------------------------------------------------------

/**
 * Section keys that can appear in a report_run_analyses row.
 *
 * `sectionSummaries` is NOT one of the six registry analyzers — it is written
 * separately by runAnalyzers and persisted like the rest, so the endpoint
 * returns it and any consumer must handle it. Leaving it out of this union
 * is how a panel ends up silently ignoring a row that is really there.
 */
export type AnalysisSectionKey =
  | "executiveSummary"
  | "keyFindings"
  | "recommendedActions"
  | "riskAnalysis"
  | "complianceGap"
  | "vendorRisk"
  | "e23Gap"
  | "sectionSummaries";

/** The `severity` / `priority` enum shared by the analyzer schemas. */
export type AnalysisSeverity = "low" | "medium" | "high" | "critical";

export interface SectionSummariesPayload {
  summaries: Record<string, string>;
}

export interface ExecutiveSummaryPayload {
  summary: string;
  abstain_reason: string | null;
}

/**
 * The three row-level fields added by report-analyzer-v2.
 *
 * OPTIONAL on the read side even though the backend schema requires the key:
 * this interface describes rows already persisted in report_run_analyses, and
 * every row written by v1 has none of them. `basis` is additionally nullable
 * because the analyzer schema permits an explicit null rather than losing a
 * whole analysis to one missing label.
 */
export type AnalysisBasis = "observed" | "inferred" | "absent";

export interface KeyFindingsPayload {
  findings: Array<{
    text: string;
    section: string;
    severity: AnalysisSeverity;
    basis?: AnalysisBasis | null;
    what_would_close_this?: string | null;
    related_sections?: string[];
  }>;
  abstain_reason: string | null;
}

export interface RecommendedActionsPayload {
  actions: Array<{
    action: string;
    suggestedOwner: string | null;
    priority: AnalysisSeverity;
    rationale: string;
    basis?: AnalysisBasis | null;
  }>;
  abstain_reason: string | null;
}

export interface RiskAnalysisPayload {
  narrative: string;
  // `level` is a free string, not the severity enum: the analyzer copies the
  // risk level verbatim from the input, whose vocabulary is wider.
  top_risks: Array<{ name: string; level: string; why: string }>;
  abstain_reason: string | null;
}

export interface ComplianceGapPayload {
  narrative: string;
  gaps: Array<{
    control: string;
    framework?: string | null;
    gap: string;
    priority: AnalysisSeverity;
    basis?: AnalysisBasis | null;
    what_would_close_this?: string | null;
  }>;
  scores_caveat: string | null;
  abstain_reason: string | null;
}

export interface VendorRiskPayload {
  narrative: string;
  concerns: Array<{
    vendor: string;
    concern: string;
    severity: AnalysisSeverity;
    basis?: AnalysisBasis | null;
  }>;
  abstain_reason: string | null;
}

/** How far the MRM data bears out a group's self-assessed statuses. Never a compliance rating. */
export type E23GapPosition = "consistent" | "partly consistent" | "inconsistent" | "not assessable";

export interface E23GapPayload {
  narrative: string;
  principles: Array<{
    group: string;
    position: E23GapPosition;
    explanation: string;
    basis?: AnalysisBasis | null;
    what_would_close_this?: string | null;
  }>;
  abstain_reason: string | null;
}

export type AnalysisPayload =
  | ExecutiveSummaryPayload
  | KeyFindingsPayload
  | RecommendedActionsPayload
  | RiskAnalysisPayload
  | ComplianceGapPayload
  | VendorRiskPayload
  | E23GapPayload
  | SectionSummariesPayload
  // An abstained or failed analyzer persists a null payload. Consumers must
  // narrow before reading any field.
  | null;

export interface ReportRunAnalysis {
  id: number;
  report_run_id: number;
  section_key: string;
  payload: AnalysisPayload;
  analysis_model: string | null;
  analysis_version: number;
  analyzed_at: string;
  analyzed_by: number | null;
  audit_metadata: Record<string, unknown> | null;
}

/** Paginated envelope returned by GET /api/reporting/runs. */
export interface ReportRunPage {
  rows: ReportRun[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * GET /api/v1/scheduled-reports/:id: the stored schedule row plus its template
 * version's parameters_config, which the legacy list does not carry.
 */
export interface ScheduledReportDetail {
  id: number;
  name: string;
  report_parameters?: ReportParameters | null;
  parameters_config?: ReportParametersConfig;
  [key: string]: unknown;
}

export interface ScheduledReportUpdateBody {
  name?: string;
  scope?: ReportScope;
  projectId?: number | null;
  frameworkId?: number | null;
  /**
   * Namespaced framework ids ("native:1"). Empty or omitted means every
   * framework in scope, which is what every report did before this existed.
   */
  frameworkIds?: string[];
  projectFrameworkId?: number | null;
  sectionsConfig?: SectionsConfig;
  aiBlocksConfig?: AiBlocksConfig;
  format?: "pdf" | "docx";
  scheduleConfig?: Record<string, unknown>;
  deliveryConfig?: Record<string, unknown>;
  reportParameters?: ReportParameters;
}
