import { describe, it, expect } from "vitest";
import { AI_BLOCKS, DEFAULT_AI_BLOCKS, E23_REPORT_KIND, aiBlocksForKind } from "../aiBlocks";

describe("AI_BLOCKS", () => {
  it("offers eight blocks in display order", () => {
    expect(AI_BLOCKS.map((b) => b.key)).toEqual([
      "sectionSummaries",
      "executiveSummary",
      "keyFindings",
      "recommendedActions",
      "riskAnalysis",
      "complianceGap",
      "vendorRisk",
      "e23Gap",
    ]);
  });

  it("gates only the E-23 gap analysis to the osfi_e23 kind", () => {
    const gated = AI_BLOCKS.filter((b) => b.kinds !== undefined);
    expect(gated).toEqual([
      { key: "e23Gap", label: "E-23 gap analysis", kinds: [E23_REPORT_KIND] },
    ]);
  });

  it("gives every block a non-empty label", () => {
    for (const block of AI_BLOCKS) {
      expect(block.label.length).toBeGreaterThan(0);
    }
  });
});

describe("DEFAULT_AI_BLOCKS", () => {
  it("has a default for every offered block", () => {
    for (const { key } of AI_BLOCKS) {
      expect(typeof DEFAULT_AI_BLOCKS[key]).toBe("boolean");
    }
  });

  it("turns the costly blocks off by default", () => {
    expect(DEFAULT_AI_BLOCKS.complianceGap).toBe(false);
    expect(DEFAULT_AI_BLOCKS.vendorRisk).toBe(false);
    expect(DEFAULT_AI_BLOCKS.e23Gap).toBe(false);
    expect(DEFAULT_AI_BLOCKS.sectionSummaries).toBe(true);
    expect(DEFAULT_AI_BLOCKS.executiveSummary).toBe(true);
    expect(DEFAULT_AI_BLOCKS.keyFindings).toBe(true);
    expect(DEFAULT_AI_BLOCKS.recommendedActions).toBe(true);
    expect(DEFAULT_AI_BLOCKS.riskAnalysis).toBe(true);
  });
});

describe("aiBlocksForKind", () => {
  it("offers every block but e23Gap for a general template", () => {
    const keys = aiBlocksForKind().map((b) => b.key);
    expect(keys).not.toContain("e23Gap");
    expect(keys).toHaveLength(AI_BLOCKS.length - 1);
  });

  it("offers e23Gap too for an osfi_e23 template", () => {
    const keys = aiBlocksForKind(E23_REPORT_KIND).map((b) => b.key);
    expect(keys).toContain("e23Gap");
    expect(keys).toHaveLength(AI_BLOCKS.length);
  });
});
