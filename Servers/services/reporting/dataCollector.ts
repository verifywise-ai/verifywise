/**
 * Data Collector Service for Report Generation
 * Collects and transforms data from various sources into unified report structure
 * Following VerifyWise clean architecture patterns
 */

import { formatIncidentDay } from "../../utils/validations/incidentManagementValidation.utils";
import { background, brand, riskMark, status, text } from "../../tools/design-tokens/palette";
import {
  ReportData,
  ReportMetadata,
  ReportBranding,
  ChartData,
  RenderedCharts,
  ProjectRisksSectionData,
  VendorsListSectionData,
  VendorRisksSectionData,
  ComplianceSectionData,
  AssessmentSectionData,
  ClausesAndAnnexesSectionData,
  NistSubcategoriesSectionData,
  ModelsListSectionData,
  ModelRisksSectionData,
  TrainingRegistrySectionData,
  PolicyManagerSectionData,
  IncidentManagementSectionData,
  FrameworkRequirementsSectionData,
  MrmFleetSectionData,
  E23ContradictionsSectionData,
  E23FixItListSectionData,
  E23GlanceSnapshot,
} from "../../domain.layer/interfaces/i.reportGeneration";
import type { SectionNotice } from "../../domain.layer/interfaces/i.reportGeneration";
import {
  generateRiskDistributionChart,
  generateRiskDonutChart,
  generateComplianceProgressChart,
  generateRiskLegend,
  generateAssessmentStatusChart,
  generateAssessmentLegend,
} from "./chartUtils";
import {
  getProjectRisksReportQuery,
  getAssessmentReportQuery,
  getComplianceReportQuery,
  getClausesReportQuery,
  getAnnexesReportQuery,
  getClausesReportQueryISO27001,
  getAnnexesReportQueryISO27001,
} from "../../utils/reporting.utils";
import { isoDate } from "./dateUtils";
import { summarizeIsoStatus } from "./isoStatusSummary";
import { FrameworkTarget, ReportScope, resolveFrameworkTargets } from "./reportScope";
import {
  collectFrameworkRequirements,
  isBundledFrameworkId,
} from "./collectors/frameworkRequirements";
import { parseFrameworkSelection, type ParsedFrameworkSelection } from "./frameworkSelection";
import {
  mergeAssessment,
  mergeClausesAndAnnexes,
  mergeCompliance,
  mergeFrameworkRequirements,
  mergeNistSubcategories,
  SectionContribution,
} from "./mergeSections";
import { getOrganizationByIdQuery } from "../../utils/organization.utils";
import { getCompanyLogoQuery } from "../../utils/aiTrustCentre.utils";
import {
  imageToLogoDataUri,
  logoRejectionReason,
  safeLogoDataUri,
} from "../../utils/pdf/logoDataUri";
import { getUserByIdQuery } from "../../utils/user.utils";
import { getProjectByIdQuery } from "../../utils/project.utils";
import { getAllFrameworkByIdQuery } from "../../utils/framework.utils";
import { sequelize } from "../../database/db";
import logger, { logStructured, logStructuredError } from "../../utils/logger/fileLogger";
import { collectMrmModelFacts } from "./collectors/mrmModelFacts";
import { buildInventoryAppendix, buildMrmFleet } from "./e23/mrmFleet";
import { evaluateE23Rules } from "./e23/contradictionRules";
import { buildE23FixItList } from "./e23/fixItList";
import { buildE23Glance } from "./e23/glance";
import { E23_FRAMEWORK_ID, E23_KIND } from "./e23/e23Parameters";
import { QueryTypes } from "sequelize";
import { effectiveRiskLevelSql, getEffectiveRiskLevel } from "../../utils/riskLevel.utils";
import { EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID } from "../../structures";

export { isoDate };

/**
 * Risk level colour mapping.
 *
 * The `... risk` keys are what `risks.risk_level_autocalculated` actually
 * holds — see Clients/src/domain/enums/riskLevelAutoCalculated.enum.ts. Until
 * 2026-07-29 only the unsuffixed forms were here, so every real level missed
 * and the report's donut, bar chart and legend rendered uniformly grey.
 *
 * Bars and slices use the solid risk marks (phase 1 restyle), not the
 * darker text colours meant for words on a tint.
 *
 * The unsuffixed keys are kept: vendor and model risk levels are written
 * without the suffix, and they share this map.
 */
const RISK_LEVEL_COLORS: Record<string, string> = {
  Critical: riskMark.critical,
  "Very high risk": riskMark.critical,
  "Very High": riskMark.critical,
  "High risk": riskMark.high,
  High: riskMark.high,
  "Medium risk": riskMark.medium,
  Medium: riskMark.medium,
  "Low risk": riskMark.low,
  Low: riskMark.low,
  "Very low risk": riskMark.veryLow,
  "Very Low": riskMark.veryLow,
  "No risk": text.icon,
};

// A future status chart should use status.success.text, status.warning.text,
// status.error.text, and text.secondary from the shared palette.

/** E-23 sections that are built from the MRM data (sign-off is not). */
const MRM_SECTION_KEYS = [
  "mrmFleet",
  "e23Contradictions",
  "e23FixItList",
  "mrmInventoryAppendix",
] as const;
const MRM_FAILURE_DETAIL = "Model risk management data";
const E23_CHECKLIST_FAILURE_DETAIL = "OSFI E-23 checklist";

/**
 * The E-23 part of a requirements section, for the rules. Undefined when no
 * E-23 pairing was read, and also when any E-23 pairing failed: rules run on a
 * partial checklist would report a requirement as missing that is only unread.
 */
const e23Only = (
  data: FrameworkRequirementsSectionData | undefined,
  failed: FrameworkTarget[],
): FrameworkRequirementsSectionData | undefined => {
  if (failed.some((t) => t.frameworkId === E23_FRAMEWORK_ID)) return undefined;
  const frameworks = (data?.frameworks ?? []).filter((f) => f.frameworkId === E23_FRAMEWORK_ID);
  return frameworks.length > 0 ? { frameworks } : undefined;
};

const LOGO_REJECTION_TEXT = {
  size: "larger than 5 MB",
  type: "not a png, jpeg, gif, webp or svg image",
} as const;

export class ReportDataCollector {
  private organizationId: number;
  private projectId: number;
  private frameworkId: number;
  private projectFrameworkId: number;
  private userId: number;
  private scope: ReportScope;
  /**
   * The projects_frameworks pairings this report covers. Undefined on the
   * legacy single-target path (createDataCollector), which keeps behaving
   * exactly as it did — one project, one framework, taken from the fields
   * above.
   */
  private targets?: FrameworkTarget[];
  /**
   * The parsed framework selection. Empty means every framework in scope, and
   * every narrowing below is skipped — that is the backward-compatible path
   * every pre-existing schedule takes.
   */
  private selection: ParsedFrameworkSelection = {
    native: [],
    plugin: [],
    custom: [],
    invalid: [],
  };
  /**
   * How many entries the caller actually supplied — NOT how many parsed.
   *
   * This, and not the parse result, is what "filtered" means here, so that this
   * collector and resolveFrameworkTargets agree on every input. reportScope.ts
   * carries a second guard for a selection that parsed to nothing resolvable
   * (`isEmptySelection(selection) && (frameworkIds ?? []).length > 0` — see
   * reportScope.ts:72) and hands back zero targets for it. Keying off the parse
   * result instead would make an invalid-only selection such as ["abc"],
   * ["plugin:SOC2"] (the plugin regex is lower-case only) or ["native:0"] look
   * UNFILTERED here while reportScope had already narrowed it to nothing — so
   * scopedProjectIds() would return null, projectRisks would fall through to
   * fetchOrganizationRisks(), and the report would show every project's risks
   * beside silently empty framework sections. That widening is precisely what
   * reportScope's guard exists to prevent.
   */
  private suppliedFrameworkCount = 0;

  constructor(
    organizationId: number,
    projectId: number,
    frameworkId: number,
    projectFrameworkId: number,
    userId: number,
    scope: ReportScope = "project",
    targets?: FrameworkTarget[],
    frameworkIds?: string[] | null,
  ) {
    this.organizationId = organizationId;
    this.projectId = projectId;
    this.frameworkId = frameworkId;
    this.projectFrameworkId = projectFrameworkId;
    this.userId = userId;
    this.scope = scope;
    this.targets = targets;
    this.selection = parseFrameworkSelection(frameworkIds ?? []);
    this.suppliedFrameworkCount = (frameworkIds ?? []).length;
  }

  /**
   * The pairings to collect framework sections from, resolved once and cached
   * into this.targets.
   *
   * The scoped path arrives with its set already resolved off
   * projects_frameworks. The legacy manual path names one pairing in its
   * request body, and that naming cannot be taken on trust: the wizard
   * submitted a hardcoded (framework 1, projects_frameworks 1) for any use
   * case carrying no framework, and projects_frameworks id 1 is a live row
   * belonging to whichever project holds it.
   *
   * Standing that up as a synthetic target made the run fail two different
   * ways depending on whether the row existed. Where it did not,
   * collectCompliance -> getVisibleEuCategoryIdsForProject dereferenced the
   * missing row ("Cannot read properties of undefined (reading 'tier')").
   * Where it did, compliance silently collected THAT project's requirements
   * into this report and the run only died later in getAssessmentReportQuery
   * ("Project framework id not found") — and with the assessment section
   * deselected it would not have died at all, returning another project's
   * data under this one's name.
   *
   * So the named pairing is looked up like any other. One that does not exist
   * resolves to no targets, and the section-notice path reports the gap the
   * way it does for every other unservable section.
   */
  private async resolveTargets(): Promise<FrameworkTarget[]> {
    if (this.targets) return this.targets;
    this.targets = await resolveFrameworkTargets("project", this.projectId, this.organizationId, [
      `native:${this.frameworkId}`,
    ]);
    return this.targets;
  }

  /**
   * True when the caller supplied a framework selection at all.
   *
   * Deliberately the supplied count rather than !isEmptySelection(selection):
   * see suppliedFrameworkCount. An entry that parses to nothing resolvable is
   * still a filter, and treating it as "no filter" would widen the report.
   */
  private isFiltered(): boolean {
    return this.suppliedFrameworkCount > 0;
  }

  /**
   * The projects a filtered report may read project-scoped sections from, or
   * null when unfiltered. An EMPTY array is a real answer meaning "no project
   * in scope carries a selected framework" — callers must skip the section, not
   * build `= ANY('{}')`, which hits Postgres empty-array type inference.
   */
  private scopedProjectIds(targets: FrameworkTarget[]): number[] | null {
    if (!this.isFiltered()) return null;
    return Array.from(new Set(targets.map((t) => t.projectId)));
  }

  /**
   * Why a filtered report cannot serve a section.
   *
   * "unresolved_framework" is reserved for the one case its declared meaning
   * covers — a plugin:/custom: framework was selected and that data path is not
   * available yet — because that is the sentence the renderers print: "The
   * selected framework is a plugin framework, which reports do not yet cover."
   * Hence the plugin/custom test rather than a bare `native.length === 0`.
   *
   * Everything else falls to "no_framework_target", including an invalid-only
   * selection such as ["abc"] or ["plugin:SOC2"] (the plugin regex is
   * lower-case only). Nothing about those is pending plugin support, so the
   * plugin sentence would be flatly false for them, whereas "no project in
   * scope uses a framework that provides this section" is true.
   *
   * The plugin/custom test IS the discriminator, including for the empty
   * selection an earlier revision gated on separately: no selection means no
   * plugin and no custom entries, so an unfiltered gap already falls to
   * "no_framework_target" rather than telling the reader a framework they never
   * picked is pending support. The leading isFiltered() is kept as a guard and
   * is currently implied by the clause after it — a non-empty plugin or custom
   * list can only come from a supplied selection.
   */
  private filterNoticeReason(): SectionNotice["reason"] {
    return this.isFiltered() && this.selection.native.length === 0 && this.hasUnservedNonNative()
      ? "unresolved_framework"
      : "no_framework_target";
  }

  /**
   * True when the selection named a plugin: or custom: framework. Phase 1 has
   * no data path for either, so every such entry is silently dropped:
   * projects_frameworks holds native pairings only, and resolveFrameworkTargets
   * filters on selection.native alone.
   *
   * NOT the invalid list. "abc" is a typo, not a framework pending support, and
   * the sentence unresolved_framework prints ("The selected framework is a
   * plugin framework, which reports do not yet cover") would be flatly false
   * for it — the same discrimination filterNoticeReason makes.
   */
  private hasUnservedNonNative(): boolean {
    return this.selection.plugin.length > 0 || this.selection.custom.length > 0;
  }

  /**
   * Collect all report data based on requested sections
   *
   * Section Groups:
   * - Risk Analysis: projectRisks, vendorRisks, modelRisks
   * - Compliance & Governance: compliance, assessment (EU AI Act), clausesAndAnnexes (ISO), nistSubcategories (NIST)
   * - Organization: vendors, models, trainingRegistry, policyManager, incidentManagement
   *
   * Framework-specific sections:
   * - Framework 1 (EU AI Act): assessment, compliance
   * - Framework 2 (ISO 42001): clausesAndAnnexes
   * - Framework 3 (ISO 27001): clausesAndAnnexes
   * - Framework 4 (NIST AI RMF): nistSubcategories
   */
  async collectAllData(
    sections: string[],
    run: Pick<ReportMetadata, "reportKind" | "reportParameters"> = {},
    options: {
      /** E-23 runs only: the previous comparable run's glance, or null. */
      priorE23Glance?: E23GlanceSnapshot | null;
    } = {},
  ): Promise<ReportData> {
    const metadata: ReportMetadata = { ...(await this.collectMetadata()), ...run };
    const branding = await this.collectBranding();
    // Drop the project filter when the report covers the whole organization,
    // or when its single project is itself organizational. These are two
    // different reasons for the same query shape, which is why the report's
    // scope does not reuse metadata.isOrganizational — that one still means
    // "projects.is_organizational", and docxGenerator renders off it.
    const orgWide = this.scope === "organization" || metadata.isOrganizational;
    const targets = await this.resolveTargets();

    const sectionData: ReportData["sections"] = {};
    const sectionNotices: SectionNotice[] = [];
    const scopedProjectIds = this.scopedProjectIds(targets);
    const noticeReason = this.filterNoticeReason();
    // An empty scoped set means the filter matched no project at all. Every
    // section below that depends on a pairing has to report it rather than
    // quietly return nothing.
    const filteredToNothing = scopedProjectIds !== null && scopedProjectIds.length === 0;

    // A notice is only ever pushed for a section the caller NAMED. "all" is the
    // legacy manual-report request meaning "whatever this estate has", not "I
    // expected these twelve", and a notice per unserved section would turn every
    // single-framework estate's report into a wall of them. Templates always
    // name their sections, so they still get notices.
    const requested = (key: string) => sections.includes(key);

    // A dropped plugin:/custom: entry is reported ONCE for the whole report,
    // not per section, and REGARDLESS of whether native entries also resolved.
    //
    // The mixed selection is why: ["native:2", "plugin:soc2"] narrows to
    // native [2], resolves real ISO 42001 pairings, serves every section it
    // was asked for — and drops soc2 in complete silence. Nothing was empty,
    // so no per-section notice can carry the fact, and the reader is left
    // believing the report covers a framework it never read. Hence a
    // report-level entry rather than a reason on some section.
    //
    // The sectionKey is prose, not a REPORT_SECTION_CATALOG key, because this
    // notice belongs to no section. Both renderers print
    // `NOTICE_LABELS[sectionKey] ?? sectionKey` (docxGenerator.ts,
    // templates/reports/report-pdf.ejs), so it renders as written without
    // either of them needing a new label.
    //
    // Unconditional — it is not gated on `requested()` the way the section
    // notices below are. That rule exists to stop an "all" request producing a
    // notice per unserved section; this is one line, and an "all" report whose
    // selection was dropped is exactly the report most in need of it.
    if (this.hasUnservedNonNative()) {
      sectionNotices.push({ sectionKey: "Framework selection", reason: "unresolved_framework" });
    }

    // ============================================
    // RISK ANALYSIS GROUP
    // ============================================

    // Project/Use Case Risks - common for all.
    //
    // Widened by the report's scope alone, NOT by orgWide. The five sections
    // below have always shown the whole tenant for an organizational project,
    // but risks never have: ISO 42001, ISO 27001 and NIST projects all carry
    // is_organizational, and a project report of one of them must still name
    // its own risks rather than every project's.
    if (sections.includes("projectRisks") || sections.includes("all")) {
      // The skip is unconditional on an empty scoped set — it is what keeps the
      // query out of `= ANY('{}')` — while the notice stays on the explicit
      // request alone.
      if (filteredToNothing) {
        if (requested("projectRisks")) {
          sectionNotices.push({ sectionKey: "projectRisks", reason: noticeReason });
        }
      } else {
        sectionData.projectRisks = await this.collectProjectRisks(
          this.scope === "organization",
          scopedProjectIds,
        );
      }
    }

    // Vendor Risks - available for all report types
    // For organizational reports, shows ALL vendor risks across organization
    // For use case reports, shows vendor risks filtered by project
    if (sections.includes("vendorRisks") || sections.includes("all")) {
      sectionData.vendorRisks = await this.collectVendorRisks(orgWide);
    }

    // Model Risks - available for all report types
    // For organizational reports, shows ALL model risks across organization
    // For use case reports, shows model risks filtered by project
    if (sections.includes("modelRisks") || sections.includes("all")) {
      sectionData.modelRisks = await this.collectModelRisks(orgWide);
    }

    // ============================================
    // COMPLIANCE & GOVERNANCE GROUP
    // ============================================

    // Framework sections are gated on the framework a pairing carries, and a
    // report can cover many pairings — every framework of one project under
    // project scope, every project's under organization scope. Collect each
    // section once per pairing that supports it, then merge.
    //
    // Until 2026-07-29 this read a single this.frameworkId, which arrived as 0
    // from every wizard-driven run: the wizard's picker selects frameworks for
    // the report as a SET (frameworkIds, empty meaning all), and never fed a
    // single scalar id here. A 0 matches none of the ids below, so all four
    // sections were silently dropped from the report.
    // EU AI Act (organization) is the EU AI Act's organization-wide controls and
    // questions on the organizational project, so it has the same sections.
    const euTargets = targets.filter(
      (t) =>
        (t.frameworkId === 1 && !t.isOrganizationalProject) ||
        t.frameworkId === EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID,
    );
    const isoTargets = targets.filter((t) => t.frameworkId === 2 || t.frameworkId === 3);
    const nistTargets = targets.filter((t) => t.frameworkId === 4);

    // EU AI Act specific sections (frameworkId = 1)
    if (euTargets.length > 0) {
      if (sections.includes("compliance") || sections.includes("all")) {
        sectionData.compliance = mergeCompliance(
          await this.perTarget(euTargets, (t) => this.collectCompliance(t)),
        );
      }

      if (sections.includes("assessment") || sections.includes("all")) {
        sectionData.assessment = mergeAssessment(
          await this.perTarget(euTargets, (t) => this.collectAssessment(t)),
        );
      }
    } else {
      for (const key of ["compliance", "assessment"]) {
        if (requested(key)) {
          sectionNotices.push({ sectionKey: key, reason: noticeReason });
        }
      }
    }

    // ISO 42001 and ISO 27001 specific sections (frameworkId = 2 or 3)
    //
    // No !isOrganizational guard here, unlike EU AI Act above. frameworks.
    // is_organizational is true for ISO 42001, ISO 27001 and NIST AI RMF, and
    // createNewProjectQuery only lets a project take frameworks whose flag
    // matches its own — so these three can ONLY ever sit on an organizational
    // project. Requiring !isOrganizational made both branches unreachable and
    // silently dropped the section from every report that asked for it.
    // The frameworkId check is sufficient on its own: the collector is built
    // from a real projects_frameworks row, so the pairing is already valid.
    if (isoTargets.length > 0) {
      if (sections.includes("clausesAndAnnexes") || sections.includes("all")) {
        sectionData.clausesAndAnnexes = mergeClausesAndAnnexes(
          await this.perTarget(isoTargets, (t) => this.collectClausesAndAnnexes(t)),
        );
      }
    } else if (requested("clausesAndAnnexes")) {
      sectionNotices.push({ sectionKey: "clausesAndAnnexes", reason: noticeReason });
    }

    // NIST AI RMF specific sections (frameworkId = 4) — same reasoning.
    if (nistTargets.length > 0) {
      if (sections.includes("nistSubcategories") || sections.includes("all")) {
        sectionData.nistSubcategories = mergeNistSubcategories(
          await this.perTarget(nistTargets, (t) => this.collectNistSubcategories(t)),
        );
      }
    } else if (requested("nistSubcategories")) {
      sectionNotices.push({ sectionKey: "nistSubcategories", reason: noticeReason });
    }

    // Bundled frameworks (ids 5-28, 30 and 31) share one generic section.
    //
    // An E-23 kind run also needs the E-23 (framework 26) requirements for its
    // rules, fix-it list and glance, whether or not the section itself was
    // selected. When it was, the E-23 part is read off the section; when it was
    // not, only the E-23 pairings are collected, the same way.
    const isE23Run = run.reportKind === E23_KIND;
    const bundledTargets = targets.filter((t) => isBundledFrameworkId(t.frameworkId));
    const e23Targets = bundledTargets.filter((t) => t.frameworkId === E23_FRAMEWORK_ID);
    const wantsRequirements =
      sections.includes("frameworkRequirements") || sections.includes("all");
    let e23Requirements: FrameworkRequirementsSectionData | undefined;
    let e23ChecklistFailed = false;
    if (bundledTargets.length > 0 && wantsRequirements) {
      const { data, failed } = await this.collectBundledRequirements(
        bundledTargets,
        metadata.generatedAt,
        sectionNotices,
      );
      sectionData.frameworkRequirements = data;
      if (isE23Run) {
        e23Requirements = e23Only(data, failed);
        e23ChecklistFailed = failed.some((t) => t.frameworkId === E23_FRAMEWORK_ID);
        if (e23Targets.length === 0 && requested("frameworkRequirements")) {
          sectionNotices.push({ sectionKey: "frameworkRequirements", reason: noticeReason });
        }
      }
    } else if (bundledTargets.length === 0 && requested("frameworkRequirements")) {
      sectionNotices.push({ sectionKey: "frameworkRequirements", reason: noticeReason });
    } else if (isE23Run && e23Targets.length > 0) {
      const { data, failed } = await this.collectBundledRequirements(
        e23Targets,
        metadata.generatedAt,
        sectionNotices,
      );
      e23Requirements = e23Only(data, failed);
      e23ChecklistFailed = failed.length > 0;
    }

    if (isE23Run) {
      // No E-23 pairing at all: the rules cannot run and the fix-it list has no
      // requirement items; each selected section says so itself, so the fix-it
      // list never reads as clear whichever sections were selected. A pairing
      // that exists but failed is a read failure instead, said on each section
      // it leaves incomplete (the rules, and the fix-it list's requirement items).
      if (e23Targets.length === 0) {
        for (const key of ["e23Contradictions", "e23FixItList"]) {
          if (requested(key)) sectionNotices.push({ sectionKey: key, reason: noticeReason });
        }
      }
      if (e23ChecklistFailed) {
        for (const key of ["e23Contradictions", "e23FixItList"]) {
          if (requested(key)) {
            sectionNotices.push({
              sectionKey: key,
              reason: "collection_failed",
              detail: E23_CHECKLIST_FAILURE_DETAIL,
            });
          }
        }
      }
      await this.collectE23Sections({
        requested,
        generatedAt: metadata.generatedAt,
        reportParameters: run.reportParameters,
        requirements: e23Requirements,
        priorGlance: options.priorE23Glance ?? null,
        sectionData,
        sectionNotices,
      });
    }

    // ============================================
    // ORGANIZATION GROUP
    // ============================================

    // Vendors list - for all reports
    if (sections.includes("vendors") || sections.includes("all")) {
      sectionData.vendors = await this.collectVendorsList(orgWide);
    }

    // Models list - for all reports
    if (sections.includes("models") || sections.includes("all")) {
      sectionData.models = await this.collectModelsList(orgWide);
    }

    if (sections.includes("trainingRegistry") || sections.includes("all")) {
      sectionData.trainingRegistry = await this.collectTrainingRegistry();
    }

    if (sections.includes("policyManager") || sections.includes("all")) {
      sectionData.policyManager = await this.collectPolicyManager();
    }

    if (sections.includes("incidentManagement") || sections.includes("all")) {
      sectionData.incidentManagement = await this.collectIncidentManagement(orgWide);
    }

    // Charts are derived from the sections that were just collected, not
    // fetched again. They used to re-run getComplianceReportQuery and
    // getAssessmentReportQuery — which fans out to two queries per pairing on
    // an organization report — and a chart built from a second read can
    // disagree with the table beside it.
    const charts = this.deriveCharts(sectionData);
    const renderedCharts = this.renderCharts(charts);

    return {
      metadata,
      branding,
      charts,
      renderedCharts,
      sections: sectionData,
      sectionNotices,
      ...(e23Requirements && { e23Requirements }),
    };
  }

  /**
   * Collects the frameworkRequirements section over bundled pairings. One
   * pairing that cannot be read must not lose the report: each is collected
   * independently, the failed one is named in a notice, the rest are merged.
   */
  private async collectBundledRequirements(
    bundledTargets: FrameworkTarget[],
    generatedAt: Date,
    sectionNotices: SectionNotice[],
  ): Promise<{
    data: FrameworkRequirementsSectionData | undefined;
    failed: FrameworkTarget[];
  }> {
    const failedTargets: FrameworkTarget[] = [];
    const contributions: SectionContribution<FrameworkRequirementsSectionData>[] = [];
    for (const t of bundledTargets) {
      try {
        contributions.push({
          useCase: t.projectTitle,
          framework: t.frameworkName,
          data: await collectFrameworkRequirements(
            t,
            this.organizationId,
            generatedAt,
            this.resolveUserNames.bind(this),
          ),
        });
      } catch (error) {
        logger.error(
          `Report: frameworkRequirements collection failed (organizationId=${this.organizationId}, ` +
            `frameworkId=${t.frameworkId}, projectFrameworkId=${t.projectFrameworkId}): ` +
            `${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
        );
        failedTargets.push(t);
      }
    }
    // "<framework> for <use case>"; the project id is appended only when two
    // failures would otherwise read the same.
    const describe = (t: FrameworkTarget) =>
      t.isOrganizationalProject
        ? `${t.frameworkName} (organization)`
        : `${t.frameworkName} for ${t.projectTitle}`;
    const counts = new Map<string, number>();
    failedTargets.forEach((t) => counts.set(describe(t), (counts.get(describe(t)) ?? 0) + 1));
    for (const t of failedTargets) {
      const base = describe(t);
      sectionNotices.push({
        sectionKey: "frameworkRequirements",
        reason: "collection_failed",
        detail: counts.get(base)! > 1 ? `${base} (use case #${t.projectId})` : base,
      });
    }
    return { data: mergeFrameworkRequirements(contributions), failed: failedTargets };
  }

  /**
   * The E-23 sections of a kind run (spec 8.3), all derived from one read of
   * the MRM data. Each is set only when selected; the glance always is.
   *
   * A failed MRM read does not fail the report: every selected section that
   * needs it gets a collection_failed notice and is left out, and the glance
   * carries mrmUnavailable with its model figures at 0.
   */
  private async collectE23Sections(input: {
    requested: (key: string) => boolean;
    generatedAt: Date;
    reportParameters: ReportMetadata["reportParameters"];
    requirements: FrameworkRequirementsSectionData | undefined;
    priorGlance: E23GlanceSnapshot | null;
    sectionData: ReportData["sections"];
    sectionNotices: SectionNotice[];
  }): Promise<void> {
    const { requested, generatedAt, requirements, sectionData, sectionNotices } = input;
    const params = input.reportParameters ?? {};
    const period =
      typeof params.periodStart === "string" && typeof params.periodEnd === "string"
        ? { start: params.periodStart, end: params.periodEnd }
        : null;

    let facts: Awaited<ReturnType<typeof collectMrmModelFacts>> | null = null;
    try {
      facts = await collectMrmModelFacts(
        this.organizationId,
        generatedAt,
        period,
        this.resolveUserNames.bind(this),
      );
    } catch (error) {
      logStructuredError(
        `Report: MRM model facts collection failed (organizationId=${this.organizationId})`,
        error,
        "collectE23Sections",
        "dataCollector.ts",
      );
      for (const key of MRM_SECTION_KEYS) {
        if (requested(key)) {
          sectionNotices.push({
            sectionKey: key,
            reason: "collection_failed",
            detail: MRM_FAILURE_DETAIL,
          });
        }
      }
    }

    let fleet: MrmFleetSectionData | undefined;
    let contradictions: E23ContradictionsSectionData | undefined;
    let fixIt: E23FixItListSectionData | undefined;
    if (facts) {
      const { models } = facts;
      fleet = buildMrmFleet(models, facts.activity, generatedAt);
      contradictions = evaluateE23Rules({ requirements, models, generatedAt });
      fixIt = buildE23FixItList({ requirements, contradictions, models, generatedAt });
      if (requested("mrmFleet")) sectionData.mrmFleet = fleet;
      if (requested("e23Contradictions")) sectionData.e23Contradictions = contradictions;
      if (requested("e23FixItList")) sectionData.e23FixItList = fixIt;
      if (requested("mrmInventoryAppendix")) {
        sectionData.mrmInventoryAppendix = buildInventoryAppendix(models);
      }
    } else if (requested("e23FixItList")) {
      // Without the MRM data no rule runs and no model is read, but the
      // checklist's own items (sources 2 to 6) can still be listed; the
      // collection_failed notice above says the rest is missing. The glance
      // keeps its fix-it figure unmeasured (fixIt stays undefined).
      sectionData.e23FixItList = buildE23FixItList({
        requirements,
        contradictions: { available: false, fired: [], checked: [], notRun: [], coverage: {} },
        models: [],
        generatedAt,
      });
    }
    if (requested("signOff")) sectionData.signOff = {};

    sectionData.e23Glance = buildE23Glance({
      requirements,
      contradictions,
      fleet,
      fixIt,
      mrmUnavailable: facts === null,
      previous: input.priorGlance,
    });
  }

  /**
   * Runs one section collector across a set of pairings, tagging each result
   * with where it came from so the merge can label rows.
   *
   * Sequential rather than Promise.all: a whole-organization report can hold
   * dozens of pairings, and each collector fires several queries. Fanning them
   * all out at once would open more connections than the pool holds.
   */
  private async perTarget<T>(
    targets: FrameworkTarget[],
    collect: (target: FrameworkTarget) => Promise<T>,
  ): Promise<SectionContribution<T>[]> {
    const contributions: SectionContribution<T>[] = [];
    for (const target of targets) {
      contributions.push({
        useCase: target.projectTitle,
        framework: target.frameworkName,
        data: await collect(target),
      });
    }
    return contributions;
  }

  /**
   * Render chart data into SVG strings
   */
  private renderCharts(charts: ChartData): RenderedCharts {
    const rendered: RenderedCharts = {};

    if (charts.riskDistribution && charts.riskDistribution.length > 0) {
      rendered.riskDistributionBar = generateRiskDistributionChart(charts.riskDistribution, {
        width: 350,
        title: "Risk distribution by level",
      });
      rendered.riskDistributionDonut = generateRiskDonutChart(charts.riskDistribution, {
        size: 180,
      });
      rendered.riskLegend = generateRiskLegend(charts.riskDistribution, {
        width: 350,
        inline: true,
      });
    }

    if (charts.complianceProgress && charts.complianceProgress.length > 0) {
      rendered.complianceProgress = generateComplianceProgressChart(charts.complianceProgress, {
        width: 350,
        title: "Compliance progress by category",
      });
    }

    if (charts.assessmentStatus && charts.assessmentStatus.length > 0) {
      rendered.assessmentStatus = generateAssessmentStatusChart(charts.assessmentStatus, {
        size: 180,
        title: "",
      });
      rendered.assessmentLegend = generateAssessmentLegend(charts.assessmentStatus, { width: 300 });
    }

    return rendered;
  }

  /**
   * Collect report metadata
   */
  private async collectMetadata(): Promise<ReportMetadata> {
    if (this.scope === "organization") return this.collectOrganizationMetadata();

    // this.projectId, not targets[0]: a project with no framework yet has no
    // pairings at all, and it still has a title and risks of its own.
    const first = this.targets?.[0];
    const projectId = this.projectId;
    const project = await getProjectByIdQuery(projectId, this.organizationId);
    const framework = await getAllFrameworkByIdQuery(
      first?.frameworkId ?? this.frameworkId,
      this.organizationId,
    );
    const user = await getUserByIdQuery(this.userId);

    // getProjectByIdQuery has already resolved the owner's name.
    const ownerName: string | undefined = (project as any)?.dataValues?.owner_name;
    const projectOwnerName = !ownerName || ownerName === "Unassigned" ? "Unknown" : ownerName;

    return {
      projectId,
      projectTitle: project?.project_title || "Unknown Project",
      projectOwner: projectOwnerName,
      frameworkId: first?.frameworkId ?? this.frameworkId,
      // A project can hold several frameworks and the report covers all of
      // them, so name them all rather than only the first.
      frameworkName: this.frameworkNames() || framework?.name || "Unknown Framework",
      projectFrameworkId: first?.projectFrameworkId ?? this.projectFrameworkId,
      generatedAt: new Date(),
      generatedBy: user ? `${user.name || ""} ${user.surname || ""}`.trim() : "System",
      organizationId: this.organizationId,
      isOrganizational: project?.is_organizational || false,
      scope: this.scope,
    };
  }

  /** Distinct framework names across the report's pairings, in target order. */
  private frameworkNames(): string {
    return Array.from(
      new Set((this.targets ?? []).map((t) => t.frameworkName).filter(Boolean)),
    ).join(", ");
  }

  /**
   * Metadata for a whole-organization report. There is no single project to
   * name, so the organization stands in as the subject and isOrganizational is
   * set — that flag is the renderers' signal to drop the project line, and no
   * section gate reads it any more (the framework gates read each pairing's
   * own project flag).
   */
  private async collectOrganizationMetadata(): Promise<ReportMetadata> {
    const user = await getUserByIdQuery(this.userId);
    const organization = await getOrganizationByIdQuery(this.organizationId);

    return {
      projectId: 0,
      projectTitle: organization?.name || "Organization",
      projectOwner: "-",
      frameworkId: 0,
      frameworkName: this.frameworkNames() || "All frameworks",
      projectFrameworkId: 0,
      generatedAt: new Date(),
      generatedBy: user ? `${user.name || ""} ${user.surname || ""}`.trim() : "System",
      organizationId: this.organizationId,
      isOrganizational: true,
      scope: "organization",
    };
  }

  /**
   * Collect organization branding (the organization the report is generated
   * in). The logo goes into the rendered HTML, so it must be an inline image:
   * organizations.logo is kept only when it is an image data URI; otherwise
   * the logo uploaded in Settings is read here and inlined. With neither, the
   * cover shows the organization name.
   */
  private async collectBranding(): Promise<ReportBranding> {
    let organizationName = "VerifyWise";
    let organizationLogo: string | undefined;

    const organization = await getOrganizationByIdQuery(this.organizationId);
    if (organization) {
      organizationName = organization.name || "VerifyWise";
      organizationLogo = safeLogoDataUri(organization.logo);
    }
    if (!organizationLogo) {
      organizationLogo = await this.uploadedLogoDataUri();
    }

    return {
      organizationName,
      organizationLogo,
      primaryColor: brand.primary,
      secondaryColor: text.primary,
    };
  }

  /** The logo uploaded in Settings as a data URI; a missing or unreadable file gives none. */
  private async uploadedLogoDataUri(): Promise<string | undefined> {
    try {
      const logo = await getCompanyLogoQuery(this.organizationId);
      const reason = logoRejectionReason(logo?.content);
      if (reason === "size" || reason === "type") {
        logStructured(
          "processing",
          `report branding: uploaded logo not used (${LOGO_REJECTION_TEXT[reason]})`,
          "collectBranding",
          "dataCollector.ts",
        );
      }
      return reason ? undefined : imageToLogoDataUri(logo?.content);
    } catch (error) {
      logStructuredError(
        "report branding: uploaded logo not read",
        error,
        "collectBranding",
        "dataCollector.ts",
      );
      return undefined;
    }
  }

  /**
   * Chart data, derived from the sections the report already collected.
   *
   * Every chart here restates a section beside it — the risk donut is
   * projectRisks' own risksByLevel, the compliance bars are its controls
   * grouped by family, the assessment donut is its answered/total. Reading the
   * database a second time to draw them cost a duplicate query per pairing and
   * let a chart disagree with the table under it.
   */
  private deriveCharts(sections: ReportData["sections"]): ChartData {
    const chartData: ChartData = {};

    if (sections.projectRisks) {
      chartData.riskDistribution = sections.projectRisks.risksByLevel;
    }

    if (sections.compliance) {
      const progressMap: Record<string, { completed: number; total: number }> = {};
      sections.compliance.controls.forEach((control) => {
        // Control families are the framework's own, so the same family from
        // two use cases pools into one bar.
        const category = control.category || "Other";
        if (!progressMap[category]) progressMap[category] = { completed: 0, total: 0 };
        progressMap[category].total++;
        // collectCompliance maps the row's "Done" to the section's status.
        if (control.status === "Done") progressMap[category].completed++;
      });

      chartData.complianceProgress = Object.entries(progressMap).map(([category, data]) => ({
        category,
        completed: data.completed,
        total: data.total,
        percentage: data.total > 0 ? Math.round((data.completed / data.total) * 100) : 0,
      }));
    }

    if (sections.assessment) {
      const { answeredQuestions, totalQuestions } = sections.assessment;
      chartData.assessmentStatus = [
        { status: "Answered", count: answeredQuestions, color: status.success.text },
        {
          status: "Pending",
          count: Math.max(totalQuestions - answeredQuestions, 0),
          color: background.hover,
        },
      ];
    }

    return chartData;
  }

  /**
   * Collect project risks section data
   */
  private async collectProjectRisks(
    orgWide = false,
    scopedProjectIds: number[] | null = null,
  ): Promise<ProjectRisksSectionData> {
    const risks =
      scopedProjectIds && scopedProjectIds.length > 0
        ? await this.fetchRisksForProjects(scopedProjectIds)
        : orgWide
          ? await this.fetchOrganizationRisks()
          : ((await getProjectRisksReportQuery(this.projectId, this.organizationId)) as any[]);

    const risksByLevel: Record<string, number> = {};
    risks.forEach((risk) => {
      const level = getEffectiveRiskLevel(risk) || "Unknown";
      risksByLevel[level] = (risksByLevel[level] || 0) + 1;
    });

    return {
      totalRisks: risks.length,
      risksByLevel: Object.entries(risksByLevel).map(([level, count]) => ({
        level,
        count,
        color: RISK_LEVEL_COLORS[level] || text.icon,
      })),
      risks: risks.map((risk) => ({
        id: risk.id,
        name: risk.risk_name || "Unnamed Risk",
        description: risk.risk_description || "",
        riskLevel: getEffectiveRiskLevel(risk) || "Unknown",
        impact: risk.severity || "Unknown",
        likelihood: risk.likelihood || "Unknown",
        // `risks` carries both columns and they are orthogonal — a risk can be
        // mitigation_status 'Completed' while approval_status is 'Rejected'.
        // Reading approval under this name made the section's "how many are
        // unmitigated" question answer against approval state instead.
        // The status is optional; a risk with none has not started mitigation.
        mitigationStatus: risk.mitigation_status || "Not Started",
        owner:
          `${risk.risk_owner_name || ""} ${risk.risk_owner_surname || ""}`.trim() || "Unassigned",
      })),
    };
  }

  /**
   * Every risk in the organization, for a report that is not pinned to one
   * project. getProjectRisksReportQuery cannot serve this: it joins
   * projects_risks to filter on a project id, which both drops risks linked to
   * no project and — before scope existed — returned nothing at all when the
   * report was handed a project id of 0.
   *
   * DISTINCT because projects_risks is many-to-many: a risk shared by two use
   * cases would otherwise be counted twice in the totals and the chart.
   */
  private async fetchOrganizationRisks(): Promise<any[]> {
    return (await sequelize.query(
      `SELECT DISTINCT ON (risk.id)
              risk.*, u.name AS risk_owner_name, u.surname AS risk_owner_surname
         FROM risks risk
         LEFT JOIN users u ON risk.risk_owner = u.id
        WHERE risk.organization_id = :organizationId
          AND risk.is_deleted = false
        ORDER BY risk.id`,
      { replacements: { organizationId: this.organizationId }, type: QueryTypes.SELECT },
    )) as any[];
  }

  /**
   * Risks of a specific set of projects — the framework filter's project tier.
   *
   * DISTINCT ON (risk.id) because projects_risks is many-to-many: one risk
   * linked to two selected projects would otherwise be counted twice, and
   * risksByLevel feeds the risk donut.
   *
   * `= ANY(ARRAY[:ids]::INTEGER[])` rather than the bare `= ANY(:ids)`:
   * sequelize expands an array replacement to a comma list by string
   * substitution, so the bare form renders `ANY(5, 7)` and is a syntax error.
   * This is the same trap resolveUserNames documents below, and the form used
   * by every other array predicate in the codebase.
   */
  private async fetchRisksForProjects(projectIds: number[]): Promise<any[]> {
    return (await sequelize.query(
      `SELECT DISTINCT ON (risk.id)
              risk.*, pr.project_id AS project_id,
              u.name AS risk_owner_name, u.surname AS risk_owner_surname
         FROM risks risk
         JOIN projects_risks pr ON risk.id = pr.risk_id AND pr.organization_id = :organizationId
         LEFT JOIN users u ON risk.risk_owner = u.id
        WHERE risk.organization_id = :organizationId
          AND risk.is_deleted = false
          AND pr.project_id = ANY(ARRAY[:scopedProjectIds]::INTEGER[])
        ORDER BY risk.id`,
      {
        replacements: { organizationId: this.organizationId, scopedProjectIds: projectIds },
        type: QueryTypes.SELECT,
      },
    )) as any[];
  }

  /**
   * Collect vendors list section data (Organization group)
   * For organizational reports: all vendors
   * For use case reports: vendors linked to project
   */
  private async collectVendorsList(isOrganizational: boolean): Promise<VendorsListSectionData> {
    try {
      let vendorsQuery: string;
      let replacements: Record<string, any> = {};

      if (isOrganizational) {
        // Get all vendors for organizational reports
        vendorsQuery = `
          SELECT v.*, u.name as assignee_name, u.surname as assignee_surname
          FROM vendors v
          LEFT JOIN users u ON v.assignee = u.id
          WHERE v.organization_id = :organizationId
          ORDER BY v.vendor_name ASC
        `;
        replacements = { organizationId: this.organizationId };
      } else {
        // Get only project-linked vendors for use case reports
        vendorsQuery = `
          SELECT DISTINCT v.*, u.name as assignee_name, u.surname as assignee_surname
          FROM vendors v
          JOIN vendors_projects vp ON v.id = vp.vendor_id AND vp.organization_id = v.organization_id
          LEFT JOIN users u ON v.assignee = u.id
          WHERE v.organization_id = :organizationId AND vp.project_id = :projectId
          ORDER BY v.vendor_name ASC
        `;
        replacements = { organizationId: this.organizationId, projectId: this.projectId };
      }

      const vendors = (await sequelize.query(vendorsQuery, {
        replacements,
        type: QueryTypes.SELECT,
      })) as any[];

      return {
        totalVendors: vendors.length,
        vendors: vendors.map((v) => ({
          id: v.id,
          name: v.vendor_name || "Unknown Vendor",
          website: v.website,
          contactPerson: v.vendor_contact_person,
          riskStatus: v.review_status || "Unknown",
          assignee: v.assignee_name
            ? `${v.assignee_name} ${v.assignee_surname || ""}`.trim()
            : undefined,
        })),
      };
    } catch (error) {
      console.error("[ReportDataCollector] Error collecting vendors list:", error);
      return { totalVendors: 0, vendors: [] };
    }
  }

  /**
   * Collect vendor risks section data (Risk Analysis group)
   * For use case reports: filtered by project
   * For organizational reports: ALL vendor risks across organization
   */
  private async collectVendorRisks(
    isOrganizational: boolean = false,
  ): Promise<VendorRisksSectionData> {
    try {
      let vendorRisksQuery: string;
      let replacements: Record<string, any>;

      if (isOrganizational) {
        // For organizational reports, every vendor risk not deleted
        vendorRisksQuery = `
          SELECT vr.*, v.vendor_name as vendor_name, u.name as owner_name, u.surname as owner_surname
          FROM vendorrisks vr
          JOIN vendors v ON vr.vendor_id = v.id AND v.organization_id = vr.organization_id
          LEFT JOIN users u ON vr.action_owner = u.id
          WHERE vr.organization_id = :organizationId AND vr.is_deleted = false
          ORDER BY vr.id ASC
        `;
        replacements = { organizationId: this.organizationId };
      } else {
        // For use case reports, filter by project
        vendorRisksQuery = `
          SELECT DISTINCT vr.*, v.vendor_name as vendor_name, u.name as owner_name, u.surname as owner_surname
          FROM vendorrisks vr
          JOIN vendors v ON vr.vendor_id = v.id AND v.organization_id = vr.organization_id
          LEFT JOIN users u ON vr.action_owner = u.id
          JOIN vendors_projects vp ON v.id = vp.vendor_id AND vp.organization_id = v.organization_id
          WHERE vr.organization_id = :organizationId AND vp.project_id = :projectId
            AND vr.is_deleted = false
          ORDER BY vr.id ASC
        `;
        replacements = { organizationId: this.organizationId, projectId: this.projectId };
      }

      const vendorRisks = (await sequelize.query(vendorRisksQuery, {
        replacements,
        type: QueryTypes.SELECT,
      })) as any[];

      return {
        totalRisks: vendorRisks.length,
        risks: vendorRisks.map((vr) => ({
          id: vr.id,
          vendorName: vr.vendor_name || "Unknown Vendor",
          riskName: vr.risk_description || "Unnamed Risk",
          riskLevel: vr.risk_level || "Unknown",
          actionOwner: vr.owner_name
            ? `${vr.owner_name} ${vr.owner_surname || ""}`.trim()
            : undefined,
          actionPlan: vr.action_plan,
        })),
      };
    } catch (error) {
      console.error("[ReportDataCollector] Error collecting vendor risks:", error);
      return { totalRisks: 0, risks: [] };
    }
  }

  /**
   * Resolve users.id -> "Name Surname" for the ids handed in.
   *
   * Controls carry a numeric `owner` FK, not a name (eu.utils.ts:482).
   *
   * Only members of the caller's organization resolve
   * (docs/technical/security/tenant-isolation.md §2.1, §4.4). getUserByIdQuery
   * without an organization is `SELECT * FROM users WHERE id = :id`, and the
   * names returned here reach the rendered report, the facts block sent to the
   * tenant's LLM provider, collectAllowedOwners, and the persisted
   * audit_metadata — an id pointing at someone outside this organization must
   * resolve to nothing, not to a name. Users with no membership here
   * (SuperAdmin/seed, §2.2) are dropped for the same reason.
   *
   * One query for the whole set, so this is also not N sequential round-trips.
   * `IN (:ids)` rather than `= ANY(:ids)`: sequelize expands an array
   * replacement to a bare comma list, which is valid inside IN and not inside
   * ANY. A failed lookup degrades every owner to undefined rather than failing
   * the report.
   */
  private async resolveUserNames(ids: unknown[]): Promise<Map<number, string>> {
    const distinct = Array.from(
      new Set(ids.filter((id): id is number => typeof id === "number" && Number.isFinite(id))),
    );
    const resolved = new Map<number, string>();
    if (distinct.length === 0) return resolved;

    try {
      const users = (await sequelize.query(
        `SELECT u.id, u.name, u.surname
           FROM users u
           JOIN organization_members om
             ON om.user_id = u.id AND om.organization_id = :organizationId
          WHERE u.id IN (:ids)`,
        {
          replacements: { organizationId: this.organizationId, ids: distinct },
          type: QueryTypes.SELECT,
        },
      )) as any[];
      for (const user of users) {
        const name = `${user.name || ""} ${user.surname || ""}`.trim();
        if (name) resolved.set(user.id, name);
      }
    } catch (error) {
      console.error("[ReportDataCollector] Error resolving user names:", error);
    }
    return resolved;
  }

  /**
   * Collect compliance section data
   * Note: getComplianceReportQuery returns control categories with nested controls
   */
  private async collectCompliance(target?: FrameworkTarget): Promise<ComplianceSectionData> {
    const controlCategories = (await getComplianceReportQuery(
      target?.projectFrameworkId ?? this.projectFrameworkId,
      this.organizationId,
    )) as any[];

    // Flatten controls from all categories
    const allControls: any[] = [];
    controlCategories.forEach((category) => {
      const controls = category.dataValues?.controls || category.controls || [];
      controls.forEach((control: any) => {
        allControls.push({
          ...control,
          // controlcategories_struct_eu labels its rows `title`; there is no
          // `name` column. Reading only `name` labelled every control
          // "Unknown" and left the compliance-progress chart a single bar.
          categoryName:
            category.title ||
            category.dataValues?.title ||
            category.name ||
            category.dataValues?.name ||
            "Unknown",
        });
      });
    });

    const completedControls = allControls.filter((c) => c.status === "Done").length;
    const ownerNames = await this.resolveUserNames(allControls.map((c) => c.owner));

    return {
      overallProgress:
        allControls.length > 0 ? Math.round((completedControls / allControls.length) * 100) : 0,
      totalControls: allControls.length,
      completedControls,
      controls: allControls.map((c) => ({
        id: c.id,
        controlId: c.control_id || `C-${c.id}`,
        title: c.title || "Untitled Control",
        status: c.status || "Unknown",
        description: c.description,
        // `c.owner_name` was undefined for every control: the row carries a
        // numeric `owner` FK, not a joined name.
        owner: typeof c.owner === "number" ? ownerNames.get(c.owner) : undefined,
        // categoryName was computed above and then dropped. Control family is
        // exactly the grouping the compliance analysis needs.
        category: c.categoryName,
        dueDate: isoDate(c.due_date),
      })),
    };
  }

  /**
   * Collect assessment section data
   */
  private async collectAssessment(target?: FrameworkTarget): Promise<AssessmentSectionData> {
    const assessmentData = await getAssessmentReportQuery(
      target?.projectId ?? this.projectId,
      target?.frameworkId ?? this.frameworkId,
      this.organizationId,
    );

    let totalQuestions = 0;
    let answeredQuestions = 0;

    const topics = (assessmentData as any[]).map((topic) => {
      const subtopics = (topic.subtopics || []).map((subtopic: any) => {
        const questions = (subtopic.questions || []).map((q: any) => {
          totalQuestions++;
          const isDone = q.status === "Done";
          if (isDone) {
            answeredQuestions++;
          }
          return {
            id: q.id,
            question: q.question || "Unnamed Question",
            answer: q.answer,
            status: isDone ? "Answered" : "Pending",
          };
        });

        return {
          id: subtopic.id,
          title: subtopic.title || "Untitled Subtopic",
          questions,
        };
      });

      const topicQuestions = subtopics.reduce(
        (sum: number, st: any) => sum + st.questions.length,
        0,
      );
      const topicAnswered = subtopics.reduce(
        (sum: number, st: any) =>
          sum + st.questions.filter((q: any) => q.status === "Answered").length,
        0,
      );

      return {
        id: topic.id,
        title: topic.title || "Untitled Topic",
        progress: topicQuestions > 0 ? Math.round((topicAnswered / topicQuestions) * 100) : 0,
        subtopics,
      };
    });

    return {
      totalQuestions,
      answeredQuestions,
      topics,
    };
  }

  /**
   * Collect clauses and annexes section data (for ISO frameworks).
   *
   * ISO 42001 and ISO 27001 share this SECTION and nothing else: their
   * clauses, subclauses, annexes and annex controls sit in entirely separate
   * tables. Until 2026-07-29 both ids ran the ISO 42001 queries, so an
   * ISO 27001 pairing id matched zero rows in subclauses_iso and
   * annexcategories_iso — every ISO 27001 report printed the ISO 42001 clause
   * skeleton with no statuses, and the "ISO 42001 + 27001 Coverage" template
   * printed that same skeleton twice.
   *
   * The branch is on the pairing's framework, not on a flag: the two query
   * pairs return the same shape (clauses carrying `subClauses`, annexes
   * carrying `annexCategories`), so only the read differs and the mapping
   * below stays single.
   */
  private async collectClausesAndAnnexes(
    target?: FrameworkTarget,
  ): Promise<ClausesAndAnnexesSectionData> {
    try {
      const projectFrameworkId = target?.projectFrameworkId ?? this.projectFrameworkId;
      const isIso27001 = (target?.frameworkId ?? this.frameworkId) === 3;
      const clauses = isIso27001
        ? await getClausesReportQueryISO27001(projectFrameworkId, this.organizationId)
        : await getClausesReportQuery(projectFrameworkId, this.organizationId);
      const annexes = isIso27001
        ? await getAnnexesReportQueryISO27001(projectFrameworkId, this.organizationId)
        : await getAnnexesReportQuery(projectFrameworkId, this.organizationId);

      return {
        clauses: (clauses as any[]).map((clause) => {
          const subClauses = (clause.subClauses || []).map((sc: any) => ({
            id: sc.id,
            subClauseId: sc.subclause_id ? String(sc.subclause_id) : "",
            title: sc.title || "Untitled Sub-Clause",
            status: sc.status || "Unknown",
          }));
          return {
            id: clause.id,
            clauseId: clause.clause_id || `Clause ${clause.id}`,
            title: clause.title || "Untitled Clause",
            // Clause rows have no status column: summarise their subclauses.
            status: summarizeIsoStatus(subClauses),
            subClauses,
          };
        }),
        annexes: (annexes as any[]).map((annex) => {
          // ISO 42001 annex categories are numbered by their order within the
          // annex (A.5 + order 1 = A.5.1), as the Annex screen shows them;
          // ISO 27001 controls carry their own id.
          const annexNumber = annex.annex_no ?? annex.order_no;
          const annexPrefix = isIso27001
            ? `${annex.arrangement || "A"}.${annex.order_no}`
            : `A.${annexNumber}`;
          const hasPrefix = isIso27001 ? annex.order_no != null : annexNumber != null;
          const controls = (annex.annexCategories || []).map((ac: any) => ({
            id: ac.id,
            controlId:
              ac.control_id ||
              (hasPrefix && ac.order_no != null ? `${annexPrefix}.${ac.order_no}` : `AC-${ac.id}`),
            title: ac.title || "Untitled Control",
            status: ac.status || "Unknown",
            // Only ISO 42001 annex categories can be excluded.
            isApplicable: ac.is_applicable !== false,
          }));
          return {
            id: annex.id,
            annexId: annex.annex_id || (hasPrefix ? annexPrefix : `Annex ${annex.id}`),
            title: annex.title || "Untitled Annex",
            // Annex rows have no status column: summarise their controls.
            status: summarizeIsoStatus(controls),
            controls,
          };
        }),
      };
    } catch (error) {
      console.error("[ReportDataCollector] Error collecting clauses and annexes:", error);
      return { clauses: [], annexes: [] };
    }
  }

  /**
   * Collect models list section data (Organization group)
   * For organizational reports: all models
   * For use case reports: models linked to project
   */
  private async collectModelsList(isOrganizational: boolean): Promise<ModelsListSectionData> {
    try {
      let modelsQuery: string;
      let replacements: Record<string, any> = {};

      if (isOrganizational) {
        // Get all models for organizational reports
        modelsQuery = `
          SELECT mi.*, u.name as approver_name, u.surname as approver_surname
          FROM model_inventories mi
          LEFT JOIN users u ON mi.approver = u.id
          WHERE mi.organization_id = :organizationId
          ORDER BY mi.model ASC
        `;
        replacements = { organizationId: this.organizationId };
      } else {
        // Get only project-linked models for use case reports.
        //
        // Direct use case links only (framework_id IS NULL): a framework
        // link carries no use case. DISTINCT guards against duplicate rows
        // (before framework links lost their project id, a plain JOIN listed
        // a model twice).
        modelsQuery = `
          SELECT DISTINCT mi.*, u.name as approver_name, u.surname as approver_surname
          FROM model_inventories mi
          JOIN model_inventories_projects_frameworks mip ON mi.id = mip.model_inventory_id AND mip.organization_id = mi.organization_id
          LEFT JOIN users u ON mi.approver = u.id
          WHERE mi.organization_id = :organizationId AND mip.project_id = :projectId
            AND mip.framework_id IS NULL
          ORDER BY mi.model ASC
        `;
        replacements = { organizationId: this.organizationId, projectId: this.projectId };
      }

      const models = (await sequelize.query(modelsQuery, {
        replacements,
        type: QueryTypes.SELECT,
      })) as any[];

      return {
        totalModels: models.length,
        models: models.map((m) => ({
          id: m.id,
          name: m.model || "Unnamed Model",
          version: m.version,
          status: m.status || "Unknown",
          approver: m.approver_name
            ? `${m.approver_name} ${m.approver_surname || ""}`.trim()
            : undefined,
          description: m.capabilities,
        })),
      };
    } catch (error) {
      console.error("[ReportDataCollector] Error collecting models list:", error);
      return { totalModels: 0, models: [] };
    }
  }

  /**
   * Collect model risks section data (Risk Analysis group)
   * For use case reports: filtered by project
   * For organizational reports: ALL model risks across organization
   */
  private async collectModelRisks(
    isOrganizational: boolean = false,
  ): Promise<ModelRisksSectionData> {
    try {
      let modelRisksQuery: string;
      let replacements: Record<string, any>;

      if (isOrganizational) {
        // For organizational reports, every live model risk, with or
        // without a model (a model deleted with "Keep risks" leaves them).
        // Archived (deleted) risks are not open risks: they stay out.
        modelRisksQuery = `
          SELECT mr.*, mi.model as model_name
          FROM model_risks mr
          LEFT JOIN model_inventories mi ON mr.model_id = mi.id AND mi.organization_id = mr.organization_id
          WHERE mr.organization_id = :organizationId
            AND mr.is_deleted = false
          ORDER BY mr.id ASC
        `;
        replacements = { organizationId: this.organizationId };
      } else {
        // For use case reports, filter by project. DISTINCT for the same
        // reason as collectModelsList — the link table fans a risk out once
        // per link row, and two model risks were reported as four.
        modelRisksQuery = `
          SELECT DISTINCT mr.*, mi.model as model_name
          FROM model_risks mr
          JOIN model_inventories mi ON mr.model_id = mi.id AND mi.organization_id = mr.organization_id
          JOIN model_inventories_projects_frameworks mip ON mi.id = mip.model_inventory_id AND mip.organization_id = mi.organization_id
          WHERE mr.organization_id = :organizationId AND mip.project_id = :projectId
            AND mip.framework_id IS NULL
            AND mr.is_deleted = false
          ORDER BY mr.id ASC
        `;
        replacements = { organizationId: this.organizationId, projectId: this.projectId };
      }

      const modelRisks = (await sequelize.query(modelRisksQuery, {
        replacements,
        type: QueryTypes.SELECT,
      })) as any[];

      return {
        totalRisks: modelRisks.length,
        risks: modelRisks.map((mr) => ({
          id: mr.id,
          modelName: mr.model_id ? mr.model_name || "Unknown Model" : "No model",
          riskName: mr.risk_name || "Unnamed Risk",
          riskLevel: mr.risk_level || "Unknown",
          // model_risks has `status`, not `mitigation_status`. The old read
          // resolved to undefined for every row, so every model risk in every
          // report rendered as "Unknown".
          mitigationStatus: mr.status || "Unknown",
          // All four are already fetched by the SELECT mr.* above and were
          // being discarded here.
          mitigationPlan: mr.mitigation_plan || undefined,
          targetDate: isoDate(mr.target_date),
          impact: mr.impact || undefined,
          likelihood: mr.likelihood || undefined,
        })),
      };
    } catch (error) {
      console.error("[ReportDataCollector] Error collecting model risks:", error);
      return { totalRisks: 0, risks: [] };
    }
  }

  /**
   * Collect training registry section data
   */
  private async collectTrainingRegistry(): Promise<TrainingRegistrySectionData> {
    try {
      const trainingQuery = `
        SELECT tr.*
        FROM trainingregistar tr
        WHERE tr.organization_id = :organizationId
        ORDER BY tr.id ASC
      `;

      const records = (await sequelize.query(trainingQuery, {
        replacements: { organizationId: this.organizationId },
        type: QueryTypes.SELECT,
      })) as any[];

      return {
        totalRecords: records.length,
        records: records.map((r) => ({
          id: r.id,
          trainingName: r.training_name || "Unnamed Training",
          status: r.status || "Unknown",
        })),
      };
    } catch (error) {
      console.error("[ReportDataCollector] Error collecting training registry:", error);
      return { totalRecords: 0, records: [] };
    }
  }

  /**
   * Collect policy manager section data
   */
  private async collectPolicyManager(): Promise<PolicyManagerSectionData> {
    try {
      const policiesQuery = `
        SELECT p.*, p.next_review_date as review_date,
               u.name as owner_name, u.surname as owner_surname
        FROM policy_manager p
        LEFT JOIN users u ON p.policy_owner_id = u.id
        WHERE p.organization_id = :organizationId
        ORDER BY p.title ASC
      `;

      const policies = (await sequelize.query(policiesQuery, {
        replacements: { organizationId: this.organizationId },
        type: QueryTypes.SELECT,
      })) as any[];

      return {
        totalPolicies: policies.length,
        policies: policies.map((p) => ({
          id: p.id,
          policyName: p.title || "Unnamed Policy",
          status: p.status || "Unknown",
          reviewDate: p.review_date ? new Date(p.review_date).toLocaleDateString() : undefined,
          owner: p.owner_name ? `${p.owner_name} ${p.owner_surname || ""}`.trim() : undefined,
        })),
      };
    } catch (error) {
      console.error("[ReportDataCollector] Error collecting policy manager:", error);
      return { totalPolicies: 0, policies: [] };
    }
  }

  /**
   * Collect NIST AI RMF subcategories section data
   * Groups subcategories by function (Govern, Map, Measure, Manage)
   */
  private async collectNistSubcategories(
    target?: FrameworkTarget,
  ): Promise<NistSubcategoriesSectionData> {
    try {
      // Get subcategories with their risks for this project
      const subcategoriesQuery = `
        SELECT
          ns.id,
          ss.subcategory_id AS subcategory_id,
          ss.description AS name,
          ss.function AS function,
          cs.category_id AS category,
          ns.status,
          r.id AS risk_id,
          r.risk_name,
          ${effectiveRiskLevelSql("r")} AS risk_level
        FROM nist_ai_rmf_subcategories ns
        JOIN nist_ai_rmf_subcategories_struct ss ON ns.subcategory_meta_id = ss.id
        JOIN nist_ai_rmf_categories_struct cs ON ss.category_struct_id = cs.id
        LEFT JOIN nist_ai_rmf_subcategories__risks nsr
               ON nsr.nist_ai_rmf_subcategory_id = ns.id
              AND nsr.organization_id = ns.organization_id
        LEFT JOIN risks r ON r.id = nsr.projects_risks_id
               AND r.organization_id = nsr.organization_id
               AND r.is_deleted = false
        WHERE ns.organization_id = :organizationId AND ns.projects_frameworks_id = :projectFrameworkId
        ORDER BY ss.function, cs.order_no, ss.order_no
      `;

      const results = (await sequelize.query(subcategoriesQuery, {
        replacements: {
          organizationId: this.organizationId,
          projectFrameworkId: target?.projectFrameworkId ?? this.projectFrameworkId,
        },
        type: QueryTypes.SELECT,
      })) as any[];

      // Group by function -> category -> subcategory
      const functionMap: Record<string, Record<string, any[]>> = {};

      results.forEach((row) => {
        const func = row.function || "Other";
        const cat = row.category || "Other";

        if (!functionMap[func]) {
          functionMap[func] = {};
        }
        if (!functionMap[func][cat]) {
          functionMap[func][cat] = [];
        }

        // Find or create subcategory entry
        let subcategory = functionMap[func][cat].find((s) => s.id === row.id);
        if (!subcategory) {
          subcategory = {
            id: row.id,
            subcategoryId: row.subcategory_id,
            name: row.name,
            status: row.status || "Not Started",
            risks: [],
          };
          functionMap[func][cat].push(subcategory);
        }

        // Add risk if exists
        if (row.risk_id) {
          subcategory.risks.push({
            id: row.risk_id,
            riskName: row.risk_name || "Unnamed Risk",
            riskLevel: row.risk_level || "Unknown",
          });
        }
      });

      // Convert to structured format
      const functions = Object.entries(functionMap).map(([name, categories]) => ({
        name,
        categories: Object.entries(categories).map(([catName, subcategories]) => ({
          id: catName,
          name: catName,
          subcategories: subcategories.map((s) => ({
            id: s.id,
            subcategoryId: s.subcategoryId,
            name: s.name,
            status: s.status,
            risks: s.risks,
          })),
        })),
      }));

      // Sort functions in correct order
      const functionOrder = ["Govern", "Map", "Measure", "Manage"];
      functions.sort((a, b) => {
        const aIndex = functionOrder.indexOf(a.name);
        const bIndex = functionOrder.indexOf(b.name);
        return (aIndex === -1 ? 999 : aIndex) - (bIndex === -1 ? 999 : bIndex);
      });

      return { functions };
    } catch (error) {
      console.error("[ReportDataCollector] Error collecting NIST subcategories:", error);
      return { functions: [] };
    }
  }

  /**
   * Collect incident management section data
   * For organizational reports: all incidents
   * For use case reports: incidents linked to the use case (project_id)
   * Archived incidents are left out of both; `archivedIncidents` counts the
   * ones left out, so the report can say so.
   */
  private async collectIncidentManagement(
    isOrganizational: boolean,
  ): Promise<IncidentManagementSectionData> {
    try {
      let scope: string;
      let replacements: Record<string, any> = {};

      if (isOrganizational) {
        scope = "aim.organization_id = :organizationId";
        replacements = { organizationId: this.organizationId };
      } else {
        // Use case reports: the incidents linked to the use case by
        // project_id (ai_project is free text, not the use case's id).
        scope = "aim.organization_id = :organizationId AND aim.project_id = :projectId";
        replacements = { organizationId: this.organizationId, projectId: Number(this.projectId) };
      }

      const incidents = (await sequelize.query(
        `SELECT aim.*,
            NULLIF(TRIM(CONCAT_WS(' ', ru.name, ru.surname)), '') AS reporter_name
          FROM ai_incident_managements aim
          LEFT JOIN users ru ON ru.id = aim.reporter_id
            AND EXISTS (SELECT 1 FROM organization_members rom
                         WHERE rom.user_id = ru.id AND rom.organization_id = aim.organization_id)
          WHERE ${scope} AND aim.archived IS NOT TRUE
          ORDER BY aim.created_at DESC`,
        { replacements, type: QueryTypes.SELECT },
      )) as any[];
      const archivedRows = (await sequelize.query(
        `SELECT COUNT(*)::int AS archived
          FROM ai_incident_managements aim
          WHERE ${scope} AND aim.archived IS TRUE`,
        { replacements, type: QueryTypes.SELECT },
      )) as { archived?: number }[];
      const archived = Number(archivedRows[0]?.archived ?? 0) || 0;

      return {
        totalIncidents: incidents.length,
        archivedIncidents: archived,
        incidents: incidents.map((inc) => ({
          id: inc.id,
          incidentId: inc.incident_id || `INC-${inc.id}`,
          // No `title` here: ai_incident_managements has no title column, and
          // aliasing `type` under one printed it twice in adjacent columns.
          type: inc.type || "Unknown",
          severity: inc.severity || "Unknown",
          status: inc.status || "Unknown",
          // date_detected is a DATE ("YYYY-MM-DD"): format that day itself,
          // never its midnight in the server's time zone (a day early west
          // of UTC).
          reportedDate: inc.date_detected
            ? formatIncidentDay(inc.date_detected)
            : inc.created_at
              ? new Date(inc.created_at).toLocaleDateString()
              : undefined,
          resolvedDate: undefined,
          // `reporter` is who filed the incident. There is no assignee column,
          // and the filer is not the person accountable for the incident.
          // The reporter user's current full name, else the stored text
          // (Jira imports, older rows, a deleted user).
          reporter: inc.reporter_name || inc.reporter || undefined,
        })),
      };
    } catch (error) {
      console.error("[ReportDataCollector] Error collecting incident management:", error);
      return { totalIncidents: 0, archivedIncidents: 0, incidents: [] };
    }
  }
}

/**
 * Factory function to create a data collector instance
 *
 * Single-target: the caller already knows the one project and framework. The
 * legacy manual /generate-report path takes all three ids from its request
 * body, so it still uses this.
 */
export function createDataCollector(
  organizationId: number,
  projectId: number,
  frameworkId: number,
  projectFrameworkId: number,
  userId: number,
): ReportDataCollector {
  return new ReportDataCollector(
    organizationId,
    projectId,
    frameworkId,
    projectFrameworkId,
    userId,
  );
}

/**
 * Collector for a report described by scope rather than by a single pairing.
 * Templates and schedules go through here — see resolveFrameworkTargets.
 */
export function createScopedDataCollector(
  organizationId: number,
  userId: number,
  scope: ReportScope,
  targets: FrameworkTarget[],
  /**
   * The report's project, passed in rather than read off targets[0]: a project
   * created but not yet assigned a framework resolves to no pairings, and
   * taking the id from an empty list makes it 0 — the same "Unknown Project"
   * with no risks that the framework-id bug produced.
   */
  projectId?: number | null,
  /** The report's framework selection; empty means every framework in scope. */
  frameworkIds?: string[] | null,
): ReportDataCollector {
  const first = targets[0];
  return new ReportDataCollector(
    organizationId,
    projectId ?? first?.projectId ?? 0,
    first?.frameworkId ?? 0,
    first?.projectFrameworkId ?? 0,
    userId,
    scope,
    targets,
    frameworkIds,
  );
}
