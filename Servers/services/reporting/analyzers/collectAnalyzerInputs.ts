import type {
  ReportData,
  ReportGenerationRequest,
} from "../../../domain.layer/interfaces/i.reportGeneration";
import { EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID } from "../../../structures/EU-AI-Act-Organization/euAiActOrganization";
import {
  FRAMEWORK_NAMES,
  getControlScoresQuery,
  getFrameworkScoreByTypeQuery,
  getWeakestControlsQuery,
} from "../../../utils/readiness.utils";
import { getEvidenceGapsQuery } from "../../../utils/evidenceAi.utils";
import {
  getPriorFactsSnapshotByTemplateQuery,
  getPriorFactsSnapshotQuery,
} from "../../../utils/reportRunAnalysis.utils";
import { E23_KIND } from "../e23/e23Parameters";
import logger from "../../../utils/logger/fileLogger";
import type { AiBlocks } from "./runAnalyzers";
import { flattenFrameworkRequirements } from "./prompts";
import { isBoardRun } from "./e23Gap";
import {
  FACTS_SCHEMA_VERSION,
  FORMAL_FIX_IT_LABEL,
  collectFacts,
  formalFactsView,
  renderFacts,
  type FactsSnapshot,
} from "./facts";

/** readiness framework_type -> frameworks.id, for the frameworks reports know. */
const READINESS_FRAMEWORK_IDS: Record<string, number> = {
  eu_ai_act: 1,
  iso_42001: 2,
  iso_27001: 3,
  nist_ai_rmf: 4,
  eu_ai_act_organization: EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID,
};

/**
 * Manual runs carry no template, so aiEnhanced maps to the blocks that
 * reproduce today's aiSummarizer output exactly: per-section summaries, an
 * executive summary, findings + recommendations, and risk highlights.
 *
 * complianceGap and vendorRisk stay off — they are the new, project-scoped
 * analyzers, and enabling them here would add unbudgeted spend to every manual
 * report. Phase 3 lets the wizard choose. e23Gap stays off too: it belongs to
 * the OSFI E-23 template, which always sends its own blocks.
 */
const LEGACY_BLOCKS: AiBlocks = {
  sectionSummaries: true,
  executiveSummary: true,
  keyFindings: true,
  recommendedActions: true,
  riskAnalysis: true,
  complianceGap: false,
  vendorRisk: false,
  e23Gap: false,
};

const NO_BLOCKS: AiBlocks = {
  sectionSummaries: false,
  executiveSummary: false,
  keyFindings: false,
  recommendedActions: false,
  riskAnalysis: false,
  complianceGap: false,
  vendorRisk: false,
  e23Gap: false,
};

export function resolveBlocks(request: ReportGenerationRequest): AiBlocks {
  if (!request.aiEnhanced) return { ...NO_BLOCKS };
  if (request.aiBlocks) return { ...request.aiBlocks };
  return { ...LEGACY_BLOCKS };
}

/** One framework's stored readiness scores. */
export interface ReadinessInput {
  /** Name the analyzer uses for the framework. */
  framework: string;
  controlScores: any[];
  weakestControls: any[];
  frameworkScore: any | null;
  stale: boolean;
}

// HEAD's getWeakestControlsQuery takes 5 params and cannot filter by framework
// (the 6th frameworkType param exists only in uncommitted work). Its SELECT
// does return framework_type per row, so we over-fetch and narrow here.
// Over-fetch rather than requesting 10: the query returns the weakest across
// ALL frameworks, so taking 10 and then filtering could leave two or three
// rows and read as "almost no weak controls" for this framework.
const WEAKEST_LIMIT = 10;
const WEAKEST_FETCH = 100;

/**
 * Read STORED readiness scores for the complianceGap analyzer, one entry per
 * framework that has any. A project can hold several scored frameworks (the
 * organizational project has ISO 42001 and EU AI Act (organization)), so taking
 * only its first would leave the others out of the report.
 *
 * Deliberately returns nothing when projectId is falsy: a project-less read
 * would return the organization-wide calculation, which is not about any one
 * project in the report.
 */
export async function collectReadinessInput(
  projectId: number | undefined,
  frameworkIds: Array<number | undefined>,
  organizationId: number,
): Promise<ReadinessInput[]> {
  if (!projectId) return [];

  const frameworkTypes = Object.keys(READINESS_FRAMEWORK_IDS).filter((type) =>
    frameworkIds.includes(READINESS_FRAMEWORK_IDS[type]),
  );
  if (frameworkTypes.length === 0) return [];

  try {
    // No viewer (null): a report is shared, so it carries public scores only.
    const weakestAll =
      (await getWeakestControlsQuery(organizationId, WEAKEST_FETCH, projectId, null)) ?? [];
    const inputs = await Promise.all(
      frameworkTypes.map(async (frameworkType) => {
        const [controlScores, frameworkScore] = await Promise.all([
          getControlScoresQuery(frameworkType, organizationId, projectId, null),
          getFrameworkScoreByTypeQuery(frameworkType, organizationId, projectId, null),
        ]);
        return {
          framework: FRAMEWORK_NAMES[frameworkType] ?? frameworkType,
          controlScores: controlScores ?? [],
          weakestControls: weakestAll
            .filter((r: any) => r.framework_type === frameworkType)
            .slice(0, WEAKEST_LIMIT),
          frameworkScore: frameworkScore ?? null,
          // Nothing recalculates readiness at report time, so stored rows may
          // predate the data in this report. Always flag it.
          stale: true,
        };
      }),
    );
    return inputs.filter(
      (r) => r.controlScores.length > 0 || r.weakestControls.length > 0 || r.frameworkScore,
    );
  } catch (error) {
    logger.warn("Report analyzers: readiness lookup failed, degrading to empty", error);
    return [];
  }
}

/** Frameworks getEvidenceGapsQuery actually covers (evidenceAi.utils.ts:161). */
const GAP_SUPPORTED_FRAMEWORKS = ["eu_ai_act", "iso_42001"];

/**
 * Read the evidence-gap analysis — the SECOND, independent complianceGap input
 * required by spec §3. Never joined with readiness (spec §4).
 *
 * The framework guard is load-bearing: passing an unsupported framework_type
 * makes the query return EU rows mislabeled with the requested type
 * (`evidenceAi.utils.ts:170-172`). Rather than feed the analyzer wrong-framework
 * rows, we skip the call and tell it the framework is uncovered.
 */
export async function collectEvidenceGapsInput(
  frameworkId: number | undefined,
  organizationId: number,
): Promise<{ gaps: any[]; frameworkUnsupported: boolean }> {
  const frameworkType = Object.keys(READINESS_FRAMEWORK_IDS).find(
    (k) => READINESS_FRAMEWORK_IDS[k] === frameworkId,
  );
  if (!frameworkType || !GAP_SUPPORTED_FRAMEWORKS.includes(frameworkType)) {
    return { gaps: [], frameworkUnsupported: true };
  }

  try {
    const gaps = await getEvidenceGapsQuery(organizationId, frameworkType);
    return { gaps: gaps ?? [], frameworkUnsupported: false };
  } catch (error) {
    logger.warn("Report analyzers: evidence-gap lookup failed, degrading to empty", error);
    return { gaps: [], frameworkUnsupported: false };
  }
}

/**
 * Names that may legitimately appear as a suggestedOwner: only people already
 * named in the report's own data. An owner the model produces from anywhere
 * else is invented, and gets nulled.
 */
export function collectAllowedOwners(reportData: ReportData): string[] {
  const owners = new Set<string>();
  const sections: any = reportData?.sections ?? {};

  const harvest = (rows: any[] | undefined, fields: string[]) => {
    (rows ?? []).forEach((row) => {
      fields.forEach((f) => {
        const v = row?.[f];
        if (typeof v === "string" && v.trim() && v.toLowerCase() !== "unassigned") {
          owners.add(v.trim());
        }
      });
    });
  };

  harvest(sections.projectRisks?.risks, ["owner"]);
  harvest(sections.vendorRisks?.risks, ["owner", "actionOwner"]);
  harvest(sections.modelRisks?.risks, ["owner"]);
  harvest(sections.vendors?.vendors, ["assignee", "reviewer"]);
  // The models section was omitted here, which is why every recommended
  // action in the live corpus came back with suggestedOwner: null.
  //
  // Deliberate: a model's `approver` is kept as an allowed suggestedOwner. This
  // list is an anti-invention allow-list, not a claim of accountability — it
  // only decides whether a name the model produced already appears in the
  // report's own data. An approver is a real person in the tenant who signed
  // off that model and is printed in the models table, so proposing them as the
  // owner of a follow-up action names someone the reader can actually find.
  // They are not the model's owner, and no prompt says they are.
  harvest(sections.models?.models, ["approver"]);
  harvest(sections.compliance?.controls, ["owner", "approver"]);
  harvest(sections.trainingRegistry?.records, ["owner"]);
  harvest(sections.policyManager?.policies, ["owner", "reviewer"]);
  harvest(flattenFrameworkRequirements(sections.frameworkRequirements), [
    "owner",
    "reviewer",
    "approver",
  ]);
  // An E-23 run's fix-it owners: requirement owners and models' owner roles.
  // "Unassigned" is dropped by harvest like every other placeholder.
  harvest(sections.e23FixItList?.items, ["owner"]);
  // The collector's lookup-miss placeholder is not a person.
  owners.delete("Unknown user");

  return Array.from(owners);
}

/**
 * The deterministic facts substrate every analyzer receives (design §1).
 *
 * Returns the snapshot alongside its rendered form: §10 persists the snapshot
 * to report_run_analyses.audit_metadata and diffs the next run against it, so
 * the caller needs both. `prior` is that stored snapshot; with none supplied
 * the rendered block simply carries no change lines. The parameter exists from
 * the start so §10 is a one-argument change at the call site, not a rewrite.
 *
 * `formalFacts` is the block for the analyzers whose output prints in the
 * formal report: on an E-23 run the fix-it list is reduced to its counts
 * there (spec 8.5 vs 8.6), and the board version also loses the named MRM
 * exceptions (spec 8.3). Otherwise it equals `facts`.
 */
export function collectFactsInput(
  reportData: ReportData,
  prior?: FactsSnapshot | null,
): { snapshot: FactsSnapshot; facts: string; formalFacts: string } {
  const snapshot = collectFacts(reportData);
  // An E-23 run's facts read as words ("rules that fired: 0"), never as field
  // names: the model copies what it sees, and a live run printed
  // "validatedNothingOpen" in the formal report. Other reports are unchanged.
  const humanNames = reportData?.metadata?.reportKind === E23_KIND;
  const facts = renderFacts(snapshot, prior, { humanNames });
  const board = isBoardRun(reportData);
  const formalFacts =
    snapshot.sections.e23FixItList || board
      ? renderFacts(formalFactsView(snapshot, { board }), formalFactsView(prior, { board }), {
          labels: { e23FixItList: FORMAL_FIX_IT_LABEL },
          humanNames,
        })
      : facts;
  return { snapshot, facts, formalFacts };
}

/**
 * audit_metadata is unconstrained JSONB, written by whatever analyzer version
 * produced that run. Check the shape before handing it to renderFacts — an
 * older or partial object must read as "no prior", not blow up inside the
 * analysis path.
 */
function isFactsSnapshot(value: any): value is FactsSnapshot {
  return (
    !!value &&
    typeof value === "object" &&
    // A prior stamped with any other vocabulary version is refused rather than
    // diffed against — an orphaned aggregate name reads as an improvement that
    // never happened. See FACTS_SCHEMA_VERSION.
    value.schema === FACTS_SCHEMA_VERSION &&
    typeof value.generatedAt === "string" &&
    !!value.sections &&
    typeof value.sections === "object"
  );
}

/**
 * The previous run's facts snapshot for this schedule (design §10), or null.
 *
 * Null, never a throw. This is one extra read on the report path, and the
 * standing invariant is that analysis must not become a way to lose a report —
 * generateReport's catch would otherwise drop every analysis because a
 * comparison could not be made.
 *
 * A run with no schedule has no predecessor, so the query is skipped and the
 * caller renders exactly what it renders today. The one exception is an OSFI
 * E-23 report (spec 8.10): many customers run it by hand each quarter, so a
 * run with no schedule compares against the organization's previous run of
 * the same template, whatever triggered it. A scheduled E-23 run keeps
 * comparing against its own schedule.
 */
export async function collectPriorFacts(
  scheduledReportId: number | undefined,
  organizationId: number,
  opts: { templateId?: number; kind?: string } = {},
): Promise<FactsSnapshot | null> {
  const byTemplate = !scheduledReportId && opts.kind === E23_KIND && !!opts.templateId;
  if (!scheduledReportId && !byTemplate) return null;

  try {
    const stored = scheduledReportId
      ? await getPriorFactsSnapshotQuery(scheduledReportId, organizationId)
      : await getPriorFactsSnapshotByTemplateQuery(opts.templateId as number, organizationId);
    return isFactsSnapshot(stored) ? stored : null;
  } catch (error) {
    logger.warn("Report analyzers: prior facts lookup failed, degrading to no comparison", error);
    return null;
  }
}
