import type { OrganizationalFrameworkData } from "../../../../application/hooks/useDashboardMetrics";
import { getLanguage } from "../../../../i18n/domTranslator";
import { fill, pluralKey } from "../../../../i18n/fill";
import {
  getIncidentStatusData,
  getModelLifecycleData,
  getPolicyStatusData,
  getTrainingStatusData,
} from "../constants";
import type { DashboardWidgetData } from "../DashboardWidgets";
import { buildRecentActivities } from "../recentActivity";
import { DASHBOARD_WIDGETS, type DashboardView, type DashboardWidgetKey } from "../widgetRegistry";

/**
 * The spoken walkthrough of the dashboard (#5626): what the narrator says about
 * each widget, built from the data the page has already loaded.
 *
 * The text comes from templates, not from a language model, so it works with
 * no network and every number said is the number on the screen. Each widget's
 * part restates what its card shows, including the empty state, and nothing
 * the card does not show.
 */

type Translate = (key: string) => string;

export interface NarrationSegment {
  /** The widget to point at while this is said; null for the opening. */
  widgetKey: DashboardWidgetKey | null;
  /** The widget's name, shown above the caption. */
  title: string;
  /** One entry per sentence, so each can be spoken and captioned by itself. */
  sentences: string[];
}

interface NarrationContext {
  t: Translate;
  lang: string;
}

type WidgetNarrator = (data: DashboardWidgetData, context: NarrationContext) => string[];

/** A count with its noun, e.g. "3 models", using the language's plural rules. */
function counted({ t, lang }: NarrationContext, count: number, one: string, other: string): string {
  return fill(t(pluralKey(lang, count, one, other)), { count });
}

/** "Open 2, Closed 1": the legend of a chart read out, leaving out empty segments. */
function legend(items: ReadonlyArray<{ label: string; value: number }>, t: Translate): string {
  return items
    .filter((item) => item.value > 0)
    .map((item) => `${t(item.label)} ${item.value}`)
    .join(", ");
}

function statusSentences(
  context: NarrationContext,
  totalText: string,
  items: ReadonlyArray<{ label: string; value: number }>,
): string[] {
  const breakdown = legend(items, context.t);
  return breakdown
    ? [totalText, fill(context.t("By status: {list}."), { list: breakdown })]
    : [totalText];
}

function riskSentences(
  context: NarrationContext,
  risks: DashboardWidgetData["useCaseRisks"],
  emptyMessage: string,
  one: string,
  other: string,
): string[] {
  if (risks.total === 0) return [context.t(emptyMessage)];
  const sentences = [counted(context, risks.total, one, other)];
  const breakdown = legend(risks.data, context.t);
  if (breakdown) sentences.push(fill(context.t("By level: {list}."), { list: breakdown }));
  return sentences;
}

/** What one framework card shows: its NIST items implemented, or ISO clauses and annexes done. */
function frameworkSentence(framework: OrganizationalFrameworkData, t: Translate): string {
  const name = framework.frameworkName;

  if (framework.nistStatusBreakdown) {
    const breakdown = framework.nistStatusBreakdown;
    const total = Object.values(breakdown).reduce((sum, value) => sum + (value || 0), 0);
    if (total === 0) return fill(t("{name}: no data available."), { name });
    return fill(t("{name}: {done} of {total} items implemented."), {
      name,
      done: breakdown.implemented || 0,
      total,
    });
  }

  const totalClauses = framework.clauseProgress?.totalSubclauses || 0;
  const doneClauses = framework.clauseProgress?.doneSubclauses || 0;
  const annex = framework.annexProgress || {};
  const totalAnnex = (annex.totalAnnexControls || 0) + (annex.totalAnnexcategories || 0);
  const doneAnnex = (annex.doneAnnexControls || 0) + (annex.doneAnnexcategories || 0);

  if (totalClauses > 0 && totalAnnex > 0) {
    return fill(
      t(
        "{name}: {doneClauses} of {totalClauses} clauses and {doneAnnex} of {totalAnnex} annexes completed.",
      ),
      { name, doneClauses, totalClauses, doneAnnex, totalAnnex },
    );
  }
  if (totalClauses > 0) {
    return fill(t("{name}: {done} of {total} clauses completed."), {
      name,
      done: doneClauses,
      total: totalClauses,
    });
  }
  if (totalAnnex > 0) {
    return fill(t("{name}: {done} of {total} annexes completed."), {
      name,
      done: doneAnnex,
      total: totalAnnex,
    });
  }
  return fill(t("{name}: no data available."), { name });
}

// A Record over the widget keys: adding a widget to the registry without a
// narrator here is a compile error, as it is for its renderer.
const WIDGET_NARRATORS: Record<DashboardWidgetKey, WidgetNarrator> = {
  "quick-stats": ({ dashboard, metrics }, context) => {
    const list = [
      counted(context, dashboard?.models || 0, "{count} model", "{count} models"),
      counted(context, metrics.vendorMetrics?.total || 0, "{count} vendor", "{count} vendors"),
      counted(context, metrics.policyMetrics?.total || 0, "{count} policy", "{count} policies"),
      counted(context, dashboard?.trainings || 0, "{count} training", "{count} trainings"),
      counted(
        context,
        metrics.incidentMetrics?.total || 0,
        "{count} incident",
        "{count} incidents",
      ),
    ].join(", ");
    return [fill(context.t("On record: {list}."), { list })];
  },

  "task-radar": ({ dashboard }, context) => {
    const overdue = dashboard?.task_radar?.overdue || 0;
    const due = dashboard?.task_radar?.due || 0;
    const upcoming = dashboard?.task_radar?.upcoming || 0;
    if (overdue + due + upcoming === 0) {
      return [context.t("No tasks are overdue, due soon or upcoming.")];
    }
    return [
      overdue > 0
        ? counted(context, overdue, "{count} task is overdue.", "{count} tasks are overdue.")
        : context.t("No tasks are overdue."),
      fill(context.t("Due soon: {due}. Upcoming: {upcoming}."), { due, upcoming }),
    ];
  },

  "incident-status": ({ metrics: { incidentStatusMetrics } }, context) => {
    if (!incidentStatusMetrics || incidentStatusMetrics.total === 0) {
      return [context.t("No incidents.")];
    }
    return statusSentences(
      context,
      counted(
        context,
        incidentStatusMetrics.total,
        "{count} incident in total.",
        "{count} incidents in total.",
      ),
      getIncidentStatusData(incidentStatusMetrics.distribution),
    );
  },

  "evidence-coverage": ({ metrics: { evidenceHubMetrics } }, context) => {
    if (!evidenceHubMetrics) return [context.t("No evidence data.")];
    return [
      fill(context.t("{covered} of {total} models have evidence, which is {percent}% coverage."), {
        covered: evidenceHubMetrics.modelsWithEvidence,
        total: evidenceHubMetrics.totalModels,
        percent: Math.round(evidenceHubMetrics.coveragePercentage),
      }),
      fill(context.t("Evidence items: {items}. Files uploaded: {files}."), {
        items: evidenceHubMetrics.total,
        files: evidenceHubMetrics.totalFiles,
      }),
    ];
  },

  "governance-score": ({ metrics: { governanceScoreMetrics } }, context) => {
    if (!governanceScoreMetrics || !(governanceScoreMetrics.score > 0)) {
      return [context.t("Add data to see your governance score.")];
    }
    const sentences = [
      fill(context.t("Your AI governance score is {score} out of 100."), {
        score: Math.round(governanceScoreMetrics.score),
      }),
    ];
    const weakest = [...governanceScoreMetrics.modules].sort((a, b) => a.score - b.score)[0];
    if (weakest && governanceScoreMetrics.modules.length > 1) {
      sentences.push(
        fill(context.t("The lowest area is {name}, at {score}%."), {
          name: context.t(weakest.name),
          score: Math.round(weakest.score),
        }),
      );
    }
    return sentences;
  },

  "use-case-risks": ({ useCaseRisks }, context) =>
    riskSentences(
      context,
      useCaseRisks,
      "No risks identified.",
      "{count} use case or framework risk.",
      "{count} use case and framework risks.",
    ),

  "vendor-risks": ({ vendorRisks }, context) =>
    riskSentences(
      context,
      vendorRisks,
      "No vendor risks.",
      "{count} vendor risk.",
      "{count} vendor risks.",
    ),

  "model-risks": ({ modelRisks }, context) =>
    riskSentences(
      context,
      modelRisks,
      "No model risks.",
      "{count} model risk.",
      "{count} model risks.",
    ),

  "recent-use-cases": ({ useCases }, context) => {
    if (useCases.length === 0) return [context.t("No use cases created yet.")];
    return [
      counted(
        context,
        useCases.length,
        "{count} recent use case is listed.",
        "{count} recent use cases are listed.",
      ),
      // The use case's own name is user data and is not translated.
      fill(context.t("The first is {name}."), { name: useCases[0].name }),
    ];
  },

  "recent-activity": ({ metrics }, context) => {
    const activities = buildRecentActivities(metrics);
    if (activities.length === 0) return [context.t("No recent activity.")];
    return [fill(context.t("The latest activity is: {title}."), { title: activities[0].title })];
  },

  // This widget loads its own figures, so the narrator names what it holds.
  "use-case-lifecycle": (_data, { t }) => [
    t(
      "These cards show where your use cases are in their lifecycle and what changed this quarter.",
    ),
  ],

  "training-status": ({ metrics: { trainingMetrics } }, context) => {
    if (!trainingMetrics || trainingMetrics.total === 0) return [context.t("No training data.")];
    return [
      ...statusSentences(
        context,
        counted(
          context,
          trainingMetrics.total,
          "{count} training in total.",
          "{count} trainings in total.",
        ),
        getTrainingStatusData(trainingMetrics.distribution),
      ),
      fill(context.t("{percent}% are completed."), {
        percent: Math.round(trainingMetrics.completionPercentage),
      }),
    ];
  },

  "policy-status": ({ metrics: { policyStatusMetrics } }, context) => {
    if (!policyStatusMetrics || policyStatusMetrics.total === 0) return [context.t("No policies.")];
    return statusSentences(
      context,
      counted(
        context,
        policyStatusMetrics.total,
        "{count} policy in total.",
        "{count} policies in total.",
      ),
      getPolicyStatusData(policyStatusMetrics.distribution),
    );
  },

  "model-lifecycle": ({ metrics: { modelLifecycleMetrics } }, context) => {
    if (!modelLifecycleMetrics || modelLifecycleMetrics.total === 0) {
      return [context.t("No models.")];
    }
    return statusSentences(
      context,
      counted(
        context,
        modelLifecycleMetrics.total,
        "{count} model in total.",
        "{count} models in total.",
      ),
      getModelLifecycleData(modelLifecycleMetrics.distribution),
    );
  },

  "organizational-frameworks": ({ metrics: { organizationalFrameworks } }, { t }) =>
    organizationalFrameworks.map((framework) => frameworkSentence(framework, t)),

  "quantitative-portfolio": (_data, { t }) => [
    t(
      "These cards show your AI portfolio exposure, its trend over 90 days and the losses by category.",
    ),
  ],
};

/**
 * The walkthrough for the widgets on the page, in the order they are shown.
 * `keys` is the page's own list (visible and available), so a hidden widget is
 * never described. A widget with nothing to say is left out.
 */
export function buildNarration(
  view: DashboardView,
  keys: readonly DashboardWidgetKey[],
  data: DashboardWidgetData,
  t: Translate,
  options: { lang?: string } = {},
): NarrationSegment[] {
  const context: NarrationContext = { t, lang: options.lang ?? getLanguage() };

  const opening: NarrationSegment = {
    widgetKey: null,
    title: t("Dashboard"),
    sentences: [
      t(
        view === "executive"
          ? "Here is your dashboard in the executive view."
          : "Here is your dashboard in the operations view.",
      ),
    ],
  };

  const segments = keys
    .map((key) => ({
      widgetKey: key,
      title: t(DASHBOARD_WIDGETS[key].label),
      sentences: WIDGET_NARRATORS[key](data, context),
    }))
    .filter((segment) => segment.sentences.length > 0);

  return [opening, ...segments];
}
