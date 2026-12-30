const mockControlScores = jest.fn();
const mockWeakest = jest.fn();
const mockFrameworkScore = jest.fn();

jest.mock("../../../../utils/readiness.utils", () => ({
  FRAMEWORK_NAMES: { eu_ai_act: "EU AI Act", eu_ai_act_organization: "EU AI Act (organization)" },
  getControlScoresQuery: (...a: any[]) => mockControlScores(...a),
  getWeakestControlsQuery: (...a: any[]) => mockWeakest(...a),
  getFrameworkScoreByTypeQuery: (...a: any[]) => mockFrameworkScore(...a),
}));

// Must be mocked too: evidenceAi.utils imports the real sequelize instance at
// module load (evidenceAi.utils.ts:1), so leaving it unmocked opens a DB
// connection during the unit test.
const mockGaps = jest.fn();
jest.mock("../../../../utils/evidenceAi.utils", () => ({
  getEvidenceGapsQuery: (...a: any[]) => mockGaps(...a),
}));

// Same reason: reportRunAnalysis.utils imports the real sequelize instance at
// module load (reportRunAnalysis.utils.ts:1).
const mockPriorFacts = jest.fn();
const mockPriorFactsByTemplate = jest.fn();
jest.mock("../../../../utils/reportRunAnalysis.utils", () => ({
  getPriorFactsSnapshotQuery: (...a: any[]) => mockPriorFacts(...a),
  getPriorFactsSnapshotByTemplateQuery: (...a: any[]) => mockPriorFactsByTemplate(...a),
}));

// collectAnalyzerInputs now imports ./facts, which imports isoDate from
// dataCollector, which imports the real sequelize instance at module load.
jest.mock("../../../../database/db", () => ({ sequelize: {} }));

import { FACTS_SCHEMA_VERSION } from "../facts";
import { ANALYZERS } from "../registry";
import { e23FixItReportData, FIX_IT_ITEMS } from "../../tests/helpers/e23ReportData";
import {
  collectReadinessInput,
  collectEvidenceGapsInput,
  collectAllowedOwners,
  collectFactsInput,
  collectPriorFacts,
  resolveBlocks,
} from "../collectAnalyzerInputs";

describe("collectAnalyzerInputs", () => {
  beforeEach(() => {
    mockControlScores.mockReset().mockResolvedValue([{ control_id: 1, overall_score: 25 }]);
    mockWeakest.mockReset().mockResolvedValue([{ control_id: 1, framework_type: "eu_ai_act" }]);
    mockFrameworkScore.mockReset().mockResolvedValue({ avg_score: 40 });
    mockGaps.mockReset().mockResolvedValue([{ control_id: 1, gap_type: "no_evidence" }]);
    mockPriorFacts.mockReset().mockResolvedValue(null);
    mockPriorFactsByTemplate.mockReset().mockResolvedValue(null);
  });

  it("skips the evidence-gap query for a framework it does not cover", async () => {
    // iso_27001 is outside GAP_SUPPORTED_FRAMEWORKS. Calling anyway returns EU
    // rows mislabeled with the requested type (evidenceAi.utils.ts:170-172).
    const out = await collectEvidenceGapsInput(3, 5);
    expect(mockGaps).not.toHaveBeenCalled();
    expect(out).toEqual({ gaps: [], frameworkUnsupported: true });
  });

  it("queries evidence gaps for a covered framework", async () => {
    const out = await collectEvidenceGapsInput(1, 5);
    expect(mockGaps).toHaveBeenCalledWith(5, "eu_ai_act");
    expect(out.frameworkUnsupported).toBe(false);
    expect(out.gaps).toHaveLength(1);
  });

  it("does NOT query readiness without a projectId, and says why", async () => {
    const out = await collectReadinessInput(0, [1], 5);
    expect(mockControlScores).not.toHaveBeenCalled();
    expect(mockWeakest).not.toHaveBeenCalled();
    expect(out).toEqual([]);
  });

  it("reads public scores only (no viewer): frameworkType first to the scoped queries, orgId first to weakest", async () => {
    await collectReadinessInput(3, [1], 5);
    expect(mockControlScores).toHaveBeenCalledWith("eu_ai_act", 5, 3, null);
    expect(mockFrameworkScore).toHaveBeenCalledWith("eu_ai_act", 5, 3, null);
    // 4 args, limit 100: HEAD's getWeakestControlsQuery cannot filter by
    // framework, so we over-fetch and narrow client-side.
    expect(mockWeakest).toHaveBeenCalledWith(5, 100, 3, null);
  });

  it("keeps only the requested framework's weakest controls, capped at 10", async () => {
    // The query returns the weakest across ALL frameworks. Narrowing to 10
    // first would have left a handful of rows and read as "almost no weak
    // controls" for this framework.
    mockWeakest.mockResolvedValue([
      ...Array.from({ length: 12 }, (_, i) => ({
        control_id: i,
        framework_type: "eu_ai_act",
      })),
      { control_id: 99, framework_type: "iso_42001" },
    ]);

    const [out] = await collectReadinessInput(3, [1], 5);

    expect(out.weakestControls).toHaveLength(10);
    expect(out.weakestControls.every((r: any) => r.framework_type === "eu_ai_act")).toBe(true);
    expect(out.weakestControls.map((r: any) => r.control_id)).not.toContain(99);
  });

  it("returns an empty, non-throwing result for an unknown frameworkId", async () => {
    const out = await collectReadinessInput(3, [99], 5);
    expect(mockControlScores).not.toHaveBeenCalled();
    expect(out).toEqual([]);
  });

  it("degrades to an empty result when a readiness query throws", async () => {
    mockControlScores.mockRejectedValue(new Error("db down"));
    const out = await collectReadinessInput(3, [1], 5);
    expect(out).toEqual([]);
  });

  it("reads every scored framework of the project, not only the first", async () => {
    // Framework 3 has no readiness calculation, so it stores nothing.
    mockControlScores.mockImplementation(async (type: string) =>
      type === "iso_27001" ? [] : [{ control_id: 1, framework_type: type }],
    );
    mockFrameworkScore.mockImplementation(async (type: string) =>
      type === "iso_27001" ? null : { avg_score: 40 },
    );
    const out = await collectReadinessInput(3, [2, 3, 29], 5);
    expect(out.map((r) => r.controlScores[0].framework_type)).toEqual([
      "iso_42001",
      "eu_ai_act_organization",
    ]);
    expect(out[1].framework).toBe("EU AI Act (organization)");
  });

  it("harvests owner names that actually appear in the report data", () => {
    const owners = collectAllowedOwners({
      sections: {
        projectRisks: { risks: [{ owner: "Alice" }, { owner: "Bob" }] },
        vendors: { vendors: [{ assignee: "Carol" }] },
      },
    } as any);
    expect(owners).toEqual(expect.arrayContaining(["Alice", "Bob", "Carol"]));
  });

  it("harvests framework requirement owners, reviewers and approvers but not the Unknown user placeholder", () => {
    const row = (over: any) => ({ title: "T", status: "Waiting", ...over });
    const owners = collectAllowedOwners({
      sections: {
        frameworkRequirements: {
          frameworks: [
            {
              frameworkName: "SOC 2",
              groups: [
                {
                  title: "CC1",
                  requirements: [
                    row({
                      owner: "Dana",
                      reviewer: "Unknown user",
                      children: [row({ approver: "Eve", owner: "Unknown user" })],
                    }),
                  ],
                },
              ],
            },
          ],
        },
      },
    } as any);
    expect(owners).toEqual(expect.arrayContaining(["Dana", "Eve"]));
    expect(owners).not.toContain("Unknown user");
  });

  it("harvests approvers from the models section — its omission is why every action had a null owner", () => {
    // dataCollector.collectModelsList emits `approver` as a resolved name
    // string; model_inventories has no owner column. Leaving the section out
    // meant sanitizeOwners nulled any model approver the analyzer proposed.
    const owners = collectAllowedOwners({
      sections: {
        models: {
          totalModels: 2,
          models: [
            { id: 1, name: "gpt-4o", approver: "Dana Reed" },
            { id: 2, name: "claude" },
          ],
        },
      },
    } as any);
    expect(owners).toEqual(["Dana Reed"]);
  });

  it("resolves manual runs to the blocks that reproduce today's aiSummarizer output", () => {
    expect(resolveBlocks({ aiEnhanced: true } as any)).toEqual({
      sectionSummaries: true,
      executiveSummary: true,
      keyFindings: true,
      recommendedActions: true,
      riskAnalysis: true,
      complianceGap: false,
      vendorRisk: false,
      e23Gap: false,
    });
  });

  it("leaves the two new project-scoped analyzers off for manual runs", () => {
    const blocks = resolveBlocks({ aiEnhanced: true } as any);
    expect(blocks.complianceGap).toBe(false);
    expect(blocks.vendorRisk).toBe(false);
  });

  it("leaves the E-23 gap analysis off for manual legacy runs and when AI is off", () => {
    expect(resolveBlocks({ aiEnhanced: true } as any).e23Gap).toBe(false);
    expect(resolveBlocks({ aiEnhanced: false } as any).e23Gap).toBe(false);
  });

  it("harvests fix-it owners as allowed suggested owners, never the Unassigned placeholder", () => {
    const owners = collectAllowedOwners({
      sections: {
        e23FixItList: {
          items: [{ owner: "Rae Rater" }, { owner: "Unassigned" }, { owner: "Sam Steward" }],
          counts: { high: 0, medium: 0, low: 0 },
        },
      },
    } as any);
    expect(owners.sort()).toEqual(["Rae Rater", "Sam Steward"]);
  });

  it("prefers an explicit aiBlocks over the legacy default", () => {
    const blocks = resolveBlocks({
      aiEnhanced: true,
      aiBlocks: {
        sectionSummaries: false,
        executiveSummary: false,
        keyFindings: false,
        recommendedActions: false,
        riskAnalysis: true,
        complianceGap: false,
        vendorRisk: false,
      },
    } as any);
    expect(blocks.riskAnalysis).toBe(true);
    expect(blocks.executiveSummary).toBe(false);
    expect(blocks.sectionSummaries).toBe(false);
  });

  it("enables nothing when aiEnhanced is false", () => {
    expect(
      Object.values(resolveBlocks({ aiEnhanced: false } as any)).every((v) => v === false),
    ).toBe(true);
  });

  it("§1 — builds the facts block and returns the snapshot for a later run to diff against", () => {
    const out = collectFactsInput({
      metadata: {
        // Local components: isoDate reads local components, so this fixture
        // expects the same day in every timezone the suite runs in.
        generatedAt: new Date(2026, 6, 22),
        frameworkName: "ISO 42001",
        projectTitle: "Acme",
      },
      charts: {},
      sections: {
        policyManager: {
          totalPolicies: 2,
          policies: [
            { policyName: "Acceptable use", status: "Draft", owner: "Bob" },
            {
              policyName: "Model release",
              status: "Approved",
              reviewDate: "1/1/2026",
              owner: "Bob",
            },
          ],
        },
      },
    } as any);

    // The snapshot is what §10 persists to audit_metadata, so the caller needs
    // it alongside the rendered text.
    expect(out.snapshot.generatedAt).toBe("2026-07-22");
    expect(out.snapshot.sections.policyManager.status_Draft).toBe(1);
    expect(out.facts).toContain("Reference date: 2026-07-22");
    expect(out.facts).toContain("[Policy Manager]");
    expect(out.facts).toContain("Acceptable use");
  });

  it("§10 — renders the delta when a prior snapshot is supplied", () => {
    const rd: any = {
      metadata: {
        generatedAt: new Date(2026, 6, 22),
        frameworkName: "ISO 42001",
        projectTitle: "Acme",
      },
      charts: {},
      sections: {
        policyManager: { totalPolicies: 2, policies: [{ policyName: "A" }, { policyName: "B" }] },
      },
    };
    const prior = collectFactsInput({
      ...rd,
      sections: { policyManager: { totalPolicies: 1, policies: [{ policyName: "A" }] } },
    }).snapshot;

    expect(collectFactsInput(rd, prior).facts).toContain("totalPolicies: 2 (was 1, +1)");
    expect(collectFactsInput(rd).facts).not.toContain("Change since");
  });

  describe("a frameworkRequirements section that could not be read", () => {
    const rollup = (total: number) => ({
      total,
      done: 0,
      unassigned: 0,
      noEvidence: 0,
      overdue: 0,
      statusBreakdown: {},
    });
    const withFramework = (total: number) => ({
      frameworks: [
        {
          frameworkId: 5,
          frameworkName: "SOC 2",
          groups: [{ title: "CC1", orderNo: 1, requirements: [], rollup: rollup(total) }],
          rollup: rollup(total),
        },
      ],
    });
    const base = {
      metadata: { generatedAt: new Date(2026, 6, 22), frameworkName: "SOC 2", projectTitle: "A" },
      charts: {},
    };
    const prior = collectFactsInput({
      ...base,
      sections: { frameworkRequirements: withFramework(10) },
    } as any).snapshot;

    it("is left out of the snapshot and of the change lines", () => {
      const out = collectFactsInput(
        {
          ...base,
          sections: { frameworkRequirements: withFramework(2) },
          sectionNotices: [
            { sectionKey: "frameworkRequirements", reason: "collection_failed", detail: "GDPR" },
          ],
        } as any,
        prior,
      );

      expect(out.snapshot.sections.frameworkRequirements).toBeUndefined();
      expect(out.facts).not.toContain("Change since");
    });

    it("is unchanged without a failure notice", () => {
      const out = collectFactsInput(
        {
          ...base,
          sections: { frameworkRequirements: withFramework(2) },
          sectionNotices: [],
        } as any,
        prior,
      );

      expect(out.snapshot.sections.frameworkRequirements).toBeDefined();
      expect(out.facts).toContain("Change since");
    });
  });

  it("does not query for a prior snapshot when the run belongs to no schedule", async () => {
    // A manual run has no predecessor by construction. Skipping the query is
    // the whole of "degrade to prior = null silently".
    expect(await collectPriorFacts(undefined, 5)).toBeNull();
    expect(mockPriorFacts).not.toHaveBeenCalled();
  });

  it("returns the stored snapshot for the schedule, scoped to the organization", async () => {
    const stored = {
      schema: FACTS_SCHEMA_VERSION,
      generatedAt: "2026-06-01T00:00:00.000Z",
      framework: "EU AI Act",
      subject: "Test Project",
      sections: { projectRisks: { totalRisks: 41 } },
    };
    mockPriorFacts.mockResolvedValue(stored);

    expect(await collectPriorFacts(12, 5)).toEqual(stored);
    expect(mockPriorFacts).toHaveBeenCalledWith(12, 5);
  });

  it("rejects a prior written under a different aggregate vocabulary", async () => {
    // The delta block subtracts a prior aggregate from the current one by NAME,
    // and treats a name absent from the current side as a bucket that emptied
    // to zero. That inference is only sound while both sides name things the
    // same way. Rename an aggregate — `ownerless` became `<field>_missing`,
    // `owner_<name>` became `approver_<name>` — and every orphaned key reads as
    // a measured improvement that never happened: "AI Models ownerless: 0
    // (was 7, -7)" in a regulator-facing artifact, which is worse than a static
    // wrong label because it reads as evidence of remediation.
    //
    // So the snapshot carries its shape and a prior stamped with any other one
    // is refused. Losing one run's comparison is the honest cost; the report
    // simply carries no change block, which is what a first run renders anyway.
    mockPriorFacts.mockResolvedValue({
      generatedAt: "2026-06-01",
      framework: "EU AI Act",
      subject: "Test Project",
      sections: { models: { items: 26, ownerless: 7 } },
    });
    expect(await collectPriorFacts(12, 5)).toBeNull();

    mockPriorFacts.mockResolvedValue({
      schema: FACTS_SCHEMA_VERSION + 1,
      generatedAt: "2026-06-01",
      framework: "EU AI Act",
      subject: "Test Project",
      sections: { models: { items: 26 } },
    });
    expect(await collectPriorFacts(12, 5)).toBeNull();
  });

  it("degrades to no comparison when the lookup throws", async () => {
    // One extra read on the report path must never cost the report.
    mockPriorFacts.mockRejectedValue(new Error("db down"));
    expect(await collectPriorFacts(12, 5)).toBeNull();
  });

  it("rejects a stored value that is not a facts snapshot", async () => {
    // audit_metadata is unconstrained JSONB written by an earlier analyzer
    // version. A malformed prior must read as "no prior", never reach
    // renderFacts and throw inside the analysis path.
    mockPriorFacts.mockResolvedValue({ foo: 1 });
    expect(await collectPriorFacts(12, 5)).toBeNull();

    mockPriorFacts.mockResolvedValue("report-analyzer-v1");
    expect(await collectPriorFacts(12, 5)).toBeNull();

    mockPriorFacts.mockResolvedValue({ generatedAt: "2026-06-01T00:00:00.000Z" });
    expect(await collectPriorFacts(12, 5)).toBeNull();
  });

  describe("an OSFI E-23 manual run compares against the template's previous run (spec 8.10)", () => {
    const stored = {
      schema: FACTS_SCHEMA_VERSION,
      generatedAt: "2026-08-20",
      framework: "OSFI E-23",
      subject: "Organization",
      sections: { e23FixItList: { items: 9 } },
    };

    it("falls back to the template for kind osfi_e23 when the run has no schedule", async () => {
      mockPriorFactsByTemplate.mockResolvedValue(stored);
      expect(await collectPriorFacts(undefined, 5, { templateId: 31, kind: "osfi_e23" })).toEqual(
        stored,
      );
      expect(mockPriorFactsByTemplate).toHaveBeenCalledWith(31, 5);
      expect(mockPriorFacts).not.toHaveBeenCalled();
    });

    it("keeps a scheduled E-23 run on its own schedule", async () => {
      mockPriorFacts.mockResolvedValue(stored);
      await collectPriorFacts(12, 5, { templateId: 31, kind: "osfi_e23" });
      expect(mockPriorFacts).toHaveBeenCalledWith(12, 5);
      expect(mockPriorFactsByTemplate).not.toHaveBeenCalled();
    });

    it("never uses the template for any other kind of report", async () => {
      expect(await collectPriorFacts(undefined, 5, { templateId: 31 })).toBeNull();
      expect(await collectPriorFacts(undefined, 5, { templateId: 31, kind: "other" })).toBeNull();
      expect(await collectPriorFacts(undefined, 5, { kind: "osfi_e23" })).toBeNull();
      expect(mockPriorFactsByTemplate).not.toHaveBeenCalled();
    });

    it("refuses a template prior written under another vocabulary", async () => {
      mockPriorFactsByTemplate.mockResolvedValue({ ...stored, schema: FACTS_SCHEMA_VERSION - 1 });
      expect(
        await collectPriorFacts(undefined, 5, { templateId: 31, kind: "osfi_e23" }),
      ).toBeNull();
    });
  });

  describe("fix-it content stays out of the formal-report analyzers (spec 8.5 vs 8.6)", () => {
    const OWNER = "Quinn Fixowner";
    const TITLE = "Retire the shadow pricing spreadsheet";
    const CLOSES = "The spreadsheet is archived and its model is tiered";
    const rd = () =>
      e23FixItReportData({
        items: [{ ...FIX_IT_ITEMS[0], what: TITLE, owner: OWNER, closesWhen: CLOSES }],
      });
    const inputs = () => {
      const { facts, formalFacts } = collectFactsInput(rd());
      return {
        facts,
        formalFacts,
        sectionSummaries: {
          frameworkRequirements: "Most requirements are self-assessed as done.",
          e23FixItList: `Start with ${TITLE}, owned by ${OWNER}; it closes when ${CLOSES}.`,
        },
      };
    };

    it.each(["executiveSummary", "keyFindings"] as const)(
      "%s gets the fix-it counts and no item, owner, closes-when or internal-document text",
      (key) => {
        const prompt = ANALYZERS[key].buildUserPrompt(rd(), inputs());
        expect(prompt).not.toBe("");
        expect(prompt).not.toContain(OWNER);
        expect(prompt).not.toContain(TITLE);
        expect(prompt).not.toContain(CLOSES);
        expect(prompt).not.toMatch(/internal document/i);
        expect(prompt).toContain("[Remediation item counts] items: 1; high: 1; medium: 0; low: 0");
        expect(prompt).toContain("Most requirements are self-assessed as done.");
      },
    );

    it("e23Gap gets the counts-only facts block too", () => {
      const prompt = ANALYZERS.e23Gap.buildUserPrompt(rd(), inputs());
      expect(prompt).not.toBe("");
      expect(prompt).not.toContain(OWNER);
      expect(prompt).not.toContain(TITLE);
      expect(prompt).not.toMatch(/internal document/i);
    });

    it("recommendedActions keeps the full fix-it input", () => {
      const prompt = ANALYZERS.recommendedActions.buildUserPrompt(rd(), inputs());
      expect(prompt).toContain(OWNER);
      expect(prompt).toContain(TITLE);
      expect(prompt).toMatch(/internal document/);
      expect(prompt).toContain(`it closes when ${CLOSES}`);
    });

    it("leaves formalFacts identical to facts on a report without a fix-it list", () => {
      const data = rd();
      delete (data.sections as any).e23FixItList;
      const { facts, formalFacts } = collectFactsInput(data);
      expect(formalFacts).toBe(facts);
    });

    it("keeps owner and item rows out of the formal change lines as well", () => {
      const prior = collectFactsInput(rd()).snapshot;
      const now = e23FixItReportData({ items: [] });
      const { facts, formalFacts } = collectFactsInput(now, prior);
      expect(facts).toMatch(/Fix-it list \(internal document\) high: 0 \(was 1, -1\)/);
      expect(formalFacts).toContain("Remediation item counts high: 0 (was 1, -1)");
      expect(formalFacts).not.toContain(OWNER);
      expect(formalFacts).not.toMatch(/internal document/i);
    });
  });

  describe("the board version names no model in the formal facts (spec 8.3)", () => {
    const NAMES = ["Fraud detector", "Credit scorer"];

    it("keeps the MRM counts and drops the named exceptions for the board", () => {
      const { facts, formalFacts } = collectFactsInput(e23FixItReportData({ audience: "board" }));
      for (const name of NAMES) expect(formalFacts).not.toContain(name);
      expect(formalFacts).toContain("untiered models: ");
      // The full block (recommendedActions, internal document) keeps them.
      expect(facts).toContain("Fraud detector");
    });

    it("keeps the named exceptions for OSFI, with or without a fix-it list", () => {
      expect(collectFactsInput(e23FixItReportData()).formalFacts).toContain("Fraud detector");
      const data = e23FixItReportData();
      delete (data.sections as any).e23FixItList;
      expect(collectFactsInput(data).formalFacts).toContain("Fraud detector");
    });

    it("drops them on a board run without a fix-it list too", () => {
      const data = e23FixItReportData({ audience: "board" });
      delete (data.sections as any).e23FixItList;
      const { formalFacts } = collectFactsInput(data);
      for (const name of NAMES) expect(formalFacts).not.toContain(name);
    });
  });
});
