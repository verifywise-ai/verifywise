import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as changeNotice from "../../../../../i18n/modules/changeNotice";
import * as common from "../../../../../i18n/modules/common";
import * as dashboard from "../../../../../i18n/modules/dashboard";
import * as homeQueue from "../../../../../i18n/modules/homeQueue";
import * as startHere from "../../../../../i18n/modules/startHere";
import { modulesForPath } from "../../../../../i18n/routeModules";
import { getModelRiskData, getRiskLevelData, getVendorRiskData } from "../../constants";
import type { DashboardWidgetData } from "../../DashboardWidgets";
import { DASHBOARD_WIDGETS, type DashboardWidgetKey } from "../../widgetRegistry";
import { buildNarration } from "../buildNarration";

// The walkthrough is spoken, so an untranslated sentence is heard in English by
// a voice of another language. The dashboard is at "/", which loads the
// dictionaries below (routeModules.ts); every string the narrator can say or
// show has to be in one of them. A test that preloads every module would not
// notice a key that only another area's module holds.

const LANGS = ["de", "fr", "es"] as const;
const dictionaryOf = (lang: (typeof LANGS)[number]): Record<string, string> => ({
  ...common[lang],
  ...changeNotice[lang],
  ...dashboard[lang],
  ...homeQueue[lang],
  ...startHere[lang],
});

/** A dashboard where every card has data, with `n` of each thing. */
const fullData = (n: number): DashboardWidgetData =>
  ({
    dashboard: { models: n, trainings: n, task_radar: { overdue: n, due: n, upcoming: n } },
    metrics: {
      vendorMetrics: { total: n },
      policyMetrics: { total: n },
      incidentMetrics: { total: n },
      incidentStatusMetrics: {
        total: n,
        distribution: {
          open: n,
          investigating: n,
          mitigated: n,
          closed: n,
          suspended: n,
          emergencyAction: n,
        },
      },
      evidenceHubMetrics: {
        total: n,
        totalFiles: n,
        modelsWithEvidence: n,
        totalModels: n,
        coveragePercentage: 100,
      },
      governanceScoreMetrics: {
        score: 43,
        modules: [
          { name: "Risk management", score: 50, weight: 1 },
          { name: "Vendor management", score: 40, weight: 1 },
          { name: "Project governance", score: 63, weight: 1 },
          { name: "Model lifecycle", score: 10, weight: 1 },
          { name: "Policy & documentation", score: 5, weight: 1 },
        ],
      },
      trainingMetrics: {
        total: n,
        distribution: { planned: n, inProgress: n, completed: n },
        completionPercentage: 50,
        totalPeople: n,
      },
      policyStatusMetrics: {
        total: n,
        distribution: {
          draft: n,
          underReview: n,
          approved: n,
          published: n,
          archived: n,
          deprecated: n,
        },
      },
      modelLifecycleMetrics: {
        total: n,
        distribution: { pending: n, approved: n, restricted: n, blocked: n },
      },
      riskMetrics: { recent: [{ id: 1, title: "Bias", updated_at: "2026-03-05T00:00:00.000Z" }] },
      organizationalFrameworks: [
        {
          frameworkId: 2,
          frameworkName: "ISO 42001",
          projectFrameworkId: 1,
          clauseProgress: { totalSubclauses: 4, doneSubclauses: 1 },
          annexProgress: { totalAnnexcategories: 4, doneAnnexcategories: 1 },
        },
        {
          frameworkId: 3,
          frameworkName: "Clauses only",
          projectFrameworkId: 2,
          clauseProgress: { totalSubclauses: 4, doneSubclauses: 1 },
        },
        {
          frameworkId: 5,
          frameworkName: "Annexes only",
          projectFrameworkId: 3,
          annexProgress: { totalAnnexControls: 4, doneAnnexControls: 1 },
        },
        {
          frameworkId: 4,
          frameworkName: "NIST AI RMF",
          projectFrameworkId: 4,
          nistStatusBreakdown: { notStarted: 1, implemented: 1 },
        },
        { frameworkId: 6, frameworkName: "Empty", projectFrameworkId: 5 },
      ],
    },
    useCases: Array.from({ length: n }, (_, id) => ({ id, name: "Claims triage" })),
    useCaseRisks: { total: n, data: getRiskLevelData({ high: n, medium: n, low: n }) },
    vendorRisks: {
      total: n,
      data: getVendorRiskData({
        veryHigh: n,
        high: n,
        medium: n,
        low: n,
        veryLow: n,
        notAssessed: n,
      }),
    },
    modelRisks: {
      total: n,
      data: getModelRiskData({ critical: n, high: n, medium: n, low: n }),
    },
  }) as unknown as DashboardWidgetData;

const emptyData = {
  dashboard: null,
  metrics: { organizationalFrameworks: [] },
  useCases: [],
  useCaseRisks: { data: [], total: 0 },
  vendorRisks: { data: [], total: 0 },
  modelRisks: { data: [], total: 0 },
} as unknown as DashboardWidgetData;

const ALL_WIDGETS = Object.keys(DASHBOARD_WIDGETS) as DashboardWidgetKey[];

/** Every key the script builder passes to t(), over empty, singular and plural dashboards. */
function scriptKeys(): Set<string> {
  const keys = new Set<string>();
  const record = (key: string) => {
    keys.add(key);
    return key;
  };
  for (const data of [emptyData, fullData(1), fullData(2)]) {
    buildNarration("operations", ALL_WIDGETS, data, record, { lang: "en" });
    buildNarration("executive", ALL_WIDGETS, data, record, { lang: "en" });
  }
  return keys;
}

/** Every string literal the panel passes to t(). */
function panelKeys(): Set<string> {
  const source = readFileSync(join(__dirname, "..", "DashboardNarrator.tsx"), "utf8");
  const keys = new Set<string>();
  for (const match of source.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) keys.add(match[1]);
  return keys;
}

const placeholdersOf = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

describe("dashboard walkthrough translations", () => {
  const keys = [...scriptKeys(), ...panelKeys()];

  it("reads the dictionaries the dashboard route loads", () => {
    expect([...modulesForPath("/")].sort()).toEqual(
      ["changeNotice", "common", "dashboard", "homeQueue", "startHere"].sort(),
    );
  });

  it("finds the narrator's strings", () => {
    expect(keys).toContain("Your AI governance score is {score} out of 100.");
    expect(keys).toContain("Explain this dashboard");
    expect(keys).toContain("Emergency action");
    expect(keys.length).toBeGreaterThan(90);
  });

  it.each(LANGS)("%s has every string, in the dictionaries the dashboard loads", (lang) => {
    const dictionary = dictionaryOf(lang);
    expect(keys.filter((key) => !dictionary[key])).toEqual([]);
  });

  it.each(LANGS)("%s keeps the placeholders of each sentence", (lang) => {
    const dictionary = dictionaryOf(lang);
    const changed = keys.filter(
      (key) =>
        dictionary[key] && placeholdersOf(dictionary[key]).join() !== placeholdersOf(key).join(),
    );
    expect(changed).toEqual([]);
  });
});
