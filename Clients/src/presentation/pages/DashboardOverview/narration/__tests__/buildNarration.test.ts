import { describe, it, expect } from "vitest";
import type { DashboardWidgetData } from "../../DashboardWidgets";
import { DASHBOARD_WIDGETS, type DashboardWidgetKey } from "../../widgetRegistry";
import { buildNarration } from "../buildNarration";

// Identity translator: the English templates are the dictionary keys.
const t = (key: string) => key;
const opts = { lang: "en" };

const emptyRisks = { data: [], total: 0 };

/** A dashboard with nothing in it; each test fills in what it reads. */
const widgetData = (overrides: Record<string, unknown> = {}): DashboardWidgetData =>
  ({
    dashboard: null,
    metrics: { organizationalFrameworks: [] },
    isGovernanceEnabled: false,
    portfolio: null,
    trendSnapshots: [],
    useCases: [],
    useCaseRisks: emptyRisks,
    vendorRisks: emptyRisks,
    modelRisks: emptyRisks,
    ...overrides,
  }) as unknown as DashboardWidgetData;

const sentencesFor = (key: DashboardWidgetKey, data: DashboardWidgetData, lang = "en") =>
  buildNarration("operations", [key], data, t, { lang })[1]?.sentences;

describe("buildNarration", () => {
  it("opens with the view, then follows the page's widget order", () => {
    const segments = buildNarration(
      "executive",
      ["vendor-risks", "task-radar"],
      widgetData(),
      t,
      opts,
    );
    expect(segments.map((s) => s.widgetKey)).toEqual([null, "vendor-risks", "task-radar"]);
    expect(segments[0].sentences).toEqual(["Here is your dashboard in the executive view."]);
    expect(segments[1].title).toBe("Vendor risks");
  });

  it("describes only the widgets it is given", () => {
    const segments = buildNarration("operations", [], widgetData(), t, opts);
    expect(segments).toHaveLength(1);
    expect(segments[0].sentences).toEqual(["Here is your dashboard in the operations view."]);
  });

  it("says something for every registered widget on an empty dashboard", () => {
    const keys = (Object.keys(DASHBOARD_WIDGETS) as DashboardWidgetKey[]).filter(
      // Shown only when frameworks exist, so with none it has nothing to say.
      (key) => key !== "organizational-frameworks",
    );
    const segments = buildNarration("operations", keys, widgetData(), t, opts);
    expect(segments.map((s) => s.widgetKey)).toEqual([null, ...keys]);
    for (const segment of segments) {
      expect(segment.sentences.length).toBeGreaterThan(0);
      for (const sentence of segment.sentences) {
        expect(sentence).not.toMatch(/\{\w+\}|undefined|NaN/);
      }
    }
  });

  it("quick stats: counts with singular and plural nouns", () => {
    const data = widgetData({
      dashboard: { models: 3, trainings: 0 },
      metrics: {
        vendorMetrics: { total: 1 },
        policyMetrics: { total: 2 },
        incidentMetrics: { total: 1 },
      },
    });
    expect(sentencesFor("quick-stats", data)).toEqual([
      "On record: 3 models, 1 vendor, 2 policies, 0 trainings, 1 incident.",
    ]);
  });

  it("uses the plural rules of the language, not English's", () => {
    // French reads 0 as singular.
    expect(sentencesFor("quick-stats", widgetData(), "fr")).toEqual([
      "On record: 0 model, 0 vendor, 0 policy, 0 training, 0 incident.",
    ]);
  });

  it("task radar: overdue first, then the other two counts", () => {
    const data = widgetData({ dashboard: { task_radar: { overdue: 1, due: 4, upcoming: 8 } } });
    expect(sentencesFor("task-radar", data)).toEqual([
      "1 task is overdue.",
      "Due soon: 4. Upcoming: 8.",
    ]);
  });

  it("task radar: says so when nothing is overdue", () => {
    const data = widgetData({ dashboard: { task_radar: { overdue: 0, due: 2, upcoming: 0 } } });
    expect(sentencesFor("task-radar", data)).toEqual([
      "No tasks are overdue.",
      "Due soon: 2. Upcoming: 0.",
    ]);
    expect(sentencesFor("task-radar", widgetData())).toEqual([
      "No tasks are overdue, due soon or upcoming.",
    ]);
  });

  it("incident status: total and the statuses that have incidents", () => {
    const data = widgetData({
      metrics: {
        incidentStatusMetrics: {
          total: 3,
          distribution: {
            open: 2,
            investigating: 0,
            mitigated: 0,
            closed: 1,
            suspended: 0,
            emergencyAction: 0,
          },
        },
      },
    });
    expect(sentencesFor("incident-status", data)).toEqual([
      "3 incidents in total.",
      "By status: Open 2, Closed 1.",
    ]);
    expect(sentencesFor("incident-status", widgetData())).toEqual(["No incidents."]);
  });

  it("evidence coverage: models covered and the counts under the bar", () => {
    const data = widgetData({
      metrics: {
        evidenceHubMetrics: {
          total: 5,
          totalFiles: 7,
          modelsWithEvidence: 1,
          totalModels: 3,
          coveragePercentage: 33.33,
        },
      },
    });
    expect(sentencesFor("evidence-coverage", data)).toEqual([
      "1 of 3 models have evidence, which is 33% coverage.",
      "Evidence items: 5. Files uploaded: 7.",
    ]);
  });

  it("governance score: the score and the lowest module", () => {
    const data = widgetData({
      metrics: {
        governanceScoreMetrics: {
          score: 43,
          modules: [
            { name: "Risk management", score: 50, weight: 1 },
            { name: "Model lifecycle", score: 0, weight: 1 },
            { name: "Project governance", score: 63, weight: 1 },
          ],
        },
      },
    });
    expect(sentencesFor("governance-score", data)).toEqual([
      "Your AI governance score is 43 out of 100.",
      "The lowest area is Model lifecycle, at 0%.",
    ]);
  });

  it("governance score: the card's empty state when there is no score", () => {
    const data = widgetData({ metrics: { governanceScoreMetrics: { score: 0, modules: [] } } });
    expect(sentencesFor("governance-score", data)).toEqual([
      "Add data to see your governance score.",
    ]);
  });

  it("risk cards: total and the levels that have risks", () => {
    const data = widgetData({
      vendorRisks: {
        total: 3,
        data: [
          { label: "Very high", value: 1, color: "" },
          { label: "High", value: 0, color: "" },
          { label: "Medium", value: 2, color: "" },
        ],
      },
    });
    expect(sentencesFor("vendor-risks", data)).toEqual([
      "3 vendor risks.",
      "By level: Very high 1, Medium 2.",
    ]);
    expect(sentencesFor("model-risks", data)).toEqual(["No model risks."]);
    expect(sentencesFor("use-case-risks", data)).toEqual(["No risks identified."]);
  });

  it("recent use cases: how many and the first one's own name", () => {
    const data = widgetData({
      useCases: [
        { id: 1, name: "Claims triage" },
        { id: 2, name: "CV screener" },
      ],
    });
    expect(sentencesFor("recent-use-cases", data)).toEqual([
      "2 recent use cases are listed.",
      "The first is Claims triage.",
    ]);
  });

  it("recent activity: the newest record across sources", () => {
    const data = widgetData({
      metrics: {
        riskMetrics: {
          recent: [{ id: 4, title: "Bias in scoring", updated_at: "2026-03-05T00:00:00.000Z" }],
        },
        taskMetrics: {
          recent: [{ id: 9, title: "Collect evidence", created_at: "2026-03-04T00:00:00.000Z" }],
        },
      },
    });
    const [sentence] = sentencesFor("recent-activity", data) ?? [];
    expect(sentence).toContain("Bias in scoring");
    expect(sentencesFor("recent-activity", widgetData())).toEqual(["No recent activity."]);
  });

  it("training status: total, statuses and completion", () => {
    const data = widgetData({
      metrics: {
        trainingMetrics: {
          total: 4,
          distribution: { planned: 1, inProgress: 2, completed: 1 },
          completionPercentage: 25,
          totalPeople: 10,
        },
      },
    });
    expect(sentencesFor("training-status", data)).toEqual([
      "4 trainings in total.",
      "By status: Planned 1, In progress 2, Completed 1.",
      "25% are completed.",
    ]);
  });

  it("policy status and model lifecycle: total and statuses", () => {
    const data = widgetData({
      metrics: {
        policyStatusMetrics: {
          total: 1,
          distribution: {
            draft: 1,
            underReview: 0,
            approved: 0,
            published: 0,
            archived: 0,
            deprecated: 0,
          },
        },
        modelLifecycleMetrics: {
          total: 5,
          distribution: { pending: 2, approved: 3, restricted: 0, blocked: 0 },
        },
      },
    });
    expect(sentencesFor("policy-status", data)).toEqual([
      "1 policy in total.",
      "By status: Draft 1.",
    ]);
    expect(sentencesFor("model-lifecycle", data)).toEqual([
      "5 models in total.",
      "By status: Approved 3, Pending 2.",
    ]);
  });

  it("organizational frameworks: one sentence per framework", () => {
    const data = widgetData({
      metrics: {
        organizationalFrameworks: [
          {
            frameworkId: 2,
            frameworkName: "ISO 42001",
            projectFrameworkId: 10,
            clauseProgress: { totalSubclauses: 24, doneSubclauses: 6 },
            annexProgress: { totalAnnexcategories: 37, doneAnnexcategories: 5 },
          },
          {
            frameworkId: 4,
            frameworkName: "NIST AI RMF",
            projectFrameworkId: 11,
            nistStatusBreakdown: {
              notStarted: 10,
              draft: 0,
              inProgress: 2,
              awaitingReview: 0,
              awaitingApproval: 0,
              implemented: 3,
              needsRework: 0,
            },
          },
          { frameworkId: 3, frameworkName: "ISO 27001", projectFrameworkId: 12 },
        ],
      },
    });
    expect(sentencesFor("organizational-frameworks", data)).toEqual([
      "ISO 42001: 6 of 24 clauses and 5 of 37 annexes completed.",
      "NIST AI RMF: 3 of 15 items implemented.",
      "ISO 27001: no data available.",
    ]);
  });
});
